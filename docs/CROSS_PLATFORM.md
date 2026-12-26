# Cross-Platform Compatibility — Phase 2 Tracker

Branch: `OS/Compatablity`. Goal: Windows 10/11 x64, macOS (arm64 + x64),
Linux x64 — one codebase, platform specifics behind `electron/platform/`.

Execution order (per plan):
1. Platform abstraction — **done**
2. Filesystem and media compatibility — **done (code); device testing pending**
3. Multi-monitor compatibility — **audit done; device testing pending**
4. Audio/video compatibility — **encoder autodetect done; device testing pending**
5. Production packaging — **configured; Linux artifacts built locally,
   Win/mac artifacts built unsigned, DMG/NSIS need native CI runners**

## Compatibility assessment (audit of `electron/` + `src/`)

### Already cross-platform / Electron-handled (no adapter needed)
- All user-data paths use `app.getPath()` (userData, videos) — correct per OS.
- `path.join`/`resolve` everywhere; no hardcoded POSIX paths outside FFmpeg
  discovery (now fixed via `electron/platform/index.js`).
- `safeStorage` credential encryption — OS keychain-backed on all three.
- `screen` display APIs, `BrowserWindow`, `dialog`, `session` permission
  handlers — cross-platform.
- Media server binds `127.0.0.1`, ephemeral port, token auth — fine on all OSes.
- Renderer (`src/`) has zero `process.platform`/Node usage — clean.
- IPC sender validation, navigation hardening, CSP — platform-agnostic.

### Linux/macOS-specific issues found
| Area | Finding | Status |
|---|---|---|
| FFmpeg discovery | `ffmpeg.js` probed POSIX paths only and never tried `ffmpeg.exe` on Windows; `recordingService` had a duplicated, divergent copy | Fixed — both now use `platform.ffmpegCandidates()` |
| Process pause | `recordingService` pause/resume used `SIGSTOP`/`SIGCONT` — guarded by `process.platform === "win32"` inline checks | Now via `platform.supportsProcessPause` |
| App icon | `BrowserWindow.icon` uses `assets/logo.png`; Windows prefers `.ico` | Pending (packaging step) |
| Packaged-mode detection | `config/renderer.js` + `mediaServer.js` key off `APP_PACKAGED` env var, which nothing sets in a packaged build | Pending — must use `app.isPackaged` or set env in builder config |
| macOS permissions | No `NSCameraUsageDescription`/`NSMicrophoneUsageDescription` in any Info.plist (none exists yet — no packaging config) | Pending packaging step |
| Hardware encoders | Only `h264_qsv` offered; no VideoToolbox (macOS), NVENC, AMF detection | Pending step 4 |
| `offscreen` capture windows | Should work on all OSes (Chromium feature); needs real-device verification on Win/mac | Pending verification |
| Statfs | `statfsSync` used for free-space check — supported on Linux/macOS/Windows via libuv | Verify on Windows |
| `process.loadEnvFile` | Node ≥20.12 — fine on Electron 42 | OK |
| File watchers | `fs.watch` on textFile links — works on all OSes; Windows can emit rename storms | Verify |

### Windows-specific gaps
- No `electron-builder` config at all → no NSIS/portable builds.
- FFmpeg must be bundled or documented (winget install) — decide in step 5.
- `chrome-sandbox` note in AGENTS.md is Linux-only; Windows uses no sandbox helper.
- `shell.showItemInFolder` works on Windows.

### macOS-specific gaps
- No `.icns` icon, no `extendInfo`/entitlements, no notarization config.
- `safeStorage` on macOS uses Keychain — works, but first-run may prompt.
- Camera/mic/screen-recording permission strings required or the app crashes on access.
- `window-all-closed` already keeps app alive on darwin — good.

## Step log

### Step 1 — Platform abstraction (done)
- Added `electron/platform/index.js`: `platform`, `arch`, `isWindows`,
  `isMac`, `isLinux`, `platformInfo()`, `ffmpegExe`, `ffmpegSystemDirs`,
  `ffmpegCandidates()`, `supportsProcessPause`, `defaultRecordingFolder()`.
- `services/ffmpeg.js` + `services/recordingService.js` now share
  `ffmpegCandidates()` (fixes Windows `ffmpeg.exe` resolution; macOS probes
  both Homebrew prefixes).
- `recordingService` pause/resume gated on `supportsProcessPause`.
- New test: `scripts/test-platform.mjs` (`npm run test:platform`).

### Step 2 — Filesystem and media compatibility (done)
- Audited all path handling: `app.getPath()` everywhere, `path.join`,
  `encodeURIComponent` on media URLs, `realpathSync` allowlist — already
  portable. `TextTabs.jsx` already splits filenames on both separators.
- Added Unicode/spaces filename round-trip check to `test-media-server.mjs`.
- **Fixed latent packaging bug**: `APP_PACKAGED` was never set, so a
  packaged build would have run in "dev mode" — `isAppRendererUrl` would
  reject every file:// IPC call and the media server would allow the
  localhost origin. Now `main.js` sets `APP_PACKAGED` from
  `app.isPackaged`, and both consumers evaluate it lazily (mediaServer
  stays importable in plain-Node tests).
- Not verifiable on Linux: Windows long paths (>260 chars), case-
  insensitive FS edge cases, macOS TCC-protected folders (Desktop/
  Documents may prompt or deny).

### Step 3 — Multi-monitor compatibility (audit done)
- `syncDisplayWindows()` already handles the cross-platform cases:
  `display-added`/`display-removed`/`display-metrics-changed` (debounced
  250 ms) recreate/destroy/refit fullscreen windows; stale `display.id`
  entries are pruned; bounds changes re-fit windows. State is broadcast,
  so recreated windows recover presentation content automatically.
- Electron `screen` API abstracts Windows/macOS/Linux display enumeration,
  DPI scaling and coordinates — no adapter needed (per plan: avoid
  abstractions Electron already provides).
- Not verifiable on Linux: Windows display-id churn on reconnect,
  macOS lid-close/external-display hotplug, mixed-DPI arrangements.

### Step 4 — Audio/video compatibility (encoder autodetect done)
- `ffmpeg.js` `findFfmpeg()` now also probes `-encoders` and returns the
  encoder name list; both StreamService and RecordingService consume it
  (RecordingService's duplicated discovery code was removed).
- New `electron/services/encoders.js`: encoder whitelist, per-platform
  hardware preference (macOS → VideoToolbox; Windows → NVENC/QSV/AMF;
  Linux → QSV/NVENC/AMF), `hwEncoderArgs()` fragments, `pickHardwareEncoder()`.
- `streamSources.js` ENCODERS whitelist extended (VideoToolbox, NVENC,
  AMF); `encoderOutputArgs` uses `hwEncoderArgs` for the new encoders.
  StreamService rejects a selected encoder missing from the ffmpeg build.
- `recordingConfig.js` `recordingOutputArgs` supports the new encoders;
  RecordingService auto-picks the best detected hardware encoder and the
  early-failure fallback to libx264 now applies to ANY hardware encoder
  (was QSV-only).
- Stream settings UI disables encoder options absent from the detected
  ffmpeg build; RecordingPopover shows the chosen encoder.
- Camera/mic: renderers use standard `getUserMedia`/`enumerateDevices`;
  main's permission handler already grants only audio/video "media" to
  app windows and refuses everything for the search window. No
  `desktopCapturer`/screen-capture use — recordings capture our own
  windows, so macOS Screen Recording permission is NOT required; Camera
  + Microphone TCC strings are a packaging-step requirement.
- NOT done: VAAPI (needs per-distro `-vaapi_device` plumbing — follow-up).

### Step 5 — Production packaging (done, partially verified)
- Added `electron-builder@26.18.1` (devDep) + `electron-builder.yml`:
  - **Linux**: AppImage + deb, `executableName: faithpresenter`,
    maintainer, `syncDesktopName`. **Built locally**: `FaithPresenter-0.0.0.AppImage`
    (134 MB) + `.deb` (104 MB) in `release/`.
  - **Windows**: NSIS (oneClick:false, custom install dir) + portable.
    `win-unpacked/FaithPresenter.exe` and `FaithPresenter-0.0.0-win.zip`
    (150 MB) built on Linux; NSIS `.exe` installer requires Wine or a
    Windows runner — **CI only**.
  - **macOS**: dmg + zip, arm64 + x64, hardenedRuntime + entitlements
    (`build/entitlements.mac.plist`), `NSCameraUsageDescription` /
    `NSMicrophoneUsageDescription` in extendInfo, `LSMinimumSystemVersion 11.0`.
    Unsigned `*-mac.zip` built on Linux; **DMG needs macOS** (`sips`).
- `build/icon.png` (512²) — electron-builder auto-converts to .ico/.icns.
- Packaged app name: `app.setName("FaithPresenter")` when `app.isPackaged`
  (package.json `name` is the dev-artifact "faithpresenter.json" and would
  otherwise leak into `%APPDATA%` / `~/Library/Application Support`).
- FFmpeg bundling: `ffmpegCandidates()` probes `resourcesPath/ffmpeg/`
  first; `extraResources` hook is commented in the yml — drop verified
  per-OS binaries into `vendor/ffmpeg/` via CI to enable bundling.
- `.github/workflows/release.yml`: matrix build on windows/macos/ubuntu
  runners, artifact upload, tag-driven GitHub release. Signing via
  `CSC_LINK`/`CSC_KEY_PASSWORD`, notarization via `APPLE_*` secrets.
- `npm run dist:linux|dist:win|dist:mac|dist` scripts added.
- Verified locally: `npm run lint`, `npm run build`, all `test:*` scripts,
  `electron-builder --dir`, `--linux`, `--win zip`, `--mac` (zips only).

## Remaining work (honest list)
- **Before distributing**: real-device testing on Windows 10/11 and
  macOS (camera/mic permissions, fullscreen displays, FFmpeg record/
  stream, install/uninstall behavior). Nothing here has run on those OSes.
- Decide FFmpeg distribution: bundle verified binaries via extraResources
  or document per-OS install (winget/brew/apt) + FFMPEG_PATH.
- macOS: create Developer ID cert + notarytool secrets; verify TCC prompts
  for camera/mic on first use.
- Windows: code-signing cert (SmartScreen warning otherwise).
- Optional: bump version from 0.0.0; add auto-update (electron-updater)
  if desired — latest-linux.yml is already emitted.
- VAAPI encoder support (Linux) deferred — needs per-distro device args.
