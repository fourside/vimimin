type MatchRange = {
  start: number;
  length: number;
};

export function findMatches(query: string, text: string): MatchRange[] {
  if (query === "") {
    return [];
  }

  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"),
    "giu",
  );
  const ranges: MatchRange[] = [];

  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    ranges.push({ start: m.index, length: m[0].length });
    const codePoint = text.codePointAt(m.index) ?? 0;
    pattern.lastIndex = m.index + (codePoint > 0xffff ? 2 : 1);
  }

  return ranges;
}
