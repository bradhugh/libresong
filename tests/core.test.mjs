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
  renderCommentMarkup,
} from "../dist/core.mjs";

test("comment directives preserve nested ChordPro color markup", () => {
  for (const directive of ["comment", "c", "ci", "cb", "comment_italic", "comment_box"]) {
    const raw = `{${directive}: <span foreground="red"><b>My Comment</b></span> }`;
    const song = parseChordPro(raw);
    assert.equal(song.raw, raw);
    assert.equal(song.lines[0].type, "comment");
    assert.equal(
      renderCommentMarkup(song.lines[0].text),
      '<span style="color:red"><b>My Comment</b></span>',
    );
  }
  assert.equal(
    renderCommentMarkup(`<span foreground='#ff6600' background='yellow'>Play softly</span>`),
    '<span style="color:#ff6600;background-color:yellow">Play softly</span>',
  );
  const song = parseChordPro('{comment: <span foreground="red">Warning: quiet ending</span>}');
  assert.equal(
    renderCommentMarkup(song.notes[0]),
    '<span style="color:red">Warning: quiet ending</span>',
  );
});
test("comment markup supports emphasis, highlighting, entities and balanced output", () => {
  assert.equal(
    renderCommentMarkup('<span background="yellow" weight="bold" style="italic"><u>Hold</u></span>'),
    '<span style="background-color:yellow;font-weight:bold;font-style:italic"><u>Hold</u></span>',
  );
  assert.equal(
    renderCommentMarkup('<span strikethrough="true" underline="double">Cut</span>'),
    '<span style="text-decoration-line:line-through underline;text-decoration-style:double">Cut</span>',
  );
  assert.equal(
    renderCommentMarkup('<span underline="none" strikethrough="false">Plain</span>'),
    '<span style="text-decoration-line:none;text-decoration-style:solid">Plain</span>',
  );
  assert.equal(renderCommentMarkup("A & B < 3"), "A &amp; B &lt; 3");
  assert.equal(renderCommentMarkup("&lt;b&gt; &amp; &#35;"), "&lt;b&gt; &amp; &#35;");
  assert.equal(renderCommentMarkup("<b><i>Hold"), "<b><i>Hold</i></b>");
  assert.equal(renderCommentMarkup("<b>Hold</i></b>"), "<b>Hold&lt;/i&gt;</b>");
});
test("comment markup never forwards arbitrary HTML, attributes or CSS", () => {
  assert.equal(
    renderCommentMarkup('<script>alert(1)</script><img src=x onerror=alert(1)>'),
    "&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;",
  );
  assert.equal(
    renderCommentMarkup('<span foreground="red" onclick="alert(1)" data-action="delete-song" style="position:fixed; background-image:url(https://example.com); color:blue">Text</span>'),
    '<span style="color:red">Text</span>',
  );
  assert.equal(
    renderCommentMarkup('<span foreground="red;display:none" background="url(evil)" weight="900" style="color:var(--secret)">Text</span>'),
    "<span>Text</span>",
  );
  assert.equal(
    renderCommentMarkup('<b onclick="alert(1)">Text</b>'),
    "<b>Text</b>",
  );
  assert.equal(
    renderCommentMarkup('<span foreground="red" broken>Text</span>'),
    "&lt;span foreground=&quot;red&quot; broken&gt;Text&lt;/span&gt;",
  );
});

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
