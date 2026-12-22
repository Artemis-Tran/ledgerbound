/**
 * Which requests the API takes: only those from the app's own page, or from a program such as curl.
 * The API can start a run, so a page of another website that is open in the author's browser must not reach it.
 */
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { hostname } from "node:os";

/**
 * Whether the name in the address can be this computer's: an IP address, localhost, a name with no dot, a Tailscale
 * name, or a name of the home network. Another website can point its own domain at this computer, and then its page has
 * the same origin as the app, so a public domain is refused.
 */
function ownName(host: string): boolean {
  const name = new URL(`http://${host}`).hostname.replace(/\.$/, "");
  if (isIP(name.replace(/^\[|\]$/g, ""))) return true;
  return !name.includes(".") || /\.(ts\.net|local|localhost)$/.test(name) || name === hostname().toLowerCase();
}

/** Why the API refuses a request, or undefined when it takes it. */
export function refusal(req: IncomingMessage): string | undefined {
  const { host, origin } = req.headers;
  try {
    if (!host || !ownName(host)) return `the app does not answer at the address ${host ?? "(none)"}: open it at localhost, an IP address or the computer's Tailscale name`;
    // A browser sends the origin with each POST. A program sends none.
    if (origin !== undefined && new URL(origin).host !== new URL(`http://${host}`).host) return "this request comes from another website";
  } catch {
    // An origin of "null" (a sandboxed page or a file), or a broken address.
    return "this request comes from an unknown page";
  }
  return undefined;
}
