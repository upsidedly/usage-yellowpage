import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pointer = JSON.parse(
  await readFile(path.join(root, "catalog", "release.json"), "utf8"),
);

function repositoryFromRemote(remote) {
  const match = remote.trim().match(/github\.com(?::|\/)([^/]+\/[^/]+?)(?:\.git)?$/);
  return match?.[1] ?? null;
}

async function resolveRepository() {
  const repoArgumentIndex = process.argv.indexOf("--repo");
  if (repoArgumentIndex >= 0 && process.argv[repoArgumentIndex + 1]) {
    return process.argv[repoArgumentIndex + 1];
  }
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const { stdout } = await run("git", ["remote", "get-url", "origin"], { cwd: root });
    return repositoryFromRemote(stdout);
  } catch {
    return null;
  }
}

const repository = await resolveRepository();
if (!repository) {
  throw new Error(
    "Could not determine the GitHub repository. Pass --repo owner/repository or run inside a clone with an origin remote.",
  );
}

const releaseDirectory = path.join(root, "release");
const archivePath = path.join(releaseDirectory, pointer.asset);
const url = `https://github.com/${repository}/releases/download/${pointer.tag}/${pointer.asset}`;
await mkdir(releaseDirectory, { recursive: true });

const response = await fetch(url, { redirect: "follow" });
if (!response.ok) {
  throw new Error(`Catalog download failed with ${response.status}: ${url}`);
}
const archive = Buffer.from(await response.arrayBuffer());
const sha256 = createHash("sha256").update(archive).digest("hex");
if (sha256 !== pointer.sha256) {
  throw new Error(`Catalog checksum mismatch: expected ${pointer.sha256}, received ${sha256}`);
}

await writeFile(archivePath, archive);
await run("tar", ["-xzf", archivePath, "-C", root]);
console.log(`Installed catalog ${pointer.contentHash} from ${repository}`);
