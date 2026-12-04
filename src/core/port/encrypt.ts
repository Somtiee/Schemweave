import { CODES } from "../registry/codes";
import type { ValidationIssue } from "../weavespec/validate";

/**
 * Password-protected bundles. Only the standard Web Crypto API is used, with established primitives:
 * PBKDF2-HMAC-SHA-256 derives a 256-bit key from the password and a random 16-byte salt, and AES-256-GCM encrypts the
 * whole bundle with a random 12-byte nonce. No cryptography is written here; this file only lays out the envelope.
 *
 * Envelope (binary, version 1):
 *   bytes 0-7   magic "SWENC\x00\x01\x0a"
 *   bytes 8-11  header length, unsigned 32-bit big-endian
 *   header      UTF-8 JSON: format, version, kdf {name, hash, iterations, salt}, cipher {name, iv, tagLength}
 *   rest        AES-GCM ciphertext with its 128-bit tag
 *
 * The magic, the length and the header are the additional authenticated data, so a changed iteration count, salt, nonce
 * or version fails decryption exactly like changed ciphertext does. The header holds no project data. The password is
 * never stored, returned or logged.
 */

export const MAGIC = new Uint8Array([0x53, 0x57, 0x45, 0x4e, 0x43, 0x00, 0x01, 0x0a]);
export const ENVELOPE_FORMAT = "schemweave.encrypted-bundle";
export const ENVELOPE_VERSION = 1;
/** OWASP's 2023 figure for PBKDF2-HMAC-SHA-256. */
export const PBKDF2_ITERATIONS = 600_000;
/** Decryption refuses counts outside this range, so a crafted file cannot make the browser hash for hours. */
export const MIN_ITERATIONS = 100_000;
export const MAX_ITERATIONS = 5_000_000;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;
export const MAX_HEADER_BYTES = 4096;
/** A bundle may be 50 MB; the envelope adds the header and the tag. */
export const MAX_ENVELOPE_BYTES = 50 * 1024 * 1024 + MAX_HEADER_BYTES + 64;

interface Header {
  format: string;
  version: number;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  cipher: { name: "AES-GCM"; iv: string; tagLength: 128 };
}

const b64 = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (text: string): Uint8Array | null => {
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
};

const subtle = (): SubtleCrypto => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("Web Crypto is not available");
  return s;
};

async function deriveKey(password: string, salt: Uint8Array, iterations: number, usage: KeyUsage): Promise<CryptoKey> {
  const material = await subtle().importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, material, { name: "AES-GCM", length: 256 }, false, [usage]);
}

export function isEncryptedBundle(bytes: Uint8Array): boolean {
  return bytes.byteLength > MAGIC.length + 4 && MAGIC.every((b, i) => bytes[i] === b);
}

export interface PasswordCheck {
  ok: boolean;
  /** Plain guidance. It is advice about length and variety, not a guarantee. */
  advice: string[];
  /** Rough size of the guess space in bits, from length and character classes. A hint only. */
  estimateBits: number;
}

/** Guidance for a password. Twelve characters are required; longer passphrases are better than complex short ones. */
export function checkPassword(password: string, confirm?: string): PasswordCheck {
  const advice: string[] = [];
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const pool = [/[a-z]/.test(password) ? 26 : 0, /[A-Z]/.test(password) ? 26 : 0, /[0-9]/.test(password) ? 10 : 0, /[^A-Za-z0-9]/.test(password) ? 33 : 0].reduce((a, b) => a + b, 0);
  const estimateBits = password.length === 0 ? 0 : Math.round(password.length * Math.log2(Math.max(pool, 2)));
  if (password.length < MIN_PASSWORD_LENGTH) advice.push(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (password.length > MAX_PASSWORD_LENGTH) advice.push(`Use at most ${MAX_PASSWORD_LENGTH} characters.`);
  if (password.length >= MIN_PASSWORD_LENGTH && password.length < 16 && classes < 3) advice.push("Make it longer, or mix lower and upper case, digits and symbols. Four or more unrelated words work well.");
  if (/^(.)\1+$/.test(password)) advice.push("A single repeated character is easy to guess.");
  if (confirm !== undefined && confirm !== password) advice.push("The two passwords are not the same.");
  const ok = password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH && !/^(.)\1+$/.test(password) && (confirm === undefined || confirm === password);
  return { ok, advice, estimateBits };
}

/** Encrypts a bundle. A fresh salt and nonce are drawn every time, so the same bundle and password never give the same bytes. */
export async function encryptBundle(plain: Uint8Array, password: string, options: { iterations?: number } = {}): Promise<Uint8Array> {
  const check = checkPassword(password);
  if (!check.ok) throw new Error(check.advice[0] ?? "the password is not acceptable");
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new Error("iteration count out of range");
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const header: Header = { format: ENVELOPE_FORMAT, version: ENVELOPE_VERSION, kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: b64(salt) }, cipher: { name: "AES-GCM", iv: b64(iv), tagLength: 128 } };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const prefix = new Uint8Array(MAGIC.length + 4 + headerBytes.byteLength);
  prefix.set(MAGIC, 0);
  new DataView(prefix.buffer).setUint32(MAGIC.length, headerBytes.byteLength, false);
  prefix.set(headerBytes, MAGIC.length + 4);
  const key = await deriveKey(password, salt, iterations, "encrypt");
  const cipher = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: prefix as BufferSource, tagLength: 128 }, key, plain as BufferSource));
  const out = new Uint8Array(prefix.byteLength + cipher.byteLength);
  out.set(prefix, 0);
  out.set(cipher, prefix.byteLength);
  return out;
}

export type DecryptOutcome = { ok: true; bytes: Uint8Array } | { ok: false; issues: ValidationIssue[] };

const refuse = (code: string, message: string): DecryptOutcome => ({ ok: false, issues: [{ code, severity: "error", path: "$", message }] });

function readHeader(bytes: Uint8Array): { header: Header; prefixLength: number } | { error: string } {
  if (!isEncryptedBundle(bytes)) return { error: "the file is not a password-protected SCHEMWEAVE bundle" };
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(MAGIC.length, false);
  if (length === 0 || length > MAX_HEADER_BYTES || MAGIC.length + 4 + length >= bytes.byteLength) return { error: "the envelope header has an impossible length" };
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(MAGIC.length + 4, MAGIC.length + 4 + length)));
  } catch {
    return { error: "the envelope header is not readable" };
  }
  const h = raw as Partial<Header> | null;
  if (!h || h.format !== ENVELOPE_FORMAT) return { error: "the envelope header names another format" };
  if (h.version !== ENVELOPE_VERSION) return { error: `envelope version ${String(h.version)} is not supported; this version reads version ${ENVELOPE_VERSION}` };
  const k = h.kdf;
  const c = h.cipher;
  if (!k || k.name !== "PBKDF2" || k.hash !== "SHA-256" || typeof k.iterations !== "number" || !Number.isInteger(k.iterations) || k.iterations < MIN_ITERATIONS || k.iterations > MAX_ITERATIONS || typeof k.salt !== "string") return { error: "the key-derivation settings are missing or outside the accepted range" };
  if (!c || c.name !== "AES-GCM" || c.tagLength !== 128 || typeof c.iv !== "string") return { error: "the cipher settings are missing or not supported" };
  const salt = unb64(k.salt);
  const iv = unb64(c.iv);
  if (!salt || salt.byteLength !== 16 || !iv || iv.byteLength !== 12) return { error: "the salt or the nonce has the wrong length" };
  return { header: h as Header, prefixLength: MAGIC.length + 4 + length };
}

/** Decrypts an envelope. A wrong password and changed bytes give the same answer: GCM cannot tell them apart, and neither can anyone else. */
export async function decryptBundle(bytes: Uint8Array, password: string): Promise<DecryptOutcome> {
  if (bytes.byteLength > MAX_ENVELOPE_BYTES) return refuse(CODES.PACKAGE_TOO_LARGE, "the protected bundle is larger than 50 MB");
  const read = readHeader(bytes);
  if ("error" in read) return refuse(CODES.BUNDLE_MALFORMED, read.error);
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return refuse(CODES.BUNDLE_PASSWORD_REJECTED, "enter the password the bundle was protected with");
  const { header, prefixLength } = read;
  try {
    const key = await deriveKey(password, unb64(header.kdf.salt) as Uint8Array, header.kdf.iterations, "decrypt");
    const plain = await subtle().decrypt({ name: "AES-GCM", iv: unb64(header.cipher.iv) as BufferSource, additionalData: bytes.subarray(0, prefixLength) as BufferSource, tagLength: 128 }, key, bytes.subarray(prefixLength) as BufferSource);
    return { ok: true, bytes: new Uint8Array(plain) };
  } catch {
    return refuse(CODES.BUNDLE_DECRYPTION_FAILED, "the password is wrong, or the file was changed or damaged after it was protected; nothing was imported");
  }
}

/** The settings an envelope declares, for display before the password is asked. No secret is in it. */
export function envelopeInfo(bytes: Uint8Array): { iterations: number; version: number } | null {
  const read = readHeader(bytes);
  return "error" in read ? null : { iterations: read.header.kdf.iterations, version: read.header.version };
}
