import MiniSearch, { type SearchResult } from "minisearch";
import type {
  ApiKind,
  MatchReason,
  SearchRecord,
} from "./catalog";
import {
  compareRankedRecords,
  compactSearchText,
  fuzzyNameScore,
  isWithinOneEdit,
  kindWeight,
  normalizeSearchText,
  structuralMatch,
} from "./search-core";

export type PackedRecord = [
  string,
  string,
  string,
  string,
  ApiKind,
  string,
  boolean,
  number?,
];

export type SearchAsset = {
  schemaVersion: number;
  index: unknown;
  records: PackedRecord[];
};

type InternalRecord = SearchRecord & {
  normalizedName: string;
  normalizedQualifiedName: string;
  normalizedSummary: string;
};

type RankedRecord = {
  record: SearchRecord;
  score: number;
};

const TASK_QUERY_REWRITES: Record<string, string[]> = {
  "create dataframe": ["DataFrame"],
  "parse json": ["json.loads"],
  "progress bar": ["tqdm"],
  "load checkpoint": ["torch.load", "safetensors.torch.load_file"],
  "plot line": ["matplotlib.pyplot.plot"],
  "save tensor": ["safetensors.torch.save_file"],
  "tokenize text": ["tokenizers.Tokenizer.encode"],
};

const indexOptions = {
  fields: ["name", "aliasText", "parameterText"],
  storeFields: [] as string[],
};

const summaryIndexOptions = {
  fields: ["summary"],
  storeFields: [] as string[],
};

function unpackRecord(packed: PackedRecord): InternalRecord {
  const [id, name, qualifiedName, library, kind, summary, deprecated, canonicality = 0] = packed;
  return {
    id,
    name,
    qualifiedName,
    library,
    kind,
    summary,
    deprecated,
    canonicality,
    normalizedName: compactSearchText(name),
    normalizedQualifiedName: normalizeSearchText(qualifiedName),
    normalizedSummary: normalizeSearchText(summary),
  };
}

function passesFilters(
  record: SearchRecord,
  libraries: Set<string>,
  kinds: Set<ApiKind>,
): boolean {
  return (
    (libraries.size === 0 || libraries.has(record.library)) &&
    (kinds.size === 0 || kinds.has(record.kind))
  );
}

function fieldsForResult(result: SearchResult): Set<string> {
  return new Set(Object.values(result.match).flat());
}

function indexedMatchReason(result: SearchResult): MatchReason {
  const fields = fieldsForResult(result);
  if (fields.has("name")) return "name";
  if (fields.has("aliasText")) return "alias";
  return "parameter";
}

function diversifyConceptResults(results: RankedRecord[]): RankedRecord[] {
  const occurrences = new Map<string, number>();
  const adjusted = results.map((result) => {
    const prior = occurrences.get(result.record.library) ?? 0;
    occurrences.set(result.record.library, prior + 1);
    return {
      ...result,
      score: result.score * 0.72 ** prior,
    };
  });
  return adjusted.sort(compareRankedRecords);
}

export class CatalogSearchEngine {
  readonly symbolCount: number;

  private readonly miniSearch: MiniSearch;
  private readonly summarySearch: MiniSearch;
  private readonly records: InternalRecord[];
  private readonly recordsByNameLength = new Map<number, InternalRecord[]>();
  private readonly recordsByCompactName = new Map<string, number[]>();
  private readonly qualifiedTokenIndex = new Map<string, number[]>();

  constructor(asset: SearchAsset) {
    this.miniSearch = MiniSearch.loadJSON(JSON.stringify(asset.index), indexOptions);
    this.records = asset.records.map(unpackRecord);
    this.symbolCount = this.records.length;
    this.summarySearch = new MiniSearch(summaryIndexOptions);

    for (const [index, record] of this.records.entries()) {
      this.summarySearch.add({ id: index, summary: record.normalizedSummary });

      const lengthBucket = this.recordsByNameLength.get(record.normalizedName.length) ?? [];
      lengthBucket.push(record);
      this.recordsByNameLength.set(record.normalizedName.length, lengthBucket);

      const nameBucket = this.recordsByCompactName.get(record.normalizedName) ?? [];
      nameBucket.push(index);
      this.recordsByCompactName.set(record.normalizedName, nameBucket);

      const tokens = new Set(record.normalizedQualifiedName.split(" ").filter(Boolean));
      for (const token of tokens) {
        const tokenBucket = this.qualifiedTokenIndex.get(token) ?? [];
        tokenBucket.push(index);
        this.qualifiedTokenIndex.set(token, tokenBucket);
      }
    }
  }

  private qualifiedCandidateIndexes(queryTerms: string[]): number[] {
    if (queryTerms.length === 0) return [];

    const buckets = queryTerms.map((term) => {
      const exact = this.qualifiedTokenIndex.get(term);
      const partial = new Set<number>(exact ?? []);
      for (const [token, indexes] of this.qualifiedTokenIndex) {
        if (token === term) continue;
        if (!token.includes(term)) continue;
        for (const index of indexes) partial.add(index);
      }
      return [...partial];
    });

    if (buckets.some((bucket) => bucket.length === 0)) return [];
    buckets.sort((left, right) => left.length - right.length);
    const remaining = buckets.slice(1).map((bucket) => new Set(bucket));
    return buckets[0].filter((index) =>
      remaining.every((bucket) => bucket.has(index)),
    );
  }

  search(query: string, libraries: string[], kinds: ApiKind[]): SearchRecord[] {
    if (!query.trim()) return [];

    const normalizedQuery = normalizeSearchText(query);
    const compactQuery = compactSearchText(query);
    const queryTerms = normalizedQuery.split(" ").filter(Boolean);
    const libraryFilter = new Set(libraries);
    const kindFilter = new Set(kinds);
    const scored = new Map<string, RankedRecord>();
    let hasStrongNameMatch = false;

    const addOrReplace = (
      record: InternalRecord,
      score: number,
      reason: MatchReason,
    ) => {
      const adjustedScore = score + Math.min(1_000, record.canonicality ?? 0);
      const existing = scored.get(record.id);
      if (existing && existing.score >= adjustedScore) return;
      scored.set(record.id, {
        record: { ...record, matchReason: reason },
        score: adjustedScore,
      });
    };

    const addIndexedResults = (
      indexedResults: SearchResult[],
      includeFuzzyScore: boolean,
    ) => {
      let added = false;
      for (const result of indexedResults) {
        const record = this.records[Number(result.id)];
        if (!record || !passesFilters(record, libraryFilter, kindFilter)) continue;
        added = true;
        const structural = structuralMatch(record, query);
        if (structural.score >= 60_000) hasStrongNameMatch = true;
        const fuzzy = includeFuzzyScore ? fuzzyNameScore(record, query) : 0;
        const indexedScore = Math.min(
          49_000 + kindWeight(record.kind),
          30_000 + result.score * 100,
        );
        const score = Math.max(structural.score, fuzzy, indexedScore);
        const reason = structural.reason ??
          (fuzzy === score ? "fuzzy-name" : indexedMatchReason(result));
        addOrReplace(record, score, reason);
      }
      return added;
    };

    const hasIndexedExactMatch = addIndexedResults(
      this.miniSearch.search(query, {
        boost: { name: 14, aliasText: 7, parameterText: 2 },
        prefix: false,
        fuzzy: false,
        combineWith: "AND",
      }),
      false,
    );

    for (const index of this.recordsByCompactName.get(compactQuery) ?? []) {
      const record = this.records[index];
      if (!passesFilters(record, libraryFilter, kindFilter)) continue;
      const structural = structuralMatch(record, query);
      if (!structural.score) continue;
      hasStrongNameMatch = true;
      addOrReplace(record, structural.score, structural.reason ?? "exact-name");
    }

    for (const index of this.qualifiedCandidateIndexes(queryTerms)) {
      const record = this.records[index];
      if (!passesFilters(record, libraryFilter, kindFilter)) continue;
      const structural = structuralMatch(record, query);
      const qualifiedTokens = new Set(
        record.normalizedQualifiedName.split(" ").filter(Boolean),
      );
      const exactTokenCount = queryTerms.filter((term) =>
        qualifiedTokens.has(term),
      ).length;
      const hasEveryExactToken = exactTokenCount === queryTerms.length;
      if (structural.score || hasEveryExactToken) hasStrongNameMatch = true;
      addOrReplace(
        record,
        Math.max(
          structural.score,
          hasEveryExactToken
            ? 50_000 + kindWeight(record.kind)
            : 30_000 +
              (exactTokenCount / queryTerms.length) * 5_000 +
              kindWeight(record.kind),
        ),
        structural.reason ?? "qualified-name",
      );
    }

    if (normalizedQuery.length >= 3) {
      for (const result of this.summarySearch.search(normalizedQuery, {
        prefix: true,
        fuzzy: false,
        combineWith: "AND",
      })) {
        const record = this.records[Number(result.id)];
        if (!record || !passesFilters(record, libraryFilter, kindFilter)) continue;
        if (!scored.has(record.id)) {
          const normalizedNameTerms = normalizeSearchText(record.name).split(" ");
          const terminalMatches = queryTerms.filter((term) =>
            normalizedNameTerms.some((nameTerm) =>
              nameTerm === term || nameTerm.startsWith(term) || term.startsWith(nameTerm),
            ),
          ).length;
          const terminalScore = terminalMatches
            ? 38_000 +
              (terminalMatches / queryTerms.length) * 6_000 +
              result.score * 100 +
              kindWeight(record.kind)
            : 0;
          addOrReplace(
            record,
            Math.max(
              terminalScore,
              10_000 + result.score * 500 + kindWeight(record.kind),
            ),
            "summary",
          );
        }
      }
    }

    for (const rewrite of TASK_QUERY_REWRITES[normalizedQuery] ?? []) {
      const rewriteTerms = normalizeSearchText(rewrite).split(" ").filter(Boolean);
      const candidateIndexes = new Set<number>([
        ...(this.recordsByCompactName.get(compactSearchText(rewrite)) ?? []),
        ...this.qualifiedCandidateIndexes(rewriteTerms),
        ...this.miniSearch.search(rewrite, {
          boost: { name: 14, aliasText: 7, parameterText: 2 },
          prefix: false,
          fuzzy: false,
          combineWith: "AND",
        }).map((result) => Number(result.id)),
      ]);
      for (const index of candidateIndexes) {
        const record = this.records[index];
        if (!record || !passesFilters(record, libraryFilter, kindFilter)) continue;
        const rewriteStructural = structuralMatch(record, rewrite).score;
        addOrReplace(
          record,
          48_000 + Math.min(8_000, rewriteStructural / 20),
          "intent-alias",
        );
      }
    }

    if (!hasIndexedExactMatch && !hasStrongNameMatch) {
      if (compactQuery.length > 2 && compactQuery.length <= 4) {
        for (
          let length = compactQuery.length - 1;
          length <= compactQuery.length + 1;
          length += 1
        ) {
          for (const record of this.recordsByNameLength.get(length) ?? []) {
            if (!passesFilters(record, libraryFilter, kindFilter)) continue;
            if (!isWithinOneEdit(record.normalizedName, compactQuery)) continue;
            addOrReplace(
              record,
              56_000 + kindWeight(record.kind),
              "fuzzy-name",
            );
          }
        }
      } else if (compactQuery.length > 4) {
        const fuzzy = compactQuery.length <= 6
          ? 1 / compactQuery.length
          : Math.min(0.25, 2 / compactQuery.length);
        addIndexedResults(
          this.miniSearch.search(query, {
            boost: { name: 14, aliasText: 7, parameterText: 2 },
            prefix: true,
            fuzzy,
            combineWith: "AND",
          }),
          true,
        );
      }
    }

    const ranked = [...scored.values()].sort(compareRankedRecords);
    const shouldDiversify = queryTerms.length > 1 && !hasStrongNameMatch;
    return (shouldDiversify ? diversifyConceptResults(ranked) : ranked).map(
      ({ record }) => record,
    );
  }
}
