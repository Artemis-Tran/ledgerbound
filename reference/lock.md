# The lock

The app and Claude Code share the files of a novel repo, so one run writes at a time. The lock is `runs/app.lock`, and git ignores it. `lb lock` reads and writes it; the skill name goes after `--by`.

1. **Take.** Before the skill's first write, run `lb lock take "<what you do, in a few words>" --by <skill>`, for example `lb lock take "tic pass long-similes, 1.01-1.12" --by tic-pass`.
   - Exit 0: the skill holds the lock. When the output says that it took over a stale lock, tell the user in one line which run left it.
   - Exit 1: another run holds it. Stop before any write, and tell the user what holds it, from the output. They can wait for it, or end that run.
   Done when the take exits 0, or you stopped.

2. **Keep.** A lock that nobody takes again for 2 hours goes stale. In a skill that runs long (a book, a tic pass, a revision of many chapters), run the same take again at the start of each chapter or batch, with the chapter in `<what>`.

3. **Free.** When the skill ends, also when it stops early or for an error, run `lb lock free --by <skill>`. When the skill hands over to another skill that writes, the next skill takes the lock itself, so free it first.
   Done when the free exits 0.

A skill that runs inside another skill (`revise-book` runs `change-story` and `revise-chapter`; `change-story` runs `replan`) skips the take and the free: the outer skill holds the lock for the whole session.

A skill that the app started runs under the app's run: `lb lock take` reports that, and `lb lock free` leaves the lock for the app to free. The steps stay the same.
