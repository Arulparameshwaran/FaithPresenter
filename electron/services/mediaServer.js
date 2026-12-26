import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const MIME = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".opus": "audio/ogg",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".pptm": "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
};

// Only these extensions may ever be served — anything else (text files,
// scripts, documents picked for other purposes) is rejected outright.
const SERVABLE_EXT = new Set(Object.keys(MIME));

// Origins allowed to read media via CORS (Web Audio taps, fetch()). The
// app renderers are the only legitimate consumers; the bearer token is the
// primary control, this is defence-in-depth against drive-by browser pages.
// APP_PACKAGED is set by main.js from app.isPackaged — evaluated lazily so
// the module stays importable in plain-Node tests (no electron dependency).
const isDev = () => !process.env.APP_PACKAGED;
const ALLOWED_ORIGINS = new Set(["null"]); // file:// renderers send Origin: null
const DEV_ORIGIN = "http://localhost:5173";

function contentType(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function tokensEqual(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

/**
 * Tiny local HTTP server that exposes user-picked media files to the
 * renderers. Needed because renderers run on http://localhost (dev) or
 * file:// (prod) and cannot read arbitrary file paths directly.
 *
 * Security model:
 *  - Bound to 127.0.0.1 only.
 *  - Every /media request must carry the per-launch random `token` query
 *    param (cryptographically random, never persisted or logged). Media
 *    elements cannot send headers, so the token travels in the URL — it is
 *    a loopback bearer credential, not a long-term secret.
 *  - Only files explicitly registered via registerPath()/registerPathsIn()
 *    (picked through the file dialogs, restored presets, shot payloads) are
 *    served. Paths are resolved with realpath() so symlinks cannot escape
 *    the allowlist, and the extension must be a servable media type.
 *  - CORS is restricted to the app's own origins; unexpected Origin headers
 *    are rejected. Methods are limited to GET/HEAD/OPTIONS.
 *  - Supports HTTP Range requests so <video>/<audio> seeking works.
 */
export class MediaServer {
  constructor() {
    this.port = 0;
    this.base = "";
    this.token = crypto.randomBytes(24).toString("base64url");
    // Set of realpaths approved for serving.
    this.allowed = new Set();
    this.server = http.createServer((req, res) => this.handle(req, res));
  }

  async start() {
    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", resolve);
    });
    this.port = this.server.address().port;
    this.base = `http://127.0.0.1:${this.port}`;
  }

  urlFor(filePath) {
    return `${this.base}/media?path=${encodeURIComponent(filePath)}&token=${this.token}`;
  }

  /**
   * Approve a file for serving. Resolves symlinks via realpath and only
   * accepts existing regular files with a servable media extension.
   * Returns the canonical real path, or null when rejected.
   */
  registerPath(filePath) {
    if (typeof filePath !== "string" || !filePath || filePath.length > 4096) {
      return null;
    }
    try {
      const real = fs.realpathSync(filePath);
      if (!SERVABLE_EXT.has(path.extname(real).toLowerCase())) return null;
      const stat = fs.statSync(real);
      if (!stat.isFile()) return null;
      this.allowed.add(real);
      return real;
    } catch {
      return null;
    }
  }

  /**
   * Recursively scan a shot/layer/composition payload for file references
   * (`path`, `textFile` fields) and approve any that exist on disk.
   * Called on IPC payloads so restored presets and edited shots keep
   * working without ever opening the server to arbitrary paths.
   */
  registerPathsIn(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 16) return;
    if (Array.isArray(value)) {
      for (const item of value) this.registerPathsIn(item, depth + 1);
      return;
    }
    for (const [key, v] of Object.entries(value)) {
      if ((key === "path" || key === "textFile") && typeof v === "string") {
        this.registerPath(v);
      } else if (v && typeof v === "object") {
        this.registerPathsIn(v, depth + 1);
      }
    }
  }

  /** True when `filePath` resolves (post-symlink) to an approved file. */
  isAllowed(filePath) {
    if (typeof filePath !== "string" || !filePath || filePath.length > 4096) {
      return false;
    }
    try {
      return this.allowed.has(fs.realpathSync(filePath));
    } catch {
      return false;
    }
  }

  _corsHeaders(req, res) {
    const origin = req.headers.origin;
    if (origin == null) return true; // non-browser client — token still required
    const allowed = ALLOWED_ORIGINS.has(origin) || (isDev() && origin === DEV_ORIGIN);
    if (!allowed) return false;
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    return true;
  }

  handle(req, res) {
    if (!this._corsHeaders(req, res)) {
      res.writeHead(403);
      res.end("forbidden origin");
      return;
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end("method not allowed");
      return;
    }

    const url = new URL(req.url, this.base);
    if (url.pathname !== "/media") {
      res.writeHead(404);
      res.end("not found");
      return;
    }

    if (!tokensEqual(url.searchParams.get("token"), this.token)) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }

    const filePath = url.searchParams.get("path");
    if (!filePath || !this.isAllowed(filePath)) {
      res.writeHead(404);
      res.end("file not found");
      return;
    }

    // Re-stat the canonical path — the allowlist entry may have been
    // replaced since registration.
    const real = fs.realpathSync(filePath);
    let stat;
    try {
      stat = fs.statSync(real);
      if (!stat.isFile()) throw new Error("not a file");
    } catch {
      res.writeHead(404);
      res.end("file not found");
      return;
    }

    const type = contentType(real);
    const total = stat.size;
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        let start = match[1] === "" ? null : parseInt(match[1], 10);
        let end = match[2] === "" ? null : parseInt(match[2], 10);
        if (start === null && end !== null) {
          start = Math.max(0, total - end);
          end = total - 1;
        } else {
          if (start === null) start = 0;
          if (end === null || end >= total) end = total - 1;
        }
        if (start > end || start >= total) {
          res.writeHead(416, { "Content-Range": `bytes */${total}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          "Content-Type": type,
          "Content-Length": end - start + 1,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Accept-Ranges": "bytes",
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        fs.createReadStream(real, { start, end }).pipe(res);
        return;
      }
    }

    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": total,
      "Accept-Ranges": "bytes",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(real).pipe(res);
  }

  stop() {
    try {
      this.server.close();
    } catch {
      // already closed
    }
  }
}
