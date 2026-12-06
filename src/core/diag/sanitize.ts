import { ERR_CLASSES, SCHEMES } from "./schema.js";

type ErrInfo = {
  errClass: (typeof ERR_CLASSES)[number];
  errCode: string;
  stack?: string;
};

const ERR_CODE_PATTERNS: readonly [RegExp, string][] = [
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
  [/timed? ?out/i, "timeout"],
  [/quota/i, "quota"],
];

/**
 * Classify an error without keeping its message: the message may contain URLs,
 * page text or other user data, so only a fixed code derived from known
 * patterns is retained.
 */
export function classifyError(e: unknown): ErrInfo {
  if (!(e instanceof Error) && !isErrorLike(e)) {
    return { errClass: "non-error", errCode: "non-error" };
  }
  const name = String((e as { name?: unknown }).name ?? "Error");
  const message = String((e as { message?: unknown }).message ?? "");
  const errClass = (ERR_CLASSES as readonly string[]).includes(name)
    ? (name as ErrInfo["errClass"])
    : "Error";
  let errCode = "other";
  for (const [pattern, code] of ERR_CODE_PATTERNS) {
    if (pattern.test(message)) {
      errCode = code;
      break;
    }
  }
  const stack = (e as { stack?: unknown }).stack;
  return typeof stack === "string"
    ? { errClass, errCode, stack: sanitizeStack(stack) }
    : { errClass, errCode };
}

function isErrorLike(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    typeof (e as { message?: unknown }).message === "string"
  );
}

const FRAME_PATTERN =
  /^([\w$.]{0,64})@moz-extension:\/\/[0-9a-f-]{36}\/((?:content|background|options)\.js):(\d+):(\d+)$/;
const MAX_FRAMES = 10;

/**
 * Keep only stack frames from vimimin's own bundles, without the
 * moz-extension UUID. Frames from page scripts are dropped entirely.
 * Firefox format: "fn@moz-extension://<uuid>/content.js:12:34".
 */
export function sanitizeStack(stack: string): string {
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const m = FRAME_PATTERN.exec(line.trim());
    if (!m) continue;
    frames.push(`${m[1]}@${m[2]}:${m[3]}:${m[4]}`);
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames.join("\n");
}

/**
 * Firefox domains where content scripts are never injected.
 * https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Content_scripts
 */
const RESTRICTED_DOMAINS = [
  "accounts-static.cdn.mozilla.net",
  "accounts.firefox.com",
  "addons.cdn.mozilla.net",
  "addons.mozilla.org",
  "api.accounts.firefox.com",
  "content.cdn.mozilla.net",
  "discovery.addons.mozilla.org",
  "install.mozilla.org",
  "oauth.accounts.firefox.com",
  "profile.accounts.firefox.com",
  "support.mozilla.org",
  "sync.services.mozilla.com",
];

type UrlClass = {
  scheme: (typeof SCHEMES)[number];
  restrictedDomain: boolean;
};

/** Classify a URL without retaining host, path or query. */
export function classifyUrl(url: string | undefined): UrlClass {
  if (!url) return { scheme: "other", restrictedDomain: false };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { scheme: "other", restrictedDomain: false };
  }
  const proto = parsed.protocol.replace(/:$/, "");
  const scheme = (SCHEMES as readonly string[]).includes(proto)
    ? (proto as UrlClass["scheme"])
    : "other";
  return {
    scheme,
    restrictedDomain:
      (scheme === "https" || scheme === "http") &&
      RESTRICTED_DOMAINS.includes(parsed.hostname),
  };
}

/** Random hex id. Works in insecure contexts (crypto.randomUUID does not). */
export function randomId(bytes = 8): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}
