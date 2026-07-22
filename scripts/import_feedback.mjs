import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const protectedOutputs = new Set([
  path.join(root, "catalog", "search-benchmark.json"),
  path.join(root, "catalog", "tasks.json"),
  path.join(root, "catalog", "user-evaluation.json"),
]);
const allowedRecordKeys = new Set([
  "query",
  "intent",
  "expectedRecords",
  "submittedAt",
  "sourceUrl",
  "context",
]);

function usage() {
  return [
    "Usage: bun scripts/import_feedback.mjs <input.json> --output <candidates.json>",
    "       bun scripts/import_feedback.mjs <input.json> --check",
    "",
    "The input must contain { schemaVersion: 1, records: [...] }.",
    "Expected records use canonical API qualified names or stable task IDs.",
  ].join("\n");
}

function fail(message) {
  throw new Error(message);
}

function parseArguments(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage());
    process.exit(0);
  }
  let input = null;
  let output = null;
  let checkOnly = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--check") {
      checkOnly = true;
      continue;
    }
    if (argument === "--output") {
      output = argv[index + 1] ?? null;
      index += 1;
      continue;
    }
    if (argument.startsWith("--") || input !== null) fail(usage());
    input = argument;
  }
  if (!input || (!output && !checkOnly) || (output && checkOnly)) fail(usage());
  if (output && output.startsWith("--")) fail(usage());
  return {
    inputPath: path.resolve(process.cwd(), input),
    outputPath: output ? path.resolve(process.cwd(), output) : null,
    checkOnly,
  };
}

async function readJson(pathname, label) {
  let source;
  try {
    source = await readFile(pathname, "utf8");
  } catch (error) {
    fail(`Could not read ${label} at ${pathname}: ${error.message}`);
  }
  try {
    return JSON.parse(source);
  } catch (error) {
    fail(`${label} is not valid JSON: ${error.message}`);
  }
}

function requireString(value, label, maximumLength) {
  if (typeof value !== "string" || !value.trim()) {
    fail(`${label} must be a non-empty string.`);
  }
  const normalized = value.trim();
  if (normalized.length > maximumLength) {
    fail(`${label} must be at most ${maximumLength} characters.`);
  }
  return normalized;
}

function optionalString(value, label, maximumLength) {
  if (value === undefined) return null;
  return requireString(value, label, maximumLength);
}

function validateTimestamp(value, label) {
  const timestamp = requireString(value, label, 64);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(timestamp) || Number.isNaN(Date.parse(timestamp))) {
    fail(`${label} must be an ISO 8601 timestamp.`);
  }
  return new Date(timestamp).toISOString();
}

function validateUrl(value, label) {
  if (value === undefined) return null;
  const input = requireString(value, label, 2_048);
  let url;
  try {
    url = new URL(input);
  } catch {
    fail(`${label} must be an absolute HTTP or HTTPS URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail(`${label} must use HTTP or HTTPS.`);
  }
  return url.toString();
}

async function loadKnownRecords() {
  const publicDirectory = path.join(root, "public");
  const manifest = await readJson(
    path.join(publicDirectory, "catalog", "manifest.json"),
    "catalog manifest",
  );
  const apiAsset = await readJson(
    path.join(publicDirectory, manifest.extendedSearchUrl),
    "complete API search asset",
  );
  const taskAsset = await readJson(
    path.join(publicDirectory, manifest.taskUrl),
    "task search asset",
  );
  if (!Array.isArray(apiAsset.records) || !Array.isArray(taskAsset.tasks)) {
    fail("Generated search assets are malformed.");
  }

  const known = new Map();
  for (const record of apiAsset.records) {
    if (!Array.isArray(record) || typeof record[0] !== "string" || typeof record[2] !== "string") {
      fail("The complete API search asset contains a malformed record.");
    }
    const value = { recordType: "api", id: record[0], label: record[2] };
    known.set(record[0], value);
    known.set(record[2], value);
  }
  for (const task of taskAsset.tasks) {
    if (typeof task.id !== "string" || typeof task.title !== "string") {
      fail("The task search asset contains a malformed record.");
    }
    const value = { recordType: "task", id: task.id, label: task.title };
    known.set(task.id, value);
  }
  return { known, manifest };
}

function stableCandidateId(query, expected) {
  return createHash("sha256")
    .update(query.toLocaleLowerCase("en-US"))
    .update("\0")
    .update(expected.map((record) => `${record.recordType}:${record.id}`).sort().join("\0"))
    .digest("hex")
    .slice(0, 16);
}

const { inputPath, outputPath, checkOnly } = parseArguments(process.argv.slice(2));
if (outputPath === inputPath) {
  fail("The candidate output must not overwrite the feedback input.");
}
if (outputPath && protectedOutputs.has(outputPath)) {
  fail("Feedback imports may only create candidate files; direct benchmark, task, and evidence-store outputs are protected.");
}

const [input, { known, manifest }] = await Promise.all([
  readJson(inputPath, "feedback input"),
  loadKnownRecords(),
]);
if (!input || typeof input !== "object" || Array.isArray(input)) {
  fail("Feedback input must be a JSON object.");
}
if (input.schemaVersion !== 1) fail("Feedback input schemaVersion must be 1.");
if (!Array.isArray(input.records) || input.records.length === 0) {
  fail("Feedback input records must be a non-empty array.");
}

const seen = new Set();
const candidates = input.records.map((record, index) => {
  const label = `records[${index}]`;
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    fail(`${label} must be an object.`);
  }
  const unknownKeys = Object.keys(record).filter((key) => !allowedRecordKeys.has(key));
  if (unknownKeys.length > 0) {
    fail(`${label} contains unsupported fields: ${unknownKeys.join(", ")}.`);
  }
  const query = requireString(record.query, `${label}.query`, 200);
  const intent = optionalString(record.intent, `${label}.intent`, 500);
  const context = optionalString(record.context, `${label}.context`, 1_000);
  const submittedAt = validateTimestamp(record.submittedAt, `${label}.submittedAt`);
  const sourceUrl = validateUrl(record.sourceUrl, `${label}.sourceUrl`);
  if (!Array.isArray(record.expectedRecords) || record.expectedRecords.length === 0) {
    fail(`${label}.expectedRecords must be a non-empty array.`);
  }
  if (record.expectedRecords.length > 10) {
    fail(`${label}.expectedRecords must contain at most 10 values.`);
  }
  const requested = record.expectedRecords.map((value, expectedIndex) =>
    requireString(value, `${label}.expectedRecords[${expectedIndex}]`, 500),
  );
  if (new Set(requested).size !== requested.length) {
    fail(`${label}.expectedRecords contains duplicates.`);
  }
  const expected = requested.map((value) => {
    const resolved = known.get(value);
    if (!resolved) {
      fail(
        `${label}.expectedRecords contains an unknown record: ${value}. ` +
          "Use a canonical API qualified name or stable task ID from the generated catalog.",
      );
    }
    return resolved;
  });
  if (new Set(expected.map((item) => `${item.recordType}:${item.id}`)).size !== expected.length) {
    fail(`${label}.expectedRecords resolves to duplicate catalog records.`);
  }
  const id = stableCandidateId(query, expected);
  if (seen.has(id)) fail(`${label} duplicates another query/expected-record candidate.`);
  seen.add(id);
  return {
    id,
    query,
    intent,
    targets: expected.map((item) => item.recordType === "api" ? item.label : item.id),
    expectedRecords: expected,
    proposedMaxRank: 3,
    submittedAt,
    sourceUrl,
    context,
  };
});

const output = {
  schemaVersion: 1,
  status: "review-required",
  description:
    "Validated search-feedback candidates. These records are not benchmark fixtures or user-study results until a maintainer reproduces and accepts them.",
  generatedAt: new Date().toISOString(),
  catalogHash: manifest.contentHash,
  sourceFile: path.basename(inputPath),
  candidates,
};

if (checkOnly) {
  console.log(`Validated ${candidates.length} feedback candidate${candidates.length === 1 ? "" : "s"}; no file written.`);
} else {
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, { flag: "w" });
  console.log(`Wrote ${candidates.length} review-required candidate${candidates.length === 1 ? "" : "s"} to ${outputPath}.`);
}
