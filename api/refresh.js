const { anon, send, profileOf } = require('./_lib');

/* Renouvelle la session sans redemander le mot de passe (la session Supabase expire au bout d'une heure). */
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });
  try {
    const refreshToken = req.body && req.body.refreshToken;
    if (!refreshToken) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    const { data, error } = await anon().auth.refreshSession({ refresh_token: String(refreshToken) });
    if (error || !data.session) return send(res, 401, { error: 'Session expirée. Veuillez vous reconnecter.', code: 'session' });
    const profile = await profileOf(data.user.id);
    if (!profile || !profile.active) return send(res, 403, { error: 'Ce compte n’est plus autorisé à accéder à l’application.', code: 'session' });
    return send(res, 200, { token: data.session.access_token, refreshToken: data.session.refresh_token, user: profile });
  } catch (error) {
    return send(res, 500, { error: error.message || 'Erreur serveur.' });
  }
};
