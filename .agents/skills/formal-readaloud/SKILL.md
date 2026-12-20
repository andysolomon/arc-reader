---
name: formal-readaloud
description: Checks ReadAloud's formal claims against the real code. With TLA+, that the library sync (librarySync.ts, the library writes in db.ts, LibraryService in vite.library.ts) brings every device to the server's library with the newest change, and that a deleted document ends up gone everywhere. Use after a change to how documents, positions or deletes are saved, queued, synced or stored on the server, when a claim is stale, or before promising that library changes can't be lost.
---

# Formal claims of ReadAloud

Run from the repository root. The preparation queue has its own model and skill: `verify-preparation-queue`.

```bash
pnpm install
F=.agents/skills/formal-readaloud/scripts/formal.mjs
node $F setup tla        # TLC and Java, pinned, in ~/.cache/arc-formal. Once per machine
node $F verify           # everything: about 15 minutes
```

The bridge needs the workspace's packages (`pnpm install`): it runs the real TypeScript in Node with Vite's esbuild and fake-indexeddb, and the real `LibraryService` on a temporary folder. Nothing else.

| Claim | Promise | Checked with |
|---|---|---|
| `library-sync-converges` | Every device ends up with the same library as the server, holding the newest change to each document and the same place in it, and a document someone deleted ends up gone everywhere. | TLA+: every order of steps for two devices, one document, one more write, one saved place and one delete, with timeouts and lost answers. Compared with the real `db.ts` writes, `syncLibrary` and `LibraryService` on every distinct step |

`node $F show` prints what each claim assumes and leaves out. Read that before you repeat a promise to anyone.

`node $F chart library-sync-converges` draws a deleted document, device B's copy, and one sync on device A, and prints the path of each known bug.

## Known findings

None. `DeleteWins` used to fail: a job that read a document just before you deleted it (a summary, a transcript, preparation, a category, a voice change) and saved it just after put a `doc` change under the outbox key `doc:<id>`, replacing the queued `delete`, so the document came back on every device. `docs.put` now keeps a queued delete, and two breaks named "a job's save replaces a queued delete" put the bug back in the spec and in `db.ts` to show it would be caught.

## After a change

```bash
node $F check                              # needs no tools: which claims the change made stale
node $F verify library-sync-converges
```

- A bridge that fails: the code no longer does what was checked. The output has the device or server state, what the code did and what the model says.
- `STALE`: read the diff it names. Update the model, `map` and the bridge if they no longer describe the code, run `verify`, then `node $F sync library-sync-converges`. Sync only what you confirmed.
- A property that fails in the model: a counterexample, as steps with the code they stand for. Replay it on the code. Don't weaken the property.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

The claim covers one more write and one saved place: `CopyNeverOlder` (no device swaps its copy for an older one) needs two writes and is left out of it. The spec can also send late requests that reach the server after the device gave up (`LateRequests = {FALSE, TRUE}`). Neither is in the claim, because the state graph grows past what the bridge can be handed. Both were checked in the model only. Not covered: two tabs on one device, more than one document, the server writing documents itself, clocks that disagree.
