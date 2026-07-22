import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDirectory = path.join(root, "release");
const manifest = JSON.parse(
  await readFile(path.join(root, "public", "catalog", "manifest.json"), "utf8"),
);

function writeString(buffer, offset, length, value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > length) throw new Error(`Tar field is too long: ${value}`);
  bytes.copy(buffer, offset, 0, bytes.length);
}

function writeOctal(buffer, offset, length, value) {
  const encoded = Math.trunc(value).toString(8).padStart(length - 1, "0");
  if (encoded.length > length - 1) throw new Error(`Tar numeric field is too large: ${value}`);
  writeString(buffer, offset, length, `${encoded}\0`);
}

function tarHeader(name, size) {
  const header = Buffer.alloc(512);
  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = "0".charCodeAt(0);
  writeString(header, 257, 6, "ustar\0");
  writeString(header, 263, 2, "00");
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  const encodedChecksum = checksum.toString(8).padStart(6, "0");
  writeString(header, 148, 8, `${encodedChecksum}\0 `);
  return header;
}

async function listFiles(relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const relative = path.posix.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(relative));
    else if (entry.isFile()) files.push(relative);
    else throw new Error(`Unsupported release entry: ${relative}`);
  }
  return files;
}

async function deterministicArchive(paths) {
  const chunks = [];
  for (const relative of [...paths].sort()) {
    const absolute = path.join(root, relative);
    const metadata = await stat(absolute);
    if (!metadata.isFile()) throw new Error(`Release path is not a file: ${relative}`);
    const data = await readFile(absolute);
    chunks.push(tarHeader(relative, data.byteLength), data);
    const remainder = data.byteLength % 512;
    if (remainder) chunks.push(Buffer.alloc(512 - remainder));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks), { level: 9, mtime: 0 });
}

await mkdir(releaseDirectory, { recursive: true });
const releaseFiles = [
  ...await listFiles("public/catalog"),
  "public/sw.js",
];
const archive = await deterministicArchive(releaseFiles);
const sha256 = createHash("sha256").update(archive).digest("hex");
const tag = `catalog-${manifest.contentHash}-${sha256.slice(0, 12)}`;
const asset = `usage-yellowpage-${tag}.tar.gz`;
await writeFile(path.join(releaseDirectory, asset), archive);

const pointer = {
  schemaVersion: 1,
  contentHash: manifest.contentHash,
  tag,
  asset,
  sha256,
  compressedBytes: archive.byteLength,
};
await writeFile(
  path.join(root, "catalog", "release.json"),
  `${JSON.stringify(pointer, null, 2)}\n`,
);
await writeFile(
  path.join(releaseDirectory, `${asset}.sha256`),
  `${sha256}  ${asset}\n`,
);

console.log(
  `Packaged ${asset} · ${(archive.byteLength / 1024 / 1024).toFixed(2)} MiB · ${sha256.slice(0, 12)}`,
);
