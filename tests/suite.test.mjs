import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, access } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";

test("suite build isolates its manifest and offline shell without changing the standalone app", async () => {
  const root = new URL("../", import.meta.url);
  const originalManifest = await readFile(new URL("dist/manifest.webmanifest", root), "utf8");
  const originalWorker = await readFile(new URL("dist/sw.js", root), "utf8");
  execFileSync(process.execPath, [fileURLToPath(new URL("scripts/build-suite.mjs", root))]);
  const output = new URL("dist-suite/song/", root);
  const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", output), "utf8"));
  assert.equal(manifest.id, "/song/");
  assert.equal(manifest.scope, "/song/");
  assert.equal(manifest.start_url, "/song/");
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith("/song/"));
    await access(new URL(icon.src.slice("/song/".length), output));
  }

  const worker = await readFile(new URL("sw.js", output), "utf8");
  const handlers = {};
  let cachedAssets;
  let cacheName;
  const deleted = [];
  runInNewContext(worker, {
    self: {
      addEventListener: (event, handler) => { handlers[event] = handler; },
      clients: { claim: async () => {} },
    },
    caches: {
      open: async (name) => {
        cacheName = name;
        return { addAll: async (assets) => { cachedAssets = assets; } };
      },
      keys: async () => [cacheName, "libresong-shell-old", "songstage-shell-old", "librelift-cache", "librelog-cache"],
      delete: async (name) => { deleted.push(name); },
    },
  });
  let completion;
  handlers.install({ waitUntil: (promise) => { completion = promise; } });
  await completion;
  assert.ok(!originalWorker.includes(cacheName), "suite cache must differ from standalone cache");
  for (const asset of cachedAssets) {
    const url = new URL(asset, "https://libresuite.app/song/sw.js");
    assert.ok(url.pathname.startsWith("/song/"));
    await access(new URL(url.pathname.slice("/song/".length), output));
  }
  handlers.activate({ waitUntil: (promise) => { completion = promise; } });
  await completion;
  assert.deepEqual(deleted.sort(), ["libresong-shell-old", "songstage-shell-old"]);
  assert.equal(await readFile(new URL("dist/manifest.webmanifest", root), "utf8"), originalManifest);
  assert.equal(await readFile(new URL("dist/sw.js", root), "utf8"), originalWorker);
});
