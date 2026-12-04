/** Builds the Content-Security-Policy header value for one response. Pure, so it is unit-testable. */
/**
 * `selfFraming` lets this origin show the response in a frame of its own. Only the generated application route uses it,
 * so the studio can preview that application at desktop and phone width. Every other route keeps `frame-ancestors none`.
 */
export function buildCsp(nonce: string, isDev: boolean, selfFraming = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    selfFraming ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "connect-src 'self'",
    // WeaveFusion parses documents in a same-origin Web Worker. Without this directive the worker would fall back
    // to script-src, where 'strict-dynamic' and the nonce ignore 'self'.
    "worker-src 'self'",
  ].join("; ");
}

/**
 * The policy for the self-hosted OCR engine files under /ocr/ (Phase 08A). A dedicated worker takes its policy from
 * its own script response, and Tesseract's worker loads its WebAssembly build with importScripts, which the page
 * policy's 'strict-dynamic' would block. This policy allows only this origin's scripts, WebAssembly compilation
 * ('wasm-unsafe-eval', which permits no JavaScript eval) and requests to this origin. Nothing else is loaded.
 */
export function buildOcrWorkerCsp(): string {
  return ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join("; ");
}

/** 16 random bytes from Web Crypto, base64 encoded. A new value is minted for every request. */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
