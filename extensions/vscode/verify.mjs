import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const icon = readFileSync(new URL("./icon.png", import.meta.url));
const { createSearchUrl, normalizeBaseUrl } = require("./url.js");

assert.equal(manifest.main, "./extension.js");
assert.equal(manifest.icon, "icon.png");
assert.equal(icon.subarray(1, 4).toString("ascii"), "PNG");
assert.equal(icon.readUInt32BE(16), 128);
assert.equal(icon.readUInt32BE(20), 128);
assert.deepEqual(
  manifest.contributes.commands.map(({ command }) => command),
  ["usageYellowpage.search", "usageYellowpage.searchSelection"],
);
assert.equal(
  createSearchUrl("https://example.com/usage-yellowpage", "DataFrame.head"),
  "https://example.com/usage-yellowpage/?q=DataFrame.head",
);
assert.equal(
  createSearchUrl("http://localhost:3000/?old=query#result", "load audio"),
  "http://localhost:3000/?q=load+audio",
);
assert.throws(() => normalizeBaseUrl("file:///tmp/index.html"), /http or https/);
assert.throws(() => createSearchUrl("https://example.com", "  "), /API name or task/);

execFileSync("node", ["--check", new URL("./extension.js", import.meta.url).pathname], {
  stdio: "inherit",
});
