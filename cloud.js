/* Connexion, enregistrement fiable et actualisation multi-utilisateur.
   - La session est renouvelée automatiquement (plus d'échec au bout d'une heure).
   - Seules les modifications sont envoyées : on n'écrase plus le travail des collègues.
   - Tant qu'une modification n'est pas enregistrée, un bandeau reste affiché et l'envoi est réessayé. */
const CLIENT_VERSION = '2026-12-18.2';  /* à augmenter quand le serveur exige une nouvelle version du navigateur */
const TOKEN_KEY = 'cesame-token', REFRESH_KEY = 'cesame-refresh', PENDING_KEY = 'cesame-pending';
let accessToken = sessionStorage.getItem(TOKEN_KEY) || '';
let refreshToken = sessionStorage.getItem(REFRESH_KEY) || '';
let lastServerState = '';          /* dernière version reçue du serveur (texte JSON) */
let lastChangeSignature = '', sameChangeCount = 0;
let syncing = false, queuedSync = false, retryTimer = null, retryDelay = 5000, refreshing = null, sessionLost = false;

const normalizeFinance = finance => {
  finance = finance || {};
  const schooling = finance.schooling && typeof finance.schooling === 'object' ? finance.schooling : {};
  return {
    ...finance,
    incomes: Array.isArray(finance.incomes) ? finance.incomes : [],
    expenses: Array.isArray(finance.expenses) ? finance.expenses : [],
    planned: Array.isArray(finance.planned) ? finance.planned : [],
    teachers: Array.isArray(finance.teachers) ? finance.teachers : [],
    audit: Array.isArray(finance.audit) ? finance.audit : [],
    requests: Array.isArray(finance.requests) ? finance.requests : [],
    schooling: { ...schooling, specialties: Array.isArray(schooling.specialties) ? schooling.specialties : [], learners: Array.isArray(schooling.learners) ? schooling.learners : [], payments: Array.isArray(schooling.payments) ? schooling.payments : [] },
    trainingModules: Array.isArray(finance.trainingModules) ? finance.trainingModules : []
  };
};
const removeUniformPaymentsFromCash = () => {
  const ids = new Set((data.schooling?.payments || []).filter(item => item.kind === 'uniform' && item.financeIncomeId).map(item => item.financeIncomeId));
  if (ids.size) data.incomes = data.incomes.filter(item => !ids.has(item.id));
};
const financialPayload = () => { removeUniformPaymentsFromCash(); return CesameChanges.pick(data); };
const financialSnapshot = () => CesameChanges.stable(financialPayload());
const hasPendingChanges = () => Boolean(accessToken || refreshToken) && Boolean(lastServerState) && financialSnapshot() !== lastServerState;

/* Remplace les données par la version du serveur en gardant les mêmes objets en mémoire
   (une fiche ouverte dans une fenêtre de modification reste reliée aux données). */
const listOf = (doc, path) => { const [a, b] = path.split('.'); const v = b ? (doc[a] || {})[b] : doc[a]; return Array.isArray(v) ? v : []; };
function adopt(next) {
  const previous = data || {};
  next = normalizeFinance(next);
  CesameChanges.LISTS.forEach(path => {
    const old = new Map(listOf(previous, path).map(item => [String(item.id), item]));
    const list = listOf(next, path).map(item => {
      const prev = old.get(String(item.id));
      if (!prev || prev === item) return item;
      Object.keys(prev).forEach(k => { delete prev[k]; });  /* même objet, contenu et ordre du serveur */
      return Object.assign(prev, item);
    });
    const [a, b] = path.split('.');
    if (b) next[a] = { ...next[a], [b]: list }; else next[a] = list;
  });
  data = { ...next, user: previous.user };
}
const modalOpen = () => Boolean(document.querySelector('.modal:not(.hidden)'));

/* ---------- Bandeau d'état (reste visible tant que ce n'est pas enregistré) ---------- */
const syncBanner = (() => {
  const el = document.createElement('div');
  el.id = 'syncBanner';
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;padding:10px 16px;border-radius:10px;font:600 14px/1.4 "DM Sans",sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18);display:none;max-width:92vw;text-align:center;cursor:default';
  document.body.appendChild(el);
  return el;
})();
function showSyncState(kind, message) {
  const colors = { saving: ['#1f2937', '#fff'], error: ['#b42318', '#fff'], session: ['#b42318', '#fff'], ok: ['#067647', '#fff'] };
  if (!kind) { syncBanner.style.display = 'none'; return; }
  const [bg, fg] = colors[kind] || colors.saving;
  syncBanner.style.background = bg; syncBanner.style.color = fg;
  syncBanner.textContent = message;
  syncBanner.style.display = 'block';
  syncBanner.style.cursor = kind === 'session' ? 'pointer' : 'default';
  syncBanner.onclick = kind === 'session' ? () => showLogin() : null;
}

/* ---------- Appels au serveur ---------- */
async function rawApi(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { ...options, cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Cesame-Client': CLIENT_VERSION, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...(options.headers || {}) } });
  } catch {
    const error = Error('Pas de connexion Internet ou serveur injoignable.'); error.network = true; throw error;
  }
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  if (!response.ok) {
    const error = Error(body.error || `Le serveur n’a pas répondu correctement (code ${response.status}). Réessayez dans un instant.`);
    error.status = response.status; error.code = body.code; throw error;
  }
  return body;
}
function storeSession(token, refresh) {
  accessToken = token || ''; refreshToken = refresh || '';
  if (accessToken) sessionStorage.setItem(TOKEN_KEY, accessToken); else sessionStorage.removeItem(TOKEN_KEY);
  if (refreshToken) sessionStorage.setItem(REFRESH_KEY, refreshToken); else sessionStorage.removeItem(REFRESH_KEY);
}
/* Un seul renouvellement à la fois, même si plusieurs appels échouent en même temps. */
function refreshSession() {
  if (!refreshToken) return Promise.reject(Object.assign(Error('Session expirée. Veuillez vous reconnecter.'), { status: 401, code: 'session' }));
  if (!refreshing) {
    refreshing = rawApi('/api/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) })
      .then(result => { storeSession(result.token, result.refreshToken); if (data && result.user) data.user = result.user; return result; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}
async function api(path, options = {}) {
  try {
    return await rawApi(path, options);
  } catch (error) {
    if (error.status !== 401 || path === '/api/login' || path === '/api/refresh') throw error;
    try { await refreshSession(); }
    catch (refreshError) { if (refreshError.status === 401 || refreshError.status === 403) onSessionLost(); throw refreshError.network ? refreshError : Object.assign(Error('Session expirée. Veuillez vous reconnecter.'), { status: 401, code: 'session' }); }
    return rawApi(path, options);
  }
}
function onSessionLost() {
  if (hasPendingChanges() && data.user) {
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ userId: data.user.id, changes: CesameChanges.diff(JSON.parse(lastServerState), JSON.parse(financialSnapshot())) })); } catch { /* rien */ }
  }
  sessionLost = true;
  storeSession('', '');
  showSyncState('session', 'Votre session a expiré. Cliquez ici pour vous reconnecter : vos modifications non enregistrées seront envoyées ensuite.');
}

/* ---------- Enregistrement ---------- */
function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = null; syncNow(); }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 60000);
}
async function syncNow() {
  if (!accessToken || sessionLost || !lastServerState) return;
  if (syncing) { queuedSync = true; return; }
  const sent = financialSnapshot();
  if (sent === lastServerState) { showSyncState(null); return; }
  const changes = CesameChanges.diff(JSON.parse(lastServerState), JSON.parse(sent));
  if (CesameChanges.isEmpty(changes)) { lastServerState = sent; showSyncState(null); return; }
  const signature = CesameChanges.stable(changes);
  sameChangeCount = signature === lastChangeSignature ? sameChangeCount + 1 : 0;
  lastChangeSignature = signature;
  if (sameChangeCount >= 3) {
    /* Sécurité : la même modification a déjà été enregistrée plusieurs fois, on ne la renvoie plus. */
    lastServerState = sent; sameChangeCount = 0; showSyncState(null);
    if (window.console) console.warn('CESAME : modification identique ignorée après 3 envois', changes);
    return;
  }
  syncing = true;
  const slow = setTimeout(() => showSyncState('saving', 'Enregistrement en cours…'), 800);
  try {
    const result = await api('/api/finance', { method: 'POST', body: JSON.stringify({ changes }) });
    const server = normalizeFinance(result.finance);
    const current = financialSnapshot();
    /* Si l'utilisateur a encore modifié quelque chose pendant l'envoi, on le garde et on l'enverra juste après. */
    const stillPending = current === sent ? null : CesameChanges.diff(JSON.parse(sent), JSON.parse(current));
    lastServerState = CesameChanges.stable(CesameChanges.pick(server));
    const merged = stillPending ? { ...server, ...CesameChanges.apply(JSON.parse(lastServerState), stillPending) } : server;
    adopt(merged);
    save();
    retryDelay = 5000;
    showSyncState(null);
    renderAll();
    if (stillPending) queuedSync = true;
  } catch (error) {
    if (error.code === 'reload') { showSyncState('error', error.message); }
    else if (error.code === 'session' || error.status === 401) { if (!sessionLost) onSessionLost(); }
    else { showSyncState('error', `⚠ Modification pas encore enregistrée (${error.message}) Nouvel essai automatique…`); scheduleRetry(); }
  } finally {
    clearTimeout(slow);
    syncing = false;
    if (queuedSync) { queuedSync = false; setTimeout(syncNow, 0); }
  }
}

/* ---------- Entrée dans l'application ---------- */
function enterApp(user, finance) {
  sessionLost = false;
  data = { ...normalizeFinance(finance), user };
  lastServerState = CesameChanges.stable(CesameChanges.pick(data));
  /* Modifications restées en attente lors d'une session expirée : on les réapplique pour les envoyer. */
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    sessionStorage.removeItem(PENDING_KEY);
    if (pending && pending.userId === user.id && !CesameChanges.isEmpty(pending.changes)) {
      data = { ...data, ...CesameChanges.apply(CesameChanges.pick(data), pending.changes), user };
      setTimeout(syncNow, 0);
    }
  } catch { /* rien */ }
  save();
  document.querySelector('#usersNav').classList.toggle('hidden', user.role !== 'Promoteur');
  document.querySelector('#resetData').classList.toggle('hidden', !['Promoteur', 'Directeur'].includes(user.role));
  document.querySelector('#loginView').classList.add('hidden');
  document.querySelector('#appView').classList.remove('hidden');
  showSyncState(null);
  try { renderAll(); }
  catch (error) { if (window.cesameReport) window.cesameReport('affichage', error.message, { pile: String(error.stack || '').slice(0, 1500), role: user.role }); toast('Une partie de l’affichage n’a pas pu se charger. Rechargez la page si un élément manque.'); }
}
function showLogin() {
  document.querySelector('#appView').classList.add('hidden');
  document.querySelector('#loginView').classList.remove('hidden');
  showSyncState(sessionLost ? 'session' : null, 'Reconnectez-vous : vos modifications non enregistrées seront envoyées ensuite.');
}

const loginError = document.querySelector('#loginError');
function showLoginError(message) { if (loginError) { loginError.textContent = message; loginError.hidden = !message; } }
document.querySelector('#loginForm').addEventListener('submit', async event => {
  event.preventDefault(); event.stopImmediatePropagation();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const email = document.querySelector('#email').value.trim();
  const password = (document.querySelector('#password') || event.currentTarget.querySelector('input[data-pw], input[type="password"]')).value;
  showLoginError('');
  if (!email || !password) { showLoginError('Saisissez votre adresse e-mail et votre mot de passe.'); return; }
  button.disabled = true; button.textContent = 'Connexion…';
  /* Délai maximum : on ne laisse jamais l'utilisateur devant un écran qui ne répond pas. */
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const result = await rawApi('/api/login', { method: 'POST', signal: controller.signal, body: JSON.stringify({ email, password }) });
    storeSession(result.token, result.refreshToken);
    enterApp(result.user, result.finance);
  } catch (error) {
    const message = controller.signal.aborted ? 'Le serveur met trop de temps à répondre. Vérifiez la connexion Internet et réessayez.' : error.message;
    showLoginError(message);
    if (window.cesameReport && error.status !== 401) window.cesameReport('connexion', message, { statut: error.status || null, domaine: email.split('@')[1] || '' });
  }
  finally { clearTimeout(timeout); button.disabled = false; button.innerHTML = 'Se connecter <span>→</span>'; }
}, { capture: true });

document.querySelector('#logout').addEventListener('click', event => {
  if (hasPendingChanges() && !window.confirm('Certaines modifications ne sont pas encore enregistrées. Se déconnecter quand même ?')) { event.stopImmediatePropagation(); event.preventDefault(); return; }
  storeSession('', ''); lastServerState = ''; sessionLost = false;
  sessionStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(STORAGE);   /* ne pas laisser les données financières sur un ordinateur partagé */
  showSyncState(null);
}, { capture: true });

/* Rechargement de la page : on reprend la session au lieu de redemander le mot de passe. */
(async () => {
  if (!accessToken && !refreshToken) return;
  try { const result = await api('/api/finance'); enterApp(result.user, result.finance); }
  catch (error) { if (error.status === 401 || error.code === 'session') { storeSession('', ''); sessionLost = false; showSyncState(null); } }
})();

/* ---------- Déclencheurs d'enregistrement ---------- */
document.querySelector('#operationForm').addEventListener('submit', event => { if (!event.currentTarget.dataset.admin && !event.currentTarget.dataset.request) setTimeout(syncNow, 0); });
document.addEventListener('click', event => { if (event.target.closest('[data-validate],[data-pay],[data-payteacher],[data-delete-entry],[data-delete-expense],[data-approve-request],[data-reject-request]')) setTimeout(syncNow, 0); });
document.addEventListener('submit', () => setTimeout(syncNow, 300));
/* Filet de sécurité : toute modification oubliée par un bouton est repérée et envoyée en moins de 2 secondes. */
setInterval(() => { if (!syncing && !retryTimer && hasPendingChanges()) syncNow(); }, 2000);

/* ---------- Actualisation des données des collègues ---------- */
async function pullRemote() {
  if (!accessToken || syncing || sessionLost || document.hidden || modalOpen() || document.querySelector('#appView').classList.contains('hidden')) return;
  if (hasPendingChanges()) { if (!retryTimer) syncNow(); return; }  /* l'envoi ramènera aussi les nouveautés */
  try {
    const result = await api('/api/finance');
    if (syncing || modalOpen() || hasPendingChanges()) return;  /* l'utilisateur a modifié entre-temps : on ne touche à rien */
    const remote = normalizeFinance(result.finance);
    const remoteSnapshot = CesameChanges.stable(CesameChanges.pick(remote));
    if (remoteSnapshot !== lastServerState) {
      adopt(remote); save();
      lastServerState = remoteSnapshot;
      renderAll();
    }
  } catch { /* nouvel essai au prochain tour */ }
}
setInterval(pullRemote, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullRemote(); });
window.addEventListener('online', () => { if (hasPendingChanges()) syncNow(); else pullRemote(); });
window.addEventListener('beforeunload', event => { if (hasPendingChanges()) { event.preventDefault(); event.returnValue = ''; } });
window.cesameCloudReady = true;
