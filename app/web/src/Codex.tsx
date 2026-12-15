import { useEffect, useMemo, useState } from "react";
import { api, type ChapterRef, type CharacterView, type Codex, type LoreView, type ThreadView } from "./api.ts";
import { toHtml } from "./markdown.ts";

type Section = "characters" | "lore" | "threads" | "record";
type Open = { kind: "character" | "lore"; id: string } | null;

const SECTIONS: [Section, string][] = [
  ["characters", "Characters"],
  ["lore", "Lore"],
  ["threads", "Threads"],
  ["record", "Record"],
];

const THREAD_STATE = { "not-yet": "Not planted yet", open: "Open", "paid-off": "Paid off" } as const;

/** The open Codex entry, for the chat: what the author looks at. */
export type CodexFocus = { kind: "character" | "lore"; id: string; name: string; at: string | null } | null;

export function CodexPane({ chapters: all, current, onOpen, onFocus }: { chapters: ChapterRef[]; current?: string; onOpen: (p: string) => void; onFocus?: (f: CodexFocus) => void }) {
  // The slider: the start of each chapter up to the last one written, then "the story so far" at the end.
  const lastWritten = all.map((c) => c.written).lastIndexOf(true);
  const chapters = useMemo(() => all.slice(0, lastWritten + 1), [all, lastWritten]);
  const [at, setAt] = useState<number>(chapters.length);
  const [codex, setCodex] = useState<Codex>();
  const [error, setError] = useState<string>();
  const [section, setSection] = useState<Section>("characters");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);

  useEffect(() => setAt(chapters.length), [chapters.length]);
  const point = at < chapters.length ? chapters[at].point : null;

  useEffect(() => {
    api.codex(point).then((c) => (setCodex(c), setError(undefined)), (e) => setError(String(e.message ?? e)));
  }, [point]);

  useEffect(() => {
    if (!onFocus) return;
    const name = open?.kind === "character" ? codex?.characters.find((c) => c.id === open.id)?.name : open ? codex?.lore.find((l) => l.id === open.id)?.title : undefined;
    onFocus(open ? { kind: open.kind, id: open.id, name: name ?? open.id, at: point } : null);
  }, [open, point, codex]);

  const q = query.trim().toLowerCase();
  const match = (...texts: (string | null | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q));

  const characters = useMemo(() => codex?.characters.filter((c) => match(c.name, c.body, ...c.aliases)) ?? [], [codex, q]);
  const lore = useMemo(() => codex?.lore.filter((l) => match(l.title, l.body, l.category, ...l.aliases)) ?? [], [codex, q]);
  const threads = useMemo(() => codex?.threads.filter((t) => match(t.id, t.summary, t.kind)) ?? [], [codex, q]);

  const syncIndex = chapters.findIndex((c) => c.point === current);

  return (
    <div className="codex">
      <div className="codex-head">
        <h2>Codex</h2>
        <label className="as-of">
          <span>{point ? `As of the start of ${point}` : "The story so far"}</span>
          <input type="range" min={0} max={chapters.length} step={1} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="As of chapter" />
        </label>
        <div className="as-of-actions">
          {syncIndex >= 0 && syncIndex !== at && (
            <button className="link" onClick={() => setAt(syncIndex)}>
              Match the chapter I'm reading
            </button>
          )}
          {at !== chapters.length && (
            <button className="link" onClick={() => setAt(chapters.length)}>
              Back to the story so far
            </button>
          )}
        </div>
        <input type="search" placeholder="Search characters, lore, threads" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="segments" role="tablist">
          {SECTIONS.map(([s, label]) => (
            <button key={s} role="tab" aria-selected={section === s} className={section === s ? "on" : ""} onClick={() => (setSection(s), setOpen(null))}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="codex-body">
        {error && <div className="empty">{error}</div>}
        {!codex && !error && <div className="empty">Loading…</div>}
        {codex && open?.kind === "character" && (
          <CharacterCard c={codex.characters.find((c) => c.id === open.id)} onBack={() => setOpen(null)} onOpen={onOpen} onPerson={(id) => setOpen({ kind: "character", id })} />
        )}
        {codex && open?.kind === "lore" && <LoreCard l={codex.lore.find((l) => l.id === open.id)} onBack={() => setOpen(null)} onOpen={onOpen} />}
        {codex && !open && section === "characters" && (
          <ul className="entries">
            {characters.map((c) => (
              <li key={c.id}>
                <button onClick={() => setOpen({ kind: "character", id: c.id })}>
                  <span className="avatar" aria-hidden="true">{initials(c.name)}</span>
                  <span className="entry-text">
                    <span className="entry-title">{c.name}</span>
                    <span className="entry-sub">
                      {c.role}
                      {c.lastSeen ? ` · last seen ${c.lastSeen}` : point ? " · not on the page yet" : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!characters.length && <li className="none">No match.</li>}
          </ul>
        )}
        {codex && !open && section === "lore" && (
          <ul className="entries">
            {lore.map((l) => (
              <li key={l.id}>
                <button onClick={() => setOpen({ kind: "lore", id: l.id })}>
                  <span className="entry-text">
                    <span className="entry-title">{l.title}</span>
                    <span className="entry-sub">
                      {l.category}
                      {l.changes.length ? ` · changed ${l.changes.length}×` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!lore.length && <li className="none">No match.</li>}
          </ul>
        )}
        {codex && !open && section === "threads" && <Threads threads={threads} onOpen={onOpen} />}
        {codex && !open && section === "record" && <Record codex={codex} />}
      </div>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .slice(-2)
    .map((w) => w[0])
    .join("");

function Points({ points, onOpen }: { points: string[]; onOpen: (p: string) => void }) {
  return (
    <span className="points">
      {points.map((p) => (
        <button key={p} className="chip" onClick={() => onOpen(p)}>
          {p}
        </button>
      ))}
    </span>
  );
}

function Changes({ changes }: { changes: { since: string; text: string }[] }) {
  if (!changes.length) return null;
  return (
    <>
      <h3>Changes so far</h3>
      <ul className="changes">
        {changes.map((c, n) => (
          <li key={n}>
            <span className="since">Since {c.since}</span> {c.text}
          </li>
        ))}
      </ul>
    </>
  );
}

function CharacterCard({ c, onBack, onOpen, onPerson }: { c?: CharacterView; onBack: () => void; onOpen: (p: string) => void; onPerson: (id: string) => void }) {
  if (!c) return <button className="link" onClick={onBack}>← Back</button>;
  const inner: [string, string | null][] = [
    ["Wants", c.want],
    ["Needs", c.need],
    ["Believes", c.lie],
    ["Wound", c.wound],
    ["Contradiction", c.contradiction],
  ];
  return (
    <div className="card">
      <button className="link" onClick={onBack}>← Characters</button>
      <h3 className="card-title">{c.name}</h3>
      <p className="entry-sub">
        {c.role}
        {c.aliases.length ? ` · also ${c.aliases.join(", ")}` : ""}
      </p>
      <div className="prose small" dangerouslySetInnerHTML={{ __html: toHtml(c.body) }} />
      {inner.some(([, v]) => v) && (
        <dl className="facts">
          {inner.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {(c.appearance.parts.length > 0 || c.appearance.signature.length > 0) && (
        <>
          <h3>Looks</h3>
          <dl className="facts">
            {c.appearance.parts.map((p) => (
              <div key={p.part}>
                <dt>{p.part}</dt>
                <dd>
                  {p.text}
                  {p.since ? <span className="since"> since {p.since}</span> : null}
                </dd>
              </div>
            ))}
            {c.appearance.signature.length > 0 && (
              <div>
                <dt>Signature</dt>
                <dd>{c.appearance.signature.join("; ")}</dd>
              </div>
            )}
          </dl>
        </>
      )}
      {c.relationships.length > 0 && (
        <>
          <h3>Relationships</h3>
          <ul className="changes">
            {c.relationships.map((r) => (
              <li key={r.id}>
                <button className="link inline" onClick={() => onPerson(r.with)}>
                  {r.withName}
                </button>
                {r.romance ? " (romance)" : ""}
                {r.now ? `: ${r.now}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {c.beats.length > 0 && (
        <>
          <h3>Arc so far</h3>
          <ol className="beats">
            {c.beats.map((b, n) => (
              <li key={n}>
                <span className="since">
                  Book {b.book}, {b.act}
                </span>{" "}
                {b.beat}
              </li>
            ))}
          </ol>
        </>
      )}
      <Changes changes={c.changes} />
      <h3>Voice</h3>
      <dl className="facts">
        <div>
          <dt>Vocabulary</dt>
          <dd>{c.voice.vocabulary}</dd>
        </div>
        <div>
          <dt>Sentences</dt>
          <dd>{c.voice.sentence_length}</dd>
        </div>
        {c.voice.verbal_habits.length > 0 && (
          <div>
            <dt>Habits</dt>
            <dd>{c.voice.verbal_habits.join("; ")}</dd>
          </div>
        )}
        {c.voice.never_says.length > 0 && (
          <div>
            <dt>Never says</dt>
            <dd>{c.voice.never_says.join("; ")}</dd>
          </div>
        )}
        {c.voice.humour && (
          <div>
            <dt>Humour</dt>
            <dd>{c.voice.humour}</dd>
          </div>
        )}
      </dl>
      {c.appearances.length > 0 && (
        <>
          <h3>On the page in</h3>
          <Points points={c.appearances} onOpen={onOpen} />
        </>
      )}
    </div>
  );
}

function LoreCard({ l, onBack, onOpen }: { l?: LoreView; onBack: () => void; onOpen: (p: string) => void }) {
  if (!l) return <button className="link" onClick={onBack}>← Back</button>;
  return (
    <div className="card">
      <button className="link" onClick={onBack}>← Lore</button>
      <h3 className="card-title">{l.title}</h3>
      <p className="entry-sub">
        {l.category}
        {l.aliases.length ? ` · also ${l.aliases.join(", ")}` : ""}
      </p>
      <div className="prose small" dangerouslySetInnerHTML={{ __html: toHtml(l.body) }} />
      <Changes changes={l.changes} />
      {l.chapters.length > 0 && (
        <>
          <h3>Named in</h3>
          <Points points={l.chapters} onOpen={onOpen} />
        </>
      )}
    </div>
  );
}

function Threads({ threads, onOpen }: { threads: ThreadView[]; onOpen: (p: string) => void }) {
  const order: ThreadView["state"][] = ["open", "not-yet", "paid-off"];
  const isPoint = (p: string) => /^\d+\.\d{2}$/.test(p);
  return (
    <>
      {order.map((state) => {
        const list = threads.filter((t) => t.state === state);
        if (!list.length) return null;
        return (
          <section key={state} className="thread-group">
            <h3>{THREAD_STATE[state]}</h3>
            <ul className="threads">
              {list.map((t) => (
                <li key={t.id} className={`thread ${t.state}`}>
                  <span className="entry-sub">{t.kind}</span>
                  <p>{t.summary}</p>
                  <span className="thread-path">
                    {[["Planted", t.plant], ...t.beats.map((b) => ["Beat", b]), ["Payoff", t.payoff]].map(([k, p], n) => (
                      <span key={n}>
                        {k}{" "}
                        {isPoint(p) ? (
                          <button className="chip" onClick={() => onOpen(p)}>
                            {p}
                          </button>
                        ) : (
                          <code>{p}</code>
                        )}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!threads.length && <p className="none">No match.</p>}
    </>
  );
}

function show(v: unknown): string {
  if (Array.isArray(v)) return v.length ? v.map(show).join(", ") : "none";
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => `${k}: ${show(x)}`).join("; ");
  return String(v);
}

function Record({ codex }: { codex: Codex }) {
  return (
    <div className="record">
      {(codex.record.day !== null || codex.record.time) && (
        <p className="entry-sub">
          {codex.record.day !== null ? `Day ${codex.record.day}` : ""}
          {codex.record.time ? ` · ${codex.record.time}` : ""}
        </p>
      )}
      {codex.record.entities.map((e) => (
        <div key={e.id} className="entity">
          <p className="entry-title">
            {e.name} <span className="entry-sub">{e.type}</span>
          </p>
          <dl className="facts">
            {Object.entries(e.fields).map(([k, v]) => (
              <div key={k}>
                <dt>{k.replace(/_/g, " ")}</dt>
                <dd>{show(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
