import assert from "node:assert/strict";
import path from "node:path";
import {
  platform,
  arch,
  isWindows,
  isMac,
  isLinux,
  ffmpegExe,
  ffmpegSystemDirs,
  ffmpegCandidates,
  supportsProcessPause,
  platformInfo,
} from "../electron/platform/index.js";

// Detection mirrors process.* — the adapter must never disagree with reality.
assert.equal(platform, process.platform);
assert.equal(arch, process.arch);
assert.equal(isWindows, process.platform === "win32");
assert.equal(isMac, process.platform === "darwin");
assert.equal(isLinux, process.platform === "linux");
assert.equal(platformInfo(), `${process.platform}/${process.arch}`);

// FFmpeg binary name is platform-correct.
assert.equal(ffmpegExe, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

// System dirs are POSIX-style absolute paths; Windows relies on PATH/FFMPEG_PATH.
if (process.platform === "win32") {
  assert.deepEqual(ffmpegSystemDirs, []);
} else {
  assert.ok(ffmpegSystemDirs.length > 0);
  for (const dir of ffmpegSystemDirs) assert.ok(path.isAbsolute(dir));
  if (process.platform === "darwin") {
    // Apple Silicon Homebrew must be probed (and before Intel /usr/local).
    assert.equal(ffmpegSystemDirs[0], "/opt/homebrew/bin");
  }
}

// Candidate ordering: FFMPEG_PATH first, then system dirs, then PATH scan.
const env = {
  FFMPEG_PATH: "/custom/ffmpeg",
  PATH: ["/usr/bin", "/opt/bin"].join(path.delimiter),
};
const c = ffmpegCandidates(env);
assert.equal(c[0], "/custom/ffmpeg");
assert.ok(c.includes(path.join("/usr/bin", ffmpegExe)));
assert.equal(new Set(c).size, c.length, "candidates must be deduplicated");
assert.ok(c.every((p) => p.endsWith(ffmpegExe)), "every PATH candidate uses the platform exe name");

// Pause/resume requires POSIX signals.
assert.equal(supportsProcessPause, process.platform !== "win32");

console.log(`platform ok: ${platformInfo()}, ffmpeg=${ffmpegExe}, pause=${supportsProcessPause}`);
