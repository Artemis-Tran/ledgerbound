import DOMPurify from "dompurify";
import { marked } from "marked";

/** Markdown from the novel repo as safe HTML. A fenced block is a status window. */
export function toHtml(md: string): string {
  const html = marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
  return DOMPurify.sanitize(html.replace(/<pre><code[^>]*>/g, '<pre class="window"><code>'));
}

/**
 * A chat answer as safe HTML. Each chapter point that the novel has (1.07) becomes a link that opens the chapter;
 * a point inside code or a link stays as it is.
 */
export function chatHtml(md: string, points: Set<string>): string {
  const html = DOMPurify.sanitize(marked.parse(md, { async: false, gfm: true, breaks: false }) as string);
  let skip = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(code|a|pre)\b/i.test(part)) skip++;
        else if (/^<\/(code|a|pre)>/i.test(part)) skip = Math.max(0, skip - 1);
        return part;
      }
      if (skip) return part;
      return part.replace(/\b(\d{1,2})\.(\d{1,2})\b/g, (m, b: string, c: string) => {
        const p = `${Number(b)}.${c.padStart(2, "0")}`;
        return points.has(p) ? `<a href="#${p}" data-point="${p}">${m}</a>` : m;
      });
    })
    .join("");
}
