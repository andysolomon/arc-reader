---------------------------- MODULE LibrarySync ----------------------------
\* Devices share one library through the server: apps/web/src/lib/librarySync.ts on each device,
\* apps/web/src/lib/db.ts for what a person (or a background job) writes, and LibraryService.commit
\* in apps/web/vite.library.ts on the server. One document, d, which device A has just added.
\*
\* A document is its updatedAt: every write stamps a new time, so the time names the copy.
\* A position is [t |-> updatedAt, r |-> reads].
\* One step is one IndexedDB transaction, one server commit, or one network event. The code awaits
\* the network between steps; between two transactions with no network wait in between, a person's
\* write lands either before or after both, so those transactions are one step here.
EXTENDS Integers, FiniteSets
CONSTANTS Devs, Adder, MaxEdits, MaxListens, LateRequests

None == [k |-> "none", t |-> 0, r |-> 0, out |-> FALSE]
NoPos == [t |-> 0, r |-> 0]
NoReply == [doc |-> 0, pos |-> NoPos, del |-> FALSE, ok |-> FALSE]
Max(a, b) == IF a >= b THEN a ELSE b
Entry(k, t, r) == [k |-> k, t |-> t, r |-> r, out |-> FALSE]
Wire(e) == [k |-> e.k, t |-> e.t, r |-> e.r]
NoSent == [doc |-> Wire(None), pos |-> Wire(None)]

VARIABLES
  now,      \* Date.now(): every write takes the next millisecond
  ldoc,     \* the docs store on each device: the copy's updatedAt, or 0
  lpos,     \* the positions store on each device
  obDoc,    \* the outbox entry under doc:d, a "doc" or a "delete". out: its token is the one the
            \* /sync request in flight carries, so apply() acknowledges it
  obPos,    \* the outbox entry under position:d
  sdoc,     \* library.json: the document's updatedAt, or 0
  spos,     \* library.json: its position
  sdel,     \* library.json: d is in deleted, the tombstones
  phase,    \* syncLibrary: idle, sent (a /sync request is out), asked (a /docs request is out)
  round,    \* syncLibrary's round, 1 or 2
  sent,     \* what the device's /sync request carries, until its answer is applied
  air,      \* /sync requests on their way to the server; cur is FALSE once the device gave up on it
  reply,    \* the manifest answering the device's current /sync request
  answer,   \* the /docs answer: -1 none yet, 0 missing, or the copy's updatedAt
  reading,  \* a writer read the newest copy (docs.get) and is about to put it back
  edits,    \* writes so far, everywhere
  listens,  \* positions saved so far, everywhere
  newest,   \* the updatedAt of the newest write anywhere
  gone      \* a person deleted d

vars == <<now, ldoc, lpos, obDoc, obPos, sdoc, spos, sdel, phase, round, sent, air, reply, answer, reading, edits, listens, newest, gone>>
sync == <<sdoc, spos, sdel, phase, round, sent, air, reply, answer>>

Init ==
  /\ now = 1 /\ newest = 1 /\ gone = FALSE /\ edits = 0 /\ listens = 0
  /\ ldoc = [v \in Devs |-> IF v = Adder THEN 1 ELSE 0]
  /\ lpos = [v \in Devs |-> NoPos]
  /\ obDoc = [v \in Devs |-> IF v = Adder THEN Entry("doc", 1, 0) ELSE None]
  /\ obPos = [v \in Devs |-> None]
  /\ sdoc = 0 /\ spos = NoPos /\ sdel = FALSE
  /\ phase = [v \in Devs |-> "idle"] /\ round = [v \in Devs |-> 1] /\ sent = [v \in Devs |-> NoSent]
  /\ air = {} /\ reply = [v \in Devs |-> NoReply] /\ answer = [v \in Devs |-> -1]
  /\ reading = [v \in Devs |-> FALSE]

\* A person, or a background job --------------------------------------------------------------
\* updateDocument, summaries, transcripts and preparation: docs.get the newest copy ...
ReadLatest(v) ==
  /\ ldoc[v] # 0 /\ ~reading[v] /\ edits < MaxEdits
  /\ reading' = [reading EXCEPT ![v] = TRUE] /\ edits' = edits + 1
  /\ UNCHANGED <<now, ldoc, lpos, obDoc, obPos, listens, newest, gone, sync>>

\* ... then docs.put it, changed, in one transaction with a new outbox entry, unless a delete of
\* the document waits in the outbox: then the write is dropped and the delete stays.
Put(v) ==
  /\ reading[v]
  /\ reading' = [reading EXCEPT ![v] = FALSE]
  /\ IF obDoc[v].k = "delete"
     THEN UNCHANGED <<now, newest, ldoc, obDoc>>
     ELSE /\ now' = now + 1 /\ newest' = now + 1
          /\ ldoc' = [ldoc EXCEPT ![v] = now + 1]
          /\ obDoc' = [obDoc EXCEPT ![v] = Entry("doc", now + 1, 0)]
  /\ UNCHANGED <<lpos, obPos, edits, listens, gone, sync>>

\* docs.delete: the copy, its position and its position's outbox entry go; a delete is queued.
Delete(v) ==
  /\ ldoc[v] # 0 /\ ~gone
  /\ gone' = TRUE
  /\ ldoc' = [ldoc EXCEPT ![v] = 0] /\ lpos' = [lpos EXCEPT ![v] = NoPos]
  /\ obDoc' = [obDoc EXCEPT ![v] = Entry("delete", 0, 0)]
  /\ obPos' = [obPos EXCEPT ![v] = None]
  /\ UNCHANGED <<now, reading, edits, listens, newest, sync>>

\* positions.put from the player, only while the device has the document; a finish counts one more read.
Listen(v, finished) ==
  LET r == lpos[v].r + (IF finished THEN 1 ELSE 0) IN
  /\ ldoc[v] # 0 /\ listens < MaxListens
  /\ now' = now + 1 /\ listens' = listens + 1
  /\ lpos' = [lpos EXCEPT ![v] = [t |-> now + 1, r |-> r]]
  /\ obPos' = [obPos EXCEPT ![v] = Entry("position", now + 1, r)]
  /\ UNCHANGED <<ldoc, obDoc, reading, edits, newest, gone, sync>>

\* syncLibrary ---------------------------------------------------------------------------------
\* getAll the outbox and post it: what it read is now the request's.
Out(v, ob, op, rnd) ==
  /\ obDoc' = [obDoc EXCEPT ![v] = IF ob.k = "none" THEN ob ELSE [ob EXCEPT !.out = TRUE]]
  /\ obPos' = [obPos EXCEPT ![v] = IF op.k = "none" THEN op ELSE [op EXCEPT !.out = TRUE]]
  /\ sent' = [sent EXCEPT ![v] = [doc |-> Wire(ob), pos |-> Wire(op)]]
  /\ air' = air \cup {[dev |-> v, doc |-> Wire(ob), pos |-> Wire(op), cur |-> TRUE]}
  /\ phase' = [phase EXCEPT ![v] = "sent"] /\ round' = [round EXCEPT ![v] = rnd]

\* A timer, focus, coming online or a write starts a sync.
Send(v) ==
  /\ phase[v] = "idle"
  /\ Out(v, obDoc[v], obPos[v], 1)
  /\ UNCHANGED <<now, ldoc, lpos, sdoc, spos, sdel, reply, answer, reading, edits, listens, newest, gone>>

\* After the documents came down: a second round if the outbox still holds something, else done.
Next1(v, ob, op) ==
  IF (ob.k # "none" \/ op.k # "none") /\ round[v] = 1 THEN Out(v, ob, op, 2)
  ELSE /\ phase' = [phase EXCEPT ![v] = "idle"] /\ round' = [round EXCEPT ![v] = 1]
       /\ obDoc' = [obDoc EXCEPT ![v] = ob] /\ obPos' = [obPos EXCEPT ![v] = op]
       /\ sent' = [sent EXCEPT ![v] = NoSent] /\ UNCHANGED air

\* The server commits a /sync request: deletes, then documents, then positions.
Commits(m) ==
  LET del == sdel \/ m.doc.k = "delete"
      d1 == IF m.doc.k = "delete" THEN 0
            ELSE IF m.doc.k = "doc" /\ ~del /\ (sdoc = 0 \/ m.doc.t >= sdoc) THEN m.doc.t ELSE sdoc
      p0 == IF m.doc.k = "delete" THEN NoPos ELSE spos
      rec == [t |-> m.pos.t, r |-> m.pos.r]
      p1 == IF m.pos.k = "position" /\ d1 # 0 /\ ~del
            THEN IF p0.t = 0 \/ rec.t >= p0.t THEN [t |-> rec.t, r |-> Max(rec.r, p0.r)] ELSE [t |-> p0.t, r |-> Max(p0.r, rec.r)]
            ELSE p0
  IN
  /\ m \in air
  /\ air' = air \ {m}
  /\ sdel' = del /\ sdoc' = d1 /\ spos' = p1
  /\ reply' = IF m.cur THEN [reply EXCEPT ![m.dev] = [doc |-> d1, pos |-> p1, del |-> del, ok |-> TRUE]] ELSE reply
  /\ UNCHANGED <<now, ldoc, lpos, obDoc, obPos, phase, round, sent, answer, reading, edits, listens, newest, gone>>

\* A device's request reaches the server: the one it waits on (cur), or a late one.
Commit(v, cur) == \E m \in air : m.dev = v /\ m.cur = cur /\ Commits(m)

\* The answer to the /sync request arrives: apply() in one transaction, then download() asks for
\* the document if this device lacks it or holds it older, or the round ends.
Apply(v) ==
  LET s == reply[v]
      ob1 == IF obDoc[v].out THEN None ELSE obDoc[v]
      op1 == IF obPos[v].out THEN None ELSE obPos[v]
      redoc == ob1.k = "none" /\ ~s.del /\ ldoc[v] # 0 /\ (s.doc = 0 \/ ldoc[v] > s.doc)
      ob2 == IF redoc THEN Entry("doc", ldoc[v], 0) ELSE ob1
      repos == op1.k = "none" /\ ~s.del /\ ldoc[v] # 0 /\ lpos[v].t # 0 /\ (s.pos.t = 0 \/ lpos[v].t > s.pos.t)
      op2 == IF repos THEN Entry("position", lpos[v].t, lpos[v].r) ELSE op1
      pos2 == IF s.pos.t # 0 /\ op2.k = "none" /\ ob2.k = "none" THEN s.pos ELSE lpos[v]
      want == s.doc # 0 /\ ob2.k = "none" /\ ~s.del /\ ~(ldoc[v] >= s.doc)
      ob3 == IF s.del THEN None ELSE ob2
      op3 == IF s.del THEN None ELSE op2
  IN
  /\ phase[v] = "sent" /\ s.ok
  /\ reply' = [reply EXCEPT ![v] = NoReply]
  /\ ldoc' = [ldoc EXCEPT ![v] = IF s.del THEN 0 ELSE @]
  /\ lpos' = [lpos EXCEPT ![v] = IF s.del THEN NoPos ELSE pos2]
  /\ IF want
     THEN /\ phase' = [phase EXCEPT ![v] = "asked"]
          /\ obDoc' = [obDoc EXCEPT ![v] = ob3] /\ obPos' = [obPos EXCEPT ![v] = op3]
          /\ sent' = [sent EXCEPT ![v] = NoSent] /\ UNCHANGED <<air, round>>
     ELSE Next1(v, ob3, op3)
  /\ UNCHANGED <<now, sdoc, spos, sdel, answer, reading, edits, listens, newest, gone>>

\* The server reads the document for /docs, or finds it missing.
ServeDocs(v) ==
  /\ phase[v] = "asked" /\ answer[v] = -1
  /\ answer' = [answer EXCEPT ![v] = sdoc]
  /\ UNCHANGED <<now, ldoc, lpos, obDoc, obPos, sdoc, spos, sdel, phase, round, sent, air, reply, reading, edits, listens, newest, gone>>

\* The /docs answer arrives: store() keeps it unless an edit or delete of d waits in the outbox.
Store(v) ==
  /\ phase[v] = "asked" /\ answer[v] # -1
  /\ ldoc' = [ldoc EXCEPT ![v] = IF answer[v] # 0 /\ obDoc[v].k = "none" THEN answer[v] ELSE @]
  /\ answer' = [answer EXCEPT ![v] = -1]
  /\ Next1(v, obDoc[v], obPos[v])
  /\ UNCHANGED <<now, lpos, sdoc, spos, sdel, reply, reading, edits, listens, newest, gone>>

\* The request times out (request()'s deadline) or fails: the sync ends offline. A /sync request
\* was lost, or is still on its way and may reach the server; nobody reads its answer. Bound: one
\* such late request per device, so an older one is lost. LateRequests = {FALSE} leaves late ones out.
GiveUp(v, late) ==
  /\ phase[v] \in {"sent", "asked"}
  /\ phase' = [phase EXCEPT ![v] = "idle"] /\ round' = [round EXCEPT ![v] = 1]
  /\ air' = {[m EXCEPT !.cur = FALSE] : m \in {x \in air : x.dev = v /\ x.cur /\ late}} \cup {x \in air : x.dev # v}
  /\ reply' = [reply EXCEPT ![v] = NoReply] /\ answer' = [answer EXCEPT ![v] = -1]
  /\ obDoc' = [obDoc EXCEPT ![v].out = FALSE] /\ obPos' = [obPos EXCEPT ![v].out = FALSE]
  /\ sent' = [sent EXCEPT ![v] = NoSent]
  /\ UNCHANGED <<now, ldoc, lpos, sdoc, spos, sdel, reading, edits, listens, newest, gone>>

Next ==
  \/ \E v \in Devs : ReadLatest(v)
  \/ \E v \in Devs : Put(v)
  \/ \E v \in Devs : Delete(v)
  \/ \E v \in Devs, f \in BOOLEAN : Listen(v, f)
  \/ \E v \in Devs : Send(v)
  \/ \E v \in Devs, cur \in BOOLEAN : Commit(v, cur)
  \/ \E v \in Devs : Apply(v)
  \/ \E v \in Devs : ServeDocs(v)
  \/ \E v \in Devs : Store(v)
  \/ \E v \in Devs, late \in LateRequests : GiveUp(v, late)

\* Each device syncs every few seconds while open; the server answers, and the network does not
\* fail every request for ever; a writer that read a copy puts it back.
Fairness ==
  \A v \in Devs :
    /\ WF_vars(Send(v)) /\ WF_vars(Put(v))
    /\ SF_vars(Commit(v, TRUE))
    /\ SF_vars(Apply(v)) /\ SF_vars(ServeDocs(v)) /\ SF_vars(Store(v))
    /\ WF_vars(\E late \in LateRequests : GiveUp(v, late))

Spec == Init /\ [][Next]_vars /\ Fairness

\* Promises ------------------------------------------------------------------------------------
Settled == \A v \in Devs : ldoc[v] = sdoc /\ lpos[v] = spos
\* Once nobody is writing, every device ends up with the server's library, and that holds the newest write.
Converges == <>[](~gone => Settled /\ sdoc = newest)
\* A document someone deleted ends up gone from every device and the server, and stays gone.
DeleteWins == <>[](gone => sdel /\ \A v \in Devs : ldoc[v] = 0)
\* A device never swaps its copy of a document for an older one.
CopyNeverOlder == [][\A v \in Devs : (ldoc[v] # 0 /\ ldoc'[v] # 0) => ldoc'[v] >= ldoc[v]]_vars
=============================================================================
