/* Suivi des tâches et espace « Problèmes & idées » : actualisé en temps réel (toutes les 15 s). */
(() => {
  const W = { state: null, taskView: 'mine', taskPerson: '', issueView: 'open', issueCategory: '', open: null, loading: false };
  const STATUS = { a_faire: ['À faire', '#5b6b66', '#eef2f1'], en_cours: ['En cours', '#b26a00', '#fff4e0'], bloquee: ['Bloquée', '#b42318', '#fdecea'], terminee: ['Terminée', '#067647', '#e6f6ee'] };
  const ISSUE = { ouvert: ['Ouvert', '#b42318', '#fdecea'], en_cours: ['En cours de résolution', '#b26a00', '#fff4e0'], resolu: ['Résolu', '#067647', '#e6f6ee'] };
  const PRIO = { normale: ['Normale', '#5b6b66', '#eef2f1'], haute: ['Haute', '#b26a00', '#fff4e0'], urgente: ['Urgente', '#b42318', '#fdecea'] };
  const MANAGERS = ['Promoteur', 'Directeur'];
  const esc = value => (typeof escape === 'function' ? escape(value == null ? '' : String(value)) : String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  const me = () => (data && data.user) || {};
  const isManager = () => MANAGERS.includes(me().role);
  const person = id => (W.state?.people || []).find(p => p.id === id);
  const nameOf = id => (person(id)?.name || '—').trim();
  const chip = ([label, color, bg]) => `<span class="ws-chip" style="color:${color};background:${bg}">${esc(label)}</span>`;
  const today = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Africa/Douala' });
  const dayOf = iso => new Date(iso).toLocaleDateString('fr-CA', { timeZone: 'Africa/Douala' });
  const when = iso => { if (!iso) return ''; const d = new Date(iso); const sameDay = dayOf(iso) === today(); return sameDay ? `aujourd’hui à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Douala' })}` : d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Douala' }); };
  const shortDate = value => value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  const personOptions = (selected, empty) => `${empty ? `<option value="">${esc(empty)}</option>` : ''}${(W.state?.people || []).map(p => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}`;
  const options = (map, selected) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${esc(v[0])}</option>`).join('');

  /* ---------- Fenêtre ---------- */
  const modal = document.createElement('div');
  modal.id = 'wsModal'; modal.className = 'modal hidden';
  modal.innerHTML = '<div class="modal-card ws-card"><button type="button" class="close" data-ws-close>×</button><p class="eyebrow green" id="wsEyebrow"></p><h2 id="wsTitle"></h2><div id="wsBody"></div></div>';
  document.body.appendChild(modal);
  const openModal = (eyebrow, title, html, kind) => { document.querySelector('#wsEyebrow').textContent = eyebrow; document.querySelector('#wsTitle').textContent = title; document.querySelector('#wsBody').innerHTML = html; modal.classList.remove('hidden'); W.open = kind || null; };
  const closeModal = () => { modal.classList.add('hidden'); W.open = null; };
  modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-ws-close]')) closeModal(); });

  /* ---------- Serveur ---------- */
  async function load(silent) {
    if (!data || !data.user || typeof api !== 'function' || W.loading) return;
    W.loading = true;
    try { W.state = await api('/api/workspace'); render(); }
    catch (error) { if (!silent) toast(error.message); }
    finally { W.loading = false; }
  }
  async function act(payload, success) {
    const button = document.activeElement && document.activeElement.tagName === 'BUTTON' ? document.activeElement : null;
    if (button) button.disabled = true;
    try { W.state = await api('/api/workspace', { method: 'POST', body: JSON.stringify(payload) }); if (success) toast(success); render(); return true; }
    catch (error) { const box = document.querySelector('#wsError'); if (box) { box.textContent = error.message; box.hidden = false; } else toast(error.message); return false; }
    finally { if (button) button.disabled = false; }
  }
  const formData = form => Object.fromEntries(new FormData(form));

  /* ---------- Tâches ---------- */
  const updatesOf = id => (W.state?.taskUpdates || []).filter(u => u.task_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const lastUpdate = id => updatesOf(id).slice(-1)[0];
  const reportedToday = task => updatesOf(task.id).some(u => u.author_id === task.assignee_id && dayOf(u.created_at) === today());
  const myPending = () => (W.state?.tasks || []).filter(t => t.assignee_id === me().id && t.status !== 'terminee' && !reportedToday(t));
  const canReport = t => t.assignee_id === me().id || isManager();
  const canEdit = t => t.created_by === me().id || isManager();
  const overdue = t => t.due_date && t.status !== 'terminee' && t.due_date < today();

  function taskCard(t) {
    const last = lastUpdate(t.id);
    return `<article class="ws-item ${t.status === 'bloquee' ? 'ws-alert' : ''}" data-ws-task="${t.id}">
      <div class="ws-item-head"><strong>${esc(t.title)}</strong>${chip(STATUS[t.status])}</div>
      <div class="ws-meta">👤 ${esc(nameOf(t.assignee_id))}${t.due_date ? ` · <span class="${overdue(t) ? 'ws-late' : ''}">échéance ${shortDate(t.due_date)}${overdue(t) ? ' (dépassée)' : ''}</span>` : ''}${t.priority !== 'normale' ? ' · ' + chip(PRIO[t.priority]) : ''}</div>
      <div class="ws-progress"><span style="width:${t.progress || 0}%"></span></div>
      ${last ? `<p class="ws-last"><b>${esc(nameOf(last.author_id))}, ${when(last.created_at)} :</b> ${esc(last.note || (last.status === 'terminee' ? 'Terminée.' : ''))}${last.blocker ? `<br><span class="ws-block">Blocage : ${esc(last.blocker)}</span>` : ''}</p>` : '<p class="ws-last muted">Pas encore de point.</p>'}
      <div class="ws-actions">${t.status !== 'terminee' && canReport(t) ? `<button class="primary small" data-ws-report="${t.id}">${reportedToday(t) ? 'Mettre à jour mon point' : 'Faire le point'}</button>` : ''}${t.status !== 'terminee' && reportedToday(t) ? '<span class="ws-ok">✓ Point fait aujourd’hui</span>' : ''}<button class="secondary small" data-ws-task-open="${t.id}">Détails</button></div>
    </article>`;
  }
  function renderTasks() {
    const root = document.querySelector('#tasksRoot'); if (!root || !W.state) return;
    let list = W.state.tasks.slice();
    if (W.taskView === 'mine') list = list.filter(t => t.assignee_id === me().id && t.status !== 'terminee');
    if (W.taskView === 'all') list = list.filter(t => t.status !== 'terminee' && (!W.taskPerson || t.assignee_id === W.taskPerson));
    if (W.taskView === 'done') list = list.filter(t => t.status === 'terminee' && (!W.taskPerson || t.assignee_id === W.taskPerson)).sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at))).slice(0, 100);
    const order = { bloquee: 0, en_cours: 1, a_faire: 2, terminee: 3 }, prio = { urgente: 0, haute: 1, normale: 2 };
    if (W.taskView !== 'done') list.sort((a, b) => order[a.status] - order[b.status] || prio[a.priority] - prio[b.priority] || String(a.due_date || '9').localeCompare(String(b.due_date || '9')));
    const pending = myPending();
    const all = W.state.tasks.filter(t => t.status !== 'terminee');
    const hour = Number(new Date().toLocaleString('fr-FR', { hour: '2-digit', hour12: false, timeZone: 'Africa/Douala' }));
    root.innerHTML = `
      ${pending.length && hour >= 14 ? `<div class="ws-banner">⏰ Fin de journée : faites le point sur ${pending.length === 1 ? 'votre tâche' : `vos ${pending.length} tâches`} (terminé, ou où vous en êtes et ce qui a bloqué).</div>` : ''}
      <div class="ws-stats"><article><span>À faire / en cours</span><strong>${all.filter(t => t.status !== 'bloquee').length}</strong></article><article><span>Bloquées</span><strong class="${all.some(t => t.status === 'bloquee') ? 'ws-late' : ''}">${all.filter(t => t.status === 'bloquee').length}</strong></article><article><span>En retard</span><strong class="${all.some(overdue) ? 'ws-late' : ''}">${all.filter(overdue).length}</strong></article><article><span>Terminées cette semaine</span><strong>${W.state.tasks.filter(t => t.completed_at && Date.now() - new Date(t.completed_at) < 7 * 864e5).length}</strong></article></div>
      <div class="ws-filters"><div class="ws-tabs">${[['mine', `Mes tâches (${W.state.tasks.filter(t => t.assignee_id === me().id && t.status !== 'terminee').length})`], ['all', `Toute l’équipe (${all.length})`], ['done', 'Terminées']].map(([k, l]) => `<button class="${W.taskView === k ? 'active' : ''}" data-ws-taskview="${k}">${l}</button>`).join('')}</div>
      ${W.taskView !== 'mine' ? `<select id="wsTaskPerson">${personOptions(W.taskPerson, 'Toutes les personnes')}</select>` : ''}</div>
      <div class="ws-list">${list.length ? list.map(taskCard).join('') : `<p class="muted ws-empty">${W.taskView === 'mine' ? 'Aucune tâche en cours pour vous.' : 'Aucune tâche ici.'}</p>`}</div>`;
    const sel = document.querySelector('#wsTaskPerson'); if (sel) sel.onchange = () => { W.taskPerson = sel.value; renderTasks(); };
  }
  function taskForm(t = {}) {
    openModal('TÂCHES', t.id ? 'Modifier la tâche' : 'Nouvelle tâche', `<form id="wsForm" class="form-grid">
      <label class="wide">Ce qu’il faut faire<input name="title" required maxlength="200" value="${esc(t.title || '')}" placeholder="Ex. Relancer les parents des apprenants insolvables" /></label>
      <label class="wide">Détails (facultatif)<textarea name="description" rows="3" maxlength="4000">${esc(t.description || '')}</textarea></label>
      <label>Responsable<select name="assignee_id">${personOptions(t.assignee_id || me().id)}</select></label>
      <label>À faire pour le<input name="due_date" type="date" value="${t.due_date || today()}" /></label>
      <label>Priorité<select name="priority">${options(PRIO, t.priority || 'normale')}</select></label>
      <p id="wsError" class="login-error wide" hidden></p>
      <div class="form-actions wide"><button type="button" class="secondary" data-ws-close>Annuler</button><button type="submit" class="primary">${t.id ? 'Enregistrer' : 'Créer la tâche'}</button></div></form>`);
    document.querySelector('#wsForm').onsubmit = async e => { e.preventDefault(); const f = formData(e.currentTarget); if (await act(t.id ? { action: 'editTask', id: t.id, ...f } : { action: 'createTask', ...f }, t.id ? 'Tâche modifiée.' : 'Tâche créée.')) closeModal(); };
  }
  function reportForm(t) {
    const last = lastUpdate(t.id);
    openModal('FAIRE LE POINT', t.title, `<form id="wsForm" class="form-grid">
      <div class="wide ws-choice">${[['terminee', '✅ Terminé'], ['en_cours', '⏳ Pas fini, j’avance'], ['bloquee', '⛔ Bloqué']].map(([k, l], i) => `<label><input type="radio" name="status" value="${k}" ${(last ? last.status === k : i === 1) ? 'checked' : ''} required /> ${l}</label>`).join('')}</div>
      <label class="wide ws-if-open">Avancement : <b id="wsProgressValue">${t.progress || 0} %</b><input name="progress" type="range" min="0" max="99" step="5" value="${Math.min(99, t.progress || 0)}" /></label>
      <label class="wide">Où j’en suis / ce qui a été fait<textarea name="note" rows="3" maxlength="3000" placeholder="Ex. 12 parents appelés sur 20, 5 ont promis de payer cette semaine."></textarea></label>
      <label class="wide ws-if-open">Pourquoi ce n’est pas fini ? Qu’est-ce qui a bloqué ?<textarea name="blocker" rows="3" maxlength="3000" placeholder="Ex. 8 numéros ne répondent pas, il me faut les contacts à jour."></textarea></label>
      <p id="wsError" class="login-error wide" hidden></p>
      <div class="form-actions wide"><button type="button" class="secondary" data-ws-close>Annuler</button><button type="submit" class="primary">Enregistrer mon point</button></div></form>`, 'report');
    const form = document.querySelector('#wsForm');
    const sync = () => { const done = form.status.value === 'terminee'; form.querySelectorAll('.ws-if-open').forEach(el => { el.style.display = done ? 'none' : ''; }); form.blocker.required = !done; form.note.required = !done; };
    form.querySelectorAll('input[name=status]').forEach(r => r.addEventListener('change', sync)); sync();
    form.progress.oninput = () => { document.querySelector('#wsProgressValue').textContent = `${form.progress.value} %`; };
    form.onsubmit = async e => { e.preventDefault(); const f = formData(form); if (await act({ action: 'reportTask', id: t.id, ...f }, f.status === 'terminee' ? 'Bravo, tâche terminée !' : 'Point enregistré.')) closeModal(); };
  }
  function taskDetail(t) {
    const history = updatesOf(t.id).slice().reverse();
    openModal('TÂCHE', t.title, `<div class="ws-detail">
      <div class="ws-meta">${chip(STATUS[t.status])} ${chip(PRIO[t.priority])} · Responsable : <b>${esc(nameOf(t.assignee_id))}</b> · créée par ${esc(nameOf(t.created_by))} ${when(t.created_at)}${t.due_date ? ` · échéance ${shortDate(t.due_date)}` : ''}</div>
      ${t.description ? `<p class="ws-desc">${esc(t.description)}</p>` : ''}
      <div class="ws-progress big"><span style="width:${t.progress || 0}%"></span></div><small class="muted">${t.progress || 0} % réalisé</small>
      <h4>Historique des points</h4>
      <div class="ws-thread">${history.length ? history.map(u => `<div class="ws-msg ${u.status === 'bloquee' ? 'ws-msg-alert' : u.status === 'terminee' ? 'ws-msg-ok' : ''}"><div class="ws-msg-head"><b>${esc(nameOf(u.author_id))}</b> · ${when(u.created_at)} · ${chip(STATUS[u.status] || STATUS.en_cours)} ${u.progress != null ? `${u.progress} %` : ''}</div>${u.note ? `<p>${esc(u.note)}</p>` : ''}${u.blocker ? `<p class="ws-block">Blocage / reste à faire : ${esc(u.blocker)}</p>` : ''}</div>`).join('') : '<p class="muted">Aucun point pour l’instant.</p>'}</div>
      <div class="form-actions">${t.status !== 'terminee' && canReport(t) ? `<button class="primary" data-ws-report="${t.id}">Faire le point</button>` : ''}${t.status === 'terminee' && (canReport(t) || canEdit(t)) ? `<button class="secondary" data-ws-reopen="${t.id}">Rouvrir</button>` : ''}${canEdit(t) ? `<button class="secondary" data-ws-task-edit="${t.id}">Modifier</button><button class="secondary danger" data-ws-task-delete="${t.id}">Supprimer</button>` : ''}</div></div>`, 'task:' + t.id);
  }

  /* ---------- Problèmes & idées ---------- */
  const commentsOf = id => (W.state?.issueComments || []).filter(c => c.issue_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const canManageIssue = i => i.created_by === me().id || i.owner_id === me().id || isManager();
  const seenKey = () => `cesame-issues-seen-${me().id}`;
  const lastSeen = () => { try { return localStorage.getItem(seenKey()) || ''; } catch { return ''; } };
  const markSeen = () => { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch { /* rien */ } };
  const activityAt = i => [i.updated_at, i.created_at, ...commentsOf(i.id).map(c => c.created_at)].sort().slice(-1)[0];
  const newForMe = () => { const seen = lastSeen(); return (W.state?.issues || []).filter(i => i.status !== 'resolu' && activityAt(i) > seen && (i.created_by !== me().id || commentsOf(i.id).some(c => c.author_id !== me().id && c.created_at > seen))).length; };

  function issueCard(i) {
    const comments = commentsOf(i.id), solutions = comments.filter(c => c.kind === 'solution').length;
    const fresh = activityAt(i) > lastSeen() && i.created_by !== me().id;
    return `<article class="ws-item ${i.priority === 'urgente' && i.status !== 'resolu' ? 'ws-alert' : ''}" data-ws-issue="${i.id}">
      <div class="ws-item-head"><strong>${fresh ? '<span class="ws-new">Nouveau</span> ' : ''}${esc(i.title)}</strong>${chip(ISSUE[i.status])}</div>
      <div class="ws-meta">${esc(i.category)}${i.priority !== 'normale' ? ' · ' + chip(PRIO[i.priority]) : ''} · signalé par ${esc(nameOf(i.created_by))} ${when(i.created_at)}${i.owner_id ? ` · responsable : <b>${esc(nameOf(i.owner_id))}</b>` : ' · <span class="ws-late">sans responsable</span>'}</div>
      <p class="ws-last">${esc(String(i.description || '').slice(0, 220))}${String(i.description || '').length > 220 ? '…' : ''}</p>
      <div class="ws-actions"><span class="muted">💬 ${comments.filter(c => c.kind !== 'statut').length} message(s) · 💡 ${solutions} proposition(s) de solution · dernière activité ${when(activityAt(i))}</span><button class="secondary small" data-ws-issue-open="${i.id}">Ouvrir</button></div>
    </article>`;
  }
  function renderIssues() {
    const root = document.querySelector('#issuesRoot'); if (!root || !W.state) return;
    let list = W.state.issues.slice();
    if (W.issueView === 'open') list = list.filter(i => i.status !== 'resolu');
    if (W.issueView === 'resolved') list = list.filter(i => i.status === 'resolu');
    if (W.issueView === 'mine') list = list.filter(i => i.owner_id === me().id && i.status !== 'resolu');
    if (W.issueCategory) list = list.filter(i => i.category === W.issueCategory);
    const prio = { urgente: 0, haute: 1, normale: 2 };
    list.sort((a, b) => (W.issueView === 'resolved' ? 0 : prio[a.priority] - prio[b.priority]) || activityAt(b).localeCompare(activityAt(a)));
    const open = W.state.issues.filter(i => i.status !== 'resolu');
    root.innerHTML = `
      <div class="ws-stats"><article><span>Ouverts</span><strong class="${open.length ? 'ws-late' : ''}">${open.filter(i => i.status === 'ouvert').length}</strong></article><article><span>En cours de résolution</span><strong>${open.filter(i => i.status === 'en_cours').length}</strong></article><article><span>Sans responsable</span><strong>${open.filter(i => !i.owner_id).length}</strong></article><article><span>Résolus ce mois</span><strong>${W.state.issues.filter(i => i.resolved_at && i.resolved_at.slice(0, 7) === today().slice(0, 7)).length}</strong></article></div>
      <div class="ws-filters"><div class="ws-tabs">${[['open', `En cours (${open.length})`], ['mine', 'Dont je suis responsable'], ['resolved', 'Résolus'], ['all', 'Tous']].map(([k, l]) => `<button class="${W.issueView === k ? 'active' : ''}" data-ws-issueview="${k}">${l}</button>`).join('')}</div>
      <select id="wsIssueCategory"><option value="">Toutes les catégories</option>${(W.state.categories || []).map(c => `<option ${c === W.issueCategory ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      <div class="ws-list">${list.length ? list.map(issueCard).join('') : '<p class="muted ws-empty">Rien à signaler ici. 👍</p>'}</div>`;
    const sel = document.querySelector('#wsIssueCategory'); if (sel) sel.onchange = () => { W.issueCategory = sel.value; renderIssues(); };
  }
  function issueForm() {
    openModal('PROBLÈMES & IDÉES', 'Signaler un problème', `<form id="wsForm" class="form-grid">
      <label class="wide">Titre<input name="title" required maxlength="200" placeholder="Ex. Le vidéoprojecteur de la salle 2 ne s’allume plus" /></label>
      <label>Catégorie<select name="category">${(W.state?.categories || ['Autre']).map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label>Urgence<select name="priority">${options(PRIO, 'normale')}</select></label>
      <label class="wide">Ce que j’ai observé<textarea name="description" rows="4" required maxlength="4000" placeholder="Décrivez le problème : où, depuis quand, qui est concerné…"></textarea></label>
      <label class="wide">Ma proposition de solution (facultatif)<textarea name="solution" rows="3" maxlength="3000" placeholder="Une idée pour régler le problème ?"></textarea></label>
      <p id="wsError" class="login-error wide" hidden></p>
      <div class="form-actions wide"><button type="button" class="secondary" data-ws-close>Annuler</button><button type="submit" class="primary">Publier</button></div></form>`);
    document.querySelector('#wsForm').onsubmit = async e => { e.preventDefault(); if (await act({ action: 'createIssue', ...formData(e.currentTarget) }, 'Problème publié. Toute l’équipe peut le voir.')) closeModal(); };
  }
  function threadHtml(i) {
    const items = commentsOf(i.id);
    return items.length ? items.map(c => c.kind === 'statut'
      ? `<div class="ws-msg ws-msg-status">🔄 <b>${esc(nameOf(c.author_id))}</b> a mis à jour le suivi (${esc(c.body)}) · ${when(c.created_at)}</div>`
      : `<div class="ws-msg ${c.kind === 'solution' ? 'ws-msg-ok' : ''}"><div class="ws-msg-head"><b>${esc(nameOf(c.author_id))}</b> · ${when(c.created_at)}${c.kind === 'solution' ? ' · 💡 <b>Proposition de solution</b>' : ''}</div><p>${esc(c.body)}</p></div>`).join('') : '<p class="muted">Pas encore de réaction. Donnez votre avis ou proposez une solution.</p>';
  }
  function issueDetail(i) {
    openModal('PROBLÈMES & IDÉES', i.title, `<div class="ws-detail">
      <div class="ws-meta">${chip(ISSUE[i.status])} ${chip(PRIO[i.priority])} · ${esc(i.category)} · signalé par <b>${esc(nameOf(i.created_by))}</b> ${when(i.created_at)}</div>
      <p class="ws-desc">${esc(i.description)}</p>
      ${canManageIssue(i) ? `<form id="wsIssueManage" class="ws-manage"><label>Statut<select name="status">${options(ISSUE, i.status)}</select></label><label>Responsable<select name="owner_id">${personOptions(i.owner_id, 'Personne pour l’instant')}</select></label><label>Urgence<select name="priority">${options(PRIO, i.priority)}</select></label><button class="secondary small" type="submit">Mettre à jour</button></form>` : `<p class="muted">Responsable : ${i.owner_id ? esc(nameOf(i.owner_id)) : 'pas encore désigné'}</p>`}
      <h4>Échanges</h4><div class="ws-thread" id="wsThread">${threadHtml(i)}</div>
      <form id="wsComment" class="ws-comment"><textarea name="body" rows="3" required maxlength="3000" placeholder="Votre réaction, une information, une idée…"></textarea><div class="form-actions"><select name="kind"><option value="commentaire">💬 Commentaire</option><option value="solution">💡 Proposition de solution</option></select><button type="submit" class="primary">Envoyer</button></div></form>
      <p id="wsError" class="login-error" hidden></p>
      ${isManager() ? `<div class="form-actions"><button class="secondary danger" data-ws-issue-delete="${i.id}">Supprimer ce sujet</button></div>` : ''}</div>`, 'issue:' + i.id);
    markSeen(); updateBadges();
    const manage = document.querySelector('#wsIssueManage');
    if (manage) manage.onsubmit = async e => { e.preventDefault(); await act({ action: 'updateIssue', id: i.id, ...formData(manage) }, 'Suivi mis à jour.'); };
    document.querySelector('#wsComment').onsubmit = async e => { e.preventDefault(); const form = e.currentTarget; if (await act({ action: 'commentIssue', id: i.id, ...formData(form) }, 'Message envoyé.')) { form.reset(); refreshOpen(); } };
  }
  /* Rafraîchit la fenêtre ouverte sans effacer ce que l'utilisateur est en train d'écrire. */
  function refreshOpen() {
    if (!W.open || !W.state) return;
    const [kind, id] = W.open.split(':');
    if (kind === 'issue') { const i = W.state.issues.find(x => x.id === id); const thread = document.querySelector('#wsThread'); if (!i) return closeModal(); if (thread) { thread.innerHTML = threadHtml(i); markSeen(); } }
    if (kind === 'task') { const t = W.state.tasks.find(x => x.id === id); if (!t) return closeModal(); taskDetail(t); }
  }

  /* ---------- Rendu et badges ---------- */
  function updateBadges() {
    const tb = document.querySelector('#tasksBadge'), ib = document.querySelector('#issuesBadge');
    if (tb) { const n = W.state ? myPending().length : 0; tb.textContent = n || ''; tb.style.display = n ? '' : 'none'; }
    if (ib) { const n = W.state ? newForMe() : 0; ib.textContent = n || ''; ib.style.display = n ? '' : 'none'; }
  }
  function render() {
    updateBadges();
    if (document.querySelector('#tasks.page.active')) renderTasks();
    if (document.querySelector('#issues.page.active')) { renderIssues(); }
    refreshOpen();
  }

  document.addEventListener('click', event => {
    const t = id => W.state?.tasks.find(x => x.id === id), i = id => W.state?.issues.find(x => x.id === id);
    let el;
    if ((el = event.target.closest('[data-page="tasks"]'))) setTimeout(() => { renderTasks(); load(true); }, 0);
    if ((el = event.target.closest('[data-page="issues"]'))) setTimeout(() => { renderIssues(); markSeen(); updateBadges(); load(true); }, 0);
    if (event.target.closest('#wsNewTask')) taskForm();
    if (event.target.closest('#wsNewIssue')) issueForm();
    if ((el = event.target.closest('[data-ws-taskview]'))) { W.taskView = el.dataset.wsTaskview; renderTasks(); }
    if ((el = event.target.closest('[data-ws-issueview]'))) { W.issueView = el.dataset.wsIssueview; renderIssues(); }
    if ((el = event.target.closest('[data-ws-report]'))) { const x = t(el.dataset.wsReport); if (x) reportForm(x); return; }
    if ((el = event.target.closest('[data-ws-task-open]'))) { const x = t(el.dataset.wsTaskOpen); if (x) taskDetail(x); return; }
    if ((el = event.target.closest('[data-ws-task-edit]'))) { const x = t(el.dataset.wsTaskEdit); if (x) taskForm(x); return; }
    if ((el = event.target.closest('[data-ws-reopen]'))) { act({ action: 'reopenTask', id: el.dataset.wsReopen }, 'Tâche rouverte.'); return; }
    if ((el = event.target.closest('[data-ws-task-delete]'))) { if (window.confirm('Supprimer définitivement cette tâche et son historique ?')) act({ action: 'deleteTask', id: el.dataset.wsTaskDelete }, 'Tâche supprimée.').then(ok => ok && closeModal()); return; }
    if ((el = event.target.closest('[data-ws-issue-open]')) || (el = event.target.closest('[data-ws-issue]'))) { if (event.target.closest('button') && !event.target.closest('[data-ws-issue-open]')) return; const x = i(el.dataset.wsIssueOpen || el.dataset.wsIssue); if (x) issueDetail(x); return; }
    if ((el = event.target.closest('[data-ws-issue-delete]'))) { if (window.confirm('Supprimer définitivement ce sujet et tous ses échanges ?')) act({ action: 'deleteIssue', id: el.dataset.wsIssueDelete }, 'Sujet supprimé.').then(ok => ok && closeModal()); return; }
    if ((el = event.target.closest('[data-ws-task]')) && !event.target.closest('button')) { const x = t(el.dataset.wsTask); if (x) taskDetail(x); }
  });

  /* Actualisation en temps réel : toutes les 15 s quand l'onglet est visible et l'utilisateur connecté. */
  const loggedIn = () => data && data.user && document.querySelector('#appView') && !document.querySelector('#appView').classList.contains('hidden');
  setInterval(() => { if (!document.hidden && loggedIn()) load(true); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loggedIn()) load(true); });
  const baseRenderAll = renderAll;
  renderAll = function () { baseRenderAll(); if (loggedIn() && !W.state && !W.loading) load(true); else render(); };
  window.cesameWorkspace = { load, state: () => W.state };
})();
