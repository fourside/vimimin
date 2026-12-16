// Compare src/core/hint-label.ts and hint-filter.ts with spec/hint_labels.dfy
// compiled to JavaScript, exhaustively over fixed ranges.
// usage: node spec/hint_labels.conform.mjs <hint_labels.js from `dafny translate js`>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { filterLabels } from "../src/core/hint-filter.ts";
import { generateLabels } from "../src/core/hint-label.ts";

const compiled = process.argv[2];
const require = createRequire(compiled);
const context = { require, process, console, module: {}, exports: {} };
vm.createContext(context);
vm.runInContext(
  `${readFileSync(compiled, "utf8")}
   globalThis.__dafny = _dafny; globalThis.__module = _module;`,
  context,
);
const { __dafny: dafny, __module: mod } = context;
const BigNumber = require("bignumber.js");
const D = mod.__default;

const toStr = (s) => s.toVerbatimString(false);
const fromStr = (s) => dafny.Seq.UnicodeFromString(s);
const dafnyLabels = (n) => [...D.GenerateLabels(new BigNumber(n))].map(toStr);

function dafnyFilter(input, labels) {
  const r = D.FilterLabels(
    fromStr(input),
    dafny.Seq.of(...labels.map(fromStr)),
  );
  if (r.is_Narrowed) {
    return { status: "narrowed", remaining: [...r.dtor_remaining].map(toStr) };
  }
  if (r.is_Matched) {
    return { status: "matched", label: toStr(r.dtor_matched) };
  }
  return { status: "none" };
}

let failures = 0;
const check = (what, ts, dfy) => {
  if (JSON.stringify(ts) !== JSON.stringify(dfy)) {
    failures++;
    if (failures <= 5) {
      console.log(
        `MISMATCH ${what}\n  ts:    ${JSON.stringify(ts)}\n  dafny: ${JSON.stringify(dfy)}`,
      );
    }
  }
};

for (let n = -2; n <= 800; n++) {
  check(`generateLabels(${n})`, generateLabels(n), dafnyLabels(n));
}

const alphabet = [..."asdfghjkl", "x", "A"];
function* inputs(maxLength) {
  yield "";
  let level = [""];
  for (let len = 1; len <= maxLength; len++) {
    level = level.flatMap((p) => alphabet.map((c) => p + c));
    yield* level;
  }
}
let filterCases = 0;
for (const n of [1, 2, 8, 9, 10, 80, 81, 82]) {
  const labels = generateLabels(n);
  const maxLength = labels[0].length + 1;
  for (const input of inputs(maxLength)) {
    check(
      `filterLabels(${JSON.stringify(input)}, ${n} labels)`,
      filterLabels(input, labels),
      dafnyFilter(input, labels),
    );
    filterCases++;
  }
}

console.log(
  `generateLabels: 803 counts, filterLabels: ${filterCases} inputs, mismatches: ${failures}`,
);
process.exit(failures === 0 ? 0 : 1);
