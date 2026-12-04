import { NextResponse, type NextRequest } from "next/server";
import { SECURITY_HEADERS, buildCsp, buildOcrWorkerCsp, generateNonce } from "@/lib/csp";

/**
 * Next.js 16 uses `proxy.ts` (the successor of `middleware.ts`). It mints a CSP nonce per request,
 * passes it to Server Components through the `x-nonce` request header and sets the security headers.
 */
export function proxy(request: NextRequest) {
  // The OCR engine files are static scripts and data for one worker, never documents, so they get the worker policy.
  if (request.nextUrl.pathname.startsWith("/ocr/")) {
    const response = NextResponse.next();
    response.headers.set("Content-Security-Policy", buildOcrWorkerCsp());
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
    return response;
  }
  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV === "development";
  const csp = buildCsp(nonce, isDev, request.nextUrl.pathname === "/runtime");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // Next.js reads the nonce from the request CSP header and applies it to its own scripts.
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: "/((?!_next/static|_next/image|favicon.ico).*)",
};
