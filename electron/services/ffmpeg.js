import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";

/**
 * Shared FFmpeg executable discovery — used by StreamService (RTMPS
 * output). Probes candidates with
 * `ffmpeg -version` and returns { path, version } or null.
 */

function executable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function probeFfmpeg(candidate) {
  return new Promise((resolve) => {
    let out = "";
    let proc;
    try {
      proc = spawn(candidate, ["-hide_banner", "-version"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      resolve(null);
      return;
    }
    const done = (result) => {
      clearTimeout(timer);
      try { proc.kill(); } catch { /* already gone */ }
      resolve(result);
    };
    const timer = setTimeout(() => done(null), 5000);
    proc.on("error", () => done(null));
    proc.stdout.on("data", (d) => { out += d.toString(); });
    proc.on("close", () => {
      const m = /ffmpeg version (\S+)/.exec(out);
      done(m ? { path: candidate, version: m[1] } : null);
    });
  });
}

export async function findFfmpeg() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  candidates.push("/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg");
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, "ffmpeg"));
  }
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c) || !executable(c)) continue;
    seen.add(c);
    const found = await probeFfmpeg(c);
    if (found) return found;
  }
  return null;
}
