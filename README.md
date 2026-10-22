# LibreSong

A subscription-free, device-local ChordPro songbook for Mac, iPad and Android. The working name is **LibreSong**, part of **LibreSuite**; the development project is `chordpro_reader`.

## Use it

1. Open the app online once. Select **Import songs**, then choose a folder (including subfolders), individual ChordPro files, or a ZIP.
2. Search titles, artists, lyrics, metadata or filenames. Combine search with artist/folder filters or favorites.
3. Select a song. Transpose with −/+, select a capo, and tap a chord for a guitar diagram. Chords shown are the shapes to play; the sounding key includes the capo. If a source has no key metadata, transpose still works in semitones.
4. Create a setlist, add songs, and use **Edit** to reorder or remove entries. An entry can save its own transpose/capo independently of the library song. Repeated songs are allowed.
5. Use **Stage mode** for a larger chart and **Autoscroll** with adjustable speed. Left/right arrow keys navigate; Space toggles autoscroll when focus is outside a control. Escape exits stage mode. Screen wake lock is requested where the browser supports it.
6. In **Settings & backup**, export a JSON backup. Restore that file on another device to transfer songs, favorites, setlists and playing keys. Restore asks before replacing the destination library. Sync is not automatic.

### Install on a device

- iPad: Safari → Share → Add to Home Screen.
- Android: Chrome → Install app / Add to Home screen.
- Mac: Safari → Add to Dock, or Chrome’s install option.

Open the installed app online once, then confirm **Ready for offline play** and test it in airplane mode before a performance. The private hosted version requires signing in to its owner's account online initially. The app shell and imported songs can then be used offline. Private hosting authentication and browser-specific installation behavior still need physical-device testing.

Songs remain in that browser’s IndexedDB. They are not sent to the server, and original files on disk are never modified. Clearing site data or browser eviction can remove the local library. Keep exported backups. Folder import uses the browser’s folder picker; ZIP/file import is the portable alternative. The same folder path updates existing records; exact duplicate content at a new path is skipped. Imports are capped at 2 MB per song and 150 MB per batch/unpacked ZIP.

## Features in this first version

- Folder, multi-file and ZIP imports; incremental reimport; per-file error reports.
- IndexedDB persistence, full-text search, artist/folder filters and favorites.
- Setlist creation, rename, add/reorder/remove, repeated entries and individual key/capo settings.
- Responsive reader, transposition (including slash bass notes), source notes, tabs and mid-song key changes.
- Guitar diagrams for supported chord types, alternate voicings and source-defined guitar fingerings.
- Adjustable chart text, Lauds, Compline and Vigil themes, stage mode, autoscroll and keyboard navigation.
- ChordPro source editing and export, browser print/PDF, and full library backup/restore.
- Installable web manifest, bundled offline assets and service worker.

## Current limits

This is a first working version, not a claim of complete ChordPro or Songbook Buddy parity. It supports the common text/section/chord directives found in the supplied library. Unsupported `{transpose}` directives are visibly flagged in the chart instead of silently pretending they were applied. Advanced grids, ABC/engraved notation and rich ChordPro layout directives are not rendered. Raw source is retained for export. Unknown chord qualities keep their names and transpose their roots/bass notes but may not have a diagram. Generated voicings use standard EADGBE tuning and constrained fret spans; alternative tuning/instrument diagrams and finger-number advice are not included.

No automatic cross-device sync, shared band sessions, MIDI mapping, or audio playback is implemented. File reading/ZIP unpacking runs on the main thread in batches; very large or complex ZIPs can briefly pause the interface. The initial real-library test covered 822 charts. Actual iPad/Android performance, screen wake lock and install behavior must be validated on those devices before treating it as gig-ready.

## Develop locally

Requires Node 20+ for checks and Python 3 for the included local server command. The app itself has no backend and no build dependencies.

```sh
npm start
# Open http://localhost:4173
npm test
node scripts/version-cache.mjs
```

Source files are directly in `dist/`: `app.mjs` (UI/actions), `core.mjs` (ChordPro parser, music/import/search functions), `storage.mjs` (IndexedDB), `styles.css`, and `sw.js`. The `dist` folder is the complete static application and can be hosted on another HTTPS static host.

**After changing any asset, run `node scripts/version-cache.mjs` before publishing.** It fingerprints the application into a new service worker cache version. Existing tabs deliberately keep their current version during a performance; close all app tabs/windows and reopen to activate an installed update. Development testing may unregister the local service worker in browser developer tools.

The application uses vendored [fflate 0.8.2](https://github.com/101arrowz/fflate) for ZIP import; its MIT license is included in `dist/vendor/fflate-LICENSE`. No remote fonts, analytics, or runtime CDN dependencies are used. The built-in practice charts are original examples.

WebMCP search/open tools are feature-detected. Browsers without the proposed `document.modelContext` interface use the normal UI; WebMCP is optional and does not affect the reader.

## Hosting at libresuite.app/song

Run `npm ci` and `npm run build:suite` to create `dist-suite/song/` for the
LibreSuite host. This copies the standalone app, scopes its install manifest and
icons to `/song/`, and fingerprints a separate offline cache. Relative asset URLs
and service-worker registration keep the app within that path. The original
`dist/` release remains unchanged. The LibreSuite hosting repository pins the
published Git commit when building its combined deployment.

The new address has its own browser storage. To bring an existing song library
across, export a JSON backup from the old address and restore it in the new app.
The LibreSuite deployment is publicly accessible; imported songs stay local to
the browser.

## LibreSuite themes and rename compatibility

Choose **Lauds** (light), **Compline** (dark) or **Vigil** (true black) in Settings & backup. The choice is saved per device and updates the entire app, including charts, dialogs and browser chrome. New installations default to Compline. Existing light/night preferences map to Lauds/Compline. Palettes follow LibreLog’s established LibreSuite tokens; Compline and Lauds theme credit follows that project’s attribution to Joshua Blais.

LibreSong keeps the original IndexedDB identity and the existing site address so existing songs and setlists remain available. New exports use the `libresong` format; version-1 `songstage` backups remain importable. Only unchanged bundled practice charts have their old app-name attribution updated. Close all app tabs/windows and reopen after the service worker downloads this release to activate the update.
