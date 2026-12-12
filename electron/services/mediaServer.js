import http from "node:http";
import fs from "node:fs";
import path from "node:path";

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
};

function contentType(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

/**
 * Tiny local HTTP server that exposes user-picked media files to the
 * renderers. Needed because renderers run on http://localhost (dev) or
 * file:// (prod) and cannot read arbitrary file paths directly.
 *
 * Supports HTTP Range requests so <video>/<audio> seeking works, and sends
 * Access-Control-Allow-Origin: * so Web Audio (MediaElementSource) can tap
 * the streams for the program audio mix + visualizer.
 */
export class MediaServer {
  constructor() {
    this.port = 0;
    this.base = "";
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
    return `${this.base}/media?path=${encodeURIComponent(filePath)}`;
  }

  handle(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url, this.base);
    if (url.pathname !== "/media") {
      res.writeHead(404);
      res.end("not found");
      return;
    }

    const filePath = url.searchParams.get("path");
    if (!filePath) {
      res.writeHead(400);
      res.end("missing path");
      return;
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) throw new Error("not a file");
    } catch {
      res.writeHead(404);
      res.end("file not found");
      return;
    }

    const type = contentType(filePath);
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
        fs.createReadStream(filePath, { start, end }).pipe(res);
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
    fs.createReadStream(filePath).pipe(res);
  }

  stop() {
    try {
      this.server.close();
    } catch {
      // already closed
    }
  }
}
