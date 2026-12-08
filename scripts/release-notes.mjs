import { readFileSync } from "node:fs";

const tag = process.argv[2];
const fail = (message) => {
  console.error(`release-notes: ${message}`);
  process.exit(1);
};

if (!tag) {
  fail("usage: node scripts/release-notes.mjs vX.Y.Z");
}

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
if (tag !== `v${version}`) {
  fail(`tag ${tag} does not match package.json version ${version}`);
}
if (manifest.version !== version) {
  fail(
    `src/manifest.json version ${manifest.version} does not match ${version}`,
  );
}

const heading = `## [${version}]`;
const lines = readFileSync("CHANGELOG.md", "utf8").split("\n");
const start = lines.findIndex((line) => line.startsWith(`${heading} - `));
if (start === -1) {
  fail(`CHANGELOG.md has no "${heading} - <date>" section`);
}
const rest = lines.slice(start + 1);
const end = rest.findIndex(
  (line) => line.startsWith("## [") || /^\[[^\]]+\]: /.test(line),
);
const notes = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
if (notes === "") {
  fail(`CHANGELOG.md section ${heading} is empty`);
}
console.log(notes);
