const { createClient } = require('@supabase/supabase-js');
const NodeWebSocket = require('ws');
const emptyState = { incomes: [], expenses: [], planned: [], teachers: [], requests: [], audit: [], permanentStaff: [], forecasts: [], schooling: { specialties: [], learners: [], payments: [] }, trainingModules: [] };
const MANAGERS = ['Promoteur', 'Directeur'];

function config() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Configuration Supabase incomplète.');
  return { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY };
}
const clientOptions = { auth: { autoRefreshToken: false, persistSession: false }, realtime: { transport: NodeWebSocket } };
let adminClient = null;
function admin() { if (!adminClient) { const c = config(); adminClient = createClient(c.SUPABASE_URL, c.SUPABASE_SERVICE_ROLE_KEY, clientOptions); } return adminClient; }
/* Client « anon » neuf à chaque appel : il porte une session de connexion, qu'on ne partage pas entre utilisateurs. */
function anon() { const c = config(); return createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY, clientOptions); }
function send(res, status, body) { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(body); }

async function profileOf(userId) {
  const { data, error } = await admin().from('profiles').select('id,email,name,role,active,teachers_access').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data;
}
async function currentUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/, ''); if (!token) return null;
  const { data: { user }, error } = await anon().auth.getUser(token); if (error || !user) return null;
  const profile = await profileOf(user.id);
  return profile && profile.active ? profile : null;
}

/* Lit le document et son numéro de version (le crée s'il n'existe pas). */
async function readState() {
  const db = admin();
  const found = await db.from('app_state').select('document,version').eq('id', 1).maybeSingle();
  if (found.error) throw found.error;
  if (found.data) return { document: found.data.document || structuredClone(emptyState), version: Number(found.data.version || 0) };
  const created = await db.from('app_state').insert({ id: 1, document: emptyState, version: 0 }).select('document,version').single();
  if (created.error) {
    const again = await db.from('app_state').select('document,version').eq('id', 1).single();
    if (again.error) throw created.error;
    return { document: again.data.document, version: Number(again.data.version || 0) };
  }
  return { document: created.data.document, version: 0 };
}
async function state() { return (await readState()).document; }

/* Modifie le document sans jamais écraser une modification faite au même moment par quelqu'un d'autre :
   l'écriture n'est acceptée que si le document n'a pas changé depuis sa lecture ; sinon on relit et on recommence. */
async function mutate(userId, change) {
  const db = admin();
  for (let attempt = 0; attempt < 8; attempt++) {
    const { document, version } = await readState();
    const next = (await change(document)) || document;
    const { data, error } = await db.from('app_state')
      .update({ document: next, version: version + 1, updated_at: new Date().toISOString(), updated_by: userId || null })
      .eq('id', 1).eq('version', version).select('version');
    if (error) throw error;
    if (data && data.length) return next;
    await new Promise(resolve => setTimeout(resolve, 80 + Math.random() * 220));
  }
  throw new Error('Trop d’enregistrements simultanés. Nouvel essai automatique dans quelques secondes.');
}

/* Ce qu'un utilisateur a le droit de voir. */
function visibleFinance(document, user) {
  const finance = { ...document };
  if (!user || !MANAGERS.includes(user.role)) delete finance.permanentStaff;
  return finance;
}
function auditEntry(text, req) {
  const userAgent = (req && req.headers['user-agent']) || '';
  return {
    text,
    time: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Douala' }).format(new Date()),
    device: /mobile|android|iphone|ipad/i.test(userAgent) ? 'Téléphone / tablette' : 'Ordinateur',
    timestamp: new Date().toISOString()
  };
}

/* Accès à la page Formateurs : 'full' (tout, montants compris), 'pedagogic' (formateurs et modules sans montants) ou null. */
function teachersAccess(user) {
  if (!user) return null;
  if (MANAGERS.includes(user.role)) return 'full';
  return user.teachers_access === 'full' || user.teachers_access === 'pedagogic' ? user.teachers_access : null;
}
module.exports = { teachersAccess, admin, anon, send, currentUser, profileOf, state, readState, mutate, visibleFinance, auditEntry, emptyState, MANAGERS };
