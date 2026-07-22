import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);

function usage() {
  return [
    "Usage: bun scripts/diff_catalog.mjs <previous-catalog.json> <current-catalog.json> --output <changes.json>",
    "       [--previous-snapshot <id>] [--current-snapshot <id>]",
    "",
    "Snapshot IDs default to the first 12 characters of each input file's SHA-256.",
  ].join("\n");
}

function fail(message) {
  throw new Error(message);
}

function compareText(left, right) {
  return left.localeCompare(right, "en-US");
}

function compareViews(left, right) {
  return (
    compareText(left.library, right.library) ||
    compareText(left.qualifiedName, right.qualifiedName) ||
    compareText(left.id, right.id)
  );
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort(compareText)
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function requireString(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    fail(`${label} must be a non-empty string.`);
  }
  return value;
}

function stringArray(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    fail(`${label} must be an array of strings.`);
  }
  return [...new Set(value)].sort(compareText);
}

function orderedStringArray(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    fail(`${label} must be an array of strings.`);
  }
  return value;
}

function validateCatalog(catalog, label) {
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) {
    fail(`${label} must be a JSON object.`);
  }
  if (!Number.isInteger(catalog.schemaVersion) || catalog.schemaVersion < 1) {
    fail(`${label}.schemaVersion must be a positive integer.`);
  }
  for (const field of ["libraries", "records", "details"]) {
    if (!Array.isArray(catalog[field])) fail(`${label}.${field} must be an array.`);
  }

  const libraries = new Map();
  for (const [index, library] of catalog.libraries.entries()) {
    const prefix = `${label}.libraries[${index}]`;
    const id = requireString(library?.id, `${prefix}.id`);
    const version = requireString(library?.version, `${prefix}.version`);
    if (libraries.has(id)) fail(`${label} contains duplicate library ID ${id}.`);
    libraries.set(id, { id, version });
  }

  const details = new Map();
  for (const [index, detail] of catalog.details.entries()) {
    const id = requireString(detail?.id, `${label}.details[${index}].id`);
    if (details.has(id)) fail(`${label} contains duplicate detail ID ${id}.`);
    details.set(id, detail);
  }

  const ids = new Set();
  const qualifiedNames = new Set();
  const records = catalog.records.map((record, index) => {
    const prefix = `${label}.records[${index}]`;
    const id = requireString(record?.id, `${prefix}.id`);
    const library = requireString(record?.library, `${prefix}.library`);
    const qualifiedName = requireString(
      record?.qualifiedName,
      `${prefix}.qualifiedName`,
    );
    const kind = requireString(record?.kind, `${prefix}.kind`);
    if (!libraries.has(library)) {
      fail(`${prefix} references unknown library ${library}.`);
    }
    if (ids.has(id)) fail(`${label} contains duplicate record ID ${id}.`);
    ids.add(id);
    const identity = `${library}\0${qualifiedName}`;
    if (qualifiedNames.has(identity)) {
      fail(`${label} contains duplicate qualified name ${qualifiedName} in ${library}.`);
    }
    qualifiedNames.add(identity);
    if (!details.has(id)) fail(`${prefix} has no matching detail record.`);

    const detail = details.get(id);
    return {
      id,
      library,
      qualifiedName,
      kind,
      aliases: stringArray(record.aliases, `${prefix}.aliases`),
      deprecated: Boolean(detail.deprecated ?? record.deprecated),
      signatureFingerprint: stableJson({
        parameterNames: orderedStringArray(
          detail.parameterNames ?? record.parameterNames,
          `${prefix}.parameterNames`,
        ),
        signatures: stringArray(detail.signatures, `${label}.details[${id}].signatures`),
      }),
      documentationFingerprint: stableJson({
        description: detail.description ?? "",
        sections: detail.sections ?? [],
        summary: detail.summary ?? record.summary ?? "",
        unavailable: detail.unavailable ?? [],
      }),
    };
  });

  for (const id of details.keys()) {
    if (!ids.has(id)) fail(`${label} detail ${id} has no matching search record.`);
  }

  return {
    libraries,
    records: records.sort(compareViews),
  };
}

function qualifiedKey(record) {
  return `${record.library}\0${record.qualifiedName}`;
}

function aliasKey(record, name) {
  return `${record.library}\0${record.kind}\0${name}`;
}

function addToIndex(index, key, value) {
  const values = index.get(key);
  if (values) values.push(value);
  else index.set(key, [value]);
}

function matchCatalogs(previousRecords, currentRecords) {
  const previousMatched = new Set();
  const currentMatched = new Set();
  const matches = [];

  const currentById = new Map(currentRecords.map((record) => [record.id, record]));
  for (const previous of previousRecords) {
    const current = currentById.get(previous.id);
    if (!current) continue;
    previousMatched.add(previous.id);
    currentMatched.add(current.id);
    matches.push({ previous, current, matchedBy: "stable-id" });
  }

  const currentByQualifiedName = new Map();
  for (const current of currentRecords) {
    if (!currentMatched.has(current.id)) {
      currentByQualifiedName.set(qualifiedKey(current), current);
    }
  }
  for (const previous of previousRecords) {
    if (previousMatched.has(previous.id)) continue;
    const current = currentByQualifiedName.get(qualifiedKey(previous));
    if (!current || currentMatched.has(current.id)) continue;
    previousMatched.add(previous.id);
    currentMatched.add(current.id);
    matches.push({ previous, current, matchedBy: "qualified-name" });
  }

  const unmatchedCurrent = currentRecords.filter(
    (record) => !currentMatched.has(record.id),
  );
  const currentByAlias = new Map();
  const currentByCanonicalName = new Map();
  for (const current of unmatchedCurrent) {
    addToIndex(
      currentByCanonicalName,
      aliasKey(current, current.qualifiedName),
      current,
    );
    for (const alias of current.aliases) {
      addToIndex(currentByAlias, aliasKey(current, alias), current);
    }
  }

  const candidateSets = new Map();
  const reverseCandidateCounts = new Map();
  for (const previous of previousRecords) {
    if (previousMatched.has(previous.id)) continue;
    const candidates = new Map();
    for (const current of currentByAlias.get(aliasKey(previous, previous.qualifiedName)) ?? []) {
      candidates.set(current.id, current);
    }
    for (const alias of previous.aliases) {
      for (const current of currentByCanonicalName.get(aliasKey(previous, alias)) ?? []) {
        candidates.set(current.id, current);
      }
    }
    const values = [...candidates.values()].sort(compareViews);
    candidateSets.set(previous.id, values);
    for (const current of values) {
      reverseCandidateCounts.set(
        current.id,
        (reverseCandidateCounts.get(current.id) ?? 0) + 1,
      );
    }
  }

  for (const previous of previousRecords) {
    if (previousMatched.has(previous.id)) continue;
    const candidates = candidateSets.get(previous.id) ?? [];
    if (candidates.length !== 1) continue;
    const [current] = candidates;
    if (reverseCandidateCounts.get(current.id) !== 1 || currentMatched.has(current.id)) {
      continue;
    }
    previousMatched.add(previous.id);
    currentMatched.add(current.id);
    matches.push({ previous, current, matchedBy: "alias-crossing" });
  }

  return {
    matches: matches.sort((left, right) => compareViews(left.current, right.current)),
    added: currentRecords.filter((record) => !currentMatched.has(record.id)),
    removed: previousRecords.filter((record) => !previousMatched.has(record.id)),
  };
}

function objectReference(record) {
  return {
    id: record.id,
    library: record.library,
    qualifiedName: record.qualifiedName,
    kind: record.kind,
  };
}

function changeReference(match) {
  return {
    previousId: match.previous.id,
    currentId: match.current.id,
    library: match.current.library,
    qualifiedName: match.current.qualifiedName,
  };
}

function renameReference(match) {
  return {
    previousId: match.previous.id,
    currentId: match.current.id,
    previousLibrary: match.previous.library,
    currentLibrary: match.current.library,
    from: match.previous.qualifiedName,
    to: match.current.qualifiedName,
    matchedBy: match.matchedBy,
  };
}

export function diffCatalog(previousCatalog, currentCatalog, options) {
  const previousSnapshot = requireString(
    options?.previousSnapshot,
    "options.previousSnapshot",
  );
  const currentSnapshot = requireString(
    options?.currentSnapshot,
    "options.currentSnapshot",
  );
  const previous = validateCatalog(previousCatalog, "Previous catalog");
  const current = validateCatalog(currentCatalog, "Current catalog");
  const { matches, added, removed } = matchCatalogs(
    previous.records,
    current.records,
  );

  const objectChanges = {
    added: added.map(objectReference),
    removed: removed.map(objectReference),
    renamed: [],
    signatureChanged: [],
    documentationChanged: [],
    deprecated: [],
    undeprecated: [],
  };
  const changedObjects = new Set();

  for (const match of matches) {
    const changeKey = `${match.previous.id}\0${match.current.id}`;
    if (match.previous.qualifiedName !== match.current.qualifiedName) {
      objectChanges.renamed.push(renameReference(match));
      changedObjects.add(changeKey);
    }
    if (match.previous.signatureFingerprint !== match.current.signatureFingerprint) {
      objectChanges.signatureChanged.push(changeReference(match));
      changedObjects.add(changeKey);
    }
    if (
      match.previous.documentationFingerprint !==
      match.current.documentationFingerprint
    ) {
      objectChanges.documentationChanged.push(changeReference(match));
      changedObjects.add(changeKey);
    }
    if (!match.previous.deprecated && match.current.deprecated) {
      objectChanges.deprecated.push(changeReference(match));
      changedObjects.add(changeKey);
    }
    if (match.previous.deprecated && !match.current.deprecated) {
      objectChanges.undeprecated.push(changeReference(match));
      changedObjects.add(changeKey);
    }
  }

  const packageChanges = [];
  for (const [library, previousLibrary] of previous.libraries) {
    const currentLibrary = current.libraries.get(library);
    if (currentLibrary && previousLibrary.version !== currentLibrary.version) {
      packageChanges.push({
        library,
        from: previousLibrary.version,
        to: currentLibrary.version,
      });
    }
  }
  packageChanges.sort((left, right) => compareText(left.library, right.library));

  return {
    schemaVersion: 1,
    status: "compared",
    currentSnapshot,
    previousSnapshot,
    packageChanges,
    added: objectChanges.added.length,
    removed: objectChanges.removed.length,
    changed: changedObjects.size,
    objectChanges,
  };
}

function parseArguments(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${usage()}\n`);
    return null;
  }
  const positionals = [];
  const options = {
    outputPath: null,
    previousSnapshot: null,
    currentSnapshot: null,
  };
  const optionNames = new Map([
    ["--output", "outputPath"],
    ["--previous-snapshot", "previousSnapshot"],
    ["--current-snapshot", "currentSnapshot"],
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const optionName = optionNames.get(argument);
    if (optionName) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) fail(usage());
      options[optionName] = value;
      index += 1;
      continue;
    }
    if (argument.startsWith("--")) fail(usage());
    positionals.push(argument);
  }
  if (positionals.length !== 2 || !options.outputPath) fail(usage());
  return {
    previousPath: path.resolve(process.cwd(), positionals[0]),
    currentPath: path.resolve(process.cwd(), positionals[1]),
    outputPath: path.resolve(process.cwd(), options.outputPath),
    previousSnapshot: options.previousSnapshot,
    currentSnapshot: options.currentSnapshot,
  };
}

async function loadCatalog(pathname, label) {
  let source;
  try {
    source = await readFile(pathname, "utf8");
  } catch (error) {
    fail(`Could not read ${label} at ${pathname}: ${error.message}`);
  }
  try {
    return {
      catalog: JSON.parse(source),
      snapshot: createHash("sha256").update(source).digest("hex").slice(0, 12),
    };
  } catch (error) {
    fail(`${label} is not valid JSON: ${error.message}`);
  }
}

async function main() {
  const arguments_ = parseArguments(process.argv.slice(2));
  if (!arguments_) return;
  if (
    arguments_.outputPath === arguments_.previousPath ||
    arguments_.outputPath === arguments_.currentPath
  ) {
    fail("The changes output must not overwrite an input catalog.");
  }
  const [previous, current] = await Promise.all([
    loadCatalog(arguments_.previousPath, "previous catalog"),
    loadCatalog(arguments_.currentPath, "current catalog"),
  ]);
  const changes = diffCatalog(previous.catalog, current.catalog, {
    previousSnapshot: arguments_.previousSnapshot ?? previous.snapshot,
    currentSnapshot: arguments_.currentSnapshot ?? current.snapshot,
  });
  await mkdir(path.dirname(arguments_.outputPath), { recursive: true });
  await writeFile(arguments_.outputPath, `${JSON.stringify(changes)}\n`);
  process.stdout.write(
    `Compared ${changes.previousSnapshot} to ${changes.currentSnapshot}: ` +
      `${changes.added} added, ${changes.removed} removed, ${changes.changed} changed.\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
