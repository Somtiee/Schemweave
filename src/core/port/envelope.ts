export const PACKAGE_FORMAT = "schemweave-package" as const;
export const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;
export const MAX_PACKAGE_DEPTH = 64;
export const MAX_PACKAGE_ELEMENTS = 100000;

export interface WeavePortPackage {
  packageFormat: typeof PACKAGE_FORMAT;
  /** Equals the WeaveSpec_Document's specVersion at export time. */
  packageVersion: string;
  /** sha256 of the UTF-8 bytes of `spec`, 64 lowercase hex characters. */
  contentHash: string;
  /** Canonical serialized WeaveSpec_Document JSON text. */
  spec: string;
}
