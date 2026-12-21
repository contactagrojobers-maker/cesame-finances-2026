const { admin, send, currentUser, state } = require('./_lib');
const Scope = require('../scopes.js');

/* Séances de cours (heures réellement faites par les formateurs) et appel des apprenants. */
const STATUSES = ['present', 'absent', 'retard', 'excuse'];
const clean = (value, max) => String(value == null ? '' : value).trim().slice(0, max);
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const isTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
const minutes = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
const fail = (message, status = 400) => { const error = Error(message); error.status = status; throw error; };

/* Supabase renvoie 1 000 lignes au maximum par requête : on lit par paquets. */
async function all(db, table, filter) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let query = db.from(table).select('*');
    if (filter) query = filter(query);
    const { data, error } = await query.range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}
async function snapshot(db) {
  const since = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  const sessions = await all(db, 'class_sessions', q => q.gte('session_date', since));
  const ids = new Set(sessions.map(s => s.id));
  const attendance = (await all(db, 'attendance')).filter(a => ids.has(a.session_id));
  return { sessions, attendance };
}

async function saveSession(db, user, b) {
  const doc = await state();
  const module = (doc.trainingModules || []).find(m => m.id === b.module_id);
  if (!module) fail('Choisissez un module programmé.');
  if (!isDate(b.session_date)) fail('Date de la séance invalide.');
  if (!isTime(b.start_time) || !isTime(b.end_time)) fail('Indiquez l’heure de début et l’heure de fin.');
  const duration = minutes(b.end_time) - minutes(b.start_time);
  if (duration <= 0 || duration > 12 * 60) fail('L’heure de fin doit être après l’heure de début (12 h au maximum).');
  const specialties = new Set(((doc.schooling || {}).specialties || []).map(s => s.id));
  let specialtyIds = (Array.isArray(b.specialty_ids) ? b.specialty_ids : []).map(String).filter(id => specialties.has(id));
  if (!specialtyIds.length) { const own = Scope.resolve(module, (doc.schooling || {}).specialties || []); if (own.length === 1) specialtyIds = own; }
  if (!specialtyIds.length) fail('Choisissez au moins une spécialité (classe) concernée.');
  const learners = new Map(((doc.schooling || {}).learners || []).map(l => [String(l.id), l]));
  const marks = (Array.isArray(b.attendance) ? b.attendance : []).slice(0, 500).map(a => ({ learner_id: String(a.learner_id), status: a.status, note: clean(a.note, 300) || null }))
    .filter(a => learners.has(a.learner_id) && STATUSES.includes(a.status));
  const row = {
    module_id: module.id, module_name: clean(module.name, 200), teacher_id: module.teacherId || null, specialty_ids: specialtyIds,
    session_date: b.session_date, start_time: b.start_time, end_time: b.end_time, hours: Math.round(duration / 60 * 100) / 100,
    topic: clean(b.topic, 300) || null, updated_at: new Date().toISOString()
  };
  let id = b.id;
  if (id) {
    const found = await db.from('class_sessions').select('id').eq('id', id).maybeSingle();
    if (found.error) throw found.error; if (!found.data) fail('Séance introuvable.');
    const up = await db.from('class_sessions').update(row).eq('id', id); if (up.error) throw up.error;
    const del = await db.from('attendance').delete().eq('session_id', id); if (del.error) throw del.error;
  } else {
    const ins = await db.from('class_sessions').insert({ ...row, created_by: user.id }).select('id').single();
    if (ins.error) throw ins.error; id = ins.data.id;
  }
  if (marks.length) { const ins = await db.from('attendance').insert(marks.map(a => ({ ...a, session_id: id }))); if (ins.error) throw ins.error; }
}

module.exports = async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    const db = admin();
    if (req.method === 'POST') {
      const body = req.body || {};
      if (body.action === 'save') await saveSession(db, user, body);
      else if (body.action === 'delete') {
        if (!body.id) fail('Séance introuvable.');
        const del = await db.from('class_sessions').delete().eq('id', body.id); if (del.error) throw del.error;
        const att = await db.from('attendance').delete().eq('session_id', body.id); if (att.error) throw att.error;
      } else fail('Action inconnue.');
    } else if (req.method !== 'GET') return send(res, 405, { error: 'Méthode non autorisée.' });
    return send(res, 200, await snapshot(db));
  } catch (error) {
    return send(res, error.status || 500, { error: error.message || 'Erreur serveur.' });
  }
};
