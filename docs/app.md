# Ledgerbound app

Status: parts 1 to 3 built. The terms come from [`CONTEXT.md`](../CONTEXT.md). The decision to keep the app in this repo is [ADR 0010](adr/0010-the-app-lives-in-this-repo.md).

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

The app and Claude Code share the files, so two runs on the same novel can collide. So a run takes a lock file in the novel repo (`runs/app.lock`) while it writes, wherever it runs. `lb lock` reads and writes it (`src/lock.ts`), and git ignores it:

- The app takes the lock for each run that it starts, and for each answer that it writes (an approval, a tic-pass answer).
- Each skill that writes starts with a lock step (`reference/lock.md`): `lb lock take "<what>" --by <skill>`. When another run holds the lock, it stops and names the run; else it holds the lock, takes it again at each chapter or batch of a long run, and frees it with `lb lock free` when it ends or stops. A skill inside another skill leaves the lock to the outer one.
- A skill that the app started has the run's ID in `LEDGERBOUND_RUN`, so its take finds the app's lock and goes on under it, and its free leaves the lock for the app. The app takes the lock again every 15 minutes while the run goes, so a run of many hours keeps it.
- A lock whose process is gone, or that nobody took again for 2 hours, is stale, and the next take gets it and says so, for the skill to tell the author.

## First version

In order, each one usable on its own:

1. **Reader and Codex** (read-only). The server, the web UI, and the Chapter and Codex panes. No agent yet: this fixes the reading and the memory problems with no risk to the files.
2. **Inbox and tic-pass review.** The Keep/Restore flow over `lb changes`, and the checkpoint approvals.
3. **Chat and runs.** The Agent SDK, the short-lived chat, and starting skills from chat. Built: see "Chat and runs" below.
4. **Phone.** The PWA layout and the Tailscale setup notes.
5. **Desktop shell and edit.** Tauri, and the chapter editor with the quote check.

## Chat and runs

The SDK sits behind one interface (`Engine` in `app/server/agent.ts`); `app/server/claude.ts` is the only file that loads it, so the tests drive the same code with a scripted session.

- **Chat.** Each message is a new SDK session (`persistSession: false`) with a short system prompt, the last 8 turns, what is on screen (the chapter, the open Codex entry and the slider point, a tic-pass review), and the message. Its tools are `who`, `lore`, `fold`, `status`, `run` and `chapter_text` (in-process MCP tools over `lb`), `Read`, `Grep` and `Glob`, `AskUserQuestion`, and `start_run`. It has no tool that writes. The answer streams in, and each chapter point in it links to the chapter.
- **Runs.** `start_run` puts a run card in the chat; nothing writes until the author presses **Start**. A run is a new session with Claude Code's system prompt and the run instructions, this repo loaded as the plugin (or the author's installed Ledgerbound plugin), every skill on, and auto mode, as in Claude Code: `lb`, git, the agents and the files of the novel repo are allowed up front, auto mode's safety check approves the other calls, and only a call that it cannot judge comes to the author as a card. It holds the lock until it ends. The card shows the run's steps (skills, agents, commands, edits) and its last words; **Stop** ends it, and a reply continues its session. Buttons that ask for a run on purpose start it at once: **Continue the pass** on a tic-pass answer. **Fix it in a run** on a blocked chapter puts a card in the chat.
- **Storage.** The conversation and the runs are in `runs/app/chat.json` in the novel repo, which git ignores. A run that was going when the app stopped shows as stopped, and a reply continues its session.
- **Requests.** The API takes a request only from the app's own page or from a program (`app/server/origin.ts`), so a page of another website in the author's browser can't start a run or read the novel. The address must be `localhost`, an IP address, a name with no dot, or a Tailscale (`.ts.net`) or `.local` name.
- **Sign-in.** The SDK uses the author's own Claude Code login, or `ANTHROPIC_API_KEY`, and their own `~/.claude` settings.

## Questions in the middle of a skill

Some skills ask the author a question in the middle of a step: `start-project` asks for what is missing, `tic-pass` asks for the strictness, a checkpoint asks for approval. A question reaches the app in one of two ways:

- **A card.** A question with 2 to 4 options goes through the SDK's `AskUserQuestion` tool. The session waits, and the app shows the question as a card on the run card and in the Inbox, with its options and a box for the author's own words. The answer goes back to the same session.
- **A reply.** An open question (a name, a file, the author's own words), or more questions than one card holds, ends the run's turn with the question as its last message. The run card shows it with a reply box, and the reply continues the same session (`resume`).

A tool call that auto mode's safety check cannot judge (or every call outside the files of the novel repo, `lb`, git and the agents, where the account has no auto mode) waits on an **Allow / Don't allow** card in the same places.

The check of each skill, for part 3:

| Skill | Its questions | In the app |
|---|---|---|
| `start-project`, `plan-world`, `publish-book`, `import-book` | the gaps, "in one round", with 2-3 options each | a card for up to 4 gaps; more go as a reply |
| `develop-idea` | the premise, then one question at a time | a reply for each |
| `plan-series`, `plan-book`, `plan-arcs`, `voice-sample`, `replan`, `change-story` | approve or change, from the checkpoint loop | a card, or a reply with the changes; the Inbox's **Approve** also works |
| `generate-chapter`, `generate-book`, `verify-chapter`, `revise-chapter`, `revise-book` | which findings to apply; chapter 1 to approve; a blocked chapter | a card for up to 4 findings, else a reply |
| `review-book` | keep the review, or a new one | a card |
| `tic-pass` | the strictness; then each batch | a card for the strictness; the batch goes to the Inbox's Keep/Restore review, and **Continue the pass** starts the next run |
| `check-prose`, `check-continuity` | none | the chat does their work itself |

No skill depends on a terminal: the one terminal tool that a skill names, SendUserFile in `tic-pass`, already has a fallback (give the path), and the run instructions tell the session to give paths. So no skill needed a change for its questions. The run instructions (`RUN_INSTRUCTIONS` in `app/server/agent.ts`) tell each session which of the two ways to use.

## Decisions

- **Desktop shell:** Tauri, not Electron.
- **Questions in a skill:** through the Agent SDK to a card in the app; each skill is checked in part 3.
- **Lock:** the skills take and respect `runs/app.lock` too, also in Claude Code.
