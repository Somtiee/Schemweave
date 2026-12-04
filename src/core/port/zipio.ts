import { ARCHIVE_MAX_ENTRIES, ARCHIVE_MAX_ENTRY_RATIO, ARCHIVE_MAX_UNCOMPRESSED_BYTES } from "../fusion/limits";
import { scanZip } from "../fusion/zip";

/**
 * A small ZIP writer and a bounded ZIP reader for WeavePort bundles. Only what a bundle needs: stored or deflated
 * entries with UTF-8 names, no encryption, no ZIP64, no extra fields. Output is deterministic (fixed timestamps and
 * order), so exporting the same bundle twice gives the same bytes. The reader checks the central directory first, then
 * inflates each entry through a stream that stops at the declared size, so an archive that lies about its size cannot
 * expand past it.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(bytes: Uint8Array, transform: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array | null> {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let exceeded = false;
  const read = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      total += value.byteLength;
      if (total > limit) {
        exceeded = true;
        await reader.cancel();
        return;
      }
      chunks.push(value);
    }
  })();
  try {
    await writer.write(bytes as BufferSource);
    await writer.close();
  } catch {
    // The reader reports the failure (a corrupt stream) or the cancel above closed the writer.
  }
  try {
    await read;
  } catch {
    return null;
  }
  if (exceeded) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const deflate = (bytes: Uint8Array) => pipe(bytes, new CompressionStream("deflate-raw"), bytes.byteLength + 1024 + Math.ceil(bytes.byteLength / 100));
const inflate = (bytes: Uint8Array, limit: number) => pipe(bytes, new DecompressionStream("deflate-raw"), limit);

export interface ZipFile {
  name: string;
  bytes: Uint8Array;
}

const enc = new TextEncoder();

/** A ZIP archive of the files, in the order given. */
export async function createZip(files: readonly ZipFile[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const packed = f.bytes.byteLength > 0 ? await deflate(f.bytes) : null;
    const useDeflate = packed !== null && packed.byteLength < f.bytes.byteLength;
    const data = useDeflate ? (packed as Uint8Array) : f.bytes;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(f.bytes);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x0021, true); // 1980-01-01, so the archive does not depend on the clock
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.byteLength, true);
    lv.setUint32(22, f.bytes.byteLength, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    const head = new Uint8Array(46 + name.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.byteLength, true);
    cv.setUint32(24, f.bytes.byteLength, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    head.set(name, 46);
    parts.push(local, data);
    central.push(head);
    offset += local.byteLength + data.byteLength;
  }
  const dirSize = central.reduce((n, c) => n + c.byteLength, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, dirSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of all) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export type ReadZip =
  | { ok: true; files: Map<string, Uint8Array>; totalBytes: number }
  | { ok: false; code: "BUNDLE_MALFORMED" | "ARCHIVE_LIMIT_EXCEEDED" | "BUNDLE_UNSAFE_ENTRY"; message: string };

export interface ReadLimits {
  maxEntries: number;
  maxUncompressedBytes: number;
  /** Largest single entry once inflated. */
  maxEntryBytes: number;
}

export const DEFAULT_READ_LIMITS: ReadLimits = { maxEntries: Math.min(ARCHIVE_MAX_ENTRIES, 2000), maxUncompressedBytes: ARCHIVE_MAX_UNCOMPRESSED_BYTES, maxEntryBytes: 100 * 1024 * 1024 };

/** The ratio an entry may expand by, from the same approved archive limits the document importers use. */
export const MAX_RATIO = ARCHIVE_MAX_ENTRY_RATIO;

export async function readZip(bytes: Uint8Array, limits: ReadLimits = DEFAULT_READ_LIMITS): Promise<ReadZip> {
  const scan = scanZip(bytes);
  if (!scan.ok) return { ok: false, code: scan.code === "UNSAFE_ARCHIVE_ENTRY" ? "BUNDLE_UNSAFE_ENTRY" : scan.code === "ARCHIVE_LIMIT_EXCEEDED" ? "ARCHIVE_LIMIT_EXCEEDED" : "BUNDLE_MALFORMED", message: scan.message };
  if (scan.entries.length > limits.maxEntries) return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: `the archive has more than ${limits.maxEntries} entries` };
  if (scan.totalUncompressed > limits.maxUncompressedBytes) return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: "the uncompressed size is over the limit" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const e of scan.entries) {
    if (e.name.endsWith("/")) continue;
    if (files.has(e.name)) return { ok: false, code: "BUNDLE_MALFORMED", message: `the entry ${e.name.slice(0, 80)} appears twice` };
    if (e.uncompressedSize > limits.maxEntryBytes) return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: `the entry ${e.name.slice(0, 80)} is larger than the limit` };
    const o = e.localHeaderOffset;
    if (o + 30 > bytes.byteLength || view.getUint32(o, true) !== 0x04034b50) return { ok: false, code: "BUNDLE_MALFORMED", message: `the entry ${e.name.slice(0, 80)} has no local header` };
    const start = o + 30 + view.getUint16(o + 26, true) + view.getUint16(o + 28, true);
    if (start + e.compressedSize > bytes.byteLength) return { ok: false, code: "BUNDLE_MALFORMED", message: `the entry ${e.name.slice(0, 80)} runs past the end of the archive` };
    const raw = bytes.subarray(start, start + e.compressedSize);
    let data: Uint8Array | null;
    if (e.method === 0) data = raw.slice();
    else data = await inflate(raw, e.uncompressedSize);
    if (data === null || data.byteLength !== e.uncompressedSize) return { ok: false, code: "BUNDLE_MALFORMED", message: `the entry ${e.name.slice(0, 80)} does not inflate to its declared size` };
    if (crc32(data) !== e.crc32) return { ok: false, code: "BUNDLE_MALFORMED", message: `the entry ${e.name.slice(0, 80)} fails its CRC-32 check` };
    total += data.byteLength;
    if (total > limits.maxUncompressedBytes) return { ok: false, code: "ARCHIVE_LIMIT_EXCEEDED", message: "the uncompressed size is over the limit" };
    files.set(e.name, data);
  }
  return { ok: true, files, totalBytes: total };
}
