import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { ffmpegCandidates } from "../platform/index.js";
import { hardwareEncoderPreference } from "./encoders.js";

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

// ---------- encoder verification ----------
//
// `ffmpeg -encoders` only proves the binary was COMPILED with an encoder —
// it says nothing about whether the hardware/driver stack on this machine
// can actually initialize it (e.g. h264_nvenc exists in the build but fails
// with "Cannot load libcuda.so.1" on a machine with no NVIDIA GPU). Before
// trusting a hardware encoder we run a tiny real encode to /dev/null.

const PROBE_TIMEOUT_MS = 12000;
const probeCache = new Map(); // `${ffmpegPath}|${encoder}` → Promise<boolean>

/**
 * Actually exercise `encoder` with a short lavfi encode. Resolves true only
 * when ffmpeg exits 0 — a listed-but-broken encoder (missing driver, no
 * device node, unsupported pixel format) resolves false. Results are cached
 * per ffmpeg binary + encoder for the process lifetime.
 */
export function verifyEncoder(ffmpegPath, encoder) {
  if (!ffmpegPath || !encoder || encoder === "libx264") return Promise.resolve(true);
  const key = `${ffmpegPath}|${encoder}`;
  if (!probeCache.has(key)) {
    probeCache.set(key, runEncoderProbe(ffmpegPath, encoder));
  }
  return probeCache.get(key);
}

function runEncoderProbe(ffmpegPath, encoder) {
  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn(ffmpegPath, [
        "-hide_banner",
        "-loglevel", "error",
        "-f", "lavfi",
        "-i", "testsrc2=size=320x240:rate=10",
        "-t", "0.5",
        "-c:v", encoder,
        "-f", "null",
        "-",
      ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { proc.kill(); } catch { /* gone */ }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
    proc.on("error", () => finish(false));
    proc.on("close", (code) => finish(code === 0));
    // Drain stderr so a chatty encoder can't fill the pipe and stall.
    proc.stderr.on("data", () => {});
    proc.stderr.on("error", () => {});
  });
}

/**
 * Resolve an encoder request to a concrete id.
 *  - "auto" (or empty): first platform-preferred hardware encoder that is
 *    BOTH compiled into this ffmpeg build AND passes a real encode probe;
 *    falls back to libx264.
 *  - explicit id: returned unchanged (the caller decides whether to
 *    probe-verify it).
 * Returns { encoder, probed } — `probed` lists hardware ids that were
 * compile-listed but failed the real encode probe, for diagnostics.
 */
export async function resolveEncoder({ ffmpegPath, encoders, requested }) {
  const have = new Set(encoders || []);
  const failed = [];
  if (!requested || requested === "auto") {
    for (const id of hardwareEncoderPreference()) {
      if (!have.has(id)) continue;
      if (await verifyEncoder(ffmpegPath, id)) return { encoder: id, probed: failed };
      failed.push(id);
    }
    return { encoder: "libx264", probed: failed };
  }
  return { encoder: requested, probed: failed };
}
