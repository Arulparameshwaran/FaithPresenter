import { app, safeStorage } from "electron";
import path from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { DEFAULT_INGEST_URL, normalizeIngestUrl } from "./streamSources.js";

/**
 * YouTube Live stream-key storage.
 *
 * The key is encrypted with Electron safeStorage (OS keychain-backed on
 * Linux/macOS/Windows) and persisted as base64 ciphertext in
 * userData/stream-credentials.json. The plaintext key never touches the
 * renderer, logs, or ordinary JSON settings.
 *
 * If the OS offers no encryption backend (safeStorage unavailable), the key
 * is kept in memory for the session only — it is NEVER written to disk as
 * plaintext. `credentialStatus()` reports `sessionOnly` so the UI can warn.
 */

function storePath() {
  return path.join(app.getPath("userData"), "stream-credentials.json");
}

function readStore() {
  try {
    const data = JSON.parse(readFileSync(storePath(), "utf8"));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

function writeStore(data) {
  try {
    mkdirSync(path.dirname(storePath()), { recursive: true });
    writeFileSync(storePath(), JSON.stringify(data));
  } catch (err) {
    console.error("Failed to save stream credentials:", err.message);
  }
}

export function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

// Session-only fallback — populated only when encryption is unavailable.
let memoryKey = null;

/** Stored ingest server URL (not secret — safe to read from the store file). */
function storedServerUrl() {
  return normalizeIngestUrl(readStore()?.youTube?.url, "");
}

/**
 * Resolve the ingest server URL: explicit input wins, then the stored value,
 * then the default YouTube endpoint. Always normalized to rtmps://.
 */
export function resolveServerUrl(input) {
  return normalizeIngestUrl(input, storedServerUrl() || DEFAULT_INGEST_URL);
}

/**
 * Accepts a raw stream key or a pasted ingest URL
 * (rtmps://host/app/<key>); returns the bare key.
 * Returns "" when the input cannot be a stream key.
 */
export function normalizeStreamKey(input) {
  if (typeof input !== "string") return "";
  let key = input.trim();
  if (!key) return "";
  // Tolerate a pasted full URL — the key is always the last path segment.
  const q = key.indexOf("?");
  if (q >= 0) key = key.slice(0, q);
  key = key.replace(/\/+$/, "");
  if (key.includes("/")) key = key.slice(key.lastIndexOf("/") + 1);
  if (key.length < 8 || key.length > 256) return "";
  if (/\s/.test(key)) return "";
  return key;
}

function decryptStored() {
  const enc = readStore()?.youTube?.keyEnc;
  if (!enc || !encryptionAvailable()) return "";
  try {
    return safeStorage.decryptString(Buffer.from(enc, "base64"));
  } catch {
    return "";
  }
}

/** Plaintext key — MAIN PROCESS ONLY. Never send over IPC. */
export function getStreamKey() {
  return memoryKey || decryptStored();
}

export function hasStreamKey() {
  return !!getStreamKey();
}

/** Last-4 hint for the UI — the only key material renderers may see. */
export function maskedStreamKey() {
  const key = getStreamKey();
  return key ? `••••${key.slice(-4)}` : "";
}

/**
 * Full ingest URL (rtmps://server/app/<key>) — MAIN PROCESS ONLY, passed to
 * ffmpeg argv. Returns "" when no key is configured.
 */
export function getStreamUrl() {
  const key = getStreamKey();
  if (!key) return "";
  const base = resolveServerUrl();
  // Guard against a stored URL that already ends with the key (legacy
  // double-append state) — never emit …/<key>/<key>.
  return base.endsWith(`/${key}`) ? base : `${base}/${key}`;
}

/**
 * Save the stream key plus (optionally) the ingest server URL. The URL field
 * also tolerates a pasted full ingest URL — a trailing key-looking segment is
 * split off and used as the key when no separate key was given.
 */
export function saveStreamKey(keyInput, urlInput) {
  let key = normalizeStreamKey(keyInput);
  let url = resolveServerUrl(urlInput);
  if (!url) {
    throw new Error("Invalid ingest URL — must be an rtmp(s):// address");
  }
  // Pasted full ingest URL into the server field (…/app/<key>): split the
  // trailing key-looking segment off. A separately supplied key always
  // wins — a mismatched tail is a stale embedded key, and keeping it would
  // produce …/app/<old>/<new>, which the ingest server rejects.
  const m = /^(rtmps:\/\/\S+)\/([^\s/]{8,256})$/.exec(url);
  if (m) {
    const tail = normalizeStreamKey(m[2]);
    if (tail) {
      const head = normalizeIngestUrl(m[1], "");
      // Only split when the head still carries an app path (…/app/<key>) —
      // a bare rtmps://host/<segment> is ambiguous and left alone.
      const headHasPath = head && new URL(head).pathname !== "/";
      if (headHasPath) {
        url = head;
        if (!key) key = tail;
      }
    }
  }
  if (!key) {
    throw new Error("That doesn't look like a YouTube stream key");
  }
  if (encryptionAvailable()) {
    const enc = safeStorage.encryptString(key).toString("base64");
    writeStore({ version: 1, youTube: { keyEnc: enc, url, savedAt: Date.now() } });
    memoryKey = null;
  } else {
    // No encryption backend — keep the key for this session only, never on
    // disk. The server URL is not secret and is persisted either way.
    memoryKey = key;
    writeStore({ version: 1, youTube: { url } });
  }
  return credentialStatus();
}

export function removeStreamKey() {
  memoryKey = null;
  // Keep the (non-secret) server URL so re-adding a key doesn't lose it.
  const url = storedServerUrl();
  writeStore({ version: 1, youTube: url ? { url } : null });
  return credentialStatus();
}

/**
 * Wipe ALL stream credentials — key AND server URL. Called once at app
 * startup: stream keys are treated as session-only secrets and must be
 * re-entered on every launch.
 */
export function clearStreamCredentials() {
  memoryKey = null;
  writeStore({ version: 1, youTube: null });
  return credentialStatus();
}

/** Safe-to-broadcast snapshot — contains no usable key material. */
export function credentialStatus() {
  const enc = encryptionAvailable();
  const key = getStreamKey();
  return {
    configured: !!key,
    persisted: enc && !!readStore()?.youTube?.keyEnc,
    sessionOnly: !enc && !!key,
    encryptionAvailable: enc,
    masked: key ? `••••${key.slice(-4)}` : "",
    serverUrl: resolveServerUrl(),
  };
}
