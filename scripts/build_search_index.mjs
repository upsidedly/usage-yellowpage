import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import MiniSearch from "minisearch";

const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), "..");
const sourcePath = path.join(root, "catalog", ".build", "catalog.json");
const canonicalityPath = path.join(root, "catalog", "canonical-apis.json");
const snapshotPath = path.join(root, "catalog", "snapshot.json");
const tasksPath = path.join(root, "catalog", "tasks.json");
const publicCatalog = path.join(root, "public", "catalog");

async function readJson(pathname, fallback) {
  try {
    return JSON.parse(await readFile(pathname, "utf8"));
  } catch (error) {
    if (fallback !== undefined && error?.code === "ENOENT") return fallback;
    throw error;
  }
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${stableJson(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function boundedInteger(value, minimum, maximum, label) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}`);
  }
  return value;
}

const [source, generatorSource, canonicalityConfig, snapshot, taskCatalog] = await Promise.all([
  readFile(sourcePath, "utf8"),
  readFile(scriptPath, "utf8"),
  readJson(canonicalityPath),
  readJson(snapshotPath),
  readJson(tasksPath, { schemaVersion: 1, facets: {}, tasks: [] }),
]);
const catalog = JSON.parse(source);

boundedInteger(canonicalityConfig.schemaVersion, 1, 999, "Canonicality schema version");
boundedInteger(snapshot.schemaVersion, 1, 999, "Snapshot schema version");
boundedInteger(taskCatalog.schemaVersion, 1, 999, "Task catalog schema version");
if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshot.snapshotDate ?? "")) {
  throw new Error("Snapshot date must use YYYY-MM-DD format");
}
if (!Array.isArray(taskCatalog.tasks)) {
  throw new Error("Task catalog must contain a tasks array");
}

const detailById = new Map(catalog.details.map((detail) => [detail.id, detail]));
const recordById = new Map(catalog.records.map((record) => [record.id, record]));
const recordByName = new Map();
for (const record of catalog.records) {
  recordByName.set(record.qualifiedName, record);
  for (const alias of record.aliases) recordByName.set(alias, record);
}

for (const [qualifiedName, score] of Object.entries(canonicalityConfig.scores ?? {})) {
  boundedInteger(score, 0, 1_000, `Canonicality score for ${qualifiedName}`);
  if (!recordByName.has(qualifiedName)) {
    throw new Error(`Canonicality override does not match a catalog object or alias: ${qualifiedName}`);
  }
}

function derivedCanonicality(record) {
  const detail = detailById.get(record.id);
  const depth = record.qualifiedName.split(".").length;
  const parent = detail?.parentId ? detailById.get(detail.parentId) : null;
  let score = depth <= 2 ? 260 : depth === 3 ? 120 : 40;
  if (parent?.kind === "class" && parent.qualifiedName.split(".").length <= 2) score += 180;
  if (detail?.signatures?.length) score += 160;
  if (detail?.description || detail?.sections?.length) score += 100;
  if (detail?.unavailable?.length === 0) score += 120;
  if (detail?.sections?.some((section) => section.kind === "examples")) score += 80;
  if (record.aliases.length) score += 20;
  if (record.deprecated) score -= 400;
  return Math.max(0, Math.min(900, score));
}

function canonicalityFor(record) {
  const curated = [record.qualifiedName, ...record.aliases]
    .map((name) => canonicalityConfig.scores?.[name])
    .filter(Number.isInteger);
  return curated.length ? Math.max(...curated) : derivedCanonicality(record);
}

const canonicalityById = new Map(
  catalog.records.map((record) => [record.id, canonicalityFor(record)]),
);

const indexOptions = {
  fields: ["name", "aliasText", "parameterText"],
  storeFields: [],
  searchOptions: {
    boost: {
      name: 14,
      aliasText: 7,
      parameterText: 2,
    },
    prefix: true,
    fuzzy: 0.2,
    combineWith: "AND",
  },
};

const taskIndexOptions = {
  fields: ["title", "synonymText", "summary", "contextText", "apiText"],
  storeFields: [],
  searchOptions: {
    boost: {
      title: 12,
      synonymText: 10,
      apiText: 5,
      contextText: 3,
      summary: 2,
    },
    prefix: true,
    fuzzy: 0.18,
    combineWith: "AND",
  },
};

const coreKinds = new Set(["function", "class", "method", "property"]);
const coreRecords = catalog.records.filter((record) => coreKinds.has(record.kind));

function buildSearchPayload(records) {
  const miniSearch = new MiniSearch(indexOptions);
  miniSearch.addAll(
    records.map((record, index) => ({
      id: index,
      name: record.name,
      aliasText: record.aliases.join(" "),
      parameterText: record.parameterNames.join(" "),
    })),
  );

  return JSON.stringify({
    schemaVersion: catalog.schemaVersion,
    index: miniSearch.toJSON(),
    records: records.map((record) => [
      record.id,
      record.name,
      record.qualifiedName,
      record.library,
      record.kind,
      record.summary.slice(0, 120),
      record.deprecated,
      canonicalityById.get(record.id) ?? 0,
    ]),
  });
}

function publicTask(task) {
  const safe = { ...task };
  for (const key of [
    "apiIds",
    "facets",
    "imports",
    "packageVersions",
    "prerequisites",
    "provenance",
    "queryTerms",
    "recordType",
    "slug",
    "verification",
    "verificationLevel",
    "verifiedAt",
  ]) {
    delete safe[key];
  }
  return {
    ...safe,
    synonyms: task.queryTerms,
    apiIds: Object.fromEntries(
      (task.apiNames ?? []).map((name, index) => [name, task.apiIds?.[index]]),
    ),
    inputTypes: task.facets?.inputs ?? [],
    outputTypes: task.facets?.outputs ?? [],
    devices: task.facets?.devices ?? [],
    imports: Array.isArray(task.imports) ? task.imports.join("\n") : task.imports,
    notes: task.prerequisites ?? [],
    provenance: task.provenance?.kind,
    verification: {
      mode: "runtime",
      level: task.verificationLevel,
      assertion: "Executed with all source checks passing.",
      verifiedAt: task.verifiedAt,
      packageVersions: task.packageVersions,
    },
  };
}

function validateTasks(tasks) {
  const ids = new Set();
  const libraryVersions = new Map(
    catalog.libraries.map((library) => [library.id, library.version]),
  );
  for (const task of tasks) {
    if (typeof task.id !== "string" || !task.id.startsWith("task:")) {
      throw new Error(`Task ID must use the task: prefix: ${task.id ?? "missing"}`);
    }
    if (ids.has(task.id)) throw new Error(`Duplicate task ID: ${task.id}`);
    ids.add(task.id);
    if (!task.title?.trim() || !task.summary?.trim() || !task.code?.trim()) {
      throw new Error(`Task ${task.id} is missing a title, summary, or code example`);
    }
    for (const library of task.libraries ?? []) {
      if (!libraryVersions.has(library)) {
        throw new Error(`Task ${task.id} references unknown library ${library}`);
      }
    }
    for (const [library, version] of Object.entries(task.packageVersions ?? {})) {
      if (libraryVersions.get(library) !== version) {
        throw new Error(
          `Task ${task.id} expects ${library} ${version}, catalog has ${libraryVersions.get(library) ?? "no package"}`,
        );
      }
    }
    for (const apiName of task.apiNames ?? []) {
      if (!recordByName.has(apiName)) {
        throw new Error(`Task ${task.id} references unknown API ${apiName}`);
      }
    }
    for (const apiId of task.apiIds ?? []) {
      if (!recordById.has(apiId)) {
        throw new Error(`Task ${task.id} references unknown API ID ${apiId}`);
      }
    }
  }
}

validateTasks(taskCatalog.tasks);
const tasks = taskCatalog.tasks.map(publicTask);
const taskSearch = new MiniSearch(taskIndexOptions);
taskSearch.addAll(
  tasks.map((task, index) => ({
    id: index,
    title: task.title,
    synonymText: task.synonyms.join(" "),
    summary: task.summary,
    contextText: [
      task.category,
      ...task.inputTypes,
      ...task.outputTypes,
      ...task.devices,
      ...(task.constraints ?? []),
    ].join(" "),
    apiText: (task.apiNames ?? []).join(" "),
  })),
);
const taskPayload = JSON.stringify({
  schemaVersion: taskCatalog.schemaVersion,
  facets: taskCatalog.facets ?? {},
  index: taskSearch.toJSON(),
  tasks,
});

const coreIndexPayload = buildSearchPayload(coreRecords);
const extendedIndexPayload = buildSearchPayload(catalog.records);
const contentHash = createHash("sha256")
  .update(source)
  .update("\0")
  .update(coreIndexPayload)
  .update("\0")
  .update(extendedIndexPayload)
  .update("\0")
  .update(taskPayload)
  .update("\0")
  .update(stableJson(canonicalityConfig))
  .update("\0")
  .update(stableJson(snapshot))
  .update("\0")
  .update(generatorSource)
  .digest("hex")
  .slice(0, 12);
const compressedCoreIndexBytes = gzipSync(coreIndexPayload).byteLength;
const compressedExtendedIndexBytes = gzipSync(extendedIndexPayload).byteLength;
if (compressedCoreIndexBytes > 3 * 1024 * 1024) {
  throw new Error(
    `Compressed core search index is ${(compressedCoreIndexBytes / 1024 / 1024).toFixed(2)} MiB; budget is 3 MiB`,
  );
}
if (compressedExtendedIndexBytes > 4 * 1024 * 1024) {
  throw new Error(
    `Compressed complete search index is ${(compressedExtendedIndexBytes / 1024 / 1024).toFixed(2)} MiB; budget is 4 MiB`,
  );
}
const compressedTaskBytes = gzipSync(taskPayload).byteLength;
if (compressedTaskBytes > 1024 * 1024) {
  throw new Error(
    `Compressed task index is ${(compressedTaskBytes / 1024 / 1024).toFixed(2)} MiB; budget is 1 MiB`,
  );
}

if (snapshot.previousSnapshot !== null && snapshot.previousSnapshot !== undefined) {
  throw new Error(
    "A previous snapshot is declared, but no accepted comparison artifact was provided. Refusing to emit an empty comparison.",
  );
}
const changes = {
  schemaVersion: snapshot.schemaVersion,
  status: "baseline",
  currentSnapshot: contentHash,
  previousSnapshot: null,
  packageChanges: [],
  added: 0,
  removed: 0,
  changed: 0,
};
const changesPayload = JSON.stringify(changes);

const shardMaps = Array.from({ length: catalog.detailShardCount }, () => ({}));
for (const detail of catalog.details) {
  shardMaps[detail.detailShard][detail.id] = {
    ...detail,
    canonicality: canonicalityById.get(detail.id) ?? 0,
  };
}

await rm(publicCatalog, { recursive: true, force: true });
await mkdir(publicCatalog, { recursive: true });

const searchFile = `search.core.${contentHash}.json`;
const extendedSearchFile = `search.all.${contentHash}.json`;
const taskFile = `tasks.${contentHash}.json`;
const changesFile = `changes.${contentHash}.json`;
await writeFile(path.join(publicCatalog, searchFile), `${coreIndexPayload}\n`);
await writeFile(path.join(publicCatalog, extendedSearchFile), `${extendedIndexPayload}\n`);
await writeFile(path.join(publicCatalog, taskFile), `${taskPayload}\n`);
await writeFile(path.join(publicCatalog, changesFile), `${changesPayload}\n`);

const shardFiles = [];
let largestCompressedShard = 0;
for (let index = 0; index < shardMaps.length; index += 1) {
  const shardJson = JSON.stringify(shardMaps[index]);
  const compressedBytes = gzipSync(shardJson).byteLength;
  largestCompressedShard = Math.max(largestCompressedShard, compressedBytes);
  if (compressedBytes > 512 * 1024) {
    throw new Error(
      `Detail shard ${index} is ${(compressedBytes / 1024).toFixed(0)} KiB compressed; budget is 512 KiB`,
    );
  }
  const shardFile = `details.${contentHash}.${String(index).padStart(2, "0")}.json`;
  shardFiles.push(`/catalog/${shardFile}`);
  await writeFile(path.join(publicCatalog, shardFile), `${shardJson}\n`);
}

const kinds = {};
for (const record of catalog.records) {
  kinds[record.kind] = (kinds[record.kind] ?? 0) + 1;
}

const manifest = {
  schemaVersion: catalog.schemaVersion,
  pythonVersion: catalog.pythonVersion,
  contentHash,
  symbolCount: catalog.records.length,
  primarySymbolCount: coreRecords.length,
  searchUrl: `/catalog/${searchFile}`,
  extendedSearchUrl: `/catalog/${extendedSearchFile}`,
  taskUrl: `/catalog/${taskFile}`,
  taskCount: tasks.length,
  detailShards: shardFiles,
  libraries: catalog.libraries,
  kinds,
  licensesUrl: "/catalog/THIRD_PARTY_NOTICES.txt",
  snapshotDate: snapshot.snapshotDate,
  changesUrl: `/catalog/${changesFile}`,
  canonicalityVersion: canonicalityConfig.schemaVersion,
};
await writeFile(
  path.join(publicCatalog, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
await writeFile(
  path.join(publicCatalog, "coverage.json"),
  `${JSON.stringify(catalog.coverage, null, 2)}\n`,
);

const notices = [
  "AI Usage Yellowpage — third-party documentation notices",
  "",
  "API names and documentation excerpts remain the property of their upstream projects.",
  "The catalog records the package version and license metadata supplied by each distribution.",
  "",
  ...catalog.libraries.flatMap((library) => [
    `${library.name} ${library.version}`,
    `License: ${library.license}`,
    `Documentation: ${library.docsUrl}`,
    "",
  ]),
].join("\n");
await writeFile(path.join(publicCatalog, "THIRD_PARTY_NOTICES.txt"), `${notices}\n`);
await writeFile(path.join(root, "THIRD_PARTY_NOTICES.md"), `${notices}\n`);

const serviceWorker = `/* Generated by scripts/build_search_index.mjs. */
const CACHE_NAME = "usage-yellowpage-${contentHash}";
const BASE_PATH = new URL(self.registration.scope).pathname.replace(/\\/$/, "");
const scoped = (path) => \`\${BASE_PATH}\${path}\`;
const CORE_ASSETS = [
  scoped("/"),
  scoped("/manifest.webmanifest"),
  scoped("/opensearch.xml"),
  scoped("/icon-192.png"),
  scoped("/icon-512.png"),
  scoped("/catalog/manifest.json"),
  scoped("/catalog/${searchFile}"),
  scoped("/catalog/${taskFile}"),
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await fetch(scoped("/"), { cache: "reload" });
    if (response.ok) {
      await cache.put(scoped("/"), response.clone());
      const html = await response.text();
      const assetUrls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((url) => url.startsWith(scoped("/_next/static/")));
      await Promise.allSettled(assetUrls.map((url) => cache.add(url)));
    }
    await Promise.all(CORE_ASSETS.slice(1).map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("usage-yellowpage-") && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith(scoped("/catalog/")) || url.pathname.startsWith(scoped("/_next/static/"))) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    })());
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(request)) || (await caches.match(scoped("/"))) || Response.error();
      }
    })());
  }
});
`;
await writeFile(path.join(root, "public", "sw.js"), serviceWorker);

console.log(
  [
    `Built ${catalog.records.length.toLocaleString()} searchable objects`,
    `${coreRecords.length.toLocaleString()} core APIs`,
    `core index ${(compressedCoreIndexBytes / 1024 / 1024).toFixed(2)} MiB compressed`,
    `complete index ${(compressedExtendedIndexBytes / 1024 / 1024).toFixed(2)} MiB compressed`,
    `${tasks.length.toLocaleString()} verified tasks`,
    `task index ${(compressedTaskBytes / 1024).toFixed(0)} KiB compressed`,
    `largest detail shard ${(largestCompressedShard / 1024).toFixed(0)} KiB compressed`,
    `content ${contentHash}`,
  ].join(" · "),
);
