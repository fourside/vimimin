import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import * as esbuild from "esbuild";

const isE2E = process.env.VIMIMIN_E2E === "1";

function buildId(): string {
  try {
    const hash = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
    }).trim();
    try {
      execFileSync("git", ["diff", "--quiet", "HEAD"]);
      return hash;
    } catch {
      return `${hash}-dirty`;
    }
  } catch {
    return "unknown";
  }
}

const common = {
  bundle: true,
  sourcemap: true,
  target: "firefox142",
  format: "iife",
  define: {
    __E2E__: String(isE2E),
    __BUILD_ID__: JSON.stringify(buildId()),
  },
} satisfies esbuild.BuildOptions;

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
