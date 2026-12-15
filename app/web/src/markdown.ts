import DOMPurify from "dompurify";
import { marked } from "marked";

/** Markdown from the novel repo as safe HTML. A fenced block is a status window. */
export function toHtml(md: string): string {
  const html = marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
  return DOMPurify.sanitize(html.replace(/<pre><code[^>]*>/g, '<pre class="window"><code>'));
}
