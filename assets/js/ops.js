// Alle wijzigingen op de data. Elke functie geeft { message, mutate } terug;
// store.save() maakt daar precies één commit van (met automatische conflict-afhandeling).

import {
  state, DATA_FILES, personName, PROJECT_STATUS, boardCompare, placeProject, meetingPath,
} from './store.js';
import { uid, monthKey, fmtDuration, clone } from './util.js';

function tx(files, user, now) {
  const changes = {};
  const get = (path, def) => (files[path] !== undefined ? files[path] : clone(def));
  const put = (path, obj) => { files[path] = obj; changes[path] = obj; };
  const event = (ev) => {
    const path = `data/activity/${monthKey(now)}.json`;
    const f = get(path, { schema: 1, events: [] });
    f.events.push({ id: uid('ev_'), ts: now.toISOString(), user: user.login, ...ev });
    put(path, f);
  };
  const ensureMember = () => {
    const f = get(DATA_FILES.team, { schema: 1, members: {} });
    const m = f.members[user.login];
    if (!m) {
      f.members[user.login] = { name: user.name || user.login, since: now.toISOString() };
      put(DATA_FILES.team, f);
    }
  };
  const projects = () => get(DATA_FILES.projects, { schema: 1, projects: [] });
  const findProject = (f, id) => {
    const p = f.projects.find((x) => x.id === id);
    if (!p) throw new Error('Dit project bestaat niet meer (mogelijk net verwijderd door een collega).');
    return p;
  };
  const findEntry = (id) => {
    for (const [path, f] of Object.entries(files)) {
      if (!path.startsWith('data/entries/')) continue;
      const i = (f.entries || []).findIndex((e) => e.id === id);
      if (i >= 0) return { path, file: f, index: i, entry: f.entries[i] };
    }
    throw new Error('Deze registratie bestaat niet meer (mogelijk net verwijderd).');
  };
  const addEntryTo = (entry) => {
    const path = `data/entries/${monthKey(entry.start)}.json`;
    const f = get(path, { schema: 1, entries: [] });
    f.entries.push(entry);
    put(path, f);
  };
  return { changes, get, put, event, ensureMember, projects, findProject, findEntry, addEntryTo, allFiles: files };
}

function op(message, fn) {
  return {
    message,
    mutate: (files) => {
      const user = state.user;
      const now = new Date();
      const t = tx(files, user, now);
      t.ensureMember();
      fn(t, now, user);
      return t.changes;
    },
  };
}

const short = (s, n = 72) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const pname = (id) => state.db.projectById.get(id)?.name || 'project';

/* ---------- Projecten ---------- */
const FIELD_LABELS = {
  name: 'naam', code: 'code', client: 'opdrachtgever', description: 'omschrijving', color: 'kleur', status: 'status',
  owner: 'projectleider', members: 'teamleden', startDate: 'startdatum', endDate: 'deadline', budgetHours: 'urenbudget',
  phases: 'fasering', milestones: 'mijlpalen', archived: 'archief',
};

/** Nieuw project, eventueel meteen met een stappenplan (taken). Alles in één commit. */
export function createProject(data, steps = []) {
  const id = uid('p_');
  const ids = steps.map(() => uid('t_'));
  const o = op(`📁 Project aangemaakt: ${short(data.name)}${steps.length ? ` (met ${steps.length} stappen)` : ''}`, (t, now, user) => {
    const f = t.projects();
    f.projects.push({ id, ...data, createdAt: now.toISOString(), createdBy: user.login, updatedAt: now.toISOString() });
    t.put(DATA_FILES.projects, f);
    if (steps.length) {
      const tf = taskFile(t);
      steps.forEach((s, i) => tf.tasks.push(newTask({ ...s, projectId: id, order: i }, ids[i], user, now)));
      t.put(DATA_FILES.tasks, tf);
    }
    t.event({ type: 'project.create', projectId: id, name: data.name, ...(steps.length ? { steps: steps.length } : {}) });
  });
  return { ...o, id };
}

/**
 * Meerdere aanpassingen aan één project tegelijk (herplannen, stappenplan toevoegen, fase afronden) in één commit.
 * change = { patch, phases: {id: velden}, milestones: {id: velden}, tasks: {id: velden}, addPhases, addMilestones, addTasks, removeTasks, restoreTasks, removePhases, removeMilestones }
 * decision = { meetingId, ref, text }: legt het in dezelfde commit vast als besluit van dat overleg.
 * Geeft ook `inverse` terug: dezelfde soort wijziging, maar dan om alles weer terug te zetten.
 */
export function adjustProject(id, change, { message, event = null, inverseMessage = null, decision = null } = {}) {
  const cur = state.db.projectById.get(id);
  const addTasks = (change.addTasks || []).map((x) => ({ ...x, id: x.id || uid('t_') }));
  const was = (obj, patch) => Object.fromEntries(Object.keys(patch).map((k) => [k, obj?.[k] === undefined ? null : clone(obj[k])]));
  const wasAll = (list, patches = {}) => Object.fromEntries(Object.entries(patches).map(([k, v]) => [k, was((list || []).find((x) => x.id === k), v)]));
  const inverse = {
    patch: was(cur, change.patch || {}), phases: wasAll(cur?.phases, change.phases), milestones: wasAll(cur?.milestones, change.milestones),
    tasks: wasAll(state.db.tasks, change.tasks), removeTasks: addTasks.map((x) => x.id),
    removePhases: (change.addPhases || []).map((x) => x.id), removeMilestones: (change.addMilestones || []).map((x) => x.id),
    restoreTasks: state.db.tasks.filter((x) => change.removeTasks?.includes(x.id)).map(clone),
  };
  const did = decision ? uid('d_') : null;
  const o = op(message || `🗓️ Planning aangepast: ${short(pname(id))}`, (t, now, user) => {
    const f = t.projects();
    const p = t.findProject(f, id);
    const from = p.status;
    Object.assign(p, change.patch || {});
    if (p.status !== from) delete p.boardOrder;
    const drop = (list, ids) => (ids?.length ? (list || []).filter((x) => !ids.includes(x.id)) : list || []);
    p.phases = [...drop(p.phases, change.removePhases), ...(change.addPhases || [])];
    p.milestones = [...drop(p.milestones, change.removeMilestones), ...(change.addMilestones || [])];
    for (const [k, v] of Object.entries(change.phases || {})) Object.assign(p.phases.find((x) => x.id === k) || {}, v);
    for (const [k, v] of Object.entries(change.milestones || {})) Object.assign(p.milestones.find((x) => x.id === k) || {}, v);
    p.updatedAt = now.toISOString();
    p.updatedBy = user.login;
    t.put(DATA_FILES.projects, f);
    if (Object.keys(change.tasks || {}).length || addTasks.length || change.removeTasks?.length || change.restoreTasks?.length) {
      const tf = taskFile(t);
      for (const [k, v] of Object.entries(change.tasks || {})) {
        const task = tf.tasks.find((x) => x.id === k);
        if (task) Object.assign(task, v, { updatedAt: now.toISOString(), updatedBy: user.login });
      }
      tf.tasks = drop(tf.tasks, change.removeTasks);
      for (const x of change.restoreTasks || []) if (!tf.tasks.some((y) => y.id === x.id)) tf.tasks.push(clone(x));
      addTasks.forEach((x, i) => tf.tasks.push(newTask({ order: i, ...x, projectId: id }, x.id, user, now)));
      t.put(DATA_FILES.tasks, tf);
    }
    if (decision) recordDecision(t, { ...decision, id: did, projectId: id }, now, user);
    if (change.dropDecision) dropDecision(t, change.dropDecision);
    if (event) t.event({ projectId: id, name: p.name, ...event });
    if (p.status !== from) t.event({ type: 'project.status', projectId: id, name: p.name, from, to: p.status });
  });
  if (decision) inverse.dropDecision = { meetingId: decision.meetingId, id: did };
  const undo = () => adjustProject(id, inverse, { message: inverseMessage || `↩️ Teruggezet: ${short(pname(id))}` });
  return { ...o, undo };
}

function recordDecision(t, { meetingId, ref = null, text, id, projectId = null }, now, user) {
  const f = meetingFile(t, meetingId);
  f.meeting.decisions = [...(f.meeting.decisions || []), { id, text, ref, projectId, by: user.login, at: now.toISOString() }];
  t.put(meetingPath(meetingId), f);
  t.event({ type: 'meeting.decision', meetingId, projectId, decisionId: id, title: f.meeting.title, text });
}
function dropDecision(t, { meetingId, id }) {
  const f = meetingFile(t, meetingId);
  f.meeting.decisions = (f.meeting.decisions || []).filter((d) => d.id !== id);
  t.put(meetingPath(meetingId), f);
}

/** Taken uit verschillende projecten tegelijk aanpassen (werk herverdelen), eventueel met een besluit erbij. */
export function adjustTasks(tasks, { message, decision = null } = {}) {
  const before = Object.fromEntries(Object.entries(tasks).map(([id, patch]) => {
    const cur = state.db.tasks.find((x) => x.id === id);
    return [id, Object.fromEntries(Object.keys(patch).map((k) => [k, cur?.[k] ?? null]))];
  }));
  const did = decision ? uid('d_') : null;
  const build = (patches, msg, extra) => op(msg, (t, now, user) => {
    const f = taskFile(t);
    for (const [id, patch] of Object.entries(patches)) {
      const task = f.tasks.find((x) => x.id === id);
      if (!task) continue;
      const other = patch.assignee && patch.assignee !== task.assignee;
      Object.assign(task, patch, { updatedAt: now.toISOString(), updatedBy: user.login });
      if (other) t.event({ type: 'task.assign', projectId: task.projectId, taskId: id, title: task.title, assignee: task.assignee });
    }
    t.put(DATA_FILES.tasks, f);
    extra?.(t, now, user);
  });
  const o = build(tasks, message || '🔀 Werk herverdeeld', decision ? (t, now, user) => recordDecision(t, { ...decision, id: did }, now, user) : null);
  const undo = () => build(before, '↩️ Werkverdeling teruggezet', decision ? (t) => dropDecision(t, { meetingId: decision.meetingId, id: did }) : null);
  return { ...o, undo };
}

/** Weekcheck: hoe loopt het, welke stappen zijn af of schuiven door, en moet het op de agenda? In één commit. */
export function saveCheckin(id, { mood, note = '', done = [], move = {}, phasesDone = [], agenda = null }) {
  const aid = uid('a_');
  return op(`📋 Weekcheck: ${short(pname(id))}`, (t, now, user) => {
    const f = t.projects();
    const p = t.findProject(f, id);
    p.checkins = [...(p.checkins || []), { id: uid('c_'), at: now.toISOString(), by: user.login, mood, note }].slice(-26);
    for (const ph of p.phases || []) if (phasesDone.includes(ph.id)) { ph.doneAt = now.toISOString(); ph.doneBy = user.login; }
    for (const m of p.milestones || []) if (phasesDone.includes(m.phaseId) && !m.done) { m.done = true; m.doneAt = now.toISOString(); }
    t.put(DATA_FILES.projects, f);
    if (done.length || Object.keys(move).length) {
      const tf = taskFile(t);
      for (const task of tf.tasks) {
        if (done.includes(task.id) && !task.done) Object.assign(task, { done: true, doneAt: now.toISOString(), doneBy: user.login, updatedAt: now.toISOString() });
        else if (move[task.id]) Object.assign(task, { due: move[task.id], updatedAt: now.toISOString(), updatedBy: user.login });
      }
      t.put(DATA_FILES.tasks, tf);
    }
    if (agenda) {
      const ag = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
      ag.items.push({ id: aid, title: agenda.title, detail: agenda.detail || '', projectId: id, createdBy: user.login, createdAt: now.toISOString(), meetingId: null, handledAt: null });
      t.put(DATA_FILES.agenda, ag);
    }
    t.event({ type: 'project.checkin', projectId: id, name: p.name, mood, description: note, steps: done.length });
  });
}

export function updateProject(id, patch) {
  return op(`✏️ Project bijgewerkt: ${short(pname(id))}`, (t, now, user) => {
    const f = t.projects();
    const p = t.findProject(f, id);
    const changed = Object.keys(patch).filter((k) => JSON.stringify(p[k]) !== JSON.stringify(patch[k]));
    if (!changed.length) return;
    const before = { status: p.status };
    Object.assign(p, patch, { updatedAt: now.toISOString(), updatedBy: user.login });
    if (changed.includes('status')) delete p.boardOrder; // nieuwe kolom op het bord: achteraan aansluiten
    t.put(DATA_FILES.projects, f);
    if (changed.includes('status')) t.event({ type: 'project.status', projectId: id, name: p.name, from: before.status, to: p.status });
    const rest = changed.filter((k) => k !== 'status');
    if (rest.length) t.event({ type: 'project.update', projectId: id, name: p.name, fields: rest.map((k) => FIELD_LABELS[k] || k) });
  });
}

/**
 * Kanbanbord: project naar een (andere) kolom en/of plek verplaatsen.
 * De plek is relatief aan de buren die de gebruiker zag (beforeId/afterId), zodat het
 * ook klopt als een collega intussen iets heeft verschoven of als er een zoekfilter actief is.
 */
export function moveProject(id, status, pos = {}) {
  const cur = state.db.projectById.get(id);
  const label = PROJECT_STATUS[status]?.label || status;
  const message = cur && cur.status !== status ? `🗂️ ${short(pname(id))} → ${label}` : `↕️ Volgorde op het bord: ${short(pname(id))}`;
  return op(message, (t, now, user) => {
    if (!PROJECT_STATUS[status]) throw new Error('Onbekende status.');
    const f = t.projects();
    const p = t.findProject(f, id);
    const from = p.status;
    const column = f.projects.filter((x) => !x.archived && x.status === status && x.id !== id).sort(boardCompare);
    placeProject(column, p, pos);
    column.forEach((x, i) => { x.boardOrder = (i + 1) * 10; });
    if (from !== status) {
      p.status = status;
      p.updatedAt = now.toISOString();
      p.updatedBy = user.login;
      t.event({ type: 'project.status', projectId: id, name: p.name, from, to: status });
    }
    t.put(DATA_FILES.projects, f);
  });
}

export function setArchived(id, archived) {
  return op(`${archived ? '🗄️ Project gearchiveerd' : '♻️ Project teruggezet'}: ${short(pname(id))}`, (t, now, user) => {
    const f = t.projects();
    const p = t.findProject(f, id);
    p.archived = archived;
    p.updatedAt = now.toISOString();
    p.updatedBy = user.login;
    t.put(DATA_FILES.projects, f);
    t.event({ type: archived ? 'project.archive' : 'project.unarchive', projectId: id, name: p.name });
  });
}

export function deleteProject(id) {
  return op(`🗑️ Project verwijderd: ${short(pname(id))}`, (t) => {
    const tf = taskFile(t);
    const f = t.projects();
    const p = t.findProject(f, id);
    for (const [path, ef] of Object.entries(state.files)) {
      if (path.startsWith('data/entries/') && (ef.entries || []).some((e) => e.projectId === id)) {
        throw new Error('Dit project heeft al geregistreerde uren. Archiveer het in plaats van verwijderen.');
      }
    }
    f.projects = f.projects.filter((x) => x.id !== id);
    t.put(DATA_FILES.projects, f);
    if (tf.tasks.some((x) => x.projectId === id)) { tf.tasks = tf.tasks.filter((x) => x.projectId !== id); t.put(DATA_FILES.tasks, tf); }
    t.event({ type: 'project.delete', projectId: id, name: p.name });
  });
}

export function toggleMilestone(projectId, milestoneId) {
  return op(`🏁 Mijlpaal bijgewerkt: ${short(pname(projectId))}`, (t, now) => {
    const f = t.projects();
    const p = t.findProject(f, projectId);
    const m = (p.milestones || []).find((x) => x.id === milestoneId);
    if (!m) return;
    m.done = !m.done;
    m.doneAt = m.done ? now.toISOString() : null;
    p.updatedAt = now.toISOString();
    t.put(DATA_FILES.projects, f);
    if (m.done) t.event({ type: 'milestone.done', projectId, name: p.name, milestone: m.name });
  });
}

/* ---------- Timer ---------- */
export function startTimer(timer) {
  return op(`▶️ Timer gestart: ${short(pname(timer.projectId))}`, (t, now, user) => {
    const f = t.get(DATA_FILES.live, { schema: 1, timers: {} });
    f.timers[user.login] = { ...timer, name: user.name || user.login };
    t.put(DATA_FILES.live, f);
  });
}

export function updateLiveTimer(patch) {
  return op('⏱️ Lopende timer bijgewerkt', (t, now, user) => {
    const f = t.get(DATA_FILES.live, { schema: 1, timers: {} });
    if (!f.timers[user.login]) return;
    f.timers[user.login] = { ...f.timers[user.login], ...patch };
    t.put(DATA_FILES.live, f);
  });
}

export function discardTimer() {
  return op('⏹️ Timer verworpen', (t, now, user) => {
    const f = t.get(DATA_FILES.live, { schema: 1, timers: {} });
    if (!f.timers[user.login]) return;
    delete f.timers[user.login];
    t.put(DATA_FILES.live, f);
  });
}

function entryMessage(entry) {
  return `⏱️ ${fmtDuration(entry.minutes)} op ${short(pname(entry.projectId), 40)}: ${short(entry.description, 60)}`;
}

/** Stopt de lopende timer en legt de tijd vast in één commit. */
export function stopTimer(entryData, { expectLiveStartedAt = null } = {}) {
  const entry = { id: uid('e_'), source: 'timer', ...entryData };
  return op(entryMessage(entry), (t, now, user) => {
    const live = t.get(DATA_FILES.live, { schema: 1, timers: {} });
    if (expectLiveStartedAt && live.timers[user.login] && live.timers[user.login].startedAt !== expectLiveStartedAt) {
      throw new Error('Je timer is intussen op een ander apparaat aangepast. Ververs de pagina en probeer opnieuw.');
    }
    if (live.timers[user.login]) { delete live.timers[user.login]; t.put(DATA_FILES.live, live); }
    const full = { ...entry, user: user.login, createdAt: now.toISOString() };
    t.addEntryTo(full);
    t.event({ type: 'entry.add', projectId: full.projectId, entryId: full.id, minutes: full.minutes, description: full.description, source: 'timer' });
  });
}

/* ---------- Urenregistraties ---------- */
export function addEntry(entryData) {
  const entry = { id: uid('e_'), source: 'handmatig', ...entryData };
  return op(entryMessage(entry), (t, now, user) => {
    const full = { ...entry, user: user.login, createdAt: now.toISOString() };
    t.addEntryTo(full);
    t.event({ type: 'entry.add', projectId: full.projectId, entryId: full.id, minutes: full.minutes, description: full.description, source: 'handmatig' });
  });
}

/** Meerdere registraties in één keer (weekstaat invullen). */
export function addEntries(list) {
  const rows = list.map((e) => ({ id: uid('e_'), source: 'handmatig', ...e }));
  const total = rows.reduce((a, e) => a + e.minutes, 0);
  const n = new Set(rows.map((e) => e.projectId)).size;
  return op(`⏱️ Weekstaat: ${fmtDuration(total)} op ${n} ${n === 1 ? 'project' : 'projecten'}`, (t, now, user) => {
    for (const r of rows) {
      const full = { ...r, user: user.login, createdAt: now.toISOString() };
      t.addEntryTo(full);
      t.event({ type: 'entry.add', projectId: full.projectId, entryId: full.id, minutes: full.minutes, description: full.description, source: 'handmatig' });
    }
  });
}

export function updateEntry(id, patch) {
  const cur = state.db.entries.find((e) => e.id === id);
  return op(`✏️ Uren aangepast: ${short(cur?.description || '', 60)}`, (t, now, user) => {
    const found = t.findEntry(id);
    if (found.entry.user !== user.login) throw new Error('Je kunt alleen je eigen uren aanpassen.');
    const updated = { ...found.entry, ...patch, updatedAt: now.toISOString() };
    const newPath = `data/entries/${monthKey(updated.start)}.json`;
    if (newPath === found.path) {
      found.file.entries[found.index] = updated;
      t.put(found.path, found.file);
    } else {
      found.file.entries.splice(found.index, 1);
      t.put(found.path, found.file);
      t.addEntryTo(updated);
    }
    t.event({ type: 'entry.edit', projectId: updated.projectId, entryId: id, minutes: updated.minutes, description: updated.description, prevMinutes: found.entry.minutes });
  });
}

export function deleteEntry(id) {
  const cur = state.db.entries.find((e) => e.id === id);
  return op(`🗑️ Uren verwijderd: ${cur ? `${fmtDuration(cur.minutes)} op ${short(pname(cur.projectId), 40)}` : id}`, (t, now, user) => {
    const found = t.findEntry(id);
    if (found.entry.user !== user.login) throw new Error('Je kunt alleen je eigen uren verwijderen.');
    found.file.entries.splice(found.index, 1);
    t.put(found.path, found.file);
    t.event({ type: 'entry.delete', projectId: found.entry.projectId, minutes: found.entry.minutes, description: found.entry.description });
  });
}

/* ---------- Notities (gedeeld per project) ---------- */
const notesPath = (pid) => `data/notes/${pid}.json`;

export class NoteConflictError extends Error {
  constructor(note) {
    super(`${personName(note.updatedBy)} heeft deze notitie intussen ook aangepast.`);
    this.code = 'note-conflict';
    this.note = note;
  }
}

export function createNote(projectId, { title, body, pinned = false }) {
  const id = uid('n_');
  const o = op(`📝 Notitie toegevoegd in ${short(pname(projectId), 40)}: ${short(title, 60)}`, (t, now, user) => {
    const f = t.get(notesPath(projectId), { schema: 1, notes: [] });
    f.notes.push({ id, title, body, pinned, createdBy: user.login, createdAt: now.toISOString(), updatedBy: user.login, updatedAt: now.toISOString() });
    t.put(notesPath(projectId), f);
    t.event({ type: 'note.create', projectId, noteId: id, title });
  });
  return { ...o, id };
}

/**
 * Notitie bijwerken. baseUpdatedAt = de versie waarop je begon te bewerken;
 * is de notitie intussen door iemand anders gewijzigd, dan volgt een NoteConflictError (tenzij force).
 */
export function updateNote(projectId, id, patch, { baseUpdatedAt = null, force = false, quiet = false } = {}) {
  const cur = (state.db.notesByProject.get(projectId) || []).find((n) => n.id === id);
  return op(`📝 Notitie bijgewerkt in ${short(pname(projectId), 40)}: ${short(patch.title || cur?.title || '', 60)}`, (t, now, user) => {
    const f = t.get(notesPath(projectId), { schema: 1, notes: [] });
    const n = f.notes.find((x) => x.id === id);
    if (!n) throw new Error('Deze notitie bestaat niet meer (mogelijk net verwijderd door een collega).');
    if (!force && baseUpdatedAt && n.updatedAt !== baseUpdatedAt && n.updatedBy !== user.login) throw new NoteConflictError(n);
    Object.assign(n, patch, { updatedBy: user.login, updatedAt: now.toISOString() });
    t.put(notesPath(projectId), f);
    if (!quiet) t.event({ type: 'note.edit', projectId, noteId: id, title: n.title });
  });
}

export function deleteNote(projectId, id) {
  const cur = (state.db.notesByProject.get(projectId) || []).find((n) => n.id === id);
  return op(`🗑️ Notitie verwijderd in ${short(pname(projectId), 40)}: ${short(cur?.title || '', 60)}`, (t) => {
    const f = t.get(notesPath(projectId), { schema: 1, notes: [] });
    const n = f.notes.find((x) => x.id === id);
    if (!n) return;
    f.notes = f.notes.filter((x) => x.id !== id);
    t.put(notesPath(projectId), f);
    t.event({ type: 'note.delete', projectId, title: n.title });
  });
}

/* ---------- Chat (per project, één bestand per maand) ---------- */
const chatPath = (pid, ts) => `data/chat/${pid}/${monthKey(ts)}.json`;

function findMessage(files, projectId, id) {
  for (const [path, f] of Object.entries(files)) {
    if (!path.startsWith(`data/chat/${projectId}/`)) continue;
    const m = (f.messages || []).find((x) => x.id === id);
    if (m) return { path, file: f, msg: m };
  }
  throw new Error('Dit bericht bestaat niet meer.');
}

export function sendMessage(projectId, { id, text, ts }) {
  return {
    message: `💬 ${short(pname(projectId), 40)}: ${short(text, 70)}`,
    mutate: (files) => {
      const user = state.user;
      const t = tx(files, user, new Date());
      t.ensureMember();
      const path = chatPath(projectId, ts);
      const f = t.get(path, { schema: 1, messages: [] });
      if (!f.messages.some((m) => m.id === id)) f.messages.push({ id, user: user.login, text, ts });
      t.put(path, f);
      return t.changes;
    },
  };
}

export function editMessage(projectId, id, text) {
  return op(`💬 Bericht aangepast in ${short(pname(projectId), 40)}`, (t, now, user) => {
    const { path, file, msg } = findMessage(t.allFiles, projectId, id);
    if (msg.user !== user.login) throw new Error('Je kunt alleen je eigen berichten aanpassen.');
    msg.text = text;
    msg.editedAt = now.toISOString();
    t.put(path, file);
  });
}

export function deleteMessage(projectId, id) {
  return op(`💬 Bericht verwijderd in ${short(pname(projectId), 40)}`, (t, now, user) => {
    const { path, file, msg } = findMessage(t.allFiles, projectId, id);
    if (msg.user !== user.login) throw new Error('Je kunt alleen je eigen berichten verwijderen.');
    msg.text = '';
    msg.deleted = true;
    msg.editedAt = now.toISOString();
    t.put(path, file);
  });
}

/* ---------- Taken ---------- */
const taskFile = (t) => t.get(DATA_FILES.tasks, { schema: 1, tasks: [] });
const findTask = (f, id) => {
  const task = f.tasks.find((x) => x.id === id);
  if (!task) throw new Error('Deze taak bestaat niet meer (mogelijk net verwijderd door een collega).');
  return task;
};
// Alleen taken die anderen raken komen in de activiteit (niet elke persoonlijke to-do)
const taskIsShared = (task, user) => !!task.projectId || (task.assignee && task.assignee !== user.login);

function newTask(data, id, user, now) {
  return {
    id, title: data.title, notes: data.notes || '', projectId: data.projectId || null, assignee: data.assignee || user.login,
    due: data.due || null, priority: data.priority || 'normaal', done: false, doneAt: null, doneBy: null,
    createdBy: user.login, createdAt: now.toISOString(), updatedAt: now.toISOString(),
    ...(data.phaseId ? { phaseId: data.phaseId } : {}),
    ...(+data.estimate > 0 ? { estimate: +data.estimate } : {}),
    ...(data.order != null ? { order: data.order } : {}),
    ...(data.lead ? { lead: true } : {}), // hoort bij de projectleider: niet voorstellen om over te dragen
    ...(data.meetingId ? { meetingId: data.meetingId, meetingRef: data.meetingRef || null } : {}),
  };
}

export function createTask(data) {
  const id = uid('t_');
  const o = op(`☑️ Taak: ${short(data.title, 70)}${data.assignee && data.assignee !== state.user?.login ? ` → @${data.assignee}` : ''}`, (t, now, user) => {
    const f = taskFile(t);
    const task = newTask(data, id, user, now);
    f.tasks.push(task);
    t.put(DATA_FILES.tasks, f);
    if (taskIsShared(task, user)) t.event({ type: 'task.create', projectId: task.projectId, taskId: id, title: task.title, assignee: task.assignee });
  });
  return { ...o, id };
}

export function updateTask(id, patch) {
  const cur = state.db.tasks.find((x) => x.id === id);
  return op(`☑️ Taak bijgewerkt: ${short(patch.title || cur?.title || '', 70)}`, (t, now, user) => {
    const f = taskFile(t);
    const task = findTask(f, id);
    const reassigned = patch.assignee && patch.assignee !== task.assignee;
    Object.assign(task, patch, { updatedAt: now.toISOString(), updatedBy: user.login });
    t.put(DATA_FILES.tasks, f);
    if (reassigned && task.assignee !== user.login) t.event({ type: 'task.assign', projectId: task.projectId, taskId: id, title: task.title, assignee: task.assignee });
  });
}

export function setTaskDone(id, done) {
  const cur = state.db.tasks.find((x) => x.id === id);
  return op(`${done ? '✅ Taak afgerond' : '↩️ Taak heropend'}: ${short(cur?.title || '', 70)}`, (t, now, user) => {
    const f = taskFile(t);
    const task = findTask(f, id);
    if (!!task.done === !!done) return;
    task.done = !!done;
    task.doneAt = done ? now.toISOString() : null;
    task.doneBy = done ? user.login : null;
    task.updatedAt = now.toISOString();
    t.put(DATA_FILES.tasks, f);
    if (done && taskIsShared(task, user)) t.event({ type: 'task.done', projectId: task.projectId, taskId: id, title: task.title });
  });
}

export function deleteTask(id) {
  const cur = state.db.tasks.find((x) => x.id === id);
  return op(`🗑️ Taak verwijderd: ${short(cur?.title || '', 70)}`, (t) => {
    const f = taskFile(t);
    if (!f.tasks.some((x) => x.id === id)) return;
    f.tasks = f.tasks.filter((x) => x.id !== id);
    t.put(DATA_FILES.tasks, f);
  });
}

/* ---------- Instellingen ---------- */
export function saveSettings(patch) {
  return op('⚙️ Instellingen bijgewerkt', (t) => {
    const f = t.get(DATA_FILES.settings, { schema: 1 });
    Object.assign(f, patch);
    t.put(DATA_FILES.settings, f);
    t.event({ type: 'settings.update', fields: Object.keys(patch) });
  });
}

export function renameMember(login, name) {
  return op(`👤 Naam bijgewerkt: ${login}`, (t) => {
    const f = t.get(DATA_FILES.team, { schema: 1, members: {} });
    f.members[login] = { ...(f.members[login] || {}), name };
    t.put(DATA_FILES.team, f);
  });
}

export function setMemberHours(login, hours) {
  return op(`👤 Uren per week bijgewerkt: ${login}`, (t) => {
    const f = t.get(DATA_FILES.team, { schema: 1, members: {} });
    f.members[login] = { ...(f.members[login] || { name: personName(login) }), weekHours: hours };
    t.put(DATA_FILES.team, f);
  });
}

export { personName };

/* ---------- Overleg (één bestand per overleg) en agendapunten ---------- */
const meetingTitle = (id) => state.db.meetingById.get(id)?.title || 'overleg';
function meetingFile(t, id) {
  const f = t.get(meetingPath(id), null);
  if (!f?.meeting || f.meeting.deleted) throw new Error('Dit overleg bestaat niet meer (mogelijk net verwijderd door een collega).');
  return f;
}
function otherOpenMeeting(t, exceptId) {
  for (const [path, f] of Object.entries(t.allFiles)) {
    if (!path.startsWith('data/meetings/')) continue;
    const m = f?.meeting;
    if (m && !m.deleted && m.status === 'open' && m.id !== exceptId) return m;
  }
  return null;
}
export class MeetingOpenError extends Error {
  constructor(m) { super(`Er loopt al een overleg: “${m.title}”, gestart door ${personName(m.createdBy)}.`); this.meeting = m; }
}

/** Overleg starten. data: { title, date, time, chair, scribe, attendees, absent, guests, sections, projectIds, prevMeetingId, since, snapshot } */
export function createMeeting(data, { defaults = null } = {}) {
  const id = uid('m_');
  const o = op(`🗣️ Overleg gestart: ${short(data.title, 60)}`, (t, now, user) => {
    const other = otherOpenMeeting(t, null);
    if (other) throw new MeetingOpenError(other);
    const meeting = {
      id, ...data, status: 'open', createdBy: user.login, createdAt: now.toISOString(), startedAt: now.toISOString(),
      endedAt: null, endedBy: null, items: {}, decisions: [],
    };
    t.put(meetingPath(id), { schema: 1, meeting });
    if (defaults) {
      const sf = t.get(DATA_FILES.settings, { schema: 1 });
      sf.meeting = { ...(sf.meeting || {}), ...defaults };
      t.put(DATA_FILES.settings, sf);
    }
    t.event({ type: 'meeting.start', meetingId: id, title: data.title });
  });
  return { ...o, id };
}

export function updateMeeting(id, patch) {
  return op(`🗣️ Overleg aangepast: ${short(meetingTitle(id), 60)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    Object.assign(f.meeting, patch, { updatedAt: now.toISOString(), updatedBy: user.login });
    t.put(meetingPath(id), f);
  });
}

/**
 * Aantekeningen bij een onderdeel (key = 'p:<project>', 'a:<agendapunt>' of 's:<onderdeel>').
 * Heeft iemand anders hetzelfde stuk intussen ook aangepast, dan gaat er niets verloren:
 * beide aanvullingen blijven staan. result.merged = login van die collega.
 */
export function setMeetingNotes(id, key, text, { base = null, baseText = '' } = {}) {
  const result = { merged: null };
  const o = op(`🗒️ Aantekeningen overleg: ${short(meetingTitle(id), 50)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    const m = f.meeting;
    m.items = m.items || {};
    const it = m.items[key] || (m.items[key] = {});
    let out = text;
    result.merged = null;
    const theirs = it.notes || '';
    if (it.updatedAt && it.updatedAt !== base && it.updatedBy !== user.login && theirs.trim() && theirs !== text && !text.includes(theirs)) {
      if (baseText && theirs.startsWith(baseText) && text.startsWith(baseText)) out = theirs + text.slice(baseText.length);
      else out = `${theirs}\n\n${text}`;
      result.merged = it.updatedBy;
    }
    it.notes = out;
    it.updatedAt = now.toISOString();
    it.updatedBy = user.login;
    t.put(meetingPath(id), f);
  });
  return Object.assign(o, { result });
}

export function setDiscussed(id, key, discussed) {
  return op(`${discussed ? '✔️' : '↩️'} Overleg: ${short(meetingTitle(id), 50)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    f.meeting.items = f.meeting.items || {};
    const it = f.meeting.items[key] || (f.meeting.items[key] = {});
    it.discussed = !!discussed;
    it.discussedAt = discussed ? now.toISOString() : null;
    it.discussedBy = discussed ? user.login : null;
    t.put(meetingPath(id), f);
  });
}

export function addDecision(id, { text, ref = null, projectId = null }) {
  const did = uid('d_');
  const o = op(`⚖️ Besluit: ${short(text, 70)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    f.meeting.decisions = f.meeting.decisions || [];
    f.meeting.decisions.push({ id: did, text, ref, projectId, by: user.login, at: now.toISOString() });
    t.put(meetingPath(id), f);
    t.event({ type: 'meeting.decision', meetingId: id, projectId, decisionId: did, title: f.meeting.title, text });
  });
  return { ...o, id: did };
}

export function removeDecision(id, decisionId) {
  return op('⚖️ Besluit verwijderd', (t) => {
    const f = meetingFile(t, id);
    f.meeting.decisions = (f.meeting.decisions || []).filter((d) => d.id !== decisionId);
    t.put(meetingPath(id), f);
  });
}

export function finishMeeting(id) {
  return op(`✅ Overleg afgerond: ${short(meetingTitle(id), 60)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    const m = f.meeting;
    m.status = 'done';
    m.endedAt = now.toISOString();
    m.endedBy = user.login;
    // stand van de actiepunten van vorige keer vastleggen, zodat de notulen later niet veranderen
    const allTasks = t.get(DATA_FILES.tasks, { schema: 1, tasks: [] }).tasks;
    if (m.prevMeetingId) m.review = allTasks.filter((x) => x.meetingId === m.prevMeetingId).map((x) => ({ id: x.id, title: x.title, assignee: x.assignee, due: x.due || null, done: !!x.done }));
    const ag = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
    let changed = false;
    for (const a of ag.items) {
      if (a.meetingId) continue;
      const key = `a:${a.id}`;
      const it = m.items?.[key];
      if (it?.discussed || (it?.notes || '').trim() || (m.decisions || []).some((d) => d.ref === key)) {
        a.meetingId = id;
        a.handledAt = now.toISOString();
        changed = true;
      }
    }
    if (changed) t.put(DATA_FILES.agenda, ag);
    t.put(meetingPath(id), f);
    const tasks = allTasks.filter((x) => x.meetingId === id).length;
    t.event({ type: 'meeting.finish', meetingId: id, title: m.title, decisions: (m.decisions || []).length, actions: tasks });
  });
}

export function reopenMeeting(id) {
  return op(`↩️ Overleg heropend: ${short(meetingTitle(id), 60)}`, (t, now, user) => {
    const other = otherOpenMeeting(t, id);
    if (other) throw new MeetingOpenError(other);
    const f = meetingFile(t, id);
    Object.assign(f.meeting, { status: 'open', endedAt: null, endedBy: null, updatedAt: now.toISOString(), updatedBy: user.login });
    const ag = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
    let changed = false;
    for (const a of ag.items) if (a.meetingId === id) { a.meetingId = null; a.handledAt = null; changed = true; }
    if (changed) t.put(DATA_FILES.agenda, ag);
    t.put(meetingPath(id), f);
  });
}

/** Alleen voor een overleg dat per ongeluk is gestart: verbergt het (de actiepunten blijven gewone taken). */
export function deleteMeeting(id) {
  return op(`🗑️ Overleg verwijderd: ${short(meetingTitle(id), 60)}`, (t, now, user) => {
    const f = meetingFile(t, id);
    Object.assign(f.meeting, { deleted: true, deletedAt: now.toISOString(), deletedBy: user.login });
    t.put(meetingPath(id), f);
  });
}

export function addAgendaItem({ title, detail = '', projectId = null }) {
  const aid = uid('a_');
  const o = op(`📌 Agendapunt: ${short(title, 70)}`, (t, now, user) => {
    const f = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
    f.items.push({ id: aid, title, detail, projectId, createdBy: user.login, createdAt: now.toISOString(), meetingId: null, handledAt: null });
    t.put(DATA_FILES.agenda, f);
    t.event({ type: 'meeting.agenda', projectId, agendaId: aid, title });
  });
  return { ...o, id: aid };
}

export function updateAgendaItem(id, patch) {
  return op(`📌 Agendapunt bijgewerkt: ${short(patch.title || '', 70)}`, (t, now, user) => {
    const f = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
    const a = f.items.find((x) => x.id === id);
    if (!a) throw new Error('Dit agendapunt bestaat niet meer.');
    Object.assign(a, patch, { updatedAt: now.toISOString(), updatedBy: user.login });
    t.put(DATA_FILES.agenda, f);
  });
}

export function deleteAgendaItem(id) {
  return op('📌 Agendapunt verwijderd', (t) => {
    const f = t.get(DATA_FILES.agenda, { schema: 1, items: [] });
    f.items = f.items.filter((x) => x.id !== id);
    t.put(DATA_FILES.agenda, f);
  });
}
