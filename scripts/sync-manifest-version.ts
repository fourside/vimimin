import { readFileSync, writeFileSync } from "node:fs";
import { isObject } from "../src/shared/guards.ts";

const pkg: unknown = JSON.parse(readFileSync("package.json", "utf8"));
if (!isObject(pkg) || typeof pkg.version !== "string") {
  throw new Error("package.json has no version");
}
const manifestPath = "src/manifest.json";
const manifest = readFileSync(manifestPath, "utf8");
writeFileSync(
  manifestPath,
  manifest.replace(/("version":\s*").*?"/, `$1${pkg.version}"`),
);
