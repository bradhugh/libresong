# First-version verification

Verified 28 September 2026 with local Chromium through Playwright. These results describe the local app and simulated viewport/network conditions, not testing on physical iPad or Android hardware or on the hosted authentication layer.

- Eight focused Node tests pass: transpose/slash chords, metadata and key changes, chord/lyric positions, tabs and custom fingering, incremental import identity, searchable lyrics, chord-tone correctness, same-path duplicate-content updates, and visible unsupported-transpose warnings.
- Imported all **822** ChordPro files from the supplied Converted Songbooks directory through the browser folder input. All 822 were accepted; auxiliary files were ignored.
- Artist filter returned **184 Grateful Dead songs**. Combined artist/title query for Scarlet Begonias returned one result.
- Imported a ZIP containing **2,500 additional synthetic songs**, bringing the browser library to **3,325**. Artist filtering returned all 2,500. An empty song was reported as an import error.
- Created a two-song setlist, changed an entry from G to A and set capo 2. Setlist key badge updated; the original library song retained G/capo 0.
- Opened a standard guitar diagram and verified accessible fretboard output. Unit tests check pitch-class correctness of each generated voicing in a representative chord sample.
- Reordered the setlist, exported a backup, and restored it after the stress import. Restored library returned to 825 songs (822 real files plus 3 original practice charts), with setlist order and settings intact.
- Autoscroll moves at the slowest setting, pauses, and respects manual scroll. Stage mode, arrow-key navigation, Escape, and night mode exercised.
- Browser network disabled, app reloaded, song searched/opened, and setlist reopened. Song count, order, transpose and capo persisted offline.
- Reviewed screenshots at desktop (1440×1000), tablet (820×1180), and phone (390×844) sizes. Phone reader had no document horizontal overflow; chord modal fit the viewport. Tablet settings and text controls remain available.
- Browser console had no errors or warnings during the exercised flows.
- Optional WebMCP validation was unavailable: this browser does not expose `document.modelContext`. UI and storage features do not depend on it.

Screenshots and test-only library/ZIP fixtures are in ignored `output/playwright/`; they are not part of the deployed app or published source. No original song files were edited.

Before a live performance, test installation, airplane-mode launch, wake lock and chart scrolling on each actual device. Some supplied charts are lyrics-only or explicitly marked for musical review; successful import does not certify their musical accuracy.

## LibreSong / LibreSuite theme update

- Product, installation manifest, browser title, icons, built-in chart attribution and export naming now use LibreSong, with LibreSuite branding.
- Compared all 63 palette color tokens with LibreLog: Lauds, Compline and Vigil match exactly. Inspected desktop theme screenshots and the 390px phone settings dialog; no horizontal overflow.
- Exercised all three selectors and verified actual rendered backgrounds, persistence on reload, and migration of the former light/night preference to Lauds/Compline.
- Restored the original Songstage-format backup with 825 songs and a two-entry setlist. IDs, setlist order, transpose (+2) and capo (2) remain intact. Untouched built-in examples receive the new name; imported or edited source files remain unchanged.
- Exported a LibreSong-format backup and verified its name, format, song count and setlist settings.
- Reopened the app offline with the selected Vigil theme and stored library available. Existing focused music/import tests continue to pass.
- Kept the storage identity and hosted origin stable so the rename does not strand existing local libraries. Legacy service-worker caches are cleaned up when the new version activates.

## WebDAV backup and restore (2026-10-22)

- All 16 Node tests pass. A real local HTTP fixture exercises PROPFIND connection
  checks, PUT backups, GET restores, UTF-8 Basic auth, and the LibreSong filename.
- Failure tests cover authorization, missing files, storage errors, network/CORS
  failures, timeouts, invalid/empty JSON, oversized responses, and invalid records.
- Portable backups omit credentials and preserve favorites, song and setlist
  transpose/capo values. Legacy Songstage backups remain supported.
- IndexedDB tests verify that recovery checkpoints and replacements commit
  together, failed replacements roll back, and connection settings survive.
- Completed the Chrome flow against a local WebDAV fixture: saved and retained
  a connection, uploaded three practice songs, restored a one-song/one-setlist
  backup, and verified its +2 transpose and capo 3. Recovered the original
  three-song library, then cleared the connection without deleting songs.
- Browser testing caught an inactive restore confirmation button. Restore now
  uses the same delegated click handling as the other app actions. Both remote
  restore and recovery confirmation pass in Chrome with no app console errors.
- No real WebDAV credentials or user song libraries were used in these tests.
