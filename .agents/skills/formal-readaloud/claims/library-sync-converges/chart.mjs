// The claim's states and steps in the words of someone who reads on two devices. Colors and words only: what breaks comes from TLC.
const devs = ['A', 'B'];
const has = (v, d) => v.ldoc[d] !== 0;
const inOutbox = (v) => devs.some((d) => v.obDoc[d].k === 'delete');
const onItsWay = (v) => devs.some((d) => v.phase[d] === 'sent' && v.sent[d].doc.k === 'delete') || v.air.set.some((m) => m.doc.k === 'delete');

// One: the delete. Someone deletes the document; follow it to every device.
const deletion = (v) => {
  if (!v.gone) return 'Not deleted';
  const anywhere = devs.some((d) => has(v, d)) || v.sdoc !== 0;
  if (v.sdel) return anywhere ? 'Deleted on the server, still on a device' : 'Gone everywhere';
  if (inOutbox(v)) return 'Deleted, waiting in the outbox';
  if (onItsWay(v)) return 'Deleted, only a request on its way carries it';
  return 'Delete lost, nothing will send it';
};
const deletionStep = (action, from, to) => ({
  Delete: 'someone deletes it',
  Put: deletion(from) === 'Not deleted' ? 'a change is saved'
    : devs.some((d) => from.reading[d] && !to.reading[d] && from.obDoc[d].k === 'delete') ? 'a job saves the copy it read before the delete, and the queued delete stays'
    : 'a job saves the copy it read before the delete, after the server saved it',
  Commit: from.sdel || !to.sdel ? 'the server saves a request' : deletion(to) === 'Gone everywhere' ? 'the server saves the delete, and no device has a copy' : 'the server saves the delete, and a device still has a copy',
  Store: from.sdel ? 'a copy the server read before the delete arrives' : 'a device stores the document',
  ReadLatest: 'a job reads the newest copy',
  Listen: 'a place is saved',
  Send: 'a sync sends the outbox',
  Apply: 'a sync answer is applied',
  ServeDocs: 'the server reads the document',
  GiveUp: 'a request times out',
})[action] ?? action;

// Two: device B's copy, against the newest change made anywhere.
const copy = (v) => {
  if (v.gone && has(v, 'B')) return 'Still has a copy of a deleted document';
  if (v.gone) return 'No copy, and it was deleted';
  if (!has(v, 'B')) return 'Has no copy yet';
  return v.ldoc.B === v.newest ? 'Has the newest copy' : 'Has an older copy';
};

// Three: one sync on device A.
const sync = (v) => {
  if (v.phase.A === 'idle') return 'No sync running';
  if (v.phase.A === 'asked') return v.answer.A === -1 ? 'Asked for the document' : 'The document is on its way';
  const round = v.round.A === 2 ? ', second round' : '';
  return v.reply.A.ok ? `The server saved it, answer on its way${round}` : `Request sent${round}`;
};
const syncStep = (action) => ({
  Send: 'a timer, focus or a write starts a sync',
  Commit: 'the server saves the request',
  Apply: 'the answer is applied',
  ServeDocs: 'the server reads the document',
  Store: 'the document is stored',
  GiveUp: 'the request times out',
})[action] ?? null;

export const charts = [
  {
    title: 'A deleted document',
    state: deletion,
    step: deletionStep,
    group: (v) => ({ 'Not deleted': 'before', 'Deleted, waiting in the outbox': 'waiting', 'Deleted, only a request on its way carries it': 'waiting', 'Deleted on the server, still on a device': 'waiting', 'Gone everywhere': 'done' })[deletion(v)] ?? null,
    colors: { before: 'blue', waiting: 'yellow', done: 'teal' },
  },
  {
    title: "Device B's copy",
    state: copy,
    step: (action, from, to) => (action === 'Store' ? (from.gone ? 'B stores a copy the server read before the delete' : to.ldoc.B === to.newest ? 'B stores the newest copy' : 'B stores a copy, and a newer one was saved meanwhile')
      : action === 'Apply' && from.ldoc.B !== to.ldoc.B ? 'B learns of the delete'
      : action === 'Put' ? (from.reading.B && !to.reading.B ? 'a job on B saves its copy' : 'A saves a change')
      : action === 'Delete' ? (from.ldoc.B !== to.ldoc.B ? 'someone deletes it on B' : 'someone deletes it on A') : null),
    group: (v) => ({ 'Has the newest copy': 'done', 'Has an older copy': 'waiting', 'Has no copy yet': 'waiting', 'Still has a copy of a deleted document': 'waiting', 'No copy, and it was deleted': 'done' })[copy(v)] ?? null,
    colors: { waiting: 'yellow', done: 'teal' },
  },
  {
    title: 'One sync on device A',
    state: sync,
    step: (action, from, to) => (action === 'Apply' ? (to.phase.A === 'asked' ? 'the answer names a newer copy: ask for it' : to.phase.A === 'sent' ? 'the answer is applied, and the outbox holds more' : 'the answer is applied, and the outbox is empty')
      : action === 'Store' ? (to.phase.A === 'sent' ? 'the document is stored, and the outbox holds more' : 'the document is stored, and the outbox is empty') : syncStep(action)),
    group: (v) => (v.phase.A === 'idle' ? 'rest' : 'busy'),
    colors: { rest: 'teal', busy: 'yellow' },
  },
];
