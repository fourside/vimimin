import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";

const PERMISSION_USAGE = {
  tabs: /\bbrowser\.tabs\./,
  storage: /\bbrowser\.storage\./,
  sessions: /\bbrowser\.sessions\./,
  bookmarks: /\bbrowser\.bookmarks\./,
  history: /\bbrowser\.history\./,
  clipboardRead: /\bnavigator\.clipboard\s*\.\s*readText\b/,
};

const PAGE_FACING_DIRS = ["src/content/", "src/ui/"];
const DOM_NAME_PROPERTIES = new Set(["id", "className"]);
const PREFIX = "vimimin-";

const errors = [];

function sourceFiles() {
  return execFileSync("git", ["ls-files", "src/*.ts"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
}

function checkManifest(manifest) {
  if (manifest.manifest_version !== 3) {
    errors.push("manifest: manifest_version must be 3");
  }
  for (const key of ["web_accessible_resources", "content_security_policy"]) {
    if (key in manifest) {
      errors.push(
        `manifest: remove "${key}"; page-facing code must not expose or relax anything`,
      );
    }
  }
}

function checkPermissions(manifest, code) {
  const declared = new Set(manifest.permissions ?? []);
  for (const permission of declared) {
    const usage = PERMISSION_USAGE[permission];
    if (!usage) {
      errors.push(
        `permissions: "${permission}" has no usage pattern in scripts/check-extension.mjs`,
      );
    } else if (!usage.test(code)) {
      errors.push(`permissions: "${permission}" is declared but never used`);
    }
  }
  for (const [permission, usage] of Object.entries(PERMISSION_USAGE)) {
    if (!declared.has(permission) && usage.test(code)) {
      errors.push(`permissions: "${permission}" is used but not declared`);
    }
  }
}

function stringConstants(sf) {
  const constants = new Map();
  sf.forEachChild(function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      constants.set(node.name.text, node.initializer.text);
    }
    node.forEachChild(visit);
  });
  return constants;
}

function checkPageFacingFile(file, sf) {
  const constants = stringConstants(sf);
  const where = (node) =>
    `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;

  sf.forEachChild(function visit(node) {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      node.text.includes("moz-extension:")
    ) {
      errors.push(
        `${where(node)}: page-facing code must not reference moz-extension: URLs`,
      );
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      DOM_NAME_PROPERTIES.has(node.left.name.text)
    ) {
      const value = ts.isStringLiteral(node.right)
        ? node.right.text
        : ts.isIdentifier(node.right)
          ? constants.get(node.right.text)
          : undefined;
      if (value === undefined) {
        errors.push(
          `${where(node)}: ${node.left.name.text} must be a string literal or a const string`,
        );
      } else if (!value.startsWith(PREFIX)) {
        errors.push(
          `${where(node)}: ${node.left.name.text} "${value}" must start with "${PREFIX}"`,
        );
      }
    }
    node.forEachChild(visit);
  });
}

const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
const files = sourceFiles();
const code = files.map((f) => readFileSync(f, "utf8")).join("\n");

checkManifest(manifest);
checkPermissions(manifest, code);
for (const file of files.filter((f) =>
  PAGE_FACING_DIRS.some((d) => f.startsWith(d)),
)) {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  checkPageFacingFile(file, sf);
}

for (const error of errors) {
  console.error(error);
}
process.exit(errors.length > 0 ? 1 : 0);
