import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createWebDavClient, normalizeConfig, BACKUP_FILENAME } from "../dist/webdav.mjs";
import { createBackup, parseBackup, MAX_BACKUP_BYTES } from "../dist/backup.mjs";

const songs = [{ id: "song-1", raw: "{title: Test}\n{key: G}\n[G]Hello", path: "Songs/test.cho", favorite: true, offset: 2, displayCapo: 3, password: "never-export" }];
const sets = [{ id: "set-1", name: "Practice", entries: [{ songId: "song-1", offset: -2, displayCapo: 1 }] }];
const config = { url: "https://dav.example.test/music", username: "músic", password: " token:秘密 " };

test("portable backups preserve arrangements and strip connection fields", () => {
  const backup = createBackup(songs, sets);
  assert.ok(!JSON.stringify(backup).includes("never-export"));
  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.songs[0].favorite, true);
  assert.equal(parsed.songs[0].offset, 2);
  assert.equal(parsed.songs[0].displayCapo, 3);
  assert.deepEqual(parsed.setlists, sets);
  backup.format = "songstage";
  assert.equal(parseBackup(JSON.stringify(backup)).songs[0].title, "Test");
});

test("reject malformed, duplicate, and dangling-reference backups before restore", () => {
  for (const value of [null, {}, { ...createBackup(songs, sets), songs: [null] },
    { ...createBackup(songs, sets), songs: [songs[0], songs[0]] },
    { ...createBackup(songs, sets), setlists: [{ ...sets[0], entries: [null] }] },
    { ...createBackup(songs, sets), setlists: [{ ...sets[0], entries: [{ songId: "missing" }] }] },
    { ...createBackup(songs, sets), version: 999 }]) {
    assert.throws(() => parseBackup(JSON.stringify(value)));
  }
  assert.throws(() => parseBackup("<html>login</html>"), /not valid JSON/);
});

test("connection normalization keeps passwords exact and rejects insecure or credential-bearing URLs", () => {
  assert.deepEqual(normalizeConfig(config), { ...config, url: config.url + "/" });
  for (const url of ["http://dav.example.test/", "ftp://dav.example.test/", "https://user:pass@dav.example.test/", "https://dav.example.test/?token=secret", "https://dav.example.test/#folder"]) {
    assert.throws(() => normalizeConfig({ ...config, url }));
  }
  assert.throws(() => normalizeConfig({ ...config, username: "a:b" }));
});

test("WebDAV PROPFIND, PUT, GET round trip uses app-specific file and UTF-8 Basic auth", async (t) => {
  const requests = [];
  let remote;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    if (req.method === "PROPFIND") { res.writeHead(207); res.end("<multistatus/>"); }
    else if (req.method === "PUT") { remote = Buffer.concat(chunks).toString(); res.writeHead(201); res.end(); }
    else { res.setHeader("Content-Type", "application/json"); res.end(remote); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = { ...config, url: `http://127.0.0.1:${server.address().port}/music/` };
  const client = createWebDavClient();
  assert.deepEqual(await client.testConnection(endpoint), endpoint);
  await client.upload(endpoint, songs, sets);
  const restored = await client.download(endpoint);
  assert.equal(restored.songs[0].offset, 2);
  assert.deepEqual(restored.setlists, sets);
  assert.deepEqual(requests.map((r) => [r.method, r.url]), [["PROPFIND", "/music/"], ["PUT", `/music/${BACKUP_FILENAME}`], ["GET", `/music/${BACKUP_FILENAME}`]]);
  assert.equal(requests[0].headers.depth, "0");
  assert.equal(Buffer.from(requests[0].headers.authorization.slice(6), "base64").toString(), `${config.username}:${config.password}`);
  assert.ok(!remote.includes("never-export"));
});

test("HTTP, CORS/network, timeout, and oversized-download failures give useful errors", async () => {
  for (const [status, message] of [[401, /username/], [403, /permissions/], [404, /No LibreSong backup/], [507, /storage/], [500, /HTTP 500/]]) {
    const client = createWebDavClient({ fetchImpl: async () => new Response("", { status }) });
    await assert.rejects(client.download(config), message);
  }
  await assert.rejects(createWebDavClient({ fetchImpl: async () => { throw new TypeError("Failed to fetch"); } }).testConnection(config), /CORS/);
  await assert.rejects(createWebDavClient({ timeoutMs: 5, fetchImpl: async (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))) }).testConnection(config), /timed out/);
  await assert.rejects(createWebDavClient({ fetchImpl: async () => new Response("", { headers: { "Content-Length": String(MAX_BACKUP_BYTES + 1) } }) }).download(config), /150 MB/);
  await assert.rejects(createWebDavClient({ fetchImpl: async () => new Response("not JSON") }).download(config), /not valid JSON/);
  await assert.rejects(createWebDavClient({ fetchImpl: async () => new Response(null, { status: 204 }) }).download(config), /empty or not valid JSON/);
});

test("backup requests bypass caches, reject redirects, omit cookies, and validate uploads", async () => {
  const client = createWebDavClient({ fetchImpl: async (_url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.referrerPolicy, "no-referrer");
    return new Response(null, { status: 204 });
  } });
  await client.upload(config, songs, sets);
  await assert.rejects(client.upload(config, songs, [{ ...sets[0], entries: [{ songId: "missing" }] }]), /missing song/);
});
