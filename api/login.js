const { anon, send, profileOf, mutate, visibleFinance, auditEntry } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non autorisée.' });
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return send(res, 400, { error: 'Saisissez votre adresse e-mail et votre mot de passe.' });
    const { data, error } = await anon().auth.signInWithPassword({ email: String(email).trim().toLowerCase(), password: String(password) });
    if (error || !data.session) return send(res, 401, { error: 'Adresse e-mail ou mot de passe incorrect.' });
    const profile = await profileOf(data.user.id);
    if (!profile || !profile.active) return send(res, 403, { error: 'Ce compte n’est pas autorisé à accéder à l’application. Contactez le Promoteur.' });

    const finance = await mutate(profile.id, document => {
      document.audit = [auditEntry(`${profile.name} s’est connecté`, req), ...(Array.isArray(document.audit) ? document.audit : [])].slice(0, 100);
      return document;
    });
    return send(res, 200, {
      token: data.session.access_token,
      refreshToken: data.session.refresh_token,
      user: profile,
      finance: visibleFinance(finance, profile)
    });
  } catch (error) {
    return send(res, 500, { error: error.message || 'Erreur serveur.' });
  }
};
