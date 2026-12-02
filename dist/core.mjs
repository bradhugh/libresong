export const NOTES_SHARP = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];
export const NOTES_FLAT = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];
export const mod = (n) => ((n % 12) + 12) % 12;
export const normalize = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const escapeHTML = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function renderCommentMarkup(text) {
  const tags = new Set([
    "span", "b", "big", "i", "s", "sub", "sup", "small", "tt", "u",
  ]);
  const color = (value) =>
    /^(?:[a-z]+|#[\da-f]{3}|#[\da-f]{6}|#[\da-f]{8})$/i.test(value);
  const rules = {
    foreground: ["color", color],
    background: ["background-color", color],
    weight: ["font-weight", (v) => /^(normal|bold)$/.test(v)],
    style: ["font-style", (v) => /^(normal|italic|oblique)$/.test(v)],
    underline: ["text-decoration-line", (v) => /^(none|single|double)$/.test(v)],
    strikethrough: ["text-decoration-line", (v) => /^(true|false)$/.test(v)],
  };
  const stack = [];
  let html = "";
  for (const token of String(text ?? "").split(/(<[^>]*>)/g)) {
    const tag = token.match(/^<(\/?)([a-z]+)((?:\s+[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*>$/i);
    const name = tag?.[2].toLowerCase();
    if (!tag || !tags.has(name) || (tag[1] && tag[3].trim())) {
      html += escapeHTML(token).replace(
        /&amp;((?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi,
        "&$1",
      );
      continue;
    }
    if (tag[1]) {
      if (stack.at(-1) === name) {
        stack.pop();
        html += `</${name}>`;
      } else html += escapeHTML(token);
      continue;
    }
    const styles = new Map();
    const decorations = new Set();
    if (name === "span") {
      for (const attr of tag[3].matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const key = attr[1].toLowerCase();
        const value = (attr[2] ?? attr[3]).trim();
        if (Object.hasOwn(rules, key)) {
          const [property, valid] = rules[key];
          if (!valid(value)) continue;
          if (key === "underline") {
            if (value !== "none") decorations.add("underline");
            else decorations.delete("underline");
            styles.set(property, "none");
            styles.set("text-decoration-style", value === "double" ? "double" : "solid");
          } else if (key === "strikethrough") {
            if (value === "true") decorations.add("line-through");
            else decorations.delete("line-through");
            styles.set(property, "none");
          } else styles.set(property, value);
        }
      }
      if (decorations.size)
        styles.set("text-decoration-line", [...decorations].join(" "));
    }
    const style = [...styles].map(([key, value]) => `${key}:${value}`).join(";");
    html += `<${name}${style ? ` style="${escapeHTML(style)}"` : ""}>`;
    stack.push(name);
  }
  return html + stack.reverse().map((name) => `</${name}>`).join("");
}
export function noteValue(note) {
  const m = String(note)
    .replaceAll("♭", "b")
    .replaceAll("♯", "#")
    .match(/^([A-G])([#b]{0,2})$/i);
  return m
    ? mod(
        NOTES_SHARP.indexOf(m[1].toUpperCase()) +
          [...m[2]].reduce((a, c) => a + (c === "#" ? 1 : -1), 0),
      )
    : null;
}
export function transpose(chord, steps = 0, flats = false) {
  if (!steps) return chord;
  return String(chord).replace(
    /^([A-G](?:#|b|♯|♭)?)(.*?)(?:\/([A-G](?:#|b|♯|♭)?))?$/,
    (_, root, quality, bass) => {
      const names = flats ? NOTES_FLAT : NOTES_SHARP;
      return (
        names[mod(noteValue(root) + steps)] +
        quality +
        (bass ? "/" + names[mod(noteValue(bass) + steps)] : "")
      );
    },
  );
}
export function parseChordPro(raw, path = "Untitled.cho") {
  raw = String(raw)
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const song = {
    title: "",
    artist: "",
    album: "",
    genre: "",
    key: "",
    capo: 0,
    tempo: "",
    path,
    folder: path.includes("/")
      ? path.slice(0, path.lastIndexOf("/"))
      : "Imported songs",
    raw,
    lines: [],
    notes: [],
    definitions: {},
    chordCount: 0,
  };
  const alias = {
    t: "title",
    st: "subtitle",
    a: "artist",
    c: "comment",
    ci: "comment",
    cb: "comment",
    comment_italic: "comment",
    comment_box: "comment",
    soc: "start_of_chorus",
    eoc: "end_of_chorus",
    sot: "start_of_tab",
    eot: "end_of_tab",
    sov: "start_of_verse",
    eov: "end_of_verse",
    sob: "start_of_bridge",
    eob: "end_of_bridge",
  };
  let tab = false;
  for (const line of raw.split("\n")) {
    if (line.trimStart().startsWith("#")) continue;
    const d = line.match(/^\s*\{\s*([\w_-]+)\s*(?::\s*(.*?))?\s*\}\s*$/);
    if (d) {
      const tag = alias[d[1].toLowerCase()] || d[1].toLowerCase();
      const val = (d[2] || "").trim();
      if (
        [
          "title",
          "artist",
          "album",
          "genre",
          "key",
          "tempo",
          "subtitle",
        ].includes(tag)
      ) {
        if (tag === "key" && song.key && song.key !== val)
          song.lines.push({ type: "key", text: val });
        if (!song[tag]) song[tag] = val;
      } else if (tag === "define") {
        const m = val.match(
          /^(\S+)\s+(?:base-fret\s+(\d+)\s+)?frets\s+([xX\d]+(?:\s+[xX\d]+){5})/,
        );
        if (m) {
          const base = Number(m[2] || 1);
          song.definitions[m[1]] = m[3]
            .split(/\s+/)
            .map((f) =>
              /x/i.test(f) ? -1 : Number(f) === 0 ? 0 : Number(f) + base - 1,
            );
        }
      } else if (tag === "capo")
        song.capo = Math.min(12, Math.max(0, parseInt(val, 10) || 0));
      else if (tag === "meta") {
        const m = val.match(/^(artist|album|genre|key)\s+(.+)$/i);
        if (m && !song[m[1].toLowerCase()]) song[m[1].toLowerCase()] = m[2];
        else song.notes.push(val);
      } else if (tag.startsWith("start_of_")) {
        tab = tag === "start_of_tab";
        song.lines.push({
          type: "section",
          text: val || tag.slice(9).replaceAll("_", " "),
        });
      } else if (tag.startsWith("end_of_")) tab = false;
      else if (tag === "comment") {
        if (
          /review|required|source|incomplete|warning|transcri|verified|arrangement/i.test(
            val,
          )
        )
          song.notes.push(val);
        else song.lines.push({ type: "comment", text: val });
      } else if (tag === "source" || tag === "source_page")
        song.notes.push(tag.replace("_", " ") + ": " + val);
      else if (tag === "transpose") {
        song.lines.push({
          type: "warning",
          text:
            "Embedded transpose directive is not applied: " +
            (val || "reset") +
            ". Check the original chart before playing.",
        });
        song.review = true;
      } else if (
        tag === "new_page" ||
        tag === "np" ||
        tag === "column_break" ||
        tag === "colb"
      )
        song.lines.push({ type: "blank" });
      else if (
        ![
          "define",
          "chord",
          "columns",
          "grid",
          "no_grid",
          "titles",
          "textfont",
          "textsize",
          "chordfont",
          "chordsize",
          "copyright",
          "duration",
        ].includes(tag)
      )
        song.notes.push("{" + tag + (val ? ": " + val : "") + "}");
      continue;
    }
    if (tab) {
      song.lines.push({ type: "tab", text: line });
      continue;
    }
    if (!line.trim()) {
      song.lines.push({ type: "blank" });
      continue;
    }
    const parts = [];
    const re = /\[([^\]]+)\]/g;
    let match;
    let last = 0;
    let chord = "";
    while ((match = re.exec(line))) {
      if (match.index > last || chord)
        parts.push({ chord, text: line.slice(last, match.index) });
      chord = match[1];
      last = re.lastIndex;
      song.chordCount++;
    }
    if (last < line.length || chord)
      parts.push({ chord, text: line.slice(last) });
    song.lines.push({ type: "lyric", parts });
  }
  song.title ||= path
    .split("/")
    .pop()
    .replace(/\.[^.]+$/, "")
    .replaceAll("_", " ");
  song.artist ||= "Unknown artist";
  song.review =
    !!song.review ||
    song.notes.some((n) => /review required|incomplete|warning/i.test(n));
  song.search = normalize(
    [
      song.title,
      song.artist,
      song.album,
      song.genre,
      path,
      raw.replace(/\[[^\]]*\]/g, ""),
    ].join(" "),
  );
  return song;
}
export function filterSongs(
  songs,
  { query = "", artist = "", folder = "", favorites = false } = {},
) {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return songs
    .filter(
      (s) =>
        (!artist || s.artist === artist) &&
        (!folder || s.folder === folder) &&
        (!favorites || s.favorite) &&
        words.every((w) => s.search.includes(w)),
    )
    .sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { numeric: true }),
    );
}
export function planImport(
  existing,
  incoming,
  newId = () => crypto.randomUUID(),
) {
  const songs = [...existing];
  let added = 0,
    updated = 0,
    skipped = 0;
  const paths = new Map(songs.map((s, i) => [s.path, i]));
  const contents = new Map();
  for (const s of songs) contents.set(s.raw, (contents.get(s.raw) || 0) + 1);
  const changed = [];
  for (const candidate of incoming) {
    const i = paths.get(candidate.path);
    if (i !== undefined) {
      const old = songs[i];
      if (old.raw === candidate.raw) {
        skipped++;
        continue;
      }
      contents.set(old.raw, (contents.get(old.raw) || 1) - 1);
      const s = {
        ...candidate,
        id: old.id,
        favorite: old.favorite,
        offset: old.offset || 0,
        displayCapo: old.displayCapo ?? candidate.capo,
      };
      songs[i] = s;
      contents.set(s.raw, (contents.get(s.raw) || 0) + 1);
      changed.push(s);
      updated++;
    } else {
      if (contents.get(candidate.raw) > 0) {
        skipped++;
        continue;
      }
      const s = {
        ...candidate,
        id: newId(),
        favorite: false,
        offset: 0,
        displayCapo: candidate.capo,
      };
      paths.set(s.path, songs.length);
      contents.set(s.raw, 1);
      songs.push(s);
      changed.push(s);
      added++;
    }
  }
  return { songs, changed, added, updated, skipped };
}

const QUALITIES = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  maj: [0, 4, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  mmaj7: [0, 3, 7, 11],
  mMaj7: [0, 3, 7, 11],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  "7sus4": [0, 5, 7, 10],
  6: [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 2, 4, 7],
  9: [0, 2, 4, 7, 10],
  m9: [0, 2, 3, 7, 10],
  maj9: [0, 2, 4, 7, 11],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  "°": [0, 3, 6],
  "°7": [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  "+": [0, 4, 8],
  5: [0, 7],
  "7b5": [0, 4, 6, 10],
  "7#5": [0, 4, 8, 10],
};
const OPEN = {
  C: [-1, 3, 2, 0, 1, 0],
  D: [-1, -1, 0, 2, 3, 2],
  E: [0, 2, 2, 1, 0, 0],
  G: [3, 2, 0, 0, 0, 3],
  A: [-1, 0, 2, 2, 2, 0],
  Am: [-1, 0, 2, 2, 1, 0],
  Em: [0, 2, 2, 0, 0, 0],
  Dm: [-1, -1, 0, 2, 3, 1],
  C7: [-1, 3, 2, 3, 1, 0],
  D7: [-1, -1, 0, 2, 1, 2],
  E7: [0, 2, 0, 1, 0, 0],
  G7: [3, 2, 0, 0, 0, 1],
  A7: [-1, 0, 2, 0, 2, 0],
  B7: [-1, 2, 1, 2, 0, 2],
  Am7: [-1, 0, 2, 0, 1, 0],
  Em7: [0, 2, 0, 0, 0, 0],
  Dm7: [-1, -1, 0, 2, 1, 1],
  Cmaj7: [-1, 3, 2, 0, 0, 0],
  Dmaj7: [-1, -1, 0, 2, 2, 2],
  Amaj7: [-1, 0, 2, 1, 2, 0],
  F: [1, 3, 3, 2, 1, 1],
  Bm: [-1, 2, 4, 4, 3, 2],
};
export const TUNING = [4, 9, 2, 7, 11, 4];
export function chordNotes(chord) {
  const m = chord
    .replaceAll("♭", "b")
    .replaceAll("♯", "#")
    .match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/);
  if (!m) return null;
  const quality = m[2].replace(/[()]/g, "");
  const intervals = QUALITIES[quality];
  if (!intervals) return null;
  return {
    root: noteValue(m[1]),
    bass: noteValue(m[3] || m[1]),
    notes: intervals.map((n) => mod(n + noteValue(m[1]))),
  };
}
const voicingCache = new Map();
export function chordVoicings(chord) {
  if (voicingCache.has(chord)) return voicingCache.get(chord);
  const c = chordNotes(chord);
  if (!c) return [];
  const allowed = new Set([...c.notes, c.bass]);
  const results = [];
  if (OPEN[chord]) results.push({ frets: OPEN[chord], score: -100 });
  for (let base = 1; base <= 9; base++) {
    const choices = TUNING.map((t) => [
      -1,
      ...(allowed.has(t) && base === 1 ? [0] : []),
      ...[base, base + 1, base + 2, base + 3].filter((f) =>
        allowed.has(mod(t + f)),
      ),
    ]);
    function visit(frets, i) {
      if (i === 6) {
        const played = frets
          .map((f, j) => (f < 0 ? null : mod(f + TUNING[j])))
          .filter((n) => n !== null);
        if (
          played.length < Math.max(3, c.notes.length) ||
          played[0] !== c.bass ||
          c.notes.some((n) => !played.includes(n))
        )
          return;
        const positive = frets.filter((f) => f > 0),
          min = Math.min(...positive),
          max = Math.max(...positive);
        if (max - min > 3) return;
        // A barre can cover the lowest occupied fret only when no open string is under it.
        const first = frets.indexOf(min),
          last = frets.lastIndexOf(min);
        const barre =
          last > first && frets.slice(first, last + 1).every((f) => f >= min);
        const fingers =
          positive.length -
          (barre ? frets.filter((f) => f === min).length - 1 : 0);
        if (fingers > 4) return;
        const firstPlayed = frets.findIndex((f) => f >= 0);
        if (frets.slice(firstPlayed).includes(-1)) return;
        results.push({
          frets: [...frets],
          score: base * 2 + (6 - played.length) * 2 + fingers + max - min,
        });
        return;
      }
      for (const f of choices[i]) visit([...frets, f], i + 1);
    }
    visit([], 0);
  }
  const seen = new Set();
  const unique = results
    .sort((a, b) => a.score - b.score)
    .filter((r) => {
      const k = r.frets.join();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 8)
    .map((r) => r.frets);
  voicingCache.set(chord, unique);
  return unique;
}
export const DEMOS = [
  `{title: Before the lights}\n{artist: LibreSong exercises}\n{key: G}\n{tempo: 84}\n{comment: Original practice chart · try transposing or tap a chord}\n{start_of_verse: Verse}\n[G]Take a breath, let the [C]evening settle\n[Em]Find the beat in the [D]quiet room\n[G]One more song, one more [C]line to follow\n[Am]Let it ring, we'll be [D]starting soon\n{end_of_verse}\n\n{start_of_chorus}\n[C]Keep a little [G]space between us\n[D]Let the melody [Em]come through\n[C]Every note can [G]take us somewhere\n[Am]One more [D]song with [G]you\n{end_of_chorus}\n\n{start_of_verse: Instrumental}\n[G]    [C]    [Em]    [D]\n[G]    [C]    [Am] [D] [G]\n{end_of_verse}`,
  `{title: The long way home}\n{artist: LibreSong exercises}\n{key: C}\n{tempo: 76}\n{comment: Original chord exercise · a gentle fingerpicking pattern}\n{start_of_verse: Warm-up}\n[C]    [Am]    [F]    [G]\n[C]    [Am]    [Dm]   [G7]\n{end_of_verse}\n\n{start_of_chorus: Variation}\n[F]    [C/E]   [Dm7]  [G7]\n[Cmaj7] [Am7]  [Dm7]  [G] [C]\n{end_of_chorus}`,
  `{title: Twelve bars after midnight}\n{artist: LibreSong exercises}\n{genre: Blues}\n{key: A}\n{tempo: 96}\n{comment: Twelve-bar blues practice · repeat as needed}\n{start_of_verse: 12-bar blues}\n[A7] / / /  [A7] / / /\n[A7] / / /  [A7] / / /\n[D7] / / /  [D7] / / /\n[A7] / / /  [A7] / / /\n[E7] / / /  [D7] / / /\n[A7] / / /  [E7] / / /\n{end_of_verse}`,
];
