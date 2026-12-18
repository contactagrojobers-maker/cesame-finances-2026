const { send, currentUser, mutate, emptyState, MANAGERS } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });
  try {
    const user = await currentUser(req);
    if (!user || !MANAGERS.includes(user.role)) return send(res, 403, { error: 'Seuls le Promoteur et le Directeur peuvent réinitialiser les données.' });
    /* L'état précédent reste récupérable dans l'historique (table app_state_history). */
    const finance = await mutate(user.id, () => structuredClone(emptyState));
    return send(res, 200, { finance });
  } catch (error) { return send(res, 500, { error: error.message || 'Réinitialisation impossible.' }); }
};
