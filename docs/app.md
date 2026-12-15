# Ledgerbound app

Status: draft, for review. The terms come from [`CONTEXT.md`](../CONTEXT.md). The decision to keep the app in this repo is [ADR 0010](adr/0010-the-app-lives-in-this-repo.md).

## Why

Ledgerbound runs well in Claude Code, but five things slow the author down:

1. **Context.** A long session must be compacted or cleared, and the author manages it by hand.
2. **Reading.** Chapters, verify records, reviews and memory files come back as raw markdown or JSON, in a different shape each time.
3. **Memory.** The author forgets characters, arcs and lore, and must dig through the files or ask the agent in the same conversation.
4. **Review.** A tic pass gives a before-and-after file, and the author types "restore 2, 4, 9" by hand.
5. **Look.** A terminal is not a pleasant place to read a novel.

The app is a second front end on the same files and the same skills. It does not replace the CLI or the plugin.

## What stays the same

- A novel repo is plain files in git, as now. The app reads and writes the same files, through `lb` and the skills.
- The `lb` CLI and the Claude Code plugin keep working. The author can switch between the app and Claude Code at any time.
- The skills and agents stay the source of the workflow. The app starts them; it does not copy their steps.
- Each person runs the app on their own machine with their own Claude login (or their own API key). The app never routes one person's work through another person's account.

## Shape

```
your PC                                         your phone
┌───────────────────────────────────────┐      ┌──────────────┐
│ desktop shell (Tauri)                 │      │ home-screen   │
│  └─ app server (Node, app/server)     │◄─────┤ app (PWA)     │
│      ├─ imports src/ (lb functions)   │ Tail-│              │
│      ├─ Agent SDK: skills and agents  │ scale└──────────────┘
│      └─ serves the UI (app/web)       │
│  novel repos (plain files in git)     │
└───────────────────────────────────────┘
```

- **App server** (`app/server`). A small Node server. It imports the `src/` modules directly for every deterministic step (`run`, `status`, `fold`, `who`, `lore`, `changes`, `validate`), so it does not parse CLI output. It runs the skills and agents through the Claude Agent SDK, with this repo loaded as the plugin. It signs in with the author's own `claude login`.
- **Web UI** (`app/web`). One UI for the desktop and the phone, with a layout for each width.
- **Desktop shell.** Tauri. It wraps the UI in its own window, with an icon, and starts the server when it opens. The build needs Rust; the app itself stays small and fast.
- **Phone.** The same UI as a PWA: "Add to Home Screen" gives an icon and a full-screen app with no browser bar. The phone reaches the PC through Tailscale, so nothing is open to the internet. The PC must be on, as with Remote Control now.

## Sessions: the end of compaction

Each job gets a fresh SDK session: one chapter stage, one verify round, one tic-pass batch, one replan. This is how Ledgerbound already works inside a skill (fresh agents fed by a brief), so the app only extends it to the main session.

The chat is also short-lived on the agent side. The UI keeps the whole conversation for the author to scroll, but each turn sends the agent only:

- the last few turns,
- what the author has open (the book, the chapter, the Codex entry),
- tools to look things up when it needs them: `fold`, `who`, `lore`, `status`, `run`, the chapter text by range.

So the agent looks facts up instead of holding them, and nothing needs to be compacted.

## Screens

The desktop shows the panes side by side. The phone shows one at a time, with four tabs at the bottom.

### Chapter

- The chapter as a book page: serif, a comfortable line length, status windows as boxes.
- Its stage from `lb run`, and its verify and reader findings as cards next to the lines they flag.
- **Edit** (seldom used). A plain editor. On save, the app runs `lb validate`; when an edit removes a committed quote (`ledger-quote-not-found`), it warns before it writes.

### Codex

A browsable encyclopedia of the story, from files that the memory writer already keeps current:

- **Characters** from `characters/*.md` and `relationships/*.md`: who they are, want, need, lie, voice card, arc beats so far, relationships, and each chapter where they appear.
- **Lore** from `lore/*.md`, with the chapters that name each entry.
- **Threads** from `threads.yaml`: open and closed, and where each started.
- **Record** from `lb fold`: levels, ranks, items, location, the day.

A **chapter slider** sets the point: at 1.07, each entry shows the world as it was at the start of 1.07 (lore `changes`, the fold, the arc beats so far). Search covers every entry. Each entry links to its chapters.

### Chat

- Asks about the story, plans with the author, and starts runs: "write the next chapter", "tic-pass 1.03–1.08, medium, long similes".
- A run shows as a card in the chat with its progress, and anything it waits on goes to the Inbox.
- Answers render as formatted text, never raw JSON.

### Inbox

Every place where a run stops for the author, in one list:

- a checkpoint to approve (`lb approve`),
- a `blocked` chapter, with its open errors,
- a replan to approve,
- a tic-pass batch to review,
- a record error.

**Tic-pass review.** The app reads the batch with the same function as `lb changes`, so the numbers are the same, and shows each numbered pair as before and after, with **Keep** and **Restore**, and a button to ask for another strictness. **Save my answer** writes the answer into the pass's state file (`answers`). The app does not apply it: the tic-pass skill applies it when it continues the pass, and does the steps after the apply (the warnings, the lint, the calibration file, the commit). Until part 3, the author says "continue the tic pass" in Claude Code; from part 3, the app starts the skill.

**Approve.** The button runs `lb approve <checkpoint>`, as the skill does after "approve". Each answer holds the lock (`runs/app.lock`) while it writes, and waits when another run holds it.

## Working with Claude Code at the same time

The app and Claude Code share the files, so two runs on the same novel can collide. So a run takes a lock file in the novel repo (`runs/app.lock`) while it writes, wherever it runs:

- The app takes the lock for each run that it starts.
- Each skill that writes starts with a lock step: when the lock is held by another run, it stops and names the run; else it takes the lock, and it frees the lock when it ends or stops.
- A lock whose run is gone (the process is not alive, or it is older than a set time) is stale, and the next run can take it after it tells the author.

The app also warns when the repo has uncommitted changes that it did not make.

## First version

In order, each one usable on its own:

1. **Reader and Codex** (read-only). The server, the web UI, and the Chapter and Codex panes. No agent yet: this fixes the reading and the memory problems with no risk to the files.
2. **Inbox and tic-pass review.** The Keep/Restore flow over `lb changes`, and the checkpoint approvals.
3. **Chat and runs.** The Agent SDK, the short-lived chat, and starting skills from chat.
4. **Phone.** The PWA layout and the Tailscale setup notes.
5. **Desktop shell and edit.** Tauri, and the chapter editor with the quote check.

## Questions in the middle of a skill

Some skills ask the author a question in the middle of a step: `start-project` asks for what is missing, `tic-pass` asks for the strictness, a checkpoint asks for approval. The Agent SDK passes each question to the app, and the app shows it as a card in the chat, or in the Inbox when the author is not in the chat. The answer goes back to the same session.

Part 3 checks each skill for this: every question must reach the app as a question, with its options, and none may depend on a terminal. A skill that fails the check gets a fix in the same part.

## Decisions

- **Desktop shell:** Tauri, not Electron.
- **Questions in a skill:** through the Agent SDK to a card in the app; each skill is checked in part 3.
- **Lock:** the skills take and respect `runs/app.lock` too, also in Claude Code.
