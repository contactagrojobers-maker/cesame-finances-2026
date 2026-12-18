const { admin, send } = require('./_lib');

/* Reçoit les erreurs rencontrées dans les navigateurs (jamais de mot de passe) pour pouvoir diagnostiquer à distance. */
const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });
  try {
    const body = req.body || {};
    const entries = (Array.isArray(body.entries) ? body.entries : [body]).slice(0, 20);
    const rows = entries.filter(e => e && e.message).map(e => ({
      kind: cut(e.kind || 'error', 40),
      message: cut(e.message, 1000),
      detail: e.detail && typeof e.detail === 'object' ? JSON.parse(cut(JSON.stringify(e.detail), 4000) || 'null') : null,
      user_agent: cut(req.headers['user-agent'], 300),
      page: cut(e.page, 300)
    }));
    if (rows.length) {
      const db = admin();
      await db.from('client_logs').insert(rows);
      if (Math.random() < 0.05) await db.from('client_logs').delete().lt('created_at', new Date(Date.now() - 30 * 86400000).toISOString());
    }
    return send(res, 200, { ok: true });
  } catch (error) { return send(res, 200, { ok: false }); }
};
