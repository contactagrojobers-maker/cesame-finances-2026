const { send, currentUser, state, mutate, visibleFinance, teachersAccess } = require('./_lib');
const Changes = require('../changes.js');

module.exports = async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });

    if (req.method === 'GET') return send(res, 200, { finance: visibleFinance(await state(), user), user });

    /* Ancienne version de l'application (qui renvoyait toutes les données d'un coup) : refusée pour ne rien écraser. */
    if (req.method === 'PUT') return send(res, 409, { error: 'Une nouvelle version de l’application est disponible. Rechargez la page (Ctrl + F5 sur ordinateur).', code: 'reload' });

    if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });
    /* Un onglet resté ouvert sur une version précédente doit être rechargé avant de pouvoir enregistrer. */
    if (!req.headers['x-cesame-client']) return send(res, 409, { error: 'Une nouvelle version de l’application est disponible. Rechargez la page (Ctrl + F5 sur ordinateur) pour continuer à enregistrer.', code: 'reload' });
    const changes = req.body && req.body.changes;
    const invalid = Changes.validate(changes);
    if (invalid) return send(res, 400, { error: invalid });

    const access = teachersAccess(user);
    const finance = await mutate(user.id, document => {
      if (access === 'full') return Changes.apply(document, changes);
      const before = {
        teachers: new Map((document.teachers || []).map(t => [String(t.id), t])),
        modules: new Map((document.trainingModules || []).map(m => [String(m.id), m]))
      };
      if (!access) {
        /* Sans accès à la page Formateurs : aucune modification des formateurs ni des modules. */
        ['teachers', 'trainingModules'].forEach(path => { if (changes.upsert) delete changes.upsert[path]; if (changes.remove) delete changes.remove[path]; if (changes.tail) delete changes.tail[path]; });
        return Changes.apply(document, changes);
      }
      /* Accès pédagogique : les montants restent ceux du serveur, quoi que le navigateur envoie. */
      ((changes.upsert || {}).trainingModules || []).forEach(m => { const old = before.modules.get(String(m.id)); m.amount = old ? Number(old.amount || 0) : 0; });
      ((changes.upsert || {}).teachers || []).forEach(t => { const old = before.teachers.get(String(t.id)); t.paid = old ? Number(old.paid || 0) : 0; t.payments = old && Array.isArray(old.payments) ? old.payments : []; });
      if (changes.remove) { delete changes.remove.teachers; }  /* suppression d'un formateur réservée à l'accès complet */
      /* Formateurs concernés par cette modification (directement ou par un module). */
      const touched = new Set(((changes.upsert || {}).teachers || []).map(t => String(t.id)));
      ((changes.upsert || {}).trainingModules || []).forEach(m => { if (m.teacherId) touched.add(String(m.teacherId)); const old = before.modules.get(String(m.id)); if (old && old.teacherId) touched.add(String(old.teacherId)); });
      ((changes.remove || {}).trainingModules || []).forEach(id => { const old = before.modules.get(String(id)); if (old && old.teacherId) touched.add(String(old.teacherId)); });
      Changes.apply(document, changes);
      /* Recalcul du montant dû de ces formateurs à partir de leurs modules (même règle que l'application). */
      (document.teachers || []).forEach(t => {
        if (!touched.has(String(t.id))) return;
        const mods = (document.trainingModules || []).filter(m => m.teacherId === t.id);
        const old = before.teachers.get(String(t.id));
        /* Ancien formateur saisi sans modules : son montant dû reste celui fixé par la direction. */
        if (!mods.length && old && !(Array.isArray(old.modules) && old.modules.length)) { t.due = Number(old.due || 0); t.paid = Number(old.paid || 0); return; }
        t.modules = mods.map(m => ({ id: m.id, name: m.name, hours: m.hours, amount: m.amount, periodStart: m.periodStart, periodEnd: m.periodEnd }));
        t.course = t.modules.map(m => m.name).join(', ') || 'Aucun module affecté';
        t.due = Math.max(0, t.modules.reduce((sum, m) => sum + Number(m.amount || 0), 0) - Number(t.paid || 0));
      });
      return document;
    });
    return send(res, 200, { finance: visibleFinance(finance, user) });
  } catch (error) {
    return send(res, 500, { error: error.message || 'Erreur serveur.' });
  }
};
