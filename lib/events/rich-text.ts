/**
 * A small, safe formatting layer for event descriptions: `## ` headings,
 * `- ` bullets, `**bold**` and `[text](https://…)` links. Everything else is
 * plain text, which React escapes, so no HTML ever gets through.
 */

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "bold"; children: InlineNode[] }
  | { type: "link"; href: string; text: string };

export type RichBlock =
  | { type: "heading"; children: InlineNode[] }
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "list"; items: InlineNode[][] };

// Only https links; anything else stays as literal text.
const INLINE = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|\*\*([^*\n]+?)\*\*/g;

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push({ type: "text", text: text.slice(last, index) });
    if (match[2]) {
      nodes.push({ type: "link", text: match[1], href: match[2] });
    } else {
      nodes.push({ type: "bold", children: parseInline(match[3]) });
    }
    last = index + match[0].length;
  }
  if (last < text.length) nodes.push({ type: "text", text: text.slice(last) });
  return nodes;
}

export function parseRichText(source: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
      paragraph = [];
    }
    if (list.length > 0) {
      blocks.push({ type: "list", items: list.map(parseInline) });
      list = [];
    }
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ type: "heading", children: parseInline(line.slice(3).trim()) });
    } else if (/^[-•]\s+/.test(line)) {
      if (paragraph.length > 0) flush();
      list.push(line.replace(/^[-•]\s+/, ""));
    } else {
      if (list.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
