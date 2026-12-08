export function onOutside(container: Element, close: () => void): () => void {
  const handler = (e: Event) => {
    if (!container.contains(e.target as Node)) {
      close();
    }
  };
  document.addEventListener("mousedown", handler, true);
  document.addEventListener("focusin", handler, true);
  return () => {
    document.removeEventListener("mousedown", handler, true);
    document.removeEventListener("focusin", handler, true);
  };
}
