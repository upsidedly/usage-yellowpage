import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { diffCatalog } from "./diff_catalog.mjs";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(root, "scripts", "fixtures", "catalog-diff");
const script = path.join(root, "scripts", "diff_catalog.mjs");

async function readJson(pathname) {
  return JSON.parse(await readFile(pathname, "utf8"));
}

const [previous, current, expected] = await Promise.all([
  readJson(path.join(fixtures, "previous.json")),
  readJson(path.join(fixtures, "current.json")),
  readJson(path.join(fixtures, "expected.json")),
]);
const options = {
  previousSnapshot: "old-fixture",
  currentSnapshot: "new-fixture",
};

const actual = diffCatalog(previous, current, options);
assert.deepEqual(actual, expected);
assert.equal(
  JSON.stringify(diffCatalog(structuredClone(previous), structuredClone(current), options)),
  JSON.stringify(actual),
  "The same semantic inputs must produce byte-identical JSON.",
);
const reorderedPrevious = structuredClone(previous);
reorderedPrevious.libraries.reverse();
reorderedPrevious.records.reverse();
reorderedPrevious.details.reverse();
const reorderedCurrent = structuredClone(current);
reorderedCurrent.libraries.reverse();
reorderedCurrent.records.reverse();
reorderedCurrent.details.reverse();
assert.deepEqual(
  diffCatalog(reorderedPrevious, reorderedCurrent, options),
  actual,
  "Catalog array order must not change the comparison artifact.",
);
assert.deepEqual(
  actual.objectChanges.added.map((record) => record.id),
  ["added", "ambiguous-a", "ambiguous-b"],
  "Ambiguous alias candidates must remain additions instead of guessed renames.",
);
assert.deepEqual(
  actual.objectChanges.removed.map((record) => record.id),
  ["ambiguous-old", "removed"],
  "Ambiguous alias candidates must remain removals instead of guessed renames.",
);

const duplicate = structuredClone(previous);
duplicate.records.push(structuredClone(duplicate.records[0]));
assert.throws(
  () => diffCatalog(duplicate, current, options),
  /duplicate record ID stable-rename/,
);

const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "yellowpage-diff-"));
try {
  const output = path.join(temporaryDirectory, "changes.json");
  await run(process.execPath, [
    script,
    path.join(fixtures, "previous.json"),
    path.join(fixtures, "current.json"),
    "--output",
    output,
    "--previous-snapshot",
    options.previousSnapshot,
    "--current-snapshot",
    options.currentSnapshot,
  ]);
  assert.deepEqual(await readJson(output), expected, "The CLI must emit the verified artifact.");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

process.stdout.write("Catalog diff self-check passed.\n");
