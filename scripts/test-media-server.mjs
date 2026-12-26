import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { request } from "node:http";
import { MediaServer } from "../electron/services/mediaServer.js";

/**
 * Security tests for the local media HTTP server:
 * token auth, path allowlist, symlink/traversal rejection, CORS, methods.
 */

const dir = mkdtempSync(path.join(tmpdir(), "fp-media-"));
const mediaFile = path.join(dir, "clip.png");
const otherFile = path.join(dir, "notes.txt");
writeFileSync(mediaFile, Buffer.alloc(64, 7));
writeFileSync(otherFile, "secret");
const linkPng = path.join(dir, "link.png");
symlinkSync("/etc/passwd", linkPng); // resolves outside, wrong ext anyway
const secretPng = path.join(dir, "secret.png");
writeFileSync(secretPng, "not approved");
// Unicode (Tamil) + spaces + shell-special chars — must round-trip through
// urlFor/encodeURIComponent and the server's URL parsing unchanged.
const unicodeFile = path.join(dir, "பாடல்uploads Final (v2) &-more.PNG");
writeFileSync(unicodeFile, Buffer.alloc(32, 9));

const server = new MediaServer();
await server.start();
const base = server.base;

function get(urlPath, { token, origin, method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlPath, base);
    if (token !== undefined) u.searchParams.set("token", token);
    const req = request(
      u,
      { method, headers: { ...(origin ? { Origin: origin } : {}), ...headers } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });
}

const goodToken = server.token;
let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

try {
  // Approved file serves with the token.
  server.registerPath(mediaFile);
  const ok = await get(`/media?path=${encodeURIComponent(mediaFile)}`, { token: goodToken });
  await check("approved file + valid token -> 200", () => assert.equal(ok.status, 200));

  // Token enforcement.
  await check("missing token -> 403", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`);
    assert.equal(r.status, 403);
  });
  await check("wrong token -> 403", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`, { token: "nope" });
    assert.equal(r.status, 403);
  });

  // Allowlist enforcement.
  await check("unregistered file -> 404", async () => {
    const r = await get(`/media?path=${encodeURIComponent(secretPng)}`, { token: goodToken });
    assert.equal(r.status, 404);
  });
  await check("directory traversal -> 404", async () => {
    const r = await get(`/media?path=${encodeURIComponent("/etc/passwd")}`, { token: goodToken });
    assert.equal(r.status, 404);
  });
  await check("dot-dot traversal -> 404", async () => {
    const r = await get(`/media?path=${encodeURIComponent(path.join(dir, "..", "..", "etc", "passwd"))}`, { token: goodToken });
    assert.equal(r.status, 404);
  });
  await check("symlink to /etc/passwd -> rejected", async () => {
    const r = await get(`/media?path=${encodeURIComponent(linkPng)}`, { token: goodToken });
    assert.equal(r.status, 404);
  });
  await check("non-media extension cannot be registered", () => {
    assert.equal(server.registerPath(otherFile), null);
  });

  // CORS.
  await check("disallowed Origin -> 403", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`, {
      token: goodToken,
      origin: "https://evil.example",
    });
    assert.equal(r.status, 403);
  });
  await check("allowed Origin gets ACAO echo", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`, {
      token: goodToken,
      origin: "http://localhost:5173",
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers["access-control-allow-origin"], "http://localhost:5173");
  });

  // Methods.
  await check("POST -> 405", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`, {
      token: goodToken,
      method: "POST",
    });
    assert.equal(r.status, 405);
  });
  await check("unknown path -> 404", async () => {
    const r = await get("/etc/passwd", { token: goodToken });
    assert.equal(r.status, 404);
  });

  // Range support still works.
  await check("Range request -> 206", async () => {
    const r = await get(`/media?path=${encodeURIComponent(mediaFile)}`, {
      token: goodToken,
      headers: { Range: "bytes=0-9" },
    });
    assert.equal(r.status, 206);
    assert.equal(r.body.length, 10);
  });

  // Unicode/space filenames round-trip via urlFor + token auth.
  server.registerPath(unicodeFile);
  await check("unicode + spaces filename serves 200", async () => {
    const r = await get(server.urlFor(unicodeFile).replace(server.base, ""), { token: goodToken });
    assert.equal(r.status, 200);
    assert.equal(r.body.length, 32);
  });

  // registerPathsIn deep-scan approves shot payloads.
  const shot = { media: { path: mediaFile }, handsOpen: { path: mediaFile, name: "x" }, textFile: otherFile };
  server.registerPathsIn({ layers: [{ shots: [shot] }] });
  await check("registerPathsIn approves nested media paths", () => {
    assert.ok(server.isAllowed(mediaFile));
    assert.equal(server.isAllowed(otherFile), false); // txt not servable
  });
} finally {
  server.stop();
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} checks passed`);
