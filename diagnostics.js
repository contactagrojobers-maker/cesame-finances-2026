/* Chargé en premier : signale au serveur toute erreur du navigateur (sans aucun mot de passe),
   et empêche le formulaire de connexion de recharger la page si le reste du site n'a pas pu se charger. */
(() => {
  const queue = []; let timer = null;
  function flush() {
    timer = null; if (!queue.length) return;
    const entries = queue.splice(0, 20);
    try { fetch('/api/client-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries }), keepalive: true }).catch(() => {}); } catch { /* rien */ }
  }
  window.cesameReport = (kind, message, detail) => {
    queue.push({ kind, message: String(message || '').slice(0, 1000), detail: detail || null, page: location.pathname });
    if (!timer) timer = setTimeout(flush, 500);
  };
  window.addEventListener('error', event => {
    if (event.target && event.target !== window && (event.target.src || event.target.href)) {
      window.cesameReport('ressource', 'Fichier non chargé : ' + (event.target.src || event.target.href));
    } else {
      window.cesameReport('erreur', event.message, { source: event.filename, ligne: event.lineno, colonne: event.colno, pile: event.error && String(event.error.stack || '').slice(0, 1500) });
    }
  }, true);
  window.addEventListener('unhandledrejection', event => {
    const r = event.reason; window.cesameReport('promesse', r && r.message ? r.message : String(r), { pile: r && String(r.stack || '').slice(0, 1500) });
  });
  /* Si le script de connexion n'est pas prêt, on n'envoie pas le formulaire « à l'aveugle » : on explique quoi faire. */
  document.addEventListener('submit', event => {
    if (event.target && event.target.id === 'loginForm' && !window.cesameCloudReady) {
      event.preventDefault();
      const box = document.querySelector('#loginError');
      if (box) { box.textContent = 'La page n’est pas complètement chargée. Rechargez-la (Ctrl + F5) puis réessayez.'; box.hidden = false; }
      window.cesameReport('connexion', 'Formulaire envoyé alors que cloud.js n’est pas prêt');
    }
  }, true);
})();
