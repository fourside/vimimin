export function formatMarkdownLink(title: string, url: string): string {
  const escaped = title.replace(/\s+/g, " ").replace(/[\\[\]]/g, "\\$&");
  return `[${escaped}](${url})`;
}
