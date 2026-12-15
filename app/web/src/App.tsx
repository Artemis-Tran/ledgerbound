import { useEffect, useMemo, useState } from "react";
import { api, type ChapterRef, type ChapterView, type Codex, type OnScreen, type Overview } from "./api.ts";
import { ChatPane, useChat } from "./Chat.tsx";
import { CodexPane, type CodexFocus } from "./Codex.tsx";
import { InboxList, TicReview, useInbox, type TicRef } from "./Inbox.tsx";
import { toHtml } from "./markdown.ts";

type Pane = "chapters" | "read" | "codex" | "inbox" | "chat";

const PANE_LABEL: Record<Pane, string> = { chapters: "Chapters", read: "Read", codex: "Codex", inbox: "Inbox", chat: "Chat" };

/** True on a phone-sized screen, where the panes are tabs. */
function useNarrow() {
  const query = "(max-width: 900px)";
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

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
  const [side, setSide] = useState<"chapters" | "inbox">("chapters");
  const [tic, setTic] = useState<TicRef>();
  const box = useInbox();
  const chat = useChat();
  const narrow = useNarrow();
  const [focus, setFocus] = useState<CodexFocus>(null);
  const [dock, setDock] = useState(() => localStorage.getItem("chat-dock") !== "closed");
  useEffect(() => localStorage.setItem("chat-dock", dock ? "open" : "closed"), [dock]);
  const waiting = (box.inbox?.items.filter((i) => !(i.kind === "tic-pass" && i.answer)).length ?? 0) + chat.pending.length;
  // A run's end can change what waits in the Inbox, and the stages of the chapters.
  const runsEnded = [...chat.runs.values()].filter((r) => r.ended).length;
  useEffect(() => {
    if (!runsEnded) return;
    box.refresh();
    api.overview().then(setOverview, () => undefined);
  }, [runsEnded]);
  useEffect(() => void box.refresh(), [chat.pending.length]);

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
  const points = useMemo(() => new Set(chapters.map((c) => c.point)), [chapters]);

  if (error) return <div className="empty">Couldn't load the novel. {error}</div>;
  if (!overview) return <div className="empty">Loading…</div>;

  const open = (p: string) => {
    setPoint(p);
    setTic(undefined);
    setPane("read");
  };
  const openTic = (t: TicRef) => {
    setTic(t);
    setPane("read");
  };
  const toChat = () => (narrow ? setPane("chat") : setDock(true));
  /** A run that the author asked for with a button: it shows in the chat. */
  const runFromButton = async (make: () => Promise<unknown>) => {
    await make();
    toChat();
  };
  const onScreen: OnScreen = {
    ...(tic ? { review: tic } : point ? { point, title: chapters.find((c) => c.point === point)?.title ?? undefined } : {}),
    ...(focus ? { codex: focus } : {}),
  };
  const inboxList = (
    <InboxList
      inbox={box.inbox}
      error={box.error}
      openTic={tic}
      onOpenTic={openTic}
      onOpenChapter={open}
      onChanged={box.refresh}
      onRun={runFromButton}
    />
  );
  const chatPane = <ChatPane chat={chat} onScreen={onScreen} onOpenChapter={open} points={points} />;
  const lastClaude = [...chat.messages].reverse().find((m) => m.role === "claude" && m.text);
  const dockLine = chat.pending.length
    ? `${chat.pending.length} waiting for your answer`
    : chat.active.length
      ? `Running: ${chat.active[0].title}`
      : chat.busy
        ? "Answering…"
        : (lastClaude?.text.replace(/\s+/g, " ").slice(0, 120) ?? "Ask about your story, or start a run");

  return (
    <div className="shell" data-pane={pane}>
      <header className="top">
        <span className="mark" aria-hidden="true">◆</span>
        <span className="novel">{overview.title ?? "Untitled"}</span>
      </header>
      <nav className="pane chapters-pane" aria-label="Chapters and inbox">
        <div className="side-switch segments" role="tablist">
          <button role="tab" aria-selected={side === "chapters"} className={side === "chapters" ? "on" : ""} onClick={() => setSide("chapters")}>
            Chapters
          </button>
          <button role="tab" aria-selected={side === "inbox"} className={side === "inbox" ? "on" : ""} onClick={() => setSide("inbox")}>
            Inbox{waiting ? <span className="badge">{waiting}</span> : null}
          </button>
        </div>
        {side === "chapters" ? <ChapterList overview={overview} current={tic ? undefined : point} onOpen={open} /> : inboxList}
      </nav>
      <div className={`read-col${dock && !narrow ? " docked" : ""}`}>
        <main className="pane read-pane">
          {tic ? (
            <TicReview tic={tic} onSaved={box.refresh} onClose={() => setTic(undefined)} onRun={runFromButton} />
          ) : point ? (
            <Reader point={point} chapters={chapters} onOpen={open} />
          ) : (
            <div className="empty">No chapters yet.</div>
          )}
        </main>
        {!narrow && (
          <section className="chat-dock" aria-label="Chat">
            <button className="dock-bar" onClick={() => setDock(!dock)} aria-expanded={dock}>
              <span className="dock-title">Chat</span>
              {(chat.active.length > 0 || chat.busy) && <span className="spinner" aria-hidden="true" />}
              {chat.pending.length > 0 && <span className="badge">{chat.pending.length}</span>}
              <span className="dock-line">{dock ? "" : dockLine}</span>
              <span className="dock-toggle">{dock ? "Hide ▾" : "Show ▴"}</span>
            </button>
            {dock && chatPane}
          </section>
        )}
      </div>
      <section className="pane inbox-pane" aria-label="Inbox">
        {inboxList}
      </section>
      <aside className="pane codex-pane" aria-label="Codex">
        <CodexPane chapters={chapters} current={point} onOpen={open} onFocus={setFocus} />
      </aside>
      {narrow && (
        <section className="pane chat-pane" aria-label="Chat">
          {chatPane}
        </section>
      )}
      <nav className="tabs" aria-label="Views">
        {(["chapters", "read", "codex", "chat", "inbox"] as Pane[]).map((p) => (
          <button key={p} className={pane === p ? "on" : ""} onClick={() => (setPane(p), p === "chapters" && setSide("chapters"))}>
            {PANE_LABEL[p]}
            {p === "inbox" && waiting ? <span className="badge">{waiting}</span> : null}
            {p === "chat" && (chat.active.length > 0 || chat.busy) ? <span className="spinner" aria-hidden="true" /> : null}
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
