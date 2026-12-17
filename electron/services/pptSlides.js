import { createRequire } from "node:module";
import { readFile, stat } from "node:fs/promises";

// pptxjs ships CJS; require keeps this working inside the ESM main process.
const require = createRequire(import.meta.url);
const { loadPptx, listSlides } = require("@meshesha/pptxjs");

// path -> { mtimeMs, size, count } — reparsing a deck just for its slide
// count is wasteful, so cache by file signature.
const cache = new Map();

/** Number of slides in a .pptx/.pptm file, or 0 on any failure. */
export async function pptSlideCount(filePath) {
  try {
    const st = await stat(filePath);
    const hit = cache.get(filePath);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.count;
    const pkg = await loadPptx(new Uint8Array(await readFile(filePath)));
    const count = listSlides(pkg).length;
    cache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, count });
    return count;
  } catch {
    return 0;
  }
}
