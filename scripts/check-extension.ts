import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { isObject } from "../src/shared/guards.ts";

const PERMISSION_USAGE: Record<string, RegExp> = {
  tabs: /^browser\.tabs\./,
  storage: /^browser\.storage\./,
  sessions: /^browser\.sessions\./,
  bookmarks: /^browser\.bookmarks\./,
  history: /^browser\.history\./,
  clipboardRead: /^navigator\.clipboard\.readText$/,
};

const PAGE_FACING_DIRS = ["src/content/", "src/ui/"];
const PREFIX = "vimimin-";

const errors: string[] = [];

function sourceFiles() {
  return execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "src/*.ts"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter((f) => f && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function checkManifest(manifest: Record<string, unknown>): void {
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

function propertyChains(parsed: ts.SourceFile[]): Set<string> {
  const chains = new Set<string>();
  for (const sf of parsed) {
    walk(sf, (node) => {
      if (ts.isPropertyAccessExpression(node)) {
        chains.add(node.getText(sf).replace(/\s+/g, "").replace(/\?\./g, "."));
      }
    });
  }
  return chains;
}

function checkPermissions(
  manifest: Record<string, unknown>,
  chains: Set<string>,
): void {
  const declared = new Set([
    ...stringList(manifest.permissions),
    ...stringList(manifest.optional_permissions),
  ]);
  const used = (pattern: RegExp) => [...chains].some((c) => pattern.test(c));
  for (const permission of declared) {
    const pattern = PERMISSION_USAGE[permission];
    if (!pattern) {
      errors.push(
        `permissions: "${permission}" has no usage pattern in scripts/check-extension.ts`,
      );
    } else if (!used(pattern)) {
      errors.push(`permissions: "${permission}" is declared but never used`);
    }
  }
  for (const [permission, pattern] of Object.entries(PERMISSION_USAGE)) {
    if (!declared.has(permission) && used(pattern)) {
      errors.push(`permissions: "${permission}" is used but not declared`);
    }
  }
}

function literalText(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return (
      node.head.text + node.templateSpans.map((s) => s.literal.text).join("")
    );
  }
  return undefined;
}

function constStrings(sf: ts.SourceFile): Map<string, string | null> {
  const constants = new Map<string, string | null>();
  walk(sf, (node) => {
    if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Const) {
      for (const decl of node.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.initializer &&
          (ts.isStringLiteral(decl.initializer) ||
            ts.isNoSubstitutionTemplateLiteral(decl.initializer))
        ) {
          const { text } = decl.initializer;
          const seen = constants.get(decl.name.text);
          constants.set(
            decl.name.text,
            seen === undefined || seen === text ? text : null,
          );
        }
      }
    }
  });
  return constants;
}

function checkPageFacingFile(sf: ts.SourceFile): void {
  const constants = constStrings(sf);
  const where = (node: ts.Node) =>
    `${sf.fileName}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;

  const checkName = (
    node: ts.Node,
    kind: "id" | "class",
    valueNode: ts.Expression,
  ) => {
    const value =
      ts.isStringLiteral(valueNode) ||
      ts.isNoSubstitutionTemplateLiteral(valueNode)
        ? valueNode.text
        : ts.isIdentifier(valueNode)
          ? constants.get(valueNode.text)
          : undefined;
    if (value === null) {
      errors.push(
        `${where(node)}: ${kind} comes from a const name bound to different strings in this file`,
      );
      return;
    }
    if (value === undefined) {
      errors.push(
        `${where(node)}: ${kind} must be a string literal or a const string in this file`,
      );
      return;
    }
    const names = kind === "id" ? [value] : value.split(/\s+/).filter(Boolean);
    for (const name of names) {
      if (!name.startsWith(PREFIX)) {
        errors.push(
          `${where(node)}: ${kind} "${name}" must start with "${PREFIX}"`,
        );
      }
    }
  };

  walk(sf, (node) => {
    if (literalText(node)?.includes("moz-extension:")) {
      errors.push(
        `${where(node)}: page-facing code must not reference moz-extension: URLs`,
      );
    }
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) &&
      ts.isPropertyAccessExpression(node.left)
    ) {
      const property = node.left.name.text;
      if (property === "id" || property === "className") {
        checkName(node, property === "id" ? "id" : "class", node.right);
      }
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression;
      const [first, ...rest] = node.arguments;
      if (method === "getURL") {
        errors.push(
          `${where(node)}: page-facing code must not build extension URLs with getURL`,
        );
      }
      if (method === "setAttribute" && first && ts.isStringLiteral(first)) {
        if (first.text === "id" || first.text === "class") {
          const value = rest[0];
          if (value) {
            checkName(node, first.text, value);
          }
        }
      }
      if (
        (method === "add" || method === "toggle" || method === "replace") &&
        ts.isPropertyAccessExpression(receiver) &&
        receiver.name.text === "classList"
      ) {
        const classes = {
          add: node.arguments,
          toggle: node.arguments.slice(0, 1),
          replace: node.arguments.slice(1, 2),
        }[method];
        for (const arg of classes) {
          checkName(node, "class", arg);
        }
      }
    }
  });
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

const manifest: unknown = JSON.parse(readFileSync("src/manifest.json", "utf8"));
if (!isObject(manifest)) {
  throw new Error("src/manifest.json is not an object");
}
const sources = sourceFiles().map(parse);

checkManifest(manifest);
checkPermissions(manifest, propertyChains(sources));
for (const sf of sources) {
  if (PAGE_FACING_DIRS.some((d) => sf.fileName.startsWith(d))) {
    checkPageFacingFile(sf);
  }
}

for (const error of errors) {
  console.error(error);
}
process.exit(errors.length > 0 ? 1 : 0);
