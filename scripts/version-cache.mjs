import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(process.argv[2] || fileURLToPath(new URL("../dist/", import.meta.url))) + sep;
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)],
  );
}
const hash = createHash("sha256");
for (const path of files(root)
  .filter((p) => !p.endsWith("/sw.js"))
  .sort())
  hash.update(path.slice(root.length)).update(readFileSync(path));
const sw = join(root, "sw.js");
const version = "libresong-shell-" + hash.digest("hex").slice(0, 12);
writeFileSync(
  sw,
  readFileSync(sw, "utf8").replace(
    /const CACHE\s*=\s*["'][^"']+["']/,
    `const CACHE = "${version}"`,
  ),
);
console.log("Offline cache: " + version);
