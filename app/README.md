# Ledgerbound app

Parts 1 to 3 of [`docs/app.md`](../docs/app.md): a reader, a Codex, an Inbox and a chat over one novel repo. The chat answers from your files, and a change goes through a run of a Ledgerbound skill that you start.

## Run it

Needs Node 22.18 or later, and `npm install` in the repo root (the app uses the same `src/` code as `lb`).

```sh
cd ~/projects/ledgerbound/app
npm install
npm run build                       # builds the web UI into web/dist
npm start -- ~/novels/my-story      # http://127.0.0.1:4317
```

Chat and runs use your Claude Code sign-in (`claude login`), or `ANTHROPIC_API_KEY` when it is set, and your own `~/.claude` settings. Each message and each run uses your Claude usage, as Claude Code does.

The app reads the files again for each request, so a change from Claude Code or `lb` shows when you reload or open another chapter.

## On your phone

Install [Tailscale](https://tailscale.com) on the computer and the phone, and sign in to both with the same account. Then start the app so that it listens beyond this computer:

```sh
npm start -- ~/novels/my-story --host 0.0.0.0
```

On the phone, open `http://<the computer's Tailscale name>:4317`. Only your own devices on Tailscale can reach it. Without Tailscale, `--host 0.0.0.0` also opens it to each device on your Wi-Fi. The app answers at `localhost`, an IP address, the computer's name, or a Tailscale (`.ts.net`) or `.local` name; it refuses any other domain, and requests from other websites.

## Work on the UI

`npm start -- <novel>` in one terminal, `npm run dev` in another: Vite serves the UI with hot reload and sends `/api` to the server.

## What is in it

- **Chapters**: each chapter of each book, with its stage from `lb run`.
- **Read**: the chapter as a book page, its status windows as boxes, its open findings, and its rolling memory. A chapter not written yet shows its plan.
- **Codex**: characters, lore, threads and the record. The slider sets the point: at 1.03, each entry is as it stands at the start of 1.03, and nothing from a later chapter shows. At the end it shows the story so far.
- **Inbox**: what waits for you.
  - A checkpoint to approve: **Approve** runs `lb approve`, as saying "approve" in Claude Code does.
  - A blocked chapter, with its open errors. **Fix it in a run** puts a run card in the chat.
  - A question or a tool call that a run waits on.
  - A tic-pass batch: each change before and after, with **Keep** and **Restore**, or another strictness. **Save my answer** puts your answer in the pass's state file; then **Continue the pass** applies it in a run (or say "continue the tic pass <name>" in Claude Code).

- **Chat**: under the reading pane on a computer (**Show** and **Hide**), and its own tab on a phone. Ask about the story ("what does Sabine know by 1.07?"), or ask for work ("write the next chapter", "tic-pass 1.03-1.08, medium, long similes").
  - Claude sees the last few turns and what you have open: the chapter, and the Codex entry with its slider point. It looks the rest up in your files, so the chat never needs compacting, and you can scroll back through all of it.
  - Work that writes is a **run**: Claude puts a run card in the chat, and nothing changes until you press **Start**. The card shows the steps as they happen. **Stop the run** ends it, and a reply continues it in the same session.
  - When a run asks you something, the question shows on its card and in the Inbox, with its options. A run works in auto mode, as Claude Code does: only a step that auto mode's safety check can't judge asks you **Allow** or **Don't allow**, the same way.
  - The conversation and the runs are kept in `runs/app/` in the novel repo (git ignores it).

While the app writes an answer or does a run, it holds `runs/app.lock` (git ignores it). The skills take the same lock in Claude Code (`lb lock`), so a run in the app and a skill in Claude Code never write at the same time: the second one stops and tells you what holds the lock.
