import { ERR_CLASSES, type ERR_CODES, SCHEMES } from "./schema.js";

type ErrInfo = {
  errClass: (typeof ERR_CLASSES)[number];
  errCode: (typeof ERR_CODES)[number];
  stack?: string;
};

const ERR_CODE_PATTERNS: readonly [RegExp, ErrInfo["errCode"]][] = [
  [
    /receiving end does not exist|could not establish connection/i,
    "no-receiver",
  ],
  [/dead object/i, "dead-object"],
  [
    /extension context invalidated|message manager disconnected/i,
    "context-invalidated",
  ],
  [/^e2e: injected/, "injected"],
];

export function classifyError(e: unknown): ErrInfo {
  if (typeof e !== "object" || e === null || !("message" in e)) {
    return { errClass: "non-error", errCode: "non-error" };
  }
  const { name, message, stack } = e as {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
  };
  const errClass = ERR_CLASSES.find((c) => c === name) ?? "Error";
  const errCode =
    ERR_CODE_PATTERNS.find(([p]) => p.test(String(message)))?.[1] ?? "other";
  return typeof stack === "string"
    ? { errClass, errCode, stack: sanitizeStack(stack) }
    : { errClass, errCode };
}

const FRAME_PATTERN =
  /^([\w$.]{0,64})@moz-extension:\/\/[0-9a-f-]{36}\/((?:content|background|options)\.js:\d+:\d+)$/;

export function sanitizeStack(stack: string): string {
  return stack
    .split("\n")
    .map((line) => FRAME_PATTERN.exec(line.trim()))
    .filter((m) => m !== null)
    .slice(0, 10)
    .map((m) => `${m[1]}@${m[2]}`)
    .join("\n");
}

export function classifyScheme(
  url: string | undefined,
): (typeof SCHEMES)[number] {
  let proto: string;
  try {
    proto = new URL(url ?? "").protocol.slice(0, -1);
  } catch {
    return "other";
  }
  return SCHEMES.find((s) => s === proto) ?? "other";
}

export function randomId(bytes = 8): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}
