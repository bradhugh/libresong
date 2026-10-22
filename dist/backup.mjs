import { parseChordPro, DEMOS } from "./core.mjs";

export const MAX_BACKUP_BYTES = 150 * 1024 * 1024;
const validOffset = (n) => Number.isInteger(n) && n >= -24 && n <= 24 ? n : 0;
const validCapo = (n) => Number.isInteger(n) && n >= 0 && n <= 12 ? n : 0;
const record = (value) => value && typeof value === "object" && !Array.isArray(value);

export function renameBundledDemo(song) {
  const index = DEMOS.findIndex((raw, i) =>
    song.path === `Practice charts/${i + 1}.cho` &&
    song.raw === raw.replaceAll("LibreSong exercises", "Songstage exercises"));
  return index < 0 ? song : { ...song, ...parseChordPro(DEMOS[index], song.path) };
}

// Explicit fields keep device settings and connection credentials out of every backup.
export function createBackup(songs, setlists) {
  return {
    format: "libresong",
    version: 1,
    exportedAt: new Date().toISOString(),
    songs: songs.map((s) => ({
      id: s.id, raw: s.raw, path: s.path, favorite: !!s.favorite,
      offset: validOffset(s.offset), displayCapo: validCapo(s.displayCapo),
    })),
    setlists: setlists.map((s) => ({
      id: s.id, name: s.name,
      entries: s.entries.map((e) => ({
        songId: e.songId, offset: validOffset(e.offset), displayCapo: validCapo(e.displayCapo),
      })),
    })),
  };
}

export function validateBackup(data) {
  if (!record(data) || !["libresong", "songstage"].includes(data.format) ||
      data.version !== 1 || !Array.isArray(data.songs) || !Array.isArray(data.setlists)) {
    throw new Error("This is not a supported LibreSong backup.");
  }
  const ids = new Set();
  const songs = data.songs.map((s) => {
    if (!record(s) || typeof s.id !== "string" || !s.id || ids.has(s.id) ||
        typeof s.raw !== "string" || typeof s.path !== "string") {
      throw new Error("Backup contains invalid or duplicate song records.");
    }
    if (new TextEncoder().encode(s.raw).byteLength > 2 * 1024 * 1024) {
      throw new Error("A song in this backup is larger than 2 MB.");
    }
    ids.add(s.id);
    return renameBundledDemo({
      ...parseChordPro(s.raw, s.path), id: s.id, favorite: !!s.favorite,
      offset: validOffset(s.offset), displayCapo: validCapo(s.displayCapo),
    });
  });
  const setIds = new Set();
  const setlists = data.setlists.map((s) => {
    if (!record(s) || typeof s.id !== "string" || !s.id || setIds.has(s.id) ||
        typeof s.name !== "string" || !Array.isArray(s.entries)) {
      throw new Error("Backup contains an invalid setlist.");
    }
    setIds.add(s.id);
    return {
      id: s.id, name: s.name.slice(0, 100),
      entries: s.entries.map((e) => {
        if (!record(e) || !ids.has(e.songId)) throw new Error("A setlist refers to a missing song.");
        return { songId: e.songId, offset: validOffset(e.offset), displayCapo: validCapo(e.displayCapo) };
      }),
    };
  });
  return { songs, setlists };
}

export function parseBackup(text) {
  if (new TextEncoder().encode(text).byteLength > MAX_BACKUP_BYTES) {
    throw new Error("Backup is larger than 150 MB.");
  }
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error("The backup is not valid JSON."); }
  return validateBackup(data);
}
