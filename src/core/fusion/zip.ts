import {
  ARCHIVE_MAX_ENTRIES,
  ARCHIVE_MAX_ENTRY_RATIO,
  ARCHIVE_MAX_UNCOMPRESSED_BYTES,
} from "./limits";

/**
 * Reads the ZIP central directory without decompressing anything, so archive limits are enforced
 * before any parser inflates an entry (Requirement 7.8). Fails closed on anything it does not understand.
 */

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  encrypted: boolean;
  /** Offset of the entry's local header, and the CRC-32 the directory records. Used by the bundle reader. */
  localHeaderOffset: number;
  crc32: number;
}

export type ZipScan =
  | { ok: true; entries: ZipEntry[]; totalUncompressed: number }
  | { ok: false; code: "CORRUPTED_DOCUMENT" | "ARCHIVE_LIMIT_EXCEEDED" | "UNSAFE_ARCHIVE_ENTRY" | "FILE_ENCRYPTED"; message: string };

const EOCD = 0x06054b50;
const CDIR = 0x02014b50;
const ZIP64_MARK = 0xffffffff;

function isUnsafeName(name: string): boolean {
  if (name.startsWith("/") || name.startsWith("\\") || /^[a-zA-Z]:/.test(name)) return true;
  return name.split(/[\\/]/).some((part) => part === "..");
}

export function scanZip(bytes: Uint8Array): ZipScan {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const corrupt = (message: string): ZipScan => ({ ok: false, code: "CORRUPTED_DOCUMENT", message });

  if (bytes.byteLength < 22) return corrupt("the archive is too short to contain a directory");
  // The end-of-central-directory record sits in the last 64 KiB plus 22 bytes (comment length is 16 bits).
  let eocd = -1;
  const floor = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let i = bytes.byteLength - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return corrupt("the archive has no central directory (it may be truncated)");

  const count = view.getUint16(eocd + 10, true);
  const dirSize = view.getUint32(eocd + 12, true);
  const dirOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || dirSize === ZIP64_MARK || dirOffset === ZIP64_MARK) {
    return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: "ZIP64 archives are not accepted" };
  }
  if (count > ARCHIVE_MAX_ENTRIES) {
    return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: `the archive has more than ${ARCHIVE_MAX_ENTRIES} entries` };
  }
  if (dirOffset + dirSize > eocd) return corrupt("the central directory lies outside the archive");

  const entries: ZipEntry[] = [];
  let total = 0;
  let pos = dirOffset;
  const decoder = new TextDecoder("utf-8");
  for (let i = 0; i < count; i++) {
    if (pos + 46 > eocd || view.getUint32(pos, true) !== CDIR) return corrupt("a central directory entry is malformed");
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const compressed = view.getUint32(pos + 20, true);
    const uncompressed = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    if (compressed === ZIP64_MARK || uncompressed === ZIP64_MARK) {
      return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: "ZIP64 entries are not accepted" };
    }
    const nameStart = pos + 46;
    if (nameStart + nameLength > eocd) return corrupt("an entry name lies outside the archive");
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const encrypted = (flags & 1) === 1;
    if (encrypted) return { ok: false, code: "FILE_ENCRYPTED", message: "the archive contains encrypted entries" };
    if (isUnsafeName(name)) {
      return { ok: false, code: "UNSAFE_ARCHIVE_ENTRY", message: "an entry has an absolute or parent-relative path" };
    }
    if (method !== 0 && method !== 8) return corrupt("an entry uses a compression method that is not supported");

    total += uncompressed;
    if (total > ARCHIVE_MAX_UNCOMPRESSED_BYTES) {
      return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: "the uncompressed size exceeds 200 MB" };
    }
    // Ratio check: a zero-size compressed entry with content is an infinite ratio.
    if (uncompressed > 0 && (compressed === 0 || uncompressed / compressed > ARCHIVE_MAX_ENTRY_RATIO)) {
      return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: `an entry expands more than ${ARCHIVE_MAX_ENTRY_RATIO} times` };
    }
    entries.push({ name, method, compressedSize: compressed, uncompressedSize: uncompressed, encrypted, localHeaderOffset: localOffset, crc32: crc });
    pos = nameStart + nameLength + extraLength + commentLength;
  }
  return { ok: true, entries, totalUncompressed: total };
}

export function hasEntry(entries: ZipEntry[], name: string): boolean {
  return entries.some((e) => e.name === name);
}
