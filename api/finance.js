const { send, currentUser, state, mutate, visibleFinance } = require('./_lib');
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

    const finance = await mutate(user.id, document => Changes.apply(document, changes));
    return send(res, 200, { finance: visibleFinance(finance, user) });
  } catch (error) {
    return send(res, 500, { error: error.message || 'Erreur serveur.' });
  }
};
