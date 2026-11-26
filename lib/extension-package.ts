import { Inflate } from "fflate";

export const MAX_ARCHIVE = 16 * 1024 * 1024;
const MAX_EXPANDED = 64 * 1024 * 1024;
const MAX_FILES = 2_000;
const MAX_MANIFEST = 128 * 1024;

type ZipEntry = { path: string; method: number; crc: number; compressedSize: number; uncompressedSize: number; localOffset: number; dataOffset: number };

function safePath(value: string) {
  if (value.includes(":") || value.includes("\\")) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 31 || code === 127) return false;
  }
  return value.replace(/\/$/, "").split("/").every((part) => part && part !== "." && part !== "..");
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function findDirectory(view: DataView) {
  for (let offset = view.byteLength - 22; offset >= Math.max(0, view.byteLength - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50 &&
        offset + 22 + view.getUint16(offset + 20, true) === view.byteLength) return offset;
  }
  throw new Error("This is not a supported ZIP archive.");
}

function extractManifest(compressed: Uint8Array, entry: ZipEntry) {
  if (entry.method === 0) return compressed;
  const output = new Uint8Array(entry.uncompressedSize);
  let written = 0;
  const inflater = new Inflate((chunk) => {
    if (written + chunk.length > output.length) throw new Error("ZIP manifest expands beyond its declared size.");
    output.set(chunk, written);
    written += chunk.length;
  });
  // Bound each inflation step before publishing any oversized output.
  for (let offset = 0; offset < compressed.length; offset += 1024) {
    const end = Math.min(compressed.length, offset + 1024);
    inflater.push(compressed.subarray(offset, end), end === compressed.length);
  }
  return output.subarray(0, written);
}

export async function inspectExtensionPackage(file: File) {
  if (!file.name.toLowerCase().endsWith(".zip")) throw new Error("Choose a ZIP package.");
  if (file.size <= 0 || file.size > MAX_ARCHIVE) throw new Error("Theme and plugin ZIPs must be 16 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const eocd = findDirectory(view);
  const fileCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (!fileCount || fileCount > MAX_FILES || view.getUint32(eocd + 4, true) !== 0 ||
      view.getUint16(eocd + 8, true) !== fileCount || centralOffset + centralSize !== eocd) {
    throw new Error("The ZIP directory is invalid or exceeds 2,000 files.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const entries: ZipEntry[] = [];
  const paths = new Set<string>();
  let expanded = 0;
  let cursor = centralOffset;
  for (let index = 0; index < fileCount; index += 1) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("The ZIP directory is malformed.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const creator = view.getUint8(cursor + 5);
    const fileType = creator === 3 ? view.getUint32(cursor + 38, true) >>> 28 : 0;
    const localOffset = view.getUint32(cursor + 42, true);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if ((flags & 1) !== 0) throw new Error("Encrypted ZIP packages are not supported.");
    if (end > eocd || view.getUint16(cursor + 34, true) !== 0 ||
        (flags & ~0x080e) !== 0 || ![0, 8].includes(method) || ![0, 4, 8].includes(fileType)) {
      throw new Error("The ZIP contains an unsupported entry.");
    }
    const path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const canonicalPath = path.replace(/\/$/, "");
    if (!safePath(path) || paths.has(canonicalPath) || (fileType === 4 && !path.endsWith("/"))) {
      throw new Error("The ZIP contains duplicate or unsafe paths.");
    }
    paths.add(canonicalPath);
    expanded += uncompressedSize;
    if (expanded > MAX_EXPANDED) throw new Error("The ZIP expands beyond the 64 MB safety limit.");
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50 ||
        view.getUint16(localOffset + 6, true) !== flags || view.getUint16(localOffset + 8, true) !== method) {
      throw new Error("A ZIP local header is malformed.");
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const dataOffset = localOffset + 30 + localNameLength + view.getUint16(localOffset + 28, true);
    if (dataOffset + compressedSize > centralOffset ||
        decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength)) !== path ||
        (method === 0 && compressedSize !== uncompressedSize) ||
        ((flags & 8) === 0 && (view.getUint32(localOffset + 14, true) !== crc ||
          view.getUint32(localOffset + 18, true) !== compressedSize || view.getUint32(localOffset + 22, true) !== uncompressedSize))) {
      throw new Error("A ZIP local entry does not match its directory.");
    }
    entries.push({ path, method, crc, compressedSize, uncompressedSize, localOffset, dataOffset });
    cursor = end;
  }
  if (cursor !== eocd) throw new Error("The ZIP file count does not match its directory.");
  let priorEnd = 0;
  for (const entry of entries.toSorted((left, right) => left.localOffset - right.localOffset)) {
    if (entry.localOffset < priorEnd) throw new Error("ZIP entries overlap.");
    priorEnd = entry.dataOffset + entry.compressedSize;
  }
  const manifests = entries.filter((entry) => /(^|\/)kujo-(theme|plugin)\.json$/.test(entry.path));
  if (manifests.length !== 1) throw new Error("The ZIP must contain exactly one kujo-theme.json or kujo-plugin.json manifest.");
  const entry = manifests[0];
  if (entry.uncompressedSize < 1 || entry.uncompressedSize > MAX_MANIFEST) throw new Error("The extension manifest has an invalid size.");
  const compressed = bytes.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  const manifestBytes = extractManifest(compressed, entry);
  if (manifestBytes.length !== entry.uncompressedSize || crc32(manifestBytes) !== entry.crc) {
    throw new Error("The ZIP manifest failed its integrity check.");
  }
  let manifest: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(decoder.decode(manifestBytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    manifest = value as Record<string, unknown>;
  } catch { throw new Error("The extension manifest must be a valid JSON object."); }
  const kind = manifest.schema === "kujo.theme/v1" ? "theme" : manifest.schema === "kujo.plugin/v1" ? "plugin" : "";
  if (!kind) throw new Error("The manifest schema must be kujo.theme/v1 or kujo.plugin/v1.");
  return {
    kind, manifest, bytes,
    package: {
      format: "zip",
      filename: file.name.replace(/[\\/]/g, "-").slice(0, 240),
      size_bytes: file.size,
      uncompressed_bytes: expanded,
      file_count: entries.length,
      manifest_path: entry.path,
      sha256: hex(await crypto.subtle.digest("SHA-256", bytes)),
    },
  };
}
