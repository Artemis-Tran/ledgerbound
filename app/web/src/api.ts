/** The shapes of the app server's JSON (app/server/views.ts). */

export interface ChapterRef {
  point: string;
  book: number;
  chapter: number;
  title: string | null;
  stage: string;
  written: boolean;
}

export interface Overview {
  title: string | null;
  books: { book: number; title: string | null; chapters: ChapterRef[] }[];
}

export interface Finding {
  severity: "error" | "warn";
  rule: string;
  line?: number;
  quote?: string;
  problem: string;
}

export interface ChapterView {
  point: string;
  book: number;
  chapter: number;
  title: string | null;
  status: string | null;
  prose: string | null;
  plan: { pov: string; job: { value: string; from: string; to: string }; ending: { type: string; hook: string } } | null;
  memory: { summary: string; changed: string[]; openQuestions: string[]; appeared: string[] } | null;
  findings: Finding[];
}

export interface Change {
  since: string;
  text: string;
}

export interface CharacterView {
  id: string;
  name: string;
  role: "protagonist" | "main" | "supporting";
  aliases: string[];
  body: string;
  want: string | null;
  need: string | null;
  lie: string | null;
  wound: string | null;
  contradiction: string | null;
  appearance: { parts: { part: string; text: string; since?: string }[]; signature: string[] };
  voice: { vocabulary: string; sentence_length: string; verbal_habits: string[]; never_says: string[]; humour?: string };
  beats: { book: number; act: string; beat: string }[];
  changes: Change[];
  relationships: { id: string; with: string; withName: string; romance: boolean; now: string | null }[];
  lastSeen: string | null;
  appearances: string[];
}

export interface LoreView {
  id: string;
  title: string;
  category: string;
  aliases: string[];
  body: string;
  changes: Change[];
  chapters: string[];
}

export interface ThreadView {
  id: string;
  kind: string;
  summary: string;
  plant: string;
  beats: string[];
  payoff: string;
  state: "not-yet" | "open" | "paid-off";
}

export interface Codex {
  point: string | null;
  characters: CharacterView[];
  lore: LoreView[];
  threads: ThreadView[];
  record: { day: number | null; time: string | null; entities: { id: string; type: string; name: string; fields: Record<string, unknown> }[] };
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `${res.status} from ${path}`);
  return body as T;
}

export const api = {
  overview: () => get<Overview>("/api/overview"),
  chapter: (point: string) => get<ChapterView>(`/api/chapters/${point}`),
  codex: (at: string | null) => get<Codex>(at ? `/api/codex?at=${encodeURIComponent(at)}` : "/api/codex"),
};

export interface TicAnswer {
  restore?: number[];
  strictness?: string;
  saved: string;
}

export type InboxItem =
  | { kind: "approve"; checkpoint: string; covers: string; files: string[] }
  | { kind: "blocked"; point: string; title: string | null; note: string | null; errors: { rule: string; line?: number; problem: string; quote?: string }[] }
  | { kind: "tic-pass"; slug: string; tic: string; batch: number; points: string[]; strictness: string | null; answer: TicAnswer | null };

export interface LockInfo {
  by: string;
  what: string;
  started: string;
}

export interface Inbox {
  items: InboxItem[];
  lock: LockInfo | null;
}

export interface TicChange {
  n: number;
  point: string;
  before: string;
  after: string;
  line_before: number;
  line_after: number;
}

export interface TicBatch {
  slug: string;
  tic: string;
  batch: number;
  strictness: string | null;
  answer: TicAnswer | null;
  chapters: { point: string; title: string | null; count: number }[];
  changes: TicChange[];
  total: number;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error ?? out.message ?? `${res.status} from ${path}`);
  return out as T;
}

export const inboxApi = {
  inbox: () => get<Inbox>("/api/inbox"),
  batch: (slug: string, batch: number) => get<TicBatch>(`/api/tic-pass/${encodeURIComponent(slug)}/batches/${batch}`),
  answer: (slug: string, batch: number, answer: { restore: number[] } | { strictness: string }) =>
    post<{ answer: TicAnswer }>(`/api/tic-pass/${encodeURIComponent(slug)}/batches/${batch}/answer`, answer),
  approve: (checkpoint: string) => post<{ ok: boolean; message: string }>(`/api/checkpoints/${encodeURIComponent(checkpoint)}/approve`),
};
