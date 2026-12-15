import { useEffect, useMemo, useState } from "react";
import { inboxApi, type Inbox, type InboxItem, type TicBatch } from "./api.ts";

export type TicRef = { slug: string; batch: number };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const continueLine = (slug: string) => `In Claude Code, say "continue the tic pass ${slug}" to apply it.`;

function answerText(a: { restore?: number[]; strictness?: string }) {
  if (a.strictness) return `try again at ${a.strictness}`;
  if (!a.restore?.length) return "all good, keep every change";
  return `restore ${a.restore.join(", ")}`;
}

export function InboxList({ inbox, error, onOpenTic, onOpenChapter, onChanged, openTic }: {
  inbox?: Inbox;
  error?: string;
  openTic?: TicRef;
  onOpenTic: (t: TicRef) => void;
  onOpenChapter: (point: string) => void;
  onChanged: () => void;
}) {
  if (error) return <div className="empty">{error}</div>;
  if (!inbox) return <div className="empty">Loading…</div>;
  return (
    <div className="inbox">
      {inbox.lock && (
        <p className="lock-note">
          Busy: {inbox.lock.what} ({inbox.lock.by}). Answers wait until it ends.
        </p>
      )}
      {inbox.items.length === 0 && (
        <div className="inbox-empty">
          <p className="entry-title">Nothing waiting for you</p>
          <p className="entry-sub">Approvals, blocked chapters and tic-pass reviews show up here.</p>
        </div>
      )}
      <ul className="inbox-items">
        {inbox.items.map((item) => (
          <li key={key(item)}>
            <Item item={item} openTic={openTic} onOpenTic={onOpenTic} onOpenChapter={onOpenChapter} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const key = (i: InboxItem) => (i.kind === "approve" ? `a-${i.checkpoint}` : i.kind === "blocked" ? `b-${i.point}` : `t-${i.slug}-${i.batch}`);

function Item({ item, openTic, onOpenTic, onOpenChapter, onChanged }: {
  item: InboxItem;
  openTic?: TicRef;
  onOpenTic: (t: TicRef) => void;
  onOpenChapter: (point: string) => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  if (item.kind === "tic-pass") {
    const on = openTic?.slug === item.slug && openTic.batch === item.batch;
    const range = item.points.length > 1 ? `${item.points[0]}–${item.points.at(-1)}` : item.points[0];
    return (
      <button className={`inbox-item${on ? " on" : ""}`} onClick={() => onOpenTic({ slug: item.slug, batch: item.batch })}>
        <span className="kind">Tic pass · {range}</span>
        <span className="entry-title">{item.tic}</span>
        <span className={`state ${item.answer ? "done" : "waiting"}`}>{item.answer ? `Answered: ${answerText(item.answer)}` : "Waiting for your review"}</span>
      </button>
    );
  }

  if (item.kind === "blocked") {
    return (
      <div className="inbox-item static">
        <span className="kind">Blocked · {item.point}</span>
        <span className="entry-title">{item.title ?? "Untitled"}</span>
        {item.note && <span className="entry-sub">{item.note}</span>}
        <ul className="blocked-errors">
          {item.errors.slice(0, 3).map((e, n) => (
            <li key={n}>
              <code>{e.rule}</code> {e.problem}
            </li>
          ))}
          {item.errors.length > 3 && <li className="entry-sub">and {item.errors.length - 3} more</li>}
        </ul>
        <span className="row">
          <button className="link" onClick={() => onOpenChapter(item.point)}>
            Open the chapter
          </button>
          <span className="entry-sub">Fix it in Claude Code for now.</span>
        </span>
      </div>
    );
  }

  const approve = async () => {
    setBusy(true);
    setMessage(undefined);
    try {
      const r = await inboxApi.approve(item.checkpoint);
      setMessage({ ok: true, text: r.message || "Approved" });
      onChanged();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="inbox-item static">
      <span className="kind">Approval · {item.checkpoint}</span>
      <span className="entry-title">Approve {item.covers}</span>
      <span className="entry-sub">{item.files.join(", ")}</span>
      <span className="row">
        <button className="primary" onClick={approve} disabled={busy}>
          {busy ? "Approving…" : "Approve"}
        </button>
        <span className="entry-sub">Same as saying "approve" in Claude Code.</span>
      </span>
      {message && <p className={message.ok ? "ok-note" : "error-note"}>{message.text}</p>}
    </div>
  );
}

export function TicReview({ tic, onSaved, onClose }: { tic: TicRef; onSaved: () => void; onClose: () => void }) {
  const [batch, setBatch] = useState<TicBatch>();
  const [error, setError] = useState<string>();
  const [restore, setRestore] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [strictness, setStrictness] = useState("");

  useEffect(() => {
    setBatch(undefined);
    setError(undefined);
    inboxApi.batch(tic.slug, tic.batch).then(
      (b) => {
        setBatch(b);
        setRestore(new Set(b.answer?.restore ?? []));
      },
      (e) => setError(String(e.message ?? e)),
    );
    document.querySelector(".read-pane")?.scrollTo(0, 0);
  }, [tic.slug, tic.batch]);

  const byChapter = useMemo(() => batch?.chapters.map((c) => ({ ...c, changes: batch.changes.filter((x) => x.point === c.point) })) ?? [], [batch]);

  if (error) return <div className="empty">{error}</div>;
  if (!batch) return <div className="empty">Loading…</div>;

  const toggle = (n: number, on: boolean) => {
    const next = new Set(restore);
    if (on) next.add(n);
    else next.delete(n);
    setRestore(next);
  };
  const save = async (answer: { restore: number[] } | { strictness: string }) => {
    setSaving(true);
    setSaveError(undefined);
    try {
      const r = await inboxApi.answer(batch.slug, batch.batch, answer);
      setBatch({ ...batch, answer: r.answer });
      onSaved();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="review">
      <button className="link" onClick={onClose}>
        ← Back to reading
      </button>
      <p className="eyebrow">
        Tic pass · batch {batch.batch}
        {batch.strictness && <span className="pill">{batch.strictness.split(":")[0]}</span>}
      </p>
      <h1>{batch.tic}</h1>
      <p className="review-intro">
        {batch.total} change{batch.total === 1 ? "" : "s"} in {batch.chapters.length} chapter{batch.chapters.length === 1 ? "" : "s"}. Each change is kept unless you restore it. Your chapters stay as committed until the
        tic pass applies your answer.
      </p>

      {batch.answer && (
        <div className="saved-banner">
          <p>
            <strong>Answer saved {when(batch.answer.saved)}:</strong> {answerText(batch.answer)}.
          </p>
          <p>{continueLine(batch.slug)}</p>
        </div>
      )}

      {byChapter.map((c) => (
        <section key={c.point} className="review-chapter">
          <header>
            <h2>
              {c.point} · {c.title ?? "Untitled"}
            </h2>
            {c.changes.length > 0 && (
              <button className="link" onClick={() => setRestore(new Set([...restore, ...c.changes.map((x) => x.n)]))}>
                Restore all {c.changes.length} (leave this chapter out)
              </button>
            )}
          </header>
          {c.changes.length === 0 && <p className="entry-sub">No change.</p>}
          {c.changes.map((x) => {
            const restored = restore.has(x.n);
            return (
              <div key={x.n} className={`change${restored ? " restored" : ""}`}>
                <div className="change-head">
                  <span className="change-n">{x.n}</span>
                  <span className="entry-sub">line {x.line_before}</span>
                  <span className="keep-restore" role="group" aria-label={`Change ${x.n}`}>
                    <button className={restored ? "" : "on"} aria-pressed={!restored} onClick={() => toggle(x.n, false)}>
                      Keep
                    </button>
                    <button className={restored ? "on" : ""} aria-pressed={restored} onClick={() => toggle(x.n, true)}>
                      Restore
                    </button>
                  </span>
                </div>
                <p className="before">{x.before || <em>(new words)</em>}</p>
                <p className="after">{x.after || <em>(cut)</em>}</p>
              </div>
            );
          })}
        </section>
      ))}

      <section className="strictness">
        <h2>Too much or too little?</h2>
        <p className="entry-sub">Ask the tic pass to run this batch again at another strictness instead of answering change by change.</p>
        <span className="row">
          <select value={strictness} onChange={(e) => setStrictness(e.target.value)} aria-label="Strictness">
            <option value="">Choose a strictness</option>
            <option value="light">Light: only the worst showpieces</option>
            <option value="medium">Medium: each clear case</option>
            <option value="strict">Strict: every case</option>
          </select>
          <button onClick={() => strictness && save({ strictness })} disabled={!strictness || saving}>
            Ask for it
          </button>
        </span>
      </section>

      <footer className="review-bar">
        <span>
          Keep {batch.total - restore.size} · Restore {restore.size}
        </span>
        {saveError && <span className="error-note">{saveError}</span>}
        <button className="primary" onClick={() => save({ restore: [...restore].sort((a, b) => a - b) })} disabled={saving}>
          {saving ? "Saving…" : batch.answer ? "Save again" : "Save my answer"}
        </button>
      </footer>
    </article>
  );
}

export function useInbox() {
  const [inbox, setInbox] = useState<Inbox>();
  const [error, setError] = useState<string>();
  const refresh = () => inboxApi.inbox().then((i) => (setInbox(i), setError(undefined)), (e) => setError(String(e.message ?? e)));
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30000);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => (clearInterval(id), window.removeEventListener("focus", onFocus));
  }, []);
  return { inbox, error, refresh };
}
