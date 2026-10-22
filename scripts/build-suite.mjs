import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const source = new URL("../dist/", import.meta.url);
const output = new URL("../dist-suite/song/", import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, { recursive: true });

const manifestPath = new URL("manifest.webmanifest", output);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.id = manifest.start_url = manifest.scope = "/song/";
manifest.icons = manifest.icons.map((icon) => ({
  ...icon,
  src: `/song/${icon.src.replace(/^\//, "")}`,
}));
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

// Fingerprint the scoped manifest too, without changing the standalone release.
execFileSync(process.execPath, [
  fileURLToPath(new URL("version-cache.mjs", import.meta.url)),
  fileURLToPath(output),
], { stdio: "inherit" });
console.log("LibreSong built for /song/ in dist-suite/song/");
