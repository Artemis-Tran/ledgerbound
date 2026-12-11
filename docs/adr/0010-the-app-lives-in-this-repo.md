# The app lives in this repo, in `app/`

The author wants an app with a reader, a Codex, an Inbox and a chat, on the PC and the phone (see [`docs/app.md`](../app.md)). The app is a second front end on the same novel repos and the same skills.

## The decision

**The app is its own package in `app/` of this repo, not an npm workspace.** The server imports the `src/` modules directly, and `src/schemas.ts` stays the one source of truth for each file format. A format change and the app change that follows it are one commit, and the app always runs the skills and agents of the same version.

**The CLI and the plugin do not depend on the app.** The app's dependencies (the UI, the desktop shell) install only with `npm install` in `app/`, so a user who wants only `lb` and the plugin installs what they install now.

**The app runs on the author's machine, with their own Claude login.** Each person who uses Ledgerbound runs their own copy. The app never offers a Claude login of its own and never routes requests through another person's plan.

ADR 0001 does not change: each novel is still its own repo, and the app is a way to use the tool, not part of a novel.

## Considered options

- **A separate repo for the app.** The app would pin a version of this repo and copy or import its schemas. Each format change would then need two releases, and the app could run skills from a version that does not match its own code.
- **A hosted web app.** It would work with no PC on, but it needs a server and the novels in the cloud, and a hosted app that many people use must use API keys, not a Claude plan.
- **A native phone app.** It needs the app stores and a second codebase. A PWA gives an icon and a full-screen app from the same UI.
