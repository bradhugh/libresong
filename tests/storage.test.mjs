import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import * as db from "../dist/storage.mjs";
import { validateBackup } from "../dist/backup.mjs";

test("restore atomically retains a recoverable library and device-only credentials", async () => {
  const oldSongs = [{ id: "old", raw: "{title: Original}\n[C]Home", path: "original.cho", favorite: true, offset: 3, displayCapo: 2 }];
  const oldSets = [{ id: "old-set", name: "My set", entries: [{ songId: "old", offset: 1, displayCapo: 4 }] }];
  const credentials = { id: "webdav", url: "https://dav.example.test/music/", username: "user", password: "secret" };
  await db.save("songs", oldSongs);
  await db.save("setlists", oldSets);
  await db.save("settings", [credentials]);
  const nextSongs = [{ id: "new", raw: "{title: New}\n[G]New", path: "new.cho" }];
  await db.restoreLibrary(nextSongs, [], { captureBackup: true });
  assert.deepEqual(await db.all("songs"), nextSongs);
  assert.deepEqual(await db.all("setlists"), []);
  assert.equal(await db.has("settings", "pre-restore-backup"), true);
  assert.deepEqual(await db.readLibrary(), { songs: nextSongs, setlists: [] });
  assert.deepEqual(await db.get("settings", "webdav"), credentials);
  let settings = await db.all("settings");
  assert.deepEqual(settings.find((s) => s.id === "webdav"), credentials);
  const recovery = settings.find((s) => s.id === "pre-restore-backup").backup;
  assert.ok(!JSON.stringify(recovery).includes("secret"));
  const restored = validateBackup(recovery);
  assert.equal(restored.songs[0].offset, 3);
  assert.deepEqual(restored.setlists, oldSets);

  // A write failure rolls back both the replacement and the new checkpoint.
  await assert.rejects(db.restoreLibrary([{ raw: "missing primary key" }], [], { captureBackup: true }));
  assert.deepEqual(await db.all("songs"), nextSongs);
  settings = await db.all("settings");
  assert.deepEqual(settings.find((s) => s.id === "pre-restore-backup").backup, recovery);
  await db.restoreLibrary(restored.songs, restored.setlists, { captureBackup: true });
  assert.equal((await db.all("songs"))[0].id, "old");
  assert.deepEqual(await db.all("setlists"), oldSets);
});
