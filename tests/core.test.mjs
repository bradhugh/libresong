import test from "node:test";
import assert from "node:assert/strict";
import {
  parseChordPro,
  transpose,
  planImport,
  filterSongs,
  chordVoicings,
  chordNotes,
  TUNING,
  mod,
} from "../dist/core.mjs";

test("transpose roots and slash bass without changing quality or non-chords", () => {
  assert.equal(transpose("C/G", 2), "D/A");
  assert.equal(transpose("Bb7b13", 2), "C7b13");
  assert.equal(transpose("F#m7b5", -2), "Em7b5");
  assert.equal(transpose("C", -1), "B");
  assert.equal(transpose("G", 3, true), "Bb");
  assert.equal(transpose("N.C.", 4), "N.C.");
  assert.equal(transpose("Bb", 0), "Bb");
  assert.equal(transpose("Bb/D", 12, true), "Bb/D");
});
test("metadata aliases, key changes, raw source, sections and source notes survive parsing", () => {
  const raw =
    "{t: A test}\r\n{meta: artist A person}\r\n{key: Eb}\r\n{capo: 2}\r\n{c: REVIEW REQUIRED: unverified}\r\n{soc}\r\n[Eb]a [Bb/D]line\r\n{eoc}\r\n{key: E}\r\n[E]last\r\n{meta: reference my source}";
  const s = parseChordPro(raw, "Folder/test.cho");
  assert.equal(s.title, "A test");
  assert.equal(s.artist, "A person");
  assert.equal(s.key, "Eb");
  assert.equal(s.capo, 2);
  assert.equal(s.folder, "Folder");
  assert.equal(s.review, true);
  assert.deepEqual(
    s.lines.find((l) => l.type === "key"),
    { type: "key", text: "E" },
  );
  assert.ok(s.notes.includes("reference my source"));
  assert.equal(s.chordCount, 3);
});
test("chord alignment, adjacent and trailing chords, tabs and custom fingering are retained", () => {
  const s = parseChordPro(
    "{title: Test}\nA [G]test [C][D]\n{sot}\ne|--0---2--|\n{eot}\n{define: D6 base-fret 1 frets x x 0 4 3 2}",
  );
  assert.deepEqual(s.lines[0].parts, [
    { chord: "", text: "A " },
    { chord: "G", text: "test " },
    { chord: "C", text: "" },
    { chord: "D", text: "" },
  ]);
  assert.deepEqual(
    s.lines.find((l) => l.type === "tab"),
    { type: "tab", text: "e|--0---2--|" },
  );
  assert.deepEqual(s.definitions.D6, [-1, -1, 0, 4, 3, 2]);
});
test("repeat imports preserve identity and personal choices, skip exact duplicates and retain arrangements", () => {
  const old = {
    ...parseChordPro("{title: Song}\n[C]old", "One/song.cho"),
    id: "original",
    favorite: true,
    offset: 2,
    displayCapo: 3,
  };
  const changed = parseChordPro("{title: Song}\n[C]new", "One/song.cho");
  const other = parseChordPro("{title: Song}\n[G]other", "Two/song.cho");
  const result = planImport([old], [changed, other, other], () => "second");
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.songs.length, 2);
  assert.equal(result.songs[0].id, "original");
  assert.equal(result.songs[0].offset, 2);
  assert.equal(result.songs[0].displayCapo, 3);
  assert.equal(result.songs[0].favorite, true);
});
test("search matches lyric words across chord markers and intersects artist and folder filters", () => {
  const s = parseChordPro(
    "{title: Étude}\n{artist: A Person}\n[C]hel[G]lo [D]world",
    "F/song.cho",
  );
  assert.equal(filterSongs([s], { query: "hello world" }).length, 1);
  assert.equal(filterSongs([s], { query: "etude" }).length, 1);
  assert.equal(filterSongs([s], { query: "world", artist: "Other" }).length, 0);
  assert.equal(filterSongs([s], { artist: "A Person", folder: "F" }).length, 1);
});
test("guitar voicings contain every specified tone and the slash bass is the lowest string", () => {
  for (const chord of [
    "C",
    "G",
    "D",
    "Em",
    "Am",
    "F",
    "Bm",
    "Bb",
    "F#m7b5",
    "C/G",
    "Dsus2/C",
    "G7",
    "Cmaj7",
    "Eb9",
    "Aaug",
  ]) {
    const spec = chordNotes(chord);
    const shapes = chordVoicings(chord);
    assert.ok(shapes.length, `${chord} must have a shape`);
    for (const shape of shapes) {
      const played = shape
        .map((f, i) => (f < 0 ? null : mod(TUNING[i] + f)))
        .filter((n) => n !== null);
      assert.equal(played[0], spec.bass, `${chord} bass`);
      assert.ok(
        spec.notes.every((n) => played.includes(n)),
        `${chord} missing chord tone`,
      );
      assert.ok(
        played.every((n) => spec.notes.includes(n) || n === spec.bass),
        `${chord} extra tone`,
      );
    }
  }
  assert.deepEqual(chordVoicings("N.C."), []);
  assert.deepEqual(chordVoicings("Bb7b13"), []);
});
test("same-path edits take precedence when updated content matches another song", () => {
  const a = {
    ...parseChordPro("{title: A}\n[C]old", "a.cho"),
    id: "a",
    favorite: true,
  };
  const b = { ...parseChordPro("{title: B}\n[G]new", "b.cho"), id: "b" };
  const result = planImport([a, b], [parseChordPro(b.raw, "a.cho")]);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 0);
  assert.equal(result.songs[0].raw, b.raw);
  assert.equal(result.songs[0].id, "a");
});
test("unsupported embedded transposition is prominently flagged instead of silently trusted", () => {
  const s = parseChordPro("{title: Test}\n{key: C}\n{transpose: 2}\n[C]line");
  assert.ok(s.review);
  assert.equal(s.lines[0].type, "warning");
  assert.match(s.lines[0].text, /not applied/);
});
