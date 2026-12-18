const { send, currentUser, state, mutate, auditEntry, MANAGERS } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    if (!MANAGERS.includes(user.role)) return send(res, 403, { error: 'Cet espace est réservé au Promoteur et au Directeur.' });
    if (req.method === 'GET') {
      const finance = await state();
      return send(res, 200, { staff: Array.isArray(finance.permanentStaff) ? finance.permanentStaff : [] });
    }
    if (req.method !== 'PUT') return send(res, 405, { error: 'Méthode non autorisée.' });
    const staff = req.body && req.body.staff;
    if (!Array.isArray(staff)) return send(res, 400, { error: 'Données du personnel invalides.' });
    const finance = await mutate(user.id, document => {
      document.permanentStaff = staff.slice(0, 50);
      document.audit = [auditEntry(`${user.name} a mis à jour le suivi du personnel permanent`, req), ...(Array.isArray(document.audit) ? document.audit : [])].slice(0, 100);
      return document;
    });
    return send(res, 200, { staff: finance.permanentStaff });
  } catch (error) { return send(res, 500, { error: error.message || 'Enregistrement impossible.' }); }
};
