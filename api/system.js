/* Petites routes techniques regroupées en une seule fonction (limite de 12 fonctions sur l'offre gratuite de Vercel) :
   /api/health → contrôle de santé (utilisé par le réveil automatique), /api/client-log → erreurs des navigateurs. */
const health = require('./_health');
const clientLog = require('./_client-log');
module.exports = (req, res) => {
  const op = req.query && req.query.op;
  if (op === 'client-log') return clientLog(req, res);
  return health(req, res);
};
