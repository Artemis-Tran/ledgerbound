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
