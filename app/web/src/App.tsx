import { useEffect, useMemo, useState } from "react";
import { api, type ChapterRef, type ChapterView, type Codex, type Overview } from "./api.ts";
import { CodexPane } from "./Codex.tsx";
import { toHtml } from "./markdown.ts";

type Pane = "chapters" | "read" | "codex";

const STAGE_LABEL: Record<string, string> = {
  planned: "Planned",
  briefed: "Briefed",
  drafted: "Drafted",
  verified: "Verified",
  reviewed: "Reviewed",
  approved: "Approved",
  remembered: "Approved",
  done: "Done",
  blocked: "Blocked",
};

export function App() {
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState<string>();
  const [point, setPoint] = useState<string>();
  const [pane, setPane] = useState<Pane>("read");

  useEffect(() => {
    api
      .overview()
      .then((o) => {
        setOverview(o);
        const all = o.books.flatMap((b) => b.chapters);
        const fromHash = decodeURIComponent(location.hash.slice(1));
        setPoint(all.find((c) => c.point === fromHash)?.point ?? all.filter((c) => c.written).at(-1)?.point ?? all[0]?.point);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  useEffect(() => {
    if (point) history.replaceState(null, "", `#${point}`);
  }, [point]);

  const chapters = useMemo(() => overview?.books.flatMap((b) => b.chapters) ?? [], [overview]);

  if (error) return <div className="empty">Couldn't load the novel. {error}</div>;
  if (!overview) return <div className="empty">Loading…</div>;

  const open = (p: string) => {
    setPoint(p);
    setPane("read");
  };

  return (
    <div className="shell" data-pane={pane}>
      <header className="top">
        <span className="mark" aria-hidden="true">◆</span>
        <span className="novel">{overview.title ?? "Untitled"}</span>
      </header>
      <nav className="pane chapters-pane" aria-label="Chapters">
        <ChapterList overview={overview} current={point} onOpen={open} />
      </nav>
      <main className="pane read-pane">{point ? <Reader point={point} chapters={chapters} onOpen={open} /> : <div className="empty">No chapters yet.</div>}</main>
      <aside className="pane codex-pane" aria-label="Codex">
        <CodexPane chapters={chapters} current={point} onOpen={open} />
      </aside>
      <nav className="tabs" aria-label="Views">
        {(["chapters", "read", "codex"] as Pane[]).map((p) => (
          <button key={p} className={pane === p ? "on" : ""} onClick={() => setPane(p)}>
            {p === "chapters" ? "Chapters" : p === "read" ? "Read" : "Codex"}
          </button>
        ))}
      </nav>
    </div>
  );
}

function ChapterList({ overview, current, onOpen }: { overview: Overview; current?: string; onOpen: (p: string) => void }) {
  return (
    <>
      {overview.books.map((b) => (
        <section key={b.book} className="book">
          <h2>
            Book {b.book}
            {b.title ? <span className="sub"> · {b.title}</span> : null}
          </h2>
          <ol>
            {b.chapters.map((c) => (
              <li key={c.point}>
                <button className={`chapter-link${c.point === current ? " on" : ""}${c.written ? "" : " unwritten"}`} onClick={() => onOpen(c.point)}>
                  <span className="num">{c.chapter}</span>
                  <span className="name">{c.title ?? "Untitled"}</span>
                  <span className={`dot stage-${c.stage}`} title={STAGE_LABEL[c.stage] ?? c.stage} />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}

function Reader({ point, chapters, onOpen }: { point: string; chapters: ChapterRef[]; onOpen: (p: string) => void }) {
  const [view, setView] = useState<ChapterView>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    setView(undefined);
    setError(undefined);
    api.chapter(point).then(setView, (e) => setError(String(e.message ?? e)));
    document.querySelector(".read-pane")?.scrollTo(0, 0);
  }, [point]);

  const i = chapters.findIndex((c) => c.point === point);
  const ref = chapters[i];
  if (error) return <div className="empty">{error}</div>;
  if (!view) return <div className="empty">Loading…</div>;

  return (
    <article className="reader">
      <p className="eyebrow">
        Book {view.book} · Chapter {view.chapter}
        {ref ? <span className={`pill stage-${ref.stage}`}>{STAGE_LABEL[ref.stage] ?? ref.stage}</span> : null}
      </p>
      <h1>{view.title ?? "Untitled"}</h1>

      {view.findings.length > 0 && (
        <section className="findings" aria-label="Open findings">
          {view.findings.map((f, n) => (
            <div key={n} className={`finding ${f.severity}`}>
              <span className="rule">
                {f.rule}
                {f.line ? ` · line ${f.line}` : ""}
              </span>
              <p>{f.problem}</p>
              {f.quote ? <blockquote>{f.quote}</blockquote> : null}
            </div>
          ))}
        </section>
      )}

      {view.prose ? (
        <div className="prose" dangerouslySetInnerHTML={{ __html: toHtml(view.prose) }} />
      ) : view.plan ? (
        <div className="planned">
          <p className="label">Not written yet. The plan:</p>
          <dl>
            <dt>Point of view</dt>
            <dd>{view.plan.pov}</dd>
            <dt>Job</dt>
            <dd>
              {view.plan.job.value}: {view.plan.job.from} → {view.plan.job.to}
            </dd>
            <dt>Ending</dt>
            <dd>
              {view.plan.ending.type}: {view.plan.ending.hook}
            </dd>
          </dl>
        </div>
      ) : null}

      {view.memory && (
        <section className="memory">
          <h2>After this chapter</h2>
          <p>{view.memory.summary}</p>
          {view.memory.changed.length > 0 && (
            <>
              <h3>What changed</h3>
              <ul>{view.memory.changed.map((c, n) => <li key={n}>{c}</li>)}</ul>
            </>
          )}
          {view.memory.openQuestions.length > 0 && (
            <>
              <h3>Open questions</h3>
              <ul>{view.memory.openQuestions.map((c, n) => <li key={n}>{c}</li>)}</ul>
            </>
          )}
        </section>
      )}

      <footer className="pager">
        {i > 0 ? <button onClick={() => onOpen(chapters[i - 1].point)}>← {chapters[i - 1].title ?? chapters[i - 1].point}</button> : <span />}
        {i >= 0 && i < chapters.length - 1 ? <button onClick={() => onOpen(chapters[i + 1].point)}>{chapters[i + 1].title ?? chapters[i + 1].point} →</button> : <span />}
      </footer>
    </article>
  );
}

export type { Codex };
