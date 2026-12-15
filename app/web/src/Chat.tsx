import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { chatApi, type ChatMessage, type ChatSnapshot, type HubEvent, type OnScreen, type Pending, type Question, type Run } from "./api.ts";
import { chatHtml } from "./markdown.ts";

/** The chat, the runs and the cards that wait for an answer, kept live from the server's events. */
export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [runs, setRuns] = useState<Map<string, Run>>(new Map());
  const [pending, setPending] = useState<Pending[]>([]);
  const [skills, setSkills] = useState<ChatSnapshot["skills"]>([]);
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const load = () =>
      chatApi.snapshot().then(
        (s) => {
          setMessages(s.messages);
          setRuns(new Map(s.runs.map((r) => [r.id, r])));
          setPending(s.pending);
          setSkills(s.skills);
          setError(undefined);
          setLoaded(true);
        },
        (e) => (setError(String(e.message ?? e)), setLoaded(true)),
      );
    const source = new EventSource("/api/events");
    // On each (re)connect, load the whole state, so nothing from the time offline is missing.
    source.onopen = () => void load();
    source.onmessage = (ev) => {
      const e = JSON.parse(ev.data) as HubEvent;
      if (e.type === "message") setMessages((ms) => (ms.some((m) => m.id === e.message.id) ? ms.map((m) => (m.id === e.message.id ? e.message : m)) : [...ms, e.message]));
      else if (e.type === "run") setRuns((rs) => new Map(rs).set(e.run.id, e.run));
      else if (e.type === "pending") setPending((ps) => [...ps.filter((p) => p.id !== e.pending.id), e.pending]);
      else setPending((ps) => ps.filter((p) => p.id !== e.id));
    };
    void load();
    return () => source.close();
  }, []);

  const busy = messages.some((m) => m.state === "streaming");
  const active = [...runs.values()].filter((r) => r.state === "running" || r.state === "waiting");
  return { messages, runs, pending, skills, error, loaded, busy, active };
}

export type ChatState = ReturnType<typeof useChat>;

const when = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** A click on a chapter point in an answer opens the chapter. */
function pointClick(onOpenChapter: (p: string) => void) {
  return (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a[data-point]");
    if (!a) return;
    e.preventDefault();
    onOpenChapter(a.getAttribute("data-point")!);
  };
}

export function screenLine(s: OnScreen): string {
  const parts: string[] = [];
  if (s.review) parts.push(`tic-pass review, batch ${s.review.batch}`);
  else if (s.point) parts.push(`chapter ${s.point}`);
  if (s.codex) parts.push(`Codex: ${s.codex.name ?? s.codex.id}${s.codex.at ? ` at ${s.codex.at}` : ""}`);
  return parts.join(" · ");
}

export function ChatPane({ chat, onScreen, onOpenChapter, points }: { chat: ChatState; onScreen: OnScreen; onOpenChapter: (p: string) => void; points: Set<string> }) {
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const last = chat.messages.at(-1);

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, last?.text, last?.state, chat.pending.length, chat.runs]);

  const newTopic = async () => {
    setSendError(undefined);
    stick.current = true;
    try {
      await chatApi.newTopic();
    } catch (e) {
      setSendError((e as Error).message);
    }
  };
  const send = async () => {
    const text = draft.trim();
    if (!text || chat.busy) return;
    setSendError(undefined);
    setDraft("");
    stick.current = true;
    // As in Claude Code: /clear (or /new) starts a new topic instead of going to Claude.
    if (/^\/(clear|new)$/i.test(text)) return void newTopic();
    try {
      await chatApi.send(text, onScreen);
    } catch (e) {
      setDraft(text);
      setSendError((e as Error).message);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  const chatQuestions = chat.pending.filter((p) => "chat" in p.source);
  const sees = screenLine(onScreen);

  return (
    <div className="chat">
      <div
        className="chat-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        onClick={pointClick(onOpenChapter)}
      >
        {chat.error && <p className="error-note">{chat.error}</p>}
        {chat.loaded && chat.messages.length === 0 && (
          <div className="chat-empty">
            <p className="entry-title">Ask about your story, or start a run</p>
            <p className="entry-sub">"What does Sabine know about the token by now?" · "Write the next chapter" · "Tic-pass 1.03–1.08, medium, long similes"</p>
          </div>
        )}
        {chat.messages.map((m) =>
          m.topic ? (
            <div key={m.id} className="topic-break" role="separator">
              <span>New topic · Claude doesn't see the messages above</span>
            </div>
          ) : m.runId ? (
            chat.runs.get(m.runId) && <RunCard key={m.id} run={chat.runs.get(m.runId)!} pending={chat.pending.filter((p) => "run" in p.source && p.source.run === m.runId)} points={points} />
          ) : (
            <Message key={m.id} m={m} points={points} />
          ),
        )}
        {chatQuestions.map((p) => (
          <PendingCard key={p.id} p={p} />
        ))}
      </div>
      <div className="composer">
        {sendError && <p className="error-note">{sendError}</p>}
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          placeholder="Ask about the story, or ask for a run"
          aria-label="Message"
        />
        <div className="composer-row">
          <span className="sees" title="Claude sees what you have open">
            {sees ? `Sees ${sees}` : ""}
          </span>
          {chat.messages.length > 0 && !chat.messages.at(-1)?.topic && !chat.busy && (
            <button className="link" onClick={() => void newTopic()} title="Claude won't see the messages before this (or type /clear)">
              New topic
            </button>
          )}
          {chat.busy ? (
            <button onClick={() => void chatApi.stop()}>Stop</button>
          ) : (
            <button className="primary" onClick={() => void send()} disabled={!draft.trim()}>
              Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Message({ m, points }: { m: ChatMessage; points: Set<string> }) {
  const html = useMemo(() => (m.role === "claude" ? chatHtml(m.text, points) : ""), [m.text, m.role, points]);
  if (m.role === "author") {
    return (
      <div className="msg author">
        <p>{m.text}</p>
        <span className="msg-meta">
          {when(m.at)}
          {m.onScreen && screenLine(m.onScreen) ? ` · ${screenLine(m.onScreen)}` : ""}
        </span>
      </div>
    );
  }
  return (
    <div className={`msg claude${m.state === "error" ? " failed" : ""}`}>
      {m.activity && m.activity.length > 0 && <p className="activity">{[...new Set(m.activity)].join(" · ")}</p>}
      {m.text ? <div className="msg-text" dangerouslySetInnerHTML={{ __html: html }} /> : m.state === "streaming" ? <p className="thinking">Thinking…</p> : null}
      {m.state === "streaming" && m.text && <span className="caret" aria-hidden="true" />}
    </div>
  );
}

const STATE_LABEL: Record<Run["state"], string> = {
  proposed: "Ready to start",
  running: "Running",
  waiting: "Waiting for you",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  declined: "Not started",
};

export function RunCard({ run, pending, points }: { run: Run; pending: Pending[]; points: Set<string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [reply, setReply] = useState("");
  const [allSteps, setAllSteps] = useState(false);
  const going = run.state === "running" || run.state === "waiting";
  const ended = run.state === "done" || run.state === "failed" || run.state === "stopped";
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const steps = allSteps ? run.steps : run.steps.slice(-4);
  const html = useMemo(() => chatHtml(run.text, points), [run.text, points]);

  return (
    <div className={`run-card state-${run.state}`}>
      <div className="run-head">
        <span className="kind">Run · {run.skill}</span>
        <span className={`run-state state-${run.state}`}>
          {going && <span className="spinner" aria-hidden="true" />}
          {STATE_LABEL[run.state]}
        </span>
      </div>
      <p className="entry-title">{run.title}</p>
      {run.state === "proposed" && (
        <>
          <p className="run-request">“{run.request}”</p>
          <p className="entry-sub">It runs the {run.skill} skill in its own session, as Claude Code would, and holds the novel's lock until it ends.</p>
          <span className="row">
            <button className="primary" disabled={busy} onClick={() => act(() => chatApi.start(run.id))}>
              Start
            </button>
            <button className="link" disabled={busy} onClick={() => act(() => chatApi.decline(run.id))}>
              Not now
            </button>
          </span>
        </>
      )}
      {run.steps.length > 0 && run.state !== "proposed" && (
        <>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={i} className={`step ${s.kind}`}>
                {s.text}
              </li>
            ))}
          </ol>
          {run.steps.length > 4 && (
            <button className="link" onClick={() => setAllSteps(!allSteps)}>
              {allSteps ? "Fewer steps" : `All ${run.steps.length} steps`}
            </button>
          )}
        </>
      )}
      {pending.map((p) => (
        <PendingCard key={p.id} p={p} />
      ))}
      {ended && run.text && <div className="msg-text run-text" dangerouslySetInnerHTML={{ __html: html }} />}
      {run.error && <p className="error-note">{run.error}</p>}
      {going && (
        <span className="row">
          <button disabled={busy} onClick={() => act(() => chatApi.stopRun(run.id))}>
            Stop the run
          </button>
        </span>
      )}
      {ended && run.sessionId && (
        <form
          className="reply"
          onSubmit={(e) => {
            e.preventDefault();
            const text = reply.trim();
            if (text) void act(() => chatApi.reply(run.id, text).then(() => setReply("")));
          }}
        >
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder={run.state === "done" ? "Reply to this run (it keeps its session)" : "Reply to continue the run"} aria-label="Reply to the run" />
          <button type="submit" disabled={busy || !reply.trim()}>
            Reply
          </button>
        </form>
      )}
      {error && <p className="error-note">{error}</p>}
      {ended && run.cost !== undefined && <p className="run-cost">About ${run.cost.toFixed(2)} of usage</p>}
    </div>
  );
}

/** A question from a session, or a tool call that waits for the author's yes. */
export function PendingCard({ p, showSource }: { p: Pending; showSource?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const answer = async (a: { answers: Record<string, string> } | { allow: boolean }) => {
    setBusy(true);
    setError(undefined);
    try {
      await chatApi.answer(p.id, a);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const source = showSource && "run" in p.source ? <span className="kind">Run · {p.source.title}</span> : null;

  if (p.kind === "permission") {
    return (
      <div className="pending-card">
        {source}
        <p className="entry-title">Allow this step?</p>
        <p className="entry-sub">The run wants to use a tool that is not allowed up front:</p>
        <code className="pending-tool">{p.summary}</code>
        <details>
          <summary>Details</summary>
          <pre>{p.detail}</pre>
        </details>
        <span className="row">
          <button className="primary" disabled={busy} onClick={() => answer({ allow: true })}>
            Allow
          </button>
          <button disabled={busy} onClick={() => answer({ allow: false })}>
            Don't allow
          </button>
        </span>
        {error && <p className="error-note">{error}</p>}
      </div>
    );
  }
  return <QuestionCard p={p} source={source} busy={busy} error={error} onAnswer={(answers) => answer({ answers })} />;
}

function QuestionCard({ p, source, busy, error, onAnswer }: { p: Extract<Pending, { kind: "question" }>; source: React.ReactNode; busy: boolean; error?: string; onAnswer: (a: Record<string, string>) => void }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const value = (q: Question) => [...(picked[q.question] ?? []), ...(other[q.question]?.trim() ? [other[q.question].trim()] : [])];
  const complete = p.questions.every((q) => value(q).length > 0);
  const pick = (q: Question, label: string) => {
    const cur = picked[q.question] ?? [];
    const next = q.multiSelect ? (cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label]) : [label];
    setPicked({ ...picked, [q.question]: next });
    if (!q.multiSelect) setOther({ ...other, [q.question]: "" });
  };
  return (
    <div className="pending-card">
      {source}
      {p.questions.map((q) => (
        <fieldset key={q.question} className="question">
          <legend>
            {q.header && <span className="chip">{q.header}</span>} {q.question}
          </legend>
          <div className="options">
            {q.options.map((o) => {
              const on = picked[q.question]?.includes(o.label) ?? false;
              return (
                <button key={o.label} className={`option${on ? " on" : ""}`} aria-pressed={on} onClick={() => pick(q, o.label)}>
                  <span className="option-label">{o.label}</span>
                  {o.description && <span className="entry-sub">{o.description}</span>}
                </button>
              );
            })}
          </div>
          <input
            value={other[q.question] ?? ""}
            onChange={(e) => {
              setOther({ ...other, [q.question]: e.target.value });
              if (!q.multiSelect && e.target.value) setPicked({ ...picked, [q.question]: [] });
            }}
            placeholder="Or in your own words"
            aria-label={`Your own answer to: ${q.question}`}
          />
        </fieldset>
      ))}
      <span className="row">
        <button className="primary" disabled={busy || !complete} onClick={() => onAnswer(Object.fromEntries(p.questions.map((q) => [q.question, value(q).join(", ")])))}>
          Answer
        </button>
      </span>
      {error && <p className="error-note">{error}</p>}
    </div>
  );
}
