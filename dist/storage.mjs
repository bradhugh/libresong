// Keep the original database identity so the LibreSong rename preserves existing libraries.
const DB = "songstage-library";
let connection;
export function openDB() {
  return (connection ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      for (const name of ["songs", "setlists", "settings"])
        r.result.createObjectStore(name, { keyPath: "id" });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}
export async function all(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function save(store, items) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, "readwrite");
    for (const item of items) t.objectStore(store).put(item);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () =>
      reject(t.error || new Error("Storage transaction cancelled"));
  });
}
export async function remove(store, id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, "readwrite");
    t.objectStore(store).delete(id);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}
export async function restoreLibrary(songs, setlists) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(["songs", "setlists"], "readwrite");
    for (const name of ["songs", "setlists"]) t.objectStore(name).clear();
    for (const s of songs) t.objectStore("songs").put(s);
    for (const s of setlists) t.objectStore("setlists").put(s);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("Restore cancelled"));
  });
}
