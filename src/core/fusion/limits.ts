/** Limits for untrusted input. Values come from the approved specification (Requirements 7, 14, 25). */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_IMPORT = 20;
export const FILE_TIMEOUT_MS = 60_000;

/** ZIP-based documents (XLSX, DOCX). Requirement 7.8. */
export const ARCHIVE_MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
export const ARCHIVE_MAX_ENTRIES = 10_000;
export const ARCHIVE_MAX_ENTRY_RATIO = 100;

/** Extraction limits that keep memory bounded. Reaching one truncates the result and says so. */
export const MAX_ROWS_PER_TABLE = 50_000;
export const MAX_COLUMNS_PER_TABLE = 512;
export const MAX_CELLS_TOTAL = 2_000_000;
export const MAX_CELL_CHARS = 32_767;
export const MAX_TEXT_LINES = 200_000;
export const MAX_PDF_PAGES = 500;
export const MAX_BLOCKS = 100_000;
export const MAX_FORMULA_ISSUES_PER_SHEET = 1;

/** JSON structure, the same limits as WeavePort packages (Requirement 25.11). */
export const MAX_JSON_DEPTH = 64;
export const MAX_JSON_ELEMENTS = 100_000;

export const MAX_TABLE_PREVIEW_ROWS = 50;
