type Rect = { readonly top: number; readonly height: number };

function offsetToRest(rect: Rect, viewportHeight: number): number {
  if (rect.height >= viewportHeight) {
    return rect.top;
  }
  return rect.top - (viewportHeight - rect.height) / 2;
}

export function findItemScroll(
  rects: readonly Rect[],
  viewportHeight: number,
  threshold: number,
  direction: "next" | "prev",
): number | undefined {
  const offsets = rects
    .filter((r) => r.height > 0)
    .map((r) => offsetToRest(r, viewportHeight));
  if (direction === "next") {
    return offsets.find((o) => o > threshold);
  }
  for (let i = offsets.length - 1; i >= 0; i--) {
    const o = offsets[i];
    if (o !== undefined && o < -threshold) {
      return o;
    }
  }
  return undefined;
}
