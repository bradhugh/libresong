import {
  parseChordPro,
  filterSongs,
  planImport,
  transpose,
  chordVoicings,
  chordNotes,
  NOTES_SHARP,
  NOTES_FLAT,
  escapeHTML as h,
  renderCommentMarkup,
  DEMOS,
} from "./core.mjs";
import * as db from "./storage.mjs";
import { createBackup, parseBackup, validateBackup, renameBundledDemo, MAX_BACKUP_BYTES } from "./backup.mjs";
import { createWebDavClient } from "./webdav.mjs";
import { THEMES, resolveTheme } from "./themes.mjs";
import { unzipSync, strFromU8 } from "./vendor/fflate.mjs";

const webdav = createWebDavClient();
const $ = (s) => document.querySelector(s);
const icons = {
  music:
    '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',
  library: '<path d="M4 4v16M9 4v16M14 4l6 16"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h.01M3 12h.01M3 18h.01"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L2 9.6l6.2-.9Z"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  expand: '<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7a3.5 3.5 0 0 0-5-5L4 14Z"/>',
  check: '<path d="m5 12 4 4L20 5"/>',
  folder: '<path d="M3 7V4h6l3 3h9v13H3Z"/>',
  up: '<path d="m5 15 7-7 7 7"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1"/>',
};
const icon = (name, cls = "") =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.music}</svg>`;
const button = (action, label, ico, cls = "", extra = "") =>
  `<button class="${cls}" data-action="${action}" ${extra}>${ico ? icon(ico) : ""}${label}</button>`;
const uuid = () => crypto.randomUUID();
let songs = [],
  sets = [],
  prefs = { font: 21, theme: "compline", flats: false, speed: 30 };
let state = {
  view: "library",
  query: "",
  artist: "",
  folder: "",
  favorites: false,
  selected: null,
  setId: null,
  entry: 0,
  mobileReader: false,
  stage: false,
  limit: 120,
};
let pendingRestore = null;
let actionQueue = Promise.resolve();
function enqueue(fn) {
  actionQueue = actionQueue.then(fn).catch(report);
  return actionQueue;
}
let scrolling = false,
  frame,
  lastTime = 0,
  wakeLock = null,
  offlineReady = false,
  toastTimer,
  busy = false;
const selected = () => songs.find((s) => s.id === state.selected);
const currentSet = () => sets.find((s) => s.id === state.setId);
const currentEntry = () =>
  state.view === "setlists" ? currentSet()?.entries[state.entry] : null;
const displaySettings = () =>
  currentEntry() || selected() || { offset: 0, displayCapo: 0 };
const shown = () => filterSongs(songs, state);
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 4200);
}
function report(e) {
  console.error(e);
  toast(e.message || "Something went wrong. Please try again.");
}
async function persistPrefs() {
  await db.save("settings", [{ id: "preferences", ...prefs }]);
}
function closeModal() {
  pendingRestore = null;
  const modal = $("#modal");
  modal.close();
  modal.innerHTML = "";
}
function modal(title, content, cls = "") {
  pendingRestore = null;
  $("#modal").className = cls;
  $("#modal").innerHTML =
    `<div class="modal-head"><h2>${h(title)}</h2>${button("close", "", "close", "icon-button", 'aria-label="Close dialog"')}</div>${content}`;
  $("#modal").showModal();
}
function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function formatKey(s) {
  return s.key || "—";
}
function render() {
  applyTheme();
  document.body.classList.toggle("stage", state.stage);
  document.body.classList.toggle("mobile-reader", state.mobileReader);
  $("#app").innerHTML =
    `<aside class="sidebar"><a class="brand" href="#" data-action="library" aria-label="LibreSong library">${icon("music")}<span>LibreSong</span></a><div class="suite-label">LIBRESUITE</div><div class="sidebar-caption">YOUR SONGBOOK</div><nav aria-label="Main navigation">${button("library", "Library", "library", `nav-button ${state.view === "library" ? "active" : ""}`)}${button("setlists", "Setlists", "list", `nav-button ${state.view === "setlists" ? "active" : ""}`)}</nav><div class="sidebar-rule"></div><div class="sidebar-label">ON THIS DEVICE <span>${songs.length}</span></div><p class="sidebar-hint">A little practice.<br>A great set.</p><div class="sidebar-bottom">${button("import", "Import songs", "plus", "primary import-side")}${button("settings", "Settings & backup", "settings", "nav-button")}<div class="storage-status">${icon(offlineReady ? "check" : "music")}<span>${offlineReady ? "Ready for offline play" : "Stored on this device"}</span></div></div></aside><main class="workspace"><section class="browser-panel" aria-label="Song library"><div class="browser-head"><div class="eyebrow">${state.view === "library" ? "THE COLLECTION" : "READY TO PLAY"}</div><div class="heading-row"><h1>${state.view === "library" ? "Library" : "Setlists"}</h1>${button(state.view === "library" ? "import" : "new-set", "", "plus", "round-button", `aria-label="${state.view === "library" ? "Import songs" : "Create setlist"}"`)}</div><p class="panel-subtitle">${state.view === "library" ? `${songs.length.toLocaleString()} songs · always within reach` : `${sets.length} setlist${sets.length === 1 ? "" : "s"} · find your flow`}</p></div><div id="browser-body">${state.view === "library" ? libraryShell() : setlistsShell()}</div><footer class="browser-footer">${state.view === "library" ? button("new-song", "New song", "edit", "text-button") : button("new-set", "Create a setlist", "plus", "text-button")}<span>LOCAL LIBRARY</span></footer></section><section class="reader-panel" aria-label="Song reader">${reader()}</section></main><nav class="mobile-nav" aria-label="Mobile navigation">${button("library", "Library", "library", state.view === "library" ? "active" : "")}${button("setlists", "Setlists", "list", state.view === "setlists" ? "active" : "")}${button("import", "Import", "plus")}${button("settings", "Settings", "settings")}</nav>`;
  if (state.view === "library") renderSongList();
}
function libraryShell() {
  const artists = [...new Set(songs.map((s) => s.artist))].sort((a, b) =>
    a.localeCompare(b),
  );
  const folders = [...new Set(songs.map((s) => s.folder))].sort();
  return `<div class="library-controls"><label class="search-box">${icon("search")}<input id="search" type="search" aria-label="Search library" placeholder="Search songs, artists, lyrics…" value="${h(state.query)}"><kbd>/</kbd></label><div class="filter-tabs"><button data-action="all-songs" class="${!state.favorites ? "active" : ""}">All songs</button><button data-action="favorites" class="${state.favorites ? "active" : ""}">${icon("star")} Favorites</button></div><div class="filters"><select id="artist" aria-label="Filter by artist"><option value="">All artists</option>${artists.map((a) => `<option ${a === state.artist ? "selected" : ""} value="${h(a)}">${h(a)}</option>`).join("")}</select><select id="source-folder" aria-label="Filter by source folder"><option value="">All folders</option>${folders.map((f) => `<option ${f === state.folder ? "selected" : ""} value="${h(f)}">${h(f)}</option>`).join("")}</select></div></div><div class="list-caption"><span id="result-count"></span><span>KEY</span></div><div id="song-list" class="song-list" role="list"></div>`;
}
function renderSongList() {
  const list = shown();
  $("#result-count").textContent =
    `${list.length.toLocaleString()} SONG${list.length === 1 ? "" : "S"}`;
  $("#song-list").innerHTML = list.length
    ? list
        .slice(0, state.limit)
        .map(
          (s) =>
            `<button role="listitem" class="song-row ${s.id === state.selected ? "selected" : ""}" data-action="open-song" data-id="${h(s.id)}"><span class="song-symbol">${icon(s.favorite ? "star" : "music")}</span><span class="song-info"><strong>${h(s.title)}</strong><span>${h(s.artist)}</span>${s.review || !s.chordCount ? `<small>${s.review ? "Review notes" : ""}${s.review && !s.chordCount ? " · " : ""}${!s.chordCount ? "Lyrics only" : ""}</small>` : ""}</span><span class="key-badge">${h(formatKey(s))}</span></button>`,
        )
        .join("") +
      (list.length > state.limit
        ? button(
            "load-more",
            `Show more (${list.length - state.limit} remaining)`,
            null,
            "load-more",
          )
        : "")
    : `<div class="empty-state small">${icon("search")}<h3>${songs.length ? "No matching songs" : "Your collection starts here"}</h3><p>${songs.length ? "Try another search or clear your filters." : "Import a folder of ChordPro files, or open the practice charts."}</p>${button(songs.length ? "clear-filters" : "import", songs.length ? "Clear filters" : "Import songs", null, "secondary")}${!songs.length ? button("demo", "Try practice charts", null, "text-button") : ""}</div>`;
}
function setlistsShell() {
  return `<div class="setlist-collection">${sets.length ? sets.map((s) => `<button class="set-card ${s.id === state.setId ? "selected" : ""}" data-action="open-set" data-id="${h(s.id)}"><span class="set-art">${icon("list")}</span><span><strong>${h(s.name)}</strong><small>${s.entries.length} song${s.entries.length === 1 ? "" : "s"}</small></span>${icon("chevron")}</button>`).join("") : `<div class="empty-state small">${icon("list")}<h3>Make room for a great set.</h3><p>Gather your songs in playing order. Save a key and capo for each one.</p>${button("new-set", "Create a setlist", "plus", "secondary")}</div>`}</div>${
    currentSet()
      ? `<div class="set-detail"><div class="set-detail-title"><h2>${h(currentSet().name)}</h2>${button("edit-set", "Edit", null, "text-button")}</div>${button("add-to-set", "Add songs", "plus", "secondary full")}<div class="set-entries">${currentSet()
          .entries.map((e, i) => {
            const s = songs.find((s) => s.id === e.songId);
            return `<button class="set-entry ${i === state.entry && state.selected === e.songId ? "selected" : ""}" data-action="open-entry" data-index="${i}"><span class="track-number">${String(i + 1).padStart(2, "0")}</span><span><strong>${h(s?.title || "Missing song")}</strong><small>${h(s?.artist || "Reimport this song")}</small></span><span class="key-badge">${h(s?.key ? transpose(s.key, e.offset || 0, prefs.flats) : "—")}</span></button>`;
          })
          .join("")}</div></div>`
      : ""
  }`;
}
function reader() {
  const song = selected();
  if (!song)
    return `<div class="reader-empty"><span class="empty-record">${icon("music")}</span><div class="eyebrow">PRACTICE. PLAY. REPEAT.</div><h2>Your next song<br>is waiting.</h2><p>Select a song from your library, or bring your collection with you.</p>${button("import", "Import your songs", "upload", "primary")}${songs.length ? "" : button("demo", "Explore with practice charts", null, "text-button")}</div>`;
  const setting = displaySettings();
  const offset = setting.offset || 0,
    capo = setting.displayCapo ?? song.capo;
  const key = song.key ? transpose(song.key, offset, prefs.flats) : null;
  const sounding = key ? transpose(key, capo, prefs.flats) : null;
  return `<header class="reader-header"><div class="reader-context">${button("back-library", "", "back", "icon-button mobile-back", 'aria-label="Back to library"')}<span>${h(state.view === "setlists" && currentSet() ? currentSet().name : "Library")}</span>${icon("chevron")}<span>${h(song.title)}</span></div><div class="reader-actions">${button("favorite", "", "star", `icon-button ${song.favorite ? "is-favorite" : ""}`, `aria-label="${song.favorite ? "Remove favorite" : "Favorite song"}" aria-pressed="${!!song.favorite}"`)}${button("song-menu", "", "settings", "icon-button", 'aria-label="Song options"')}${button("stage", state.stage ? "Exit stage" : "Stage mode", "expand", `stage-button ${state.stage ? "active" : ""}`)}</div></header><div class="reader-controls"><div class="control-group"><span class="control-label">TRANSPOSE</span><div class="stepper">${button("transpose-down", "−", null, "", 'aria-label="Transpose down one semitone"')}<span>${key ? h(key) : `${offset > 0 ? "+" : ""}${offset}`}<small>${key ? "shapes" : "semitones"}</small></span>${button("transpose-up", "+", null, "", 'aria-label="Transpose up one semitone"')}</div></div><div class="control-group"><label class="control-label" for="capo">CAPO</label><select id="capo" aria-label="Capo fret">${Array.from({ length: 13 }, (_, i) => `<option value="${i}" ${i === capo ? "selected" : ""}>${i === 0 ? "None" : `Fret ${i}`}</option>`).join("")}</select></div><div class="control-group font-control"><span class="control-label">TEXT SIZE</span><div class="font-stepper">${button("font-down", "A−", null, "", 'aria-label="Smaller text"')}${button("font-up", "A+", null, "", 'aria-label="Larger text"')}</div></div><div class="sounding-key">${sounding ? `Sounding key <strong>${h(sounding)}</strong>` : "Tap any chord for a diagram"}</div></div><div class="chart-scroll" id="chart-scroll"><article class="chart" style="--chart-size:${prefs.font}px"><div class="chart-heading"><div class="eyebrow">${song.genre ? h(song.genre) : "CHORDS & LYRICS"}</div><h2>${h(song.title)}</h2><p class="chart-artist">${h(song.artist)}${song.tempo ? ` <span>· ${h(song.tempo)} BPM</span>` : ""}</p>${song.subtitle ? `<p>${h(song.subtitle)}</p>` : ""}${song.notes.length ? `<details class="song-notes"><summary>${song.review ? "Review notes" : "Source & chart notes"} <span>${song.notes.length}</span></summary>${song.notes.map((n) => `<p>${renderCommentMarkup(n)}</p>`).join("")}</details>` : ""}</div><div class="chart-lines">${song.lines.map((line) => renderLine(line, offset)).join("")}</div><div class="chart-end">${icon("music")} END OF CHART</div></article></div><footer class="playback"><div class="scroll-controls">${button("scroll", scrolling ? "Pause" : "Autoscroll", scrolling ? "pause" : "play", `scroll-button ${scrolling ? "playing" : ""}`)}<label class="speed-control"><span>Speed</span><input id="speed" aria-label="Autoscroll speed" type="range" min="5" max="100" value="${prefs.speed}"></label></div><div class="song-navigation">${button("previous", "", "back", "icon-button", `aria-label="Previous song" ${navigation().index <= 0 ? "disabled" : ""}`)}<span>${navigation().index + 1} <i>/ ${navigation().ids.length}</i></span>${button("next", "", "chevron", "icon-button", `aria-label="Next song" ${navigation().index >= navigation().ids.length - 1 ? "disabled" : ""}`)}</div></footer>`;
}
function renderLine(line, offset) {
  if (line.type === "blank") return '<div class="line-break"></div>';
  if (line.type === "section")
    return `<h3 class="section-label">${h(line.text)}</h3>`;
  if (line.type === "warning")
    return `<div class="chart-warning">${h(line.text)}</div>`;
  if (line.type === "key")
    return `<div class="chart-comment">Key change: ${h(transpose(line.text, offset, prefs.flats))}</div>`;
  if (line.type === "comment")
    return `<div class="chart-comment">${renderCommentMarkup(line.text)}</div>`;
  if (line.type === "tab")
    return `<pre class="tab-line">${h(line.text) || " "}</pre>`;
  return `<div class="lyric-line ${line.parts.some((p) => p.chord) ? "has-chords" : ""}">${line.parts.map((p) => `<span class="chord-phrase">${p.chord ? `<button class="chord" data-action="chord" data-chord="${h(transpose(p.chord, offset, prefs.flats))}" aria-label="Show ${h(transpose(p.chord, offset, prefs.flats))} chord diagram">${h(transpose(p.chord, offset, prefs.flats))}</button>` : '<span class="chord-spacer"></span>'}<span class="lyric">${h(p.text) || "\u00a0"}</span></span>`).join("")}</div>`;
}
function renderReader(keepScroll = false) {
  const el = $("#chart-scroll"),
    pos = el?.scrollTop || 0;
  $(".reader-panel").innerHTML = reader();
  if (keepScroll && $("#chart-scroll")) $("#chart-scroll").scrollTop = pos;
}
function navigation() {
  const ids =
    state.view === "setlists" && currentSet()
      ? currentSet().entries.map((e) => e.songId)
      : shown().map((s) => s.id);
  return {
    ids,
    index:
      state.view === "setlists" ? state.entry : ids.indexOf(state.selected),
  };
}
function openSong(id, entry) {
  stopScroll();
  state.selected = id;
  state.mobileReader = true;
  if (entry !== undefined) state.entry = entry;
  render();
  if (state.stage) acquireWakeLock();
}
function goNext(step) {
  const n = navigation();
  const target = n.index + step;
  if (target >= 0 && target < n.ids.length)
    openSong(n.ids[target], state.view === "setlists" ? target : undefined);
}
async function changeSetting(key, value) {
  const setting = displaySettings();
  const changed = { ...setting, [key]: value };
  if (currentEntry()) {
    const set = currentSet();
    const entries = set.entries.map((e, i) =>
      i === state.entry ? changed : e,
    );
    await db.save("setlists", [{ ...set, entries }]);
    set.entries = entries;
    $("#browser-body").innerHTML = setlistsShell();
  } else {
    await db.save("songs", [changed]);
    songs = songs.map((s) => (s.id === changed.id ? changed : s));
  }
  renderReader(true);
}
async function acquireWakeLock() {
  try {
    if ("wakeLock" in navigator && !wakeLock)
      wakeLock = await navigator.wakeLock.request("screen");
    wakeLock?.addEventListener("release", () => (wakeLock = null));
  } catch {}
}
function stopScroll() {
  scrolling = false;
  cancelAnimationFrame(frame);
  lastTime = 0;
}
function toggleScroll() {
  if (scrolling) {
    stopScroll();
    renderReader(true);
    return;
  }
  if (!$("#chart-scroll")) return;
  scrolling = true;
  renderReader(true);
  acquireWakeLock();
  lastTime = performance.now();
  let position = $("#chart-scroll").scrollTop;
  let lastApplied = position;
  function step(now) {
    const el = $("#chart-scroll");
    if (!scrolling || !el) return;
    const delta = Math.min(now - lastTime, 100);
    lastTime = now;
    if (Math.abs(el.scrollTop - lastApplied) > 2) position = el.scrollTop;
    position += (prefs.speed * delta) / 1000;
    el.scrollTop = position;
    lastApplied = el.scrollTop;
    if (el.scrollTop >= el.scrollHeight - el.clientHeight - 1) {
      stopScroll();
      renderReader(true);
      return;
    }
    frame = requestAnimationFrame(step);
  }
  frame = requestAnimationFrame(step);
}
function importDialog() {
  modal(
    "Bring your songs.",
    `<p class="modal-intro">Import ChordPro files from your device. Your collection stays here, ready to play offline.</p><div class="import-options">${button("choose-folder", `<strong>Choose a folder</strong><span>Include all subfolders · best on Mac</span>`, "folder", "import-option")}${button("choose-files", `<strong>Choose files or a ZIP</strong><span>ChordPro files · handy on iPad and Android</span>`, "upload", "import-option")}</div><div class="import-note">Supports .cho, .chordpro, .chopro, .crd, .pro and .txt. Exact duplicates are skipped; changed files at the same path are updated.</div><p class="muted">Already have a LibreSong backup? ${button("choose-backup", "Restore a library", null, "inline-button")}</p>`,
  );
}
async function importFiles(files) {
  if (busy) return;
  busy = true;
  stopScroll();
  if ($("#modal").open) closeModal();
  modal(
    "Importing your songs…",
    '<p id="import-progress" role="status">Reading files…</p><progress id="import-bar" max="100" value="0"></progress>',
  );
  const incoming = [],
    errors = [];
  let ignored = 0;
  let totalBytes = 0;
  const maxFile = 2 * 1024 * 1024,
    maxTotal = 150 * 1024 * 1024;
  try {
    const readOne = (path, raw) => {
      if (
        !/\.(cho|chordpro|chopro|crd|pro|txt)$/i.test(path) ||
        path.startsWith("__MACOSX/") ||
        path.split("/").some((p) => p.startsWith("."))
      ) {
        ignored++;
        return;
      }
      if (!raw.trim()) {
        errors.push(path + ": empty file");
        return;
      }
      if (raw.includes("\0")) {
        errors.push(path + ": not a text file");
        return;
      }
      if (raw.length > maxFile) {
        errors.push(path + ": larger than 2 MB");
        return;
      }
      incoming.push(parseChordPro(raw, path));
    };
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const path = f.webkitRelativePath || f.name;
      totalBytes += f.size;
      if (totalBytes > maxTotal)
        throw new Error(
          "This import is over 150 MB. Please import smaller batches.",
        );
      try {
        if (/\.zip$/i.test(f.name)) {
          const archive = unzipSync(new Uint8Array(await f.arrayBuffer()), {
            filter: (file) => {
              if (file.originalSize > maxFile) {
                errors.push(file.name + ": larger than 2 MB");
                return false;
              }
              if (totalBytes + file.originalSize > maxTotal)
                throw new Error(
                  "Unpacked ZIP is too large. Please use smaller batches.",
                );
              totalBytes += file.originalSize;
              return /\.(cho|chordpro|chopro|crd|pro|txt)$/i.test(file.name);
            },
          });
          for (const [name, data] of Object.entries(archive))
            readOne(name, strFromU8(data));
        } else if (f.size > maxFile) errors.push(path + ": larger than 2 MB");
        else readOne(path, await f.text());
      } catch (e) {
        errors.push(path + ": " + e.message);
      }
      if (i % 20 === 0) {
        const p = $("#import-progress");
        if (p) p.textContent = `Reading ${i + 1} of ${files.length} files…`;
        if ($("#import-bar"))
          $("#import-bar").value = Math.round(((i + 1) / files.length) * 85);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    const result = planImport(songs, incoming);
    await db.save("songs", result.changed);
    songs = result.songs;
    state.query = "";
    state.artist = "";
    state.folder = "";
    state.favorites = false;
    state.view = "library";
    state.mobileReader = false;
    state.limit = 120;
    if (!selected() && songs.length) state.selected = songs[0].id;
    render();
    modal(
      "Your songs are in.",
      `<div class="import-summary"><div><strong>${result.added}</strong><span>added</span></div><div><strong>${result.updated}</strong><span>updated</span></div><div><strong>${result.skipped}</strong><span>duplicates skipped</span></div></div><p class="muted">${ignored ? `${ignored} unsupported files ignored. ` : ""}${songs.length.toLocaleString()} songs in your library.</p>${
        errors.length
          ? `<details class="import-errors"><summary>${errors.length} file${errors.length === 1 ? "" : "s"} could not be imported</summary>${errors
              .slice(0, 100)
              .map((e) => `<p>${h(e)}</p>`)
              .join("")}</details>`
          : ""
      }${button("close", "Open library", "check", "primary full")}`,
    );
    try {
      await navigator.storage?.persist?.();
    } catch {}
  } catch (e) {
    closeModal();
    report(e);
  } finally {
    busy = false;
    $("#files").value = "";
    $("#folder").value = "";
  }
}
function setDialog() {
  modal(
    "Create a setlist",
    `<form id="new-set-form"><label class="field-label" for="set-name">Setlist name</label><input id="set-name" maxlength="100" placeholder="Friday night, morning practice…" required autofocus><p class="muted">Put your songs in order, then set a key and capo for each one.</p><button class="primary full" type="submit">Create setlist</button></form>`,
  );
  $("#set-name").focus();
}
function editSetDialog() {
  const set = currentSet();
  if (!set) return;
  modal(
    "Edit setlist",
    `<form id="rename-set-form"><label class="field-label" for="set-name">Name</label><div class="inline-form"><input id="set-name" value="${h(set.name)}" maxlength="100" required><button type="submit" class="secondary">Save</button></div></form><div class="reorder-list">${set.entries.map((e, i) => `<div class="reorder-row"><span class="track-number">${i + 1}</span><strong>${h(songs.find((s) => s.id === e.songId)?.title || "Missing song")}</strong>${button("entry-up", "", "up", "icon-button", `data-index="${i}" aria-label="Move song up" ${i === 0 ? "disabled" : ""}`)}${button("entry-down", "", "down", "icon-button", `data-index="${i}" aria-label="Move song down" ${i === set.entries.length - 1 ? "disabled" : ""}`)}${button("entry-remove", "", "close", "icon-button", `data-index="${i}" aria-label="Remove song from setlist"`)}</div>`).join("")}</div><div class="modal-footer">${button("delete-set", "Delete setlist", "trash", "danger text-button")}${button("close", "Done", null, "primary")}</div>`,
  );
}
function addToSetDialog() {
  if (!currentSet()) return;
  modal(
    `Add to ${currentSet().name}`,
    `<label class="search-box">${icon("search")}<input id="set-search" type="search" placeholder="Find a song…" aria-label="Find songs to add"></label><div id="add-song-results" class="add-song-results"></div><div class="modal-footer"><span class="muted" id="added-count"></span>${button("close", "Done", null, "primary")}</div>`,
  );
  renderAddResults("");
  $("#set-search").focus();
}
function renderAddResults(query) {
  const set = currentSet();
  const list = filterSongs(songs, { query });
  $("#add-song-results").innerHTML =
    list
      .slice(0, 100)
      .map(
        (s) =>
          `<button data-action="add-song" data-id="${h(s.id)}" class="add-song-row"><span><strong>${h(s.title)}</strong><small>${h(s.artist)}</small></span>${icon(set.entries.some((e) => e.songId === s.id) ? "check" : "plus")}</button>`,
      )
      .join("") || '<p class="muted">No matching songs.</p>';
  $("#added-count").textContent =
    `${set.entries.length} songs in this setlist${list.length > 100 ? " · refine your search for more" : ""}`;
}
function applyTheme() {
  const theme = THEMES.find((theme) => theme.id === prefs.theme) || THEMES[1];
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]').content = theme.background;
  try {
    localStorage.setItem("libresong-theme", theme.id);
  } catch {
    /* IndexedDB remains authoritative. */
  }
}
function themePicker() {
  return `<fieldset class="theme-picker"><legend>LibreSuite themes</legend><div class="theme-options">${THEMES.map((theme) => `<label class="theme-card" style="--preview-bg:${theme.background};--preview-accent:${theme.accent};--preview-border:${theme.border}"><input type="radio" id="theme-${theme.id}" name="theme" value="${theme.id}" aria-label="${theme.name}" ${prefs.theme === theme.id ? "checked" : ""}><span class="theme-swatch" aria-hidden="true"></span><strong>${theme.name}</strong><small>${theme.description}</small></label>`).join("")}</div></fieldset>`;
}
async function settingsDialog() {
  const recovery = await db.has("settings", "pre-restore-backup");
  modal(
    "Make it yours.",
    `${themePicker()}<div class="setting-row"><span><strong>Prefer flats when transposing</strong><small>Show B♭ instead of A♯, for example.</small></span><input id="prefer-flats" type="checkbox" role="switch" aria-label="Prefer flats" ${prefs.flats ? "checked" : ""}></div><hr><h3>Your library, on your devices.</h3><p class="muted">Songs are saved in this browser on this device. Export a file or use WebDAV to back up your library, setlists and playing keys. Backups and restores are manual.</p><div class="button-row">${button("backup", "Export backup", "download", "secondary")}${button("choose-backup", "Restore backup", "upload", "secondary")}${button("webdav", "WebDAV backup", "folder", "secondary")}</div>${recovery ? `<p class="muted">A copy of your library from before the last restore is saved on this device.</p>${button("recover-library", "Recover previous library", "back", "text-button")}` : ""}<hr><h3>Install LibreSong</h3><p class="muted">On iPad, open in Safari and choose Share → Add to Home Screen. On Android, use Chrome’s Install app or Add to Home screen. On Mac, use Safari’s Add to Dock or Chrome’s Install option.</p><p class="muted">Open the app online once before going offline. Browser data can be cleared by your device; keep a backup of your collection.</p><div class="storage-detail">${offlineReady ? "✓ App saved for offline use" : "App offline cache is preparing or unavailable"} · ${songs.length} songs stored</div><hr>${button("demo", "Add practice charts", "music", "text-button")}<p class="app-identity">LibreSong<span>Part of LibreSuite</span></p>`,
  );
}
function backup() {
  download(
    "libresong-backup-" + new Date().toISOString().slice(0, 10) + ".json",
    JSON.stringify(createBackup(songs, sets), null, 2),
  );
  toast("Backup exported. Keep a copy on another device.");
}
async function readBackup(file) {
  if (!file) return;
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error("Backup is larger than 150 MB.");
    previewRestore(parseBackup(await file.text()));
  } catch (error) {
    report(error);
  } finally {
    $("#backup-file").value = "";
  }
}

function previewRestore({ songs: nextSongs, setlists: nextSets }) {
  modal(
    "Restore this library?",
    `<p>This backup contains <strong>${nextSongs.length} songs</strong> and <strong>${nextSets.length} setlists</strong>.</p><p>Restoring replaces the ${songs.length} songs and ${sets.length} setlists on this device. A recovery copy of your current library will be saved first. Connection settings stay on this device.</p><div class="button-row">${button("backup", "Export current library", "download", "secondary")}<button id="confirm-restore" data-action="confirm-restore" class="primary">Replace & restore</button></div>`,
  );
  pendingRestore = { songs: nextSongs, setlists: nextSets };
}

async function confirmRestore() {
  if (!pendingRestore) return;
  const { songs: nextSongs, setlists: nextSets } = pendingRestore;
  $("#confirm-restore").disabled = true;
  busy = true;
  try {
    await db.restoreLibrary(nextSongs, nextSets, { captureBackup: true });
    songs = nextSongs;
    sets = nextSets;
    stopScroll();
    state = {
      ...state, view: "library", query: "", artist: "", folder: "", favorites: false,
      selected: songs[0]?.id || null, setId: null, entry: 0, mobileReader: false,
    };
    closeModal();
    render();
    toast("Library restored. Your previous library is available in Settings & backup.");
  } catch (error) {
    report(error);
    if ($("#confirm-restore")) $("#confirm-restore").disabled = false;
  } finally {
    busy = false;
  }
}

async function webdavDialog(edit = false, message = "") {
  const config = await db.get("settings", "webdav");
  const connected = config?.url && !edit;
  modal("WebDAV backup", `
    <p class="muted">Keep a copy of your songs, setlists and playing keys on your WebDAV server. Backups and restores are manual.</p>
    ${connected ? `
      <div class="storage-detail webdav-endpoint"><strong>Connected</strong><br>${h(config.url)}<br>Last backup from this device: ${config.lastBackup ? h(new Date(config.lastBackup).toLocaleString()) : "Never"}</div>
      <p class="muted">Back Up Now replaces libresong_backup.json in this folder. Restore shows a preview before replacing your local library.</p>
      <div class="button-row">${button("webdav-upload", "Back Up Now", "upload", "primary")}${button("webdav-download", "Restore Backup", "download", "secondary")}</div>
      <div class="button-row">${button("webdav-edit", "Change connection", null, "text-button")}${button("webdav-disconnect", "Clear connection", null, "text-button")}</div>` : `
      <div class="webdav-fields">
        <label for="webdav-url">WebDAV folder URL</label>
        <input id="webdav-url" type="url" autocomplete="url" placeholder="https://cloud.example.com/remote.php/dav/files/you/LibreSong/" value="${h(config?.url || "")}">
        <label for="webdav-username">Username</label>
        <input id="webdav-username" autocomplete="username" value="${h(config?.username || "")}">
        <label for="webdav-password">App password / token</label>
        <input id="webdav-password" type="password" autocomplete="current-password">
      </div>
      <p class="muted">Use an existing folder. Your server must allow browser connections from this app’s address (CORS).</p>
      ${button("webdav-connect", "Test & save connection", null, "primary")}
      ${config?.url ? button("webdav", "Cancel changes", null, "text-button") : ""}`}
    <p id="webdav-status" role="status" aria-live="polite">${h(message)}</p>
    <p class="muted">Credentials are saved in this browser on this device and are never included in backups. Clearing the connection leaves your local library and server backup intact.</p>
  `);
}

async function webdavAction(action) {
  const status = $("#webdav-status");
  const config = action === "webdav-connect" ? {
    url: $("#webdav-url").value, username: $("#webdav-username").value,
    password: $("#webdav-password").value,
  } : await db.get("settings", "webdav");
  const controls = [...$("#modal").querySelectorAll("button, input")];
  controls.forEach((control) => { control.disabled = true; });
  busy = true;
  status.textContent = action === "webdav-connect" ? "Testing connection…" : action === "webdav-upload" ? "Backing up…" : "Downloading and validating backup…";
  try {
    if (action === "webdav-connect") {
      const checked = await webdav.testConnection(config);
      await db.save("settings", [{ id: "webdav", ...checked }]);
      await webdavDialog(false, "Connection tested and saved.");
    } else if (action === "webdav-upload") {
      const { songs: currentSongs, setlists: currentSets } = await db.readLibrary();
      await webdav.upload(config, currentSongs, currentSets);
      await db.save("settings", [{ ...config, lastBackup: new Date().toISOString() }]);
      await webdavDialog(false, "Backup saved to WebDAV.");
    } else {
      previewRestore(await webdav.download(config));
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy = false;
    controls.forEach((control) => { control.disabled = false; });
  }
}

function songOptions() {
  modal(
    "Song options",
    `<div class="menu-options">${button("edit-song", "Edit ChordPro", "edit", "menu-button")}${button("export-song", "Export ChordPro", "download", "menu-button")}${button("print", "Print chart / save PDF", "download", "menu-button")}${button("add-current", "Add to a setlist", "list", "menu-button")}${button("reset-key", "Reset original key and capo", "music", "menu-button")}${button("delete-song", "Remove from this device", "trash", "menu-button danger")}</div>`,
  );
}
function editSong(isNew = false) {
  const s = isNew ? null : selected();
  modal(
    isNew ? "Write a song" : "Edit ChordPro",
    `<form id="editor-form" data-new="${isNew}"><p class="muted">Put chords in brackets: [G]Hello [C]world. Your original file on disk stays unchanged.</p><textarea id="song-source" aria-label="ChordPro source" spellcheck="false" required>${h(s?.raw || "{title: Untitled song}\n{artist: Your name}\n{key: G}\n\n[G]Start your song here…")}</textarea><div class="modal-footer"><span class="muted">${s ? "Saved to this device" : "A new song in your library"}</span><button type="submit" class="primary">Save song</button></div></form>`,
    "editor-modal",
  );
}
function chordDiagram(chord, index = 0) {
  const custom = !displaySettings().offset && selected()?.definitions?.[chord];
  const shapes = custom
    ? [
        custom,
        ...chordVoicings(chord).filter((f) => f.join() !== custom.join()),
      ]
    : chordVoicings(chord);
  const notes = chordNotes(chord);
  const frets = shapes[index];
  let diagram = "";
  if (frets) {
    const pos = frets.filter((f) => f > 0);
    const min = Math.min(...pos);
    const base = Math.max(...pos) <= 4 ? 1 : min;
    const x = (i) => 45 + i * 34,
      y = (f) => 72 + (f - base + 0.5) * 35;
    diagram = `<svg class="fretboard" viewBox="0 0 260 280" role="img" aria-label="${h(chord)} guitar fingering: ${frets.map((f, i) => ["low E", "A", "D", "G", "B", "high E"][i] + (f < 0 ? " muted" : f === 0 ? " open" : " fret " + f)).join(", ")}">${[0, 1, 2, 3, 4].map((i) => `<line x1="45" y1="${72 + i * 35}" x2="215" y2="${72 + i * 35}" stroke="currentColor" stroke-width="${i === 0 && base === 1 ? 5 : 1.3}" opacity=".55"/>`).join("")}${frets.map((f, i) => `<line x1="${x(i)}" y1="72" x2="${x(i)}" y2="212" stroke="currentColor" stroke-width="1.3" opacity=".55"/>${f < 1 ? `<text x="${x(i)}" y="55" text-anchor="middle" fill="currentColor" font-size="19">${f < 0 ? "×" : "○"}</text>` : `<circle cx="${x(i)}" cy="${y(f)}" r="12" fill="currentColor"/>`}<text x="${x(i)}" y="244" fill="currentColor" font-size="14" text-anchor="middle">${["E", "A", "D", "G", "B", "e"][i]}</text>`).join("")}${base > 1 ? `<text x="12" y="94" fill="currentColor" font-size="14">${base}fr</text>` : ""}</svg>`;
  }
  modal(
    chord,
    `<div class="chord-dialog"><div class="eyebrow">GUITAR · STANDARD TUNING</div>${diagram || '<p class="muted">No verified fingering is available for this chord yet. The chart keeps its original notation.</p>'}${notes ? `<p class="chord-notes">${notes.notes.map((n) => h((prefs.flats ? NOTES_FLAT : NOTES_SHARP)[n])).join(" · ")}</p>` : ""}${frets ? `<p class="muted">○ Open string · × Don’t play<br>Dots show where to fret; finger numbers are not prescribed.</p><div class="voicing-nav">${button("voicing", "", "back", "icon-button", `data-chord="${h(chord)}" data-index="${index - 1}" aria-label="Previous fingering" ${index === 0 ? "disabled" : ""}`)}<span>Shape ${index + 1} of ${shapes.length}</span>${button("voicing", "", "chevron", "icon-button", `data-chord="${h(chord)}" data-index="${index + 1}" aria-label="Next fingering" ${index >= shapes.length - 1 ? "disabled" : ""}`)}</div>` : ""}${(displaySettings().displayCapo || 0) > 0 ? `<p class="muted">With capo ${displaySettings().displayCapo}, frets are relative to the capo.</p>` : ""}</div>`,
    "chord-modal",
  );
}
async function addDemos() {
  const incoming = DEMOS.map((s, i) =>
    parseChordPro(s, `Practice charts/${i + 1}.cho`),
  );
  const result = planImport(songs, incoming);
  await db.save("songs", result.changed);
  songs = result.songs;
  state.view = "library";
  state.query = "";
  state.artist = "";
  state.folder = "";
  state.favorites = false;
  state.selected =
    songs.find((s) => s.path === "Practice charts/1.cho")?.id || songs[0]?.id;
  closeModal();
  render();
  toast("Practice charts are ready.");
}
async function handleAction(action, el) {
  if (busy) return;
  switch (action) {
    case "close":
      closeModal();
      break;
    case "library":
      stopScroll();
      state.view = "library";
      state.mobileReader = false;
      state.stage = false;
      releaseWakeLock();
      render();
      break;
    case "setlists":
      stopScroll();
      state.view = "setlists";
      state.mobileReader = false;
      state.stage = false;
      releaseWakeLock();
      if (currentSet()?.entries.length) {
        state.entry = 0;
        state.selected = currentSet().entries[0].songId;
      } else state.selected = null;
      render();
      break;
    case "open-song":
      openSong(el.dataset.id);
      break;
    case "back-library":
      stopScroll();
      state.mobileReader = false;
      state.stage = false;
      releaseWakeLock();
      render();
      break;
    case "all-songs":
      state.favorites = false;
      state.limit = 120;
      render();
      break;
    case "favorites":
      state.favorites = true;
      state.limit = 120;
      render();
      break;
    case "clear-filters":
      state.query = "";
      state.artist = "";
      state.folder = "";
      state.favorites = false;
      state.limit = 120;
      render();
      break;
    case "load-more":
      state.limit += 120;
      renderSongList();
      break;
    case "favorite": {
      const s = selected();
      const updated = { ...s, favorite: !s.favorite };
      await db.save("songs", [updated]);
      songs = songs.map((x) => (x.id === s.id ? updated : x));
      renderReader(true);
      if (state.view === "library") renderSongList();
      break;
    }
    case "import":
      importDialog();
      break;
    case "choose-folder":
      $("#folder").click();
      break;
    case "choose-files":
      $("#files").click();
      break;
    case "choose-backup":
      $("#backup-file").click();
      break;
    case "backup":
      backup();
      break;
    case "settings":
      await settingsDialog();
      break;
    case "webdav":
    case "webdav-edit":
      await webdavDialog(action === "webdav-edit");
      break;
    case "webdav-connect":
    case "webdav-upload":
    case "webdav-download":
      await webdavAction(action);
      break;
    case "webdav-disconnect":
      await db.remove("settings", "webdav");
      await webdavDialog(false, "Connection cleared from this device.");
      break;
    case "confirm-restore":
      await confirmRestore();
      break;
    case "recover-library": {
      const recovery = await db.get("settings", "pre-restore-backup");
      if (!recovery) throw new Error("No recovery copy is available.");
      previewRestore(validateBackup(recovery.backup));
      break;
    }
    case "demo":
      await addDemos();
      break;
    case "transpose-up":
    case "transpose-down":
      await changeSetting(
        "offset",
        Math.max(
          -24,
          Math.min(
            24,
            (displaySettings().offset || 0) +
              (action === "transpose-up" ? 1 : -1),
          ),
        ),
      );
      break;
    case "font-up":
    case "font-down":
      prefs.font = Math.max(
        16,
        Math.min(40, prefs.font + (action === "font-up" ? 2 : -2)),
      );
      await persistPrefs();
      renderReader(true);
      break;
    case "reset-key":
      await changeSetting("offset", 0);
      await changeSetting("displayCapo", selected().capo);
      closeModal();
      break;
    case "scroll":
      toggleScroll();
      break;
    case "previous":
      goNext(-1);
      break;
    case "next":
      goNext(1);
      break;
    case "stage":
      state.stage = !state.stage;
      document.body.classList.toggle("stage", state.stage);
      if (state.stage) acquireWakeLock();
      else releaseWakeLock();
      renderReader(true);
      break;
    case "chord":
      chordDiagram(el.dataset.chord);
      break;
    case "voicing":
      chordDiagram(el.dataset.chord, +el.dataset.index);
      break;
    case "new-set":
      setDialog();
      break;
    case "open-set": {
      stopScroll();
      state.setId = el.dataset.id;
      state.entry = 0;
      state.selected = currentSet()?.entries[0]?.songId || null;
      render();
      break;
    }
    case "open-entry":
      openSong(
        currentSet().entries[+el.dataset.index].songId,
        +el.dataset.index,
      );
      break;
    case "edit-set":
      editSetDialog();
      break;
    case "add-to-set":
      addToSetDialog();
      break;
    case "add-song": {
      const s = songs.find((s) => s.id === el.dataset.id);
      const set = currentSet();
      const updated = {
        ...set,
        entries: [
          ...set.entries,
          {
            songId: s.id,
            offset: s.offset || 0,
            displayCapo: s.displayCapo ?? s.capo,
          },
        ],
      };
      await db.save("setlists", [updated]);
      Object.assign(set, updated);
      const query = $("#set-search").value;
      renderAddResults(query);
      render();
      break;
    }
    case "entry-up":
    case "entry-down":
    case "entry-remove": {
      const set = currentSet();
      const entries = [...set.entries];
      const i = +el.dataset.index;
      const active = entries[state.entry];
      if (action === "entry-remove") entries.splice(i, 1);
      else {
        const j = i + (action === "entry-up" ? -1 : 1);
        if (j >= 0 && j < entries.length)
          [entries[i], entries[j]] = [entries[j], entries[i]];
      }
      await db.save("setlists", [{ ...set, entries }]);
      set.entries = entries;
      state.entry = Math.max(0, entries.indexOf(active));
      state.selected = entries[state.entry]?.songId || null;
      render();
      editSetDialog();
      break;
    }
    case "delete-set": {
      const set = currentSet();
      modal(
        "Delete this setlist?",
        `<p>Remove “${h(set.name)}”? Your songs will remain in the library.</p><button id="confirm-delete-set" class="danger-button">Delete setlist</button>`,
      );
      $("#confirm-delete-set").onclick = async () => {
        $("#confirm-delete-set").disabled = true;
        try {
          await db.remove("setlists", set.id);
          sets = sets.filter((s) => s.id !== set.id);
          state.setId = null;
          state.selected = null;
          closeModal();
          render();
        } catch (e) {
          report(e);
        }
      };
      break;
    }
    case "song-menu":
      songOptions();
      break;
    case "new-song":
      editSong(true);
      break;
    case "edit-song":
      editSong();
      break;
    case "export-song":
      download(
        selected().title.replace(/[^\w .-]/g, "_") + ".cho",
        selected().raw,
        "text/plain",
      );
      break;
    case "print":
      closeModal();
      stopScroll();
      window.print();
      break;
    case "add-current":
      modal(
        "Add to a setlist",
        `<div class="menu-options">${sets.map((s) => button("quick-add", h(s.name), "list", "menu-button", `data-id="${h(s.id)}"`)).join("") || "<p>Create a setlist first, then add songs to it.</p>"}${button("new-set", "Create a setlist", "plus", "secondary")}</div>`,
      );
      break;
    case "quick-add": {
      const set = sets.find((s) => s.id === el.dataset.id),
        s = selected();
      const entries = [
        ...set.entries,
        {
          songId: s.id,
          offset: displaySettings().offset || 0,
          displayCapo: displaySettings().displayCapo ?? s.capo,
        },
      ];
      await db.save("setlists", [{ ...set, entries }]);
      set.entries = entries;
      closeModal();
      toast("Added to " + set.name);
      break;
    }
    case "delete-song": {
      const s = selected();
      const usage = sets.filter((set) =>
        set.entries.some((e) => e.songId === s.id),
      );
      modal(
        "Remove this song?",
        `<p>Remove “${h(s.title)}” from this device? ${usage.length ? "It will also be removed from " + usage.length + " setlists." : ""} Your file on disk is unchanged.</p><button id="confirm-delete-song" class="danger-button">Remove song</button>`,
      );
      $("#confirm-delete-song").onclick = async () => {
        $("#confirm-delete-song").disabled = true;
        try {
          const nextSets = sets.map((set) => ({
            ...set,
            entries: set.entries.filter((e) => e.songId !== s.id),
          }));
          await db.restoreLibrary(
            songs.filter((x) => x.id !== s.id),
            nextSets,
          );
          songs = songs.filter((x) => x.id !== s.id);
          sets = nextSets;
          state.selected = null;
          state.entry = 0;
          closeModal();
          render();
        } catch (e) {
          report(e);
        }
      };
      break;
    }
  }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  e.preventDefault();
  enqueue(() => handleAction(el.dataset.action, el));
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    state.query = e.target.value;
    state.limit = 120;
    renderSongList();
  }
  if (e.target.id === "set-search") renderAddResults(e.target.value);
  if (e.target.id === "speed") prefs.speed = +e.target.value;
});
document.addEventListener("change", (e) => {
  const target = {
    id: e.target.id,
    value: e.target.value,
    checked: e.target.checked,
    files: e.target.files ? [...e.target.files] : [],
  };
  enqueue(async () => {
    try {
      switch (target.id) {
        case "artist":
          state.artist = target.value;
          state.limit = 120;
          renderSongList();
          break;
        case "source-folder":
          state.folder = target.value;
          state.limit = 120;
          renderSongList();
          break;
        case "capo":
          await changeSetting("displayCapo", +target.value);
          break;
        case "speed":
          await persistPrefs();
          break;
        case "theme-lauds":
        case "theme-compline":
        case "theme-vigil":
          if (!THEMES.some((theme) => theme.id === target.value)) break;
          prefs.theme = target.value;
          await persistPrefs();
          applyTheme();
          break;
        case "prefer-flats":
          prefs.flats = target.checked;
          await persistPrefs();
          render();
          break;
        case "files":
        case "folder":
          if (target.files.length) await importFiles([...target.files]);
          break;
        case "backup-file":
          await readBackup(target.files[0]);
          break;
      }
    } catch (err) {
      report(err);
    }
  });
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  enqueue(async () => {
    try {
      if (e.target.id === "new-set-form") {
        const name = $("#set-name").value.trim();
        if (!name) return;
        const set = { id: uuid(), name, entries: [] };
        await db.save("setlists", [set]);
        sets.push(set);
        state.view = "setlists";
        state.setId = set.id;
        state.selected = null;
        state.mobileReader = false;
        render();
        addToSetDialog();
      }
      if (e.target.id === "rename-set-form") {
        const name = $("#set-name").value.trim();
        if (!name) return;
        const set = currentSet();
        await db.save("setlists", [{ ...set, name }]);
        set.name = name;
        render();
        toast("Setlist renamed.");
      }
      if (e.target.id === "editor-form") {
        const raw = $("#song-source").value;
        if (!raw.trim()) return;
        const isNew = e.target.dataset.new === "true";
        const old = isNew ? null : selected();
        const parsed = parseChordPro(
          raw,
          old?.path || `My songs/${uuid()}.cho`,
        );
        const s = {
          ...parsed,
          id: old?.id || uuid(),
          favorite: old?.favorite || false,
          offset: old?.offset || 0,
          displayCapo: old?.displayCapo ?? parsed.capo,
        };
        await db.save("songs", [s]);
        songs = isNew
          ? [...songs, s]
          : songs.map((x) => (x.id === s.id ? s : x));
        state.selected = s.id;
        if (isNew) {
          state.view = "library";
          state.query = "";
          state.artist = "";
          state.folder = "";
          state.favorites = false;
        }
        closeModal();
        render();
        toast("Song saved.");
      }
    } catch (err) {
      report(err);
    }
  });
});
document.addEventListener("keydown", (e) => {
  if (
    $("#modal").open ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)
  )
    return;
  if (e.key === "/") {
    e.preventDefault();
    $("#search")?.focus();
  }
  if (e.key === "Escape" && state.stage) {
    state.stage = false;
    releaseWakeLock();
    render();
  }
  if (selected()) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      enqueue(() => goNext(1));
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      enqueue(() => goNext(-1));
    }
    if (e.code === "Space" && e.target.tagName !== "BUTTON") {
      e.preventDefault();
      toggleScroll();
    }
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopScroll();
    releaseWakeLock();
    renderReader(true);
  } else if (state.stage) acquireWakeLock();
});
$("#modal").addEventListener("click", (e) => {
  if (e.target === $("#modal") && !busy) closeModal();
});
$("#modal").addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
window.addEventListener("online", () =>
  toast("Back online. Your songs are still on this device."),
);
window.addEventListener("offline", () =>
  toast(
    offlineReady
      ? "Offline. Your library is ready to play."
      : "Offline. Keep this tab open to keep playing.",
  ),
);

async function init() {
  try {
    [songs, sets] = await Promise.all([db.all("songs"), db.all("setlists")]);
    const saved = await db.get("settings", "preferences");
    if (saved) {
      const { dark, ...settings } = saved;
      prefs = { ...prefs, ...settings, theme: resolveTheme(saved) };
    }
    // Only rename untouched bundled examples; user-authored/imported charts stay intact.
    const renamedDemos = [];
    songs = songs.map((song) => {
      const updated = renameBundledDemo(song);
      if (updated !== song) renamedDemos.push(updated);
      return updated;
    });
    if (renamedDemos.length) await db.save("songs", renamedDemos);
    songs = songs.map((s) => ({ ...s, ...parseChordPro(s.raw, s.path) }));
    if (songs.length) state.selected = songs[0].id;
    render();
    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.register("./sw.js");
        await navigator.serviceWorker.ready;
        offlineReady = true;
        const status = $(".storage-status");
        if (status)
          status.innerHTML =
            icon("check") + "<span>Ready for offline play</span>";
        reg.update().catch(() => {});
      } catch (e) {
        console.warn("Offline cache unavailable", e);
      }
    }
    registerTools();
  } catch (e) {
    $("#app").innerHTML =
      `<div class="boot"><h1>Your library couldn’t be opened.</h1><p>${h(e.message)}</p><p>Please allow browser storage and reload. No song files have been changed.</p><button onclick="location.reload()">Try again</button></div>`;
  }
}
function registerTools() {
  const context = document.modelContext;
  if (!context?.registerTool) return;
  const lifecycle = new AbortController();
  const register = (tool) =>
    Promise.resolve(
      context.registerTool(tool, { signal: lifecycle.signal }),
    ).catch(console.warn);
  register({
    name: "search_songs",
    description:
      "Search the device-local song library by title, artist or lyrics. Returns up to 50 matches.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, artist: { type: "string" } },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute(input) {
      if (
        typeof input?.query !== "string" ||
        (input.artist !== undefined && typeof input.artist !== "string")
      )
        throw new Error("query and artist must be strings");
      return filterSongs(songs, input)
        .slice(0, 50)
        .map(({ id, title, artist, key }) => ({ id, title, artist, key }));
    },
  });
  register({
    name: "open_song",
    description:
      "Open a song from the local library in the visible performance reader.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, untrustedContentHint: true },
    execute(input) {
      if (
        typeof input?.id !== "string" ||
        !songs.some((s) => s.id === input.id)
      )
        throw new Error("Song not found");
      state.view = "library";
      openSong(input.id);
      return { id: input.id, title: selected().title };
    },
  });
  window.addEventListener("pagehide", () => lifecycle.abort(), { once: true });
}
init();
