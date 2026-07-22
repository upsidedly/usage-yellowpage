import type { ApiKind, MatchReason, SearchRecord } from "./catalog";

const kindWeights: Record<ApiKind, number> = {
  function: 800,
  class: 760,
  method: 720,
  property: 660,
  module: 260,
  constant: 220,
  attribute: 180,
  "enum-member": 160,
};

export function normalizeSearchText(value: string): string {
  return value
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[._\-/:]+/g, " ")
    .toLocaleLowerCase("en")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactSearchText(value: string): string {
  return normalizeSearchText(value).replaceAll(" ", "");
}

export function kindWeight(kind: ApiKind): number {
  return kindWeights[kind] ?? 0;
}

export function boundedDamerauLevenshtein(
  left: string,
  right: string,
  maximum: number,
): number | null {
  if (Math.abs(left.length - right.length) > maximum) return null;
  if (left === right) return 0;

  let previousPrevious = Array.from({ length: right.length + 1 }, (_, index) => index);
  let previous = previousPrevious;

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1] +
        (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      let distance = Math.min(
        previous[rightIndex] + 1,
        current[rightIndex - 1] + 1,
        substitution,
      );
      if (
        leftIndex > 1 &&
        rightIndex > 1 &&
        left[leftIndex - 1] === right[rightIndex - 2] &&
        left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        distance = Math.min(distance, previousPrevious[rightIndex - 2] + 1);
      }
      current[rightIndex] = distance;
      rowMinimum = Math.min(rowMinimum, distance);
    }
    if (rowMinimum > maximum) return null;
    previousPrevious = previous;
    previous = current;
  }

  return previous[right.length] <= maximum ? previous[right.length] : null;
}

export function isWithinOneEdit(left: string, right: string): boolean {
  const lengthDifference = left.length - right.length;
  if (Math.abs(lengthDifference) > 1) return false;

  if (lengthDifference === 0) {
    let firstMismatch = -1;
    let mismatchCount = 0;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] === right[index]) continue;
      if (firstMismatch < 0) firstMismatch = index;
      mismatchCount += 1;
      if (mismatchCount > 2) return false;
    }
    if (mismatchCount <= 1) return true;
    return (
      firstMismatch + 1 < left.length &&
      left[firstMismatch] === right[firstMismatch + 1] &&
      left[firstMismatch + 1] === right[firstMismatch]
    );
  }

  const longer = lengthDifference > 0 ? left : right;
  const shorter = lengthDifference > 0 ? right : left;
  let longerIndex = 0;
  let shorterIndex = 0;
  let skipped = false;
  while (longerIndex < longer.length && shorterIndex < shorter.length) {
    if (longer[longerIndex] === shorter[shorterIndex]) {
      longerIndex += 1;
      shorterIndex += 1;
      continue;
    }
    if (skipped) return false;
    skipped = true;
    longerIndex += 1;
  }
  return true;
}

export function fuzzyNameScore(
  record: SearchRecord,
  query: string,
  maximumDistance = 2,
): number {
  const name = compactSearchText(record.name);
  const normalizedQuery = compactSearchText(query);
  if (!name || !normalizedQuery) return 0;
  const distance = boundedDamerauLevenshtein(name, normalizedQuery, maximumDistance);
  if (distance === null || distance === 0) return 0;
  return 58_000 - distance * 2_000 + kindWeight(record.kind);
}

export function structuralScore(record: SearchRecord, query: string): number {
  return structuralMatch(record, query).score;
}

export function structuralMatch(
  record: SearchRecord,
  query: string,
): { reason: MatchReason | null; score: number } {
  const normalizedQuery = normalizeSearchText(query);
  const compactQuery = compactSearchText(query);
  const normalizedName = normalizeSearchText(record.name);
  const compactName = compactSearchText(record.name);
  const normalizedQualifiedName = normalizeSearchText(record.qualifiedName);
  const compactQualifiedName = compactSearchText(record.qualifiedName);

  let score = 0;
  let reason: MatchReason | null = null;
  if (normalizedName === normalizedQuery || compactName === compactQuery) {
    score = 100_000;
    reason = "exact-name";
  } else if (
    normalizedQualifiedName === normalizedQuery ||
    compactQualifiedName === compactQuery
  ) {
    score = 92_000;
    reason = "qualified-name";
  } else if (
    normalizedName.startsWith(normalizedQuery) ||
    compactName.startsWith(compactQuery)
  ) {
    score = 82_000;
    reason = "name-prefix";
  } else if (
    normalizedName.includes(normalizedQuery) ||
    compactName.includes(compactQuery)
  ) {
    score = 72_000;
    reason = "name-substring";
  } else if (
    normalizedQualifiedName.includes(normalizedQuery) ||
    compactQualifiedName.includes(compactQuery)
  ) {
    score = 62_000;
    reason = "qualified-name";
  }

  return { reason, score: score ? score + kindWeight(record.kind) : 0 };
}

export function compareRankedRecords(
  left: { record: SearchRecord; score: number },
  right: { record: SearchRecord; score: number },
): number {
  return (
    right.score - left.score ||
    left.record.qualifiedName.length - right.record.qualifiedName.length ||
    left.record.qualifiedName.localeCompare(right.record.qualifiedName)
  );
}
