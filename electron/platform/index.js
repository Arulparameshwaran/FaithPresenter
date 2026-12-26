import path from "node:path";

/**
 * Platform abstraction — the single place that knows about OS differences.
 *
 * Everything else in the main process should use these helpers instead of
 * scattering `process.platform` / `process.arch` checks. Add a new helper
 * here when a real platform difference appears; do not sprinkle
 * `process.platform` through services.
 *
 * Deliberately NOT abstracted (Electron/Node already handle them):
 *  - app.getPath() for userData/videos/etc. — already per-OS correct.
 *  - path.join/path.resolve — already separator-aware.
 *  - safeStorage — already backed by the OS keychain on all three OSes.
 *  - screen/display APIs — already cross-platform.
 */

export const platform = process.platform; // "linux" | "darwin" | "win32" | ...
export const arch = process.arch; // "x64" | "arm64" | "ia32" | ...

export const isWindows = platform === "win32";
export const isMac = platform === "darwin";
export const isLinux = platform === "linux";

/** Human-readable triple for logs and the compatibility report. */
export function platformInfo() {
  return `${platform}/${arch}`;
}

// ---------- FFmpeg ----------

/** Executable filename on this OS (Windows requires the .exe suffix). */
export const ffmpegExe = isWindows ? "ffmpeg.exe" : "ffmpeg";

/**
 * Absolute install locations probed BEFORE PATH. There is no standard
 * PATH-less install dir on Windows — winget/choco/ffmpeg.org builds put
 * ffmpeg on PATH or rely on FFMPEG_PATH.
 *
 * macOS: Apple Silicon Homebrew lives in /opt/homebrew, Intel in
 * /usr/local — both are probed so universal/arch-mismatched installs
 * still resolve.
 */
export const ffmpegSystemDirs = isWindows
  ? []
  : isMac
    ? ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]
    : ["/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"];

/**
 * Ordered FFmpeg candidate paths: FFMPEG_PATH override first, then
 * platform system dirs, then every PATH entry. Deduplicated; callers
 * still verify executability + probe the binary.
 */
export function ffmpegCandidates(env = process.env) {
  const candidates = [];
  if (env.FFMPEG_PATH) candidates.push(env.FFMPEG_PATH);
  // Packaged builds may ship ffmpeg via extraResources → resourcesPath.
  // Probed before system dirs so a bundled binary wins over PATH installs.
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, "ffmpeg", ffmpegExe));
  }
  for (const dir of ffmpegSystemDirs) {
    candidates.push(path.join(dir, ffmpegExe));
  }
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, ffmpegExe));
  }
  return [...new Set(candidates.filter(Boolean))];
}

// ---------- Process signals ----------

/**
 * SIGSTOP/SIGCONT pause-resume of child processes works on POSIX only —
 * on Windows child.kill() accepts just "SIGTERM"/"SIGKILL" (which both
 * terminate). Recording pause is therefore POSIX-only.
 */
export const supportsProcessPause = !isWindows;

// ---------- App paths ----------

/**
 * Recording default folder. app.getPath() already returns per-OS dirs
 * (Windows: %USERPROFILE%\Videos, macOS: ~/Movies via "videos", Linux:
 * ~/Videos). Kept here so services import platform facts from one place.
 */
export function defaultRecordingFolder(app) {
  return app.getPath("videos");
}
