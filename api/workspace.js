const { admin, send, currentUser, MANAGERS } = require('./_lib');

/* Suivi des tâches et espace « Problèmes & idées ».
   Données rangées dans leurs propres tables (tasks, task_updates, issues, issue_comments),
   séparées de la comptabilité. */
const TASK_STATUS = ['a_faire', 'en_cours', 'bloquee', 'terminee'];
const ISSUE_STATUS = ['ouvert', 'en_cours', 'resolu'];
const PRIORITY = ['normale', 'haute', 'urgente'];
const CATEGORIES = ['Locaux et équipements', 'Matériel pédagogique', 'Apprenants', 'Formateurs', 'Finances', 'Organisation', 'Sécurité et hygiène', 'Communication', 'Autre'];
const ISSUE_LABEL = { ouvert: 'Ouvert', en_cours: 'En cours de résolution', resolu: 'Résolu' };
const clean = (value, max) => String(value == null ? '' : value).trim().slice(0, max);
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const fail = message => { const error = Error(message); error.status = 400; throw error; };
const forbid = message => { const error = Error(message); error.status = 403; throw error; };

async function rows(db, table) {
  const { data, error } = await db.from(table).select('*');
  if (error) throw error;
  return data || [];
}
async function snapshot(db) {
  const [people, tasks, taskUpdates, issues, issueComments] = await Promise.all([
    db.from('profiles').select('id,name,role,active').then(r => { if (r.error) throw r.error; return r.data || []; }),
    rows(db, 'tasks'), rows(db, 'task_updates'), rows(db, 'issues'), rows(db, 'issue_comments')
  ]);
  return { people: people.filter(p => p.active), categories: CATEGORIES, tasks, taskUpdates, issues, issueComments };
}
async function one(db, table, id) {
  const { data, error } = await db.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) fail('Élément introuvable (il a peut-être été supprimé).');
  return data;
}
async function activePerson(db, id) {
  if (!id) return null;
  const { data, error } = await db.from('profiles').select('id,active').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || !data.active) fail('La personne choisie n’existe pas ou n’est plus active.');
  return data.id;
}
const check = ({ error }) => { if (error) throw error; };

const actions = {
  async createTask(db, user, b) {
    const title = clean(b.title, 200); if (!title) fail('Donnez un intitulé à la tâche.');
    const assignee = await activePerson(db, b.assignee_id || user.id);
    if (b.due_date && !isDate(b.due_date)) fail('Date limite invalide.');
    const priority = PRIORITY.includes(b.priority) ? b.priority : 'normale';
    check(await db.from('tasks').insert({ title, description: clean(b.description, 4000) || null, assignee_id: assignee, created_by: user.id, due_date: b.due_date || null, priority, status: 'a_faire', progress: 0 }));
  },
  async editTask(db, user, b) {
    const task = await one(db, 'tasks', b.id);
    if (task.created_by !== user.id && !MANAGERS.includes(user.role)) forbid('Seul l’auteur de la tâche, le Promoteur ou le Directeur peut la modifier.');
    const update = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) { update.title = clean(b.title, 200); if (!update.title) fail('Donnez un intitulé à la tâche.'); }
    if (b.description !== undefined) update.description = clean(b.description, 4000) || null;
    if (b.assignee_id !== undefined) update.assignee_id = await activePerson(db, b.assignee_id);
    if (b.due_date !== undefined) { if (b.due_date && !isDate(b.due_date)) fail('Date limite invalide.'); update.due_date = b.due_date || null; }
    if (b.priority !== undefined && PRIORITY.includes(b.priority)) update.priority = b.priority;
    check(await db.from('tasks').update(update).eq('id', task.id));
  },
  async reportTask(db, user, b) {
    const task = await one(db, 'tasks', b.id);
    if (task.assignee_id !== user.id && !MANAGERS.includes(user.role)) forbid('Seul le responsable de la tâche, le Promoteur ou le Directeur peut faire le point.');
    const status = b.status; if (!['en_cours', 'bloquee', 'terminee'].includes(status)) fail('Choisissez où en est la tâche.');
    const note = clean(b.note, 3000), blocker = clean(b.blocker, 3000);
    if (status !== 'terminee' && !note) fail('Indiquez où vous en êtes.');
    if (status !== 'terminee' && !blocker) fail('Expliquez pourquoi ce n’est pas terminé (ce qui a bloqué ou ce qui reste).');
    const progress = status === 'terminee' ? 100 : Math.max(0, Math.min(99, Number(b.progress) || 0));
    const now = new Date().toISOString();
    check(await db.from('task_updates').insert({ task_id: task.id, author_id: user.id, status, progress, note: note || null, blocker: blocker || null }));
    check(await db.from('tasks').update({ status, progress, updated_at: now, completed_at: status === 'terminee' ? now : null }).eq('id', task.id));
  },
  async reopenTask(db, user, b) {
    const task = await one(db, 'tasks', b.id);
    if (task.assignee_id !== user.id && task.created_by !== user.id && !MANAGERS.includes(user.role)) forbid('Action non autorisée.');
    check(await db.from('task_updates').insert({ task_id: task.id, author_id: user.id, status: 'en_cours', progress: task.progress, note: 'Tâche rouverte.' }));
    check(await db.from('tasks').update({ status: 'en_cours', updated_at: new Date().toISOString(), completed_at: null }).eq('id', task.id));
  },
  async deleteTask(db, user, b) {
    const task = await one(db, 'tasks', b.id);
    if (task.created_by !== user.id && !MANAGERS.includes(user.role)) forbid('Seul l’auteur de la tâche, le Promoteur ou le Directeur peut la supprimer.');
    check(await db.from('tasks').delete().eq('id', task.id));
  },
  async createIssue(db, user, b) {
    const title = clean(b.title, 200); if (!title) fail('Donnez un titre au problème.');
    const description = clean(b.description, 4000); if (!description) fail('Décrivez ce que vous avez observé.');
    const category = CATEGORIES.includes(b.category) ? b.category : 'Autre';
    const priority = PRIORITY.includes(b.priority) ? b.priority : 'normale';
    const { data, error } = await db.from('issues').insert({ title, description, category, priority, status: 'ouvert', created_by: user.id }).select('id').single();
    if (error) throw error;
    const solution = clean(b.solution, 3000);
    if (solution) check(await db.from('issue_comments').insert({ issue_id: data.id, author_id: user.id, kind: 'solution', body: solution }));
  },
  async updateIssue(db, user, b) {
    const issue = await one(db, 'issues', b.id);
    if (issue.created_by !== user.id && issue.owner_id !== user.id && !MANAGERS.includes(user.role)) forbid('Seuls l’auteur, le responsable désigné, le Promoteur ou le Directeur peuvent changer le suivi de ce problème.');
    const update = { updated_at: new Date().toISOString() }; const changes = [];
    if (b.status !== undefined && ISSUE_STATUS.includes(b.status) && b.status !== issue.status) { update.status = b.status; update.resolved_at = b.status === 'resolu' ? update.updated_at : null; changes.push(`statut : ${ISSUE_LABEL[b.status]}`); }
    if (b.owner_id !== undefined && (b.owner_id || null) !== issue.owner_id) { update.owner_id = await activePerson(db, b.owner_id || null); changes.push(update.owner_id ? 'responsable désigné' : 'responsable retiré'); }
    if (b.priority !== undefined && PRIORITY.includes(b.priority) && b.priority !== issue.priority) { update.priority = b.priority; changes.push(`priorité : ${b.priority}`); }
    if (!changes.length) return;
    check(await db.from('issues').update(update).eq('id', issue.id));
    const note = clean(b.note, 1000);
    check(await db.from('issue_comments').insert({ issue_id: issue.id, author_id: user.id, kind: 'statut', body: changes.join(' · ') + (note ? ` — ${note}` : '') }));
  },
  async commentIssue(db, user, b) {
    const issue = await one(db, 'issues', b.id);
    const body = clean(b.body, 3000); if (!body) fail('Écrivez votre message.');
    const kind = b.kind === 'solution' ? 'solution' : 'commentaire';
    check(await db.from('issue_comments').insert({ issue_id: issue.id, author_id: user.id, kind, body }));
    check(await db.from('issues').update({ updated_at: new Date().toISOString() }).eq('id', issue.id));
  },
  async deleteIssue(db, user, b) {
    const issue = await one(db, 'issues', b.id);
    if (!MANAGERS.includes(user.role)) forbid('Seuls le Promoteur et le Directeur peuvent supprimer un problème.');
    check(await db.from('issues').delete().eq('id', issue.id));
  }
};

const sessionsHandler = require('./_sessions');

module.exports = async (req, res) => {
  /* /api/sessions est redirigé ici (limite de 12 fonctions sur l'offre gratuite de Vercel). */
  if (req.query && req.query.module === 'sessions') return sessionsHandler(req, res);
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    const db = admin();
    if (req.method === 'POST') {
      const body = req.body || {};
      const action = actions[body.action];
      if (!action) return send(res, 400, { error: 'Action inconnue.' });
      await action(db, user, body);
    } else if (req.method !== 'GET') return send(res, 405, { error: 'Méthode non autorisée.' });
    return send(res, 200, await snapshot(db));
  } catch (error) {
    return send(res, error.status || 500, { error: error.message || 'Erreur serveur.' });
  }
};
