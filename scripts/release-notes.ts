import { readFileSync } from "node:fs";
import { isObject } from "../src/shared/guards.ts";

function fail(message: string): never {
  console.error(`release-notes: ${message}`);
  process.exit(1);
}

function versionOf(file: string): string {
  const json: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isObject(json) || typeof json.version !== "string") {
    return fail(`${file} has no version`);
  }
  return json.version;
}

const tag =
  process.argv[2] ?? fail("usage: node scripts/release-notes.ts vX.Y.Z");
const version = versionOf("package.json");
const manifestVersion = versionOf("src/manifest.json");
if (tag !== `v${version}`) {
  fail(`tag ${tag} does not match package.json version ${version}`);
}
if (manifestVersion !== version) {
  fail(
    `src/manifest.json version ${manifestVersion} does not match ${version}`,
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
