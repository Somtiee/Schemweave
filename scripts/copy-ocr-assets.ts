import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Copies the OCR engine files from node_modules into public/ocr, so the browser loads them from this application's
 * own origin and never from a third-party CDN. Runs before every build (npm "prebuild") and with `npm run gen:ocr`.
 *
 *   public/ocr/worker.min.js                     tesseract.js 7 worker (Apache-2.0)
 *   public/ocr/tesseract-core-*lstm.wasm.js      Tesseract compiled to WebAssembly, three CPU variants (Apache-2.0)
 *   public/ocr/lang/eng.traineddata.gz           English LSTM model, best_int (Apache-2.0 data, MIT package)
 *
 * The folder is ignored by Git; these files are reproducible from the pinned packages.
 */

const root = path.resolve(__dirname, "..");
const out = path.join(root, "public", "ocr");
const files: Array<[string, string]> = [
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "lang/eng.traineddata.gz"],
];

mkdirSync(path.join(out, "lang"), { recursive: true });
let bytes = 0;
for (const [from, to] of files) {
  const src = path.join(root, from);
  if (!existsSync(src)) throw new Error(`missing ${from}; run npm install`);
  copyFileSync(src, path.join(out, to));
  bytes += statSync(src).size;
}
console.log(`Copied ${files.length} OCR files to public/ocr (${(bytes / 1024 / 1024).toFixed(1)} MB).`);
