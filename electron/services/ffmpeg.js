import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { ffmpegCandidates } from "../platform/index.js";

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
    let encOut = "";
    let proc;
    let encProc = null;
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
      try { encProc?.kill(); } catch { /* already gone */ }
      resolve(result);
    };
    const timer = setTimeout(() => done(null), 5000);
    proc.on("error", () => done(null));
    proc.stdout.on("data", (d) => { out += d.toString(); });
    proc.on("close", () => {
      const m = /ffmpeg version (\S+)/.exec(out);
      if (!m) return done(null);
      // Second probe: encoder list — needed for hardware-encoder selection.
      try {
        encProc = spawn(candidate, ["-hide_banner", "-encoders"], {
          stdio: ["ignore", "pipe", "ignore"],
        });
      } catch {
        return done({ path: candidate, version: m[1], encoders: [] });
      }
      encProc.on("error", () => done({ path: candidate, version: m[1], encoders: [] }));
      encProc.stdout.on("data", (d) => { encOut += d.toString(); });
      encProc.on("close", () => {
        // `ffmpeg -encoders` prints " V..... h264_qsv" style rows.
        const encoders = [...encOut.matchAll(/^\s*[A-Z.]{6}\s+([A-Za-z0-9_]+)/gm)]
          .map((r) => r[1]);
        done({ path: candidate, version: m[1], encoders });
      });
    });
  });
}

export async function findFfmpeg() {
  const candidates = ffmpegCandidates();
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c) || !executable(c)) continue;
    seen.add(c);
    const found = await probeFfmpeg(c);
    if (found) return found;
  }
  return null;
}
