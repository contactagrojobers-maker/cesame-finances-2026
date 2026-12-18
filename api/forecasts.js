const { send, currentUser, state, mutate, auditEntry, MANAGERS } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    if (req.method === 'GET') {
      const finance = await state();
      return send(res, 200, { forecasts: Array.isArray(finance.forecasts) ? finance.forecasts : [] });
    }
    if (req.method !== 'PUT') return send(res, 405, { error: 'Méthode non autorisée.' });
    if (!MANAGERS.includes(user.role)) return send(res, 403, { error: 'Seuls le Promoteur et le Directeur peuvent modifier les prévisions.' });
    const forecasts = req.body && req.body.forecasts;
    if (!Array.isArray(forecasts)) return send(res, 400, { error: 'Prévisions invalides.' });
    const finance = await mutate(user.id, document => {
      document.forecasts = forecasts.slice(0, 300);
      document.audit = [auditEntry(`${user.name} a mis à jour les prévisions financières`, req), ...(Array.isArray(document.audit) ? document.audit : [])].slice(0, 100);
      return document;
    });
    return send(res, 200, { forecasts: finance.forecasts });
  } catch (error) { return send(res, 500, { error: error.message || 'Enregistrement des prévisions impossible.' }); }
};
