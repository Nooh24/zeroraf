// The release text of a version, from src/lib/changelog.ts.
//   node scripts/release-notes.mjs 1.7.0
import fs from "node:fs";
const version = process.argv[2];
const src = fs.readFileSync(new URL("../src/lib/changelog.ts", import.meta.url), "utf8");
const at = src.indexOf(`version: "${version}"`);
const list = (lang) => JSON.parse(new RegExp(`\\b${lang}: (\\[.*\\]),?\\r?\\n`).exec(src.slice(at))[1]);
if (at < 0) process.exit(1);
console.log([...list("ar").map((x) => `- ${x}`), "", ...list("en").map((x) => `- ${x}`)].join("\n"));
