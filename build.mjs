import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import * as esbuild from "esbuild";

const isE2E = process.env.VIMIMIN_E2E === "1";

/**
 * Git commit of this build, embedded in diagnostic exports so that logs can be
 * matched with the exact source (and its sourcemaps). "-dirty" marks builds
 * with uncommitted changes to tracked files.
 */
function buildId() {
  // Builds without .git (e.g. from a source archive) can pass it explicitly.
  if (process.env.VIMIMIN_BUILD_ID) return process.env.VIMIMIN_BUILD_ID;
  try {
    const hash = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
    }).trim();
    let dirty = false;
    try {
      execFileSync("git", ["diff", "--quiet", "HEAD"]);
    } catch {
      dirty = true;
    }
    return dirty ? `${hash}-dirty` : hash;
  } catch {
    return "unknown";
  }
}

const common = {
  bundle: true,
  sourcemap: true,
  target: "firefox115",
  format: "iife",
  define: {
    __E2E__: String(isE2E),
    __BUILD_ID__: JSON.stringify(buildId()),
  },
};

await Promise.all([
  esbuild.build({
    ...common,
    entryPoints: ["src/content/index.ts"],
    outfile: "dist/content.js",
  }),
  esbuild.build({
    ...common,
    entryPoints: ["src/background/index.ts"],
    outfile: "dist/background.js",
  }),
  esbuild.build({
    ...common,
    entryPoints: ["src/options/index.ts"],
    outfile: "dist/options.js",
  }),
]);

cpSync("src/manifest.json", "dist/manifest.json");
cpSync("src/options/index.html", "dist/options.html");
cpSync("src/icons", "dist/icons", { recursive: true });

console.log("Build complete.");
