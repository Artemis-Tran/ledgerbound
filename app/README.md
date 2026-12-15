# Ledgerbound app

Parts 1 and 2 of [`docs/app.md`](../docs/app.md): a reader, a Codex and an Inbox over one novel repo. It changes a file only when you answer in the Inbox.

## Run it

Needs Node 22.18 or later, and `npm install` in the repo root (the app uses the same `src/` code as `lb`).

```sh
cd ~/projects/ledgerbound/app
npm install
npm run build                       # builds the web UI into web/dist
npm start -- ~/novels/my-story      # http://127.0.0.1:4317
```

The app reads the files again for each request, so a change from Claude Code or `lb` shows when you reload or open another chapter.

## On your phone

Install [Tailscale](https://tailscale.com) on the computer and the phone, and sign in to both with the same account. Then start the app so that it listens beyond this computer:

```sh
npm start -- ~/novels/my-story --host 0.0.0.0
```

On the phone, open `http://<the computer's Tailscale name>:4317`. Only your own devices on Tailscale can reach it. Without Tailscale, `--host 0.0.0.0` also opens it to each device on your Wi-Fi.

## Work on the UI

`npm start -- <novel>` in one terminal, `npm run dev` in another: Vite serves the UI with hot reload and sends `/api` to the server.

## What is in it

- **Chapters**: each chapter of each book, with its stage from `lb run`.
- **Read**: the chapter as a book page, its status windows as boxes, its open findings, and its rolling memory. A chapter not written yet shows its plan.
- **Codex**: characters, lore, threads and the record. The slider sets the point: at 1.03, each entry is as it stands at the start of 1.03, and nothing from a later chapter shows. At the end it shows the story so far.
- **Inbox**: what waits for you.
  - A checkpoint to approve: **Approve** runs `lb approve`, as saying "approve" in Claude Code does.
  - A blocked chapter, with its open errors. Fix it in Claude Code for now.
  - A tic-pass batch: each change before and after, with **Keep** and **Restore**, or another strictness. **Save my answer** puts your answer in the pass's state file; then say "continue the tic pass <name>" in Claude Code, and the skill applies it.

While the app writes an answer it holds `runs/app.lock` (git ignores it), and it waits when another run holds it.
