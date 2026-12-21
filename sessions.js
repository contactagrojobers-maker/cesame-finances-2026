/* Séances & appel : pointage des séances (heures réellement faites par les formateurs)
   et appel des apprenants, avec suivi des absences et alerte aux parents. */
(() => {
  const S = { state: null, tab: 'sessions', period: 'week', specialty: '', from: '', to: '', loading: false, open: false };
  const MARK = { present: ['P', 'Présent', '#067647', '#e6f6ee'], absent: ['A', 'Absent', '#b42318', '#fdecea'], retard: ['R', 'En retard', '#b26a00', '#fff4e0'], excuse: ['E', 'Excusé', '#3b5bdb', '#e7ecff'] };
  const ALERT_ABSENCES = 2;  /* absences dans la semaine avant d'alerter les parents */
  const esc = v => (typeof escape === 'function' ? escape(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const school = () => window.cesameSchool || { learners: () => [], specialties: () => [], specialty: () => null };
  const modules = () => (Array.isArray(data.trainingModules) ? data.trainingModules : []);
  const teacherName = id => (data.teachers || []).find(t => t.id === id)?.name || 'Formateur non affecté';
  const specName = id => school().specialty(id)?.name || '—';
  const learnerOf = id => school().learners().find(l => l.id === id);
  const today = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Africa/Douala' });
  const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const monday = iso => { const d = new Date(`${iso}T12:00:00`); const day = (d.getDay() + 6) % 7; return addDays(iso, -day); };
  const fmtDate = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
  const fmtHours = h => `${Number(h || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} h`;
  function range() {
    const t = today();
    if (S.period === 'week') return [monday(t), addDays(monday(t), 6), 'cette semaine'];
    if (S.period === 'lastweek') return [addDays(monday(t), -7), addDays(monday(t), -1), 'la semaine dernière'];
    if (S.period === 'month') return [t.slice(0, 8) + '01', t, 'ce mois'];
    if (S.period === 'quarter') { const m = Number(t.slice(5, 7)); const q = Math.floor((m - 1) / 3) * 3 + 1; return [`${t.slice(0, 4)}-${String(q).padStart(2, '0')}-01`, t, 'ce trimestre']; }
    if (S.period === 'custom' && S.from && S.to) return [S.from, S.to, `du ${fmtDate(S.from)} au ${fmtDate(S.to)}`];
    return ['0000-01-01', '9999-12-31', 'depuis le début'];
  }
  const inRange = (iso, [a, b]) => iso >= a && iso <= b;
  const attendanceOf = id => (S.state?.attendance || []).filter(a => a.session_id === id);
  const activeLearners = specIds => school().learners().filter(l => l.status !== 'resigned' && specIds.includes(l.specialtyId)).sort((a, b) => String(a.name).localeCompare(String(b.name)));

  async function load(silent) {
    if (!data?.user || typeof api !== 'function' || S.loading) return;
    S.loading = true;
    try { S.state = await api('/api/sessions'); render(); } catch (e) { if (!silent) toast(e.message); } finally { S.loading = false; }
  }
  async function post(payload, message) {
    try { S.state = await api('/api/sessions', { method: 'POST', body: JSON.stringify(payload) }); toast(message); render(); return true; }
    catch (e) { const box = document.querySelector('#seError'); if (box) { box.textContent = e.message; box.hidden = false; } else toast(e.message); return false; }
  }

  /* ---------- Fenêtre ---------- */
  const modal = document.createElement('div');
  modal.className = 'modal hidden'; modal.id = 'seModal';
  modal.innerHTML = '<div class="modal-card ws-card se-card"><button type="button" class="close" data-se-close>×</button><p class="eyebrow green">SÉANCES & APPEL</p><h2 id="seTitle"></h2><div id="seBody"></div></div>';
  document.body.appendChild(modal);
  const close = () => { modal.classList.add('hidden'); S.open = false; };
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-se-close]')) close(); });

  function sessionForm(session) {
    if (!modules().length) { toast('Programmez d’abord les modules dans la page Formateurs.'); return; }
    const s = session || { session_date: today(), start_time: '08:00', end_time: '10:00', specialty_ids: [] };
    const marks = new Map(attendanceOf(s.id).map(a => [a.learner_id, a.status]));
    const moduleOptions = modules().slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).map(m => `<option value="${m.id}" ${m.id === s.module_id ? 'selected' : ''}>${esc(m.name)} — ${esc(CesameScope.label(m, school().specialties(), 'Toutes spécialités'))} — ${esc(teacherName(m.teacherId))}</option>`).join('');
    document.querySelector('#seTitle').textContent = s.id ? 'Modifier la séance' : 'Nouvelle séance';
    document.querySelector('#seBody').innerHTML = `<form id="seForm" class="form-grid">
      <label class="wide">Module enseigné<select name="module_id" required><option value="">Choisir…</option>${moduleOptions}</select></label>
      <label>Date<input name="session_date" type="date" required value="${s.session_date}" /></label>
      <label>De<input name="start_time" type="time" required value="${s.start_time || ''}" /></label>
      <label>À<input name="end_time" type="time" required value="${s.end_time || ''}" /></label>
      <label class="wide">Contenu de la séance (facultatif)<input name="topic" maxlength="300" value="${esc(s.topic || '')}" placeholder="Ex. Chapitre 3 : les premiers secours" /></label>
      <div class="wide"><b>Classes concernées</b> <small id="seScopeHint" class="muted"></small><div class="se-specs">${school().specialties().map(sp => `<label><input type="checkbox" name="spec" value="${sp.id}" ${s.specialty_ids.includes(sp.id) ? 'checked' : ''} /> ${esc(sp.name)}</label>`).join('')}</div></div>
      <div class="wide"><div class="se-roll-head"><b>Appel</b><span id="seCount"></span><button type="button" class="secondary small" data-se-allpresent>Tous présents</button></div><div id="seRoll" class="se-roll"></div></div>
      <p id="seError" class="login-error wide" hidden></p>
      <div class="form-actions wide"><button type="button" class="secondary" data-se-close>Annuler</button><button type="submit" class="primary">Enregistrer la séance et l’appel</button></div></form>`;
    const form = document.querySelector('#seForm');
    const selectedSpecs = () => [...form.querySelectorAll('input[name=spec]:checked')].map(i => i.value);
    const drawRoll = () => {
      const list = activeLearners(selectedSpecs());
      document.querySelector('#seRoll').innerHTML = list.length ? list.map(l => { const st = marks.get(l.id) || 'present'; return `<div class="se-row" data-learner="${l.id}"><span>${esc(l.name)}<small>${esc(specName(l.specialtyId))}</small></span><span class="se-marks">${Object.entries(MARK).map(([k, m]) => `<button type="button" class="se-mark ${k === st ? 'on' : ''}" data-mark="${k}" title="${m[1]}" style="--c:${m[2]};--b:${m[3]}">${m[0]}</button>`).join('')}</span></div>`; }).join('') : '<p class="muted">Cochez la ou les classes concernées pour afficher la liste des apprenants.</p>';
      count();
    };
    const count = () => { const rows = [...form.querySelectorAll('.se-row')]; const by = k => rows.filter(r => r.querySelector('.se-mark.on')?.dataset.mark === k).length; document.querySelector('#seCount').textContent = rows.length ? `${rows.length} apprenants · ${by('present')} présents · ${by('absent')} absents · ${by('retard')} retards · ${by('excuse')} excusés` : ''; };
    /* Les classes proposées sont celles du module (tronc commun, département ou spécialités choisies). */
    form.module_id.onchange = () => {
      const m = modules().find(x => x.id === form.module_id.value); if (!m) return;
      const ids = CesameScope.resolve(m, school().specialties());
      const allowed = ids.length ? ids : school().specialties().map(sp => sp.id);
      form.querySelectorAll('.se-specs label').forEach(l => { const input = l.querySelector('input'); const ok = allowed.includes(input.value); l.style.display = ok ? '' : 'none'; input.checked = ok && allowed.length <= 3; });
      document.querySelector('#seScopeHint').textContent = `${CesameScope.label(m, school().specialties(), 'Toutes les spécialités')}${allowed.length > 3 ? ' — cochez les classes présentes à cette séance' : ''}`;
      drawRoll();
    };
    form.querySelectorAll('input[name=spec]').forEach(i => i.addEventListener('change', drawRoll));
    form.addEventListener('click', e => {
      const b = e.target.closest('.se-mark'); if (b) { const row = b.closest('.se-row'); row.querySelectorAll('.se-mark').forEach(x => x.classList.toggle('on', x === b)); marks.set(row.dataset.learner, b.dataset.mark); count(); }
      if (e.target.closest('[data-se-allpresent]')) { form.querySelectorAll('.se-row').forEach(row => { row.querySelectorAll('.se-mark').forEach(x => x.classList.toggle('on', x.dataset.mark === 'present')); marks.set(row.dataset.learner, 'present'); }); count(); }
    });
    if (form.module_id.value) { const keep = s.specialty_ids.slice(); form.module_id.onchange(); if (s.id) form.querySelectorAll('input[name=spec]').forEach(i => { i.checked = keep.includes(i.value); }); drawRoll(); }
    drawRoll();
    form.onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      const attendance = [...form.querySelectorAll('.se-row')].map(row => ({ learner_id: row.dataset.learner, status: row.querySelector('.se-mark.on')?.dataset.mark || 'present' }));
      if (await post({ action: 'save', id: s.id, module_id: f.module_id, session_date: f.session_date, start_time: f.start_time, end_time: f.end_time, topic: f.topic, specialty_ids: selectedSpecs(), attendance }, s.id ? 'Séance modifiée.' : 'Séance et appel enregistrés.')) close();
    };
    modal.classList.remove('hidden'); S.open = true;
  }

  /* ---------- Calculs ---------- */
  function absenceStats(r, specId) {
    const sessions = (S.state?.sessions || []).filter(s => inRange(s.session_date, r));
    const sessionIds = new Set(sessions.map(s => s.id));
    const stats = new Map();
    (S.state?.attendance || []).forEach(a => {
      if (!sessionIds.has(a.session_id)) return;
      const l = learnerOf(a.learner_id); if (!l || (specId && l.specialtyId !== specId)) return;
      const x = stats.get(a.learner_id) || { learner: l, total: 0, present: 0, absent: 0, retard: 0, excuse: 0, dates: [] };
      x.total++; x[a.status]++;
      if (a.status === 'absent') { const s = sessions.find(y => y.id === a.session_id); x.dates.push(`${fmtDate(s.session_date)} (${s.module_name})`); }
      stats.set(a.learner_id, x);
    });
    return [...stats.values()];
  }
  const weekAlerts = () => { const t = today(); return absenceStats([monday(t), addDays(monday(t), 6)]).filter(x => x.absent >= ALERT_ABSENCES).sort((a, b) => b.absent - a.absent); };
  function hoursByModule() {
    const done = new Map();
    (S.state?.sessions || []).forEach(s => done.set(s.module_id, (done.get(s.module_id) || 0) + Number(s.hours || 0)));
    return modules().map(m => ({ module: m, planned: Number(m.hours || 0), done: done.get(m.id) || 0, count: (S.state?.sessions || []).filter(s => s.module_id === m.id).length }));
  }
  function absenceMessage(x) {
    const parent = (x.learner.guardianName || '').trim();
    return `Bonjour${parent ? ' ' + parent : ''},\n\nLe Centre CESAME vous informe que ${x.learner.name} (${specName(x.learner.specialtyId)}) a été absent(e) ${x.absent} fois cette semaine :\n- ${x.dates.join('\n- ')}\n\nMerci de nous contacter pour en connaître la raison.\n\nCordialement,\nLa Scolarité – CESAME Bertoua`;
  }

  /* ---------- Affichage ---------- */
  function render() {
    const badge = document.querySelector('#sessionsBadge');
    if (badge && S.state) { const n = weekAlerts().length; badge.textContent = n || ''; badge.style.display = n ? '' : 'none'; }
    const root = document.querySelector('#sessionsRoot');
    if (!root || !document.querySelector('#sessions.page.active')) return;
    if (!S.state) { root.innerHTML = '<p class="muted">Chargement…</p>'; return; }
    const r = range();
    const tabs = `<div class="ws-filters"><div class="ws-tabs">${[['sessions', 'Séances'], ['absences', `Absences${weekAlerts().length ? ` (${weekAlerts().length} à signaler)` : ''}`], ['hours', 'Heures des formateurs']].map(([k, l]) => `<button class="${S.tab === k ? 'active' : ''}" data-se-tab="${k}">${l}</button>`).join('')}</div>
      <div class="se-filters">${S.tab !== 'hours' ? `<select data-se-period>${[['week', 'Cette semaine'], ['lastweek', 'Semaine dernière'], ['month', 'Ce mois'], ['quarter', 'Ce trimestre'], ['all', 'Tout'], ['custom', 'Période choisie…']].map(([k, l]) => `<option value="${k}" ${S.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${S.period === 'custom' ? `<input type="date" data-se-from value="${S.from}" /><input type="date" data-se-to value="${S.to}" />` : ''}` : ''}
      <select data-se-spec><option value="">Toutes les classes</option>${school().specialties().map(sp => `<option value="${sp.id}" ${S.specialty === sp.id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}</select></div></div>`;
    let body = '';
    if (S.tab === 'sessions') {
      const list = (S.state.sessions || []).filter(s => inRange(s.session_date, r) && (!S.specialty || (s.specialty_ids || []).includes(S.specialty))).sort((a, b) => (b.session_date + b.start_time).localeCompare(a.session_date + a.start_time));
      const total = list.reduce((t, s) => t + Number(s.hours || 0), 0);
      body = `<div class="ws-stats"><article><span>Séances ${r[2]}</span><strong>${list.length}</strong></article><article><span>Heures de cours faites</span><strong>${fmtHours(total)}</strong></article><article><span>Absences relevées</span><strong>${list.reduce((t, s) => t + attendanceOf(s.id).filter(a => a.status === 'absent').length, 0)}</strong></article><article><span>Retards</span><strong>${list.reduce((t, s) => t + attendanceOf(s.id).filter(a => a.status === 'retard').length, 0)}</strong></article></div>
      <div class="panel"><div class="table-wrap"><table><thead><tr><th>DATE</th><th>MODULE</th><th>FORMATEUR</th><th>CLASSES</th><th class="right">DURÉE</th><th class="right">PRÉSENCE</th><th></th></tr></thead><tbody>${list.map(s => { const a = attendanceOf(s.id); const abs = a.filter(x => x.status === 'absent').length; return `<tr><td><strong>${fmtDate(s.session_date)}</strong><small>${esc(s.start_time)} – ${esc(s.end_time)}</small></td><td>${esc(s.module_name)}${s.topic ? `<small>${esc(s.topic)}</small>` : ''}</td><td>${esc(teacherName(s.teacher_id))}</td><td>${(s.specialty_ids || []).map(id => esc(specName(id))).join(', ')}</td><td class="right">${fmtHours(s.hours)}</td><td class="right">${a.length ? `${a.length - abs}/${a.length}${abs ? ` <span class="ws-late">· ${abs} abs.</span>` : ''}` : '<span class="muted">pas d’appel</span>'}</td><td class="right"><button class="action-mini" data-se-edit="${s.id}">Modifier</button> <button class="action-mini" data-se-delete="${s.id}">Supprimer</button></td></tr>`; }).join('') || `<tr><td colspan="7" class="muted">Aucune séance ${r[2]}. Cliquez sur « + Nouvelle séance » après chaque cours.</td></tr>`}</tbody></table></div></div>`;
    }
    if (S.tab === 'absences') {
      const alerts = weekAlerts().filter(x => !S.specialty || x.learner.specialtyId === S.specialty);
      const stats = absenceStats(r, S.specialty).sort((a, b) => b.absent - a.absent || String(a.learner.name).localeCompare(String(b.learner.name)));
      body = `${alerts.length ? `<div class="panel se-alerts"><h3>⚠ À signaler aux parents : ${ALERT_ABSENCES} absences ou plus cette semaine</h3>${alerts.map((x, i) => `<div class="se-alert-row"><span><b>${esc(x.learner.name)}</b> · ${esc(specName(x.learner.specialtyId))} · <span class="ws-late">${x.absent} absences</span><small>${esc(x.dates.join(' · '))}</small></span><button class="action-mini wa-btn" data-se-wa="${i}">Prévenir le parent (WhatsApp)</button></div>`).join('')}</div>` : ''}
      <div class="panel"><div class="panel-head"><div><h3>Absences ${r[2]}</h3><p>Calculé à partir des appels enregistrés.</p></div><button class="secondary" data-se-export>⇩ Exporter le registre (Excel)</button></div>
      <div class="table-wrap"><table><thead><tr><th>APPRENANT</th><th>CLASSE</th><th class="right">SÉANCES</th><th class="right">ABSENCES</th><th class="right">RETARDS</th><th class="right">EXCUSÉS</th><th class="right">ASSIDUITÉ</th></tr></thead><tbody>${stats.map(x => `<tr><td><strong>${esc(x.learner.name)}</strong></td><td>${esc(specName(x.learner.specialtyId))}</td><td class="right">${x.total}</td><td class="right ${x.absent ? 'ws-late' : ''}">${x.absent}</td><td class="right">${x.retard}</td><td class="right">${x.excuse}</td><td class="right">${x.total ? Math.round((x.present + x.retard) / x.total * 100) : 100} %</td></tr>`).join('') || `<tr><td colspan="7" class="muted">Aucun appel enregistré ${r[2]}.</td></tr>`}</tbody></table></div></div>`;
      S.alerts = alerts;
    }
    if (S.tab === 'hours') {
      const rows = hoursByModule().filter(x => !S.specialty || CesameScope.resolve(x.module, school().specialties()).includes(S.specialty) || !CesameScope.normalize(x.module));
      const byTeacher = new Map(); rows.forEach(x => { const k = x.module.teacherId || ''; const t = byTeacher.get(k) || { planned: 0, done: 0, rows: [] }; t.planned += x.planned; t.done += x.done; t.rows.push(x); byTeacher.set(k, t); });
      body = `<div class="panel"><div class="panel-head"><div><h3>Heures réellement faites par formateur</h3><p>Calculées à partir des séances pointées. La rémunération reste le forfait de chaque module.</p></div><button class="secondary" data-se-export-hours>⇩ Exporter (Excel)</button></div>
      ${[...byTeacher.entries()].sort((a, b) => teacherName(a[0]).localeCompare(teacherName(b[0]))).map(([tid, t]) => `<div class="se-teacher"><div class="se-teacher-head"><b>${esc(tid ? teacherName(tid) : 'Modules sans formateur affecté')}</b><span>${fmtHours(t.done)} faites sur ${fmtHours(t.planned)} prévues</span></div>${t.rows.map(x => `<div class="se-hours-row"><span>${esc(x.module.name)}<small>${esc(CesameScope.label(x.module, school().specialties(), 'Toutes spécialités'))} · ${x.count} séance(s)</small></span><div class="ws-progress"><span style="width:${x.planned ? Math.min(100, x.done / x.planned * 100) : 0}%;${x.done > x.planned && x.planned ? 'background:var(--orange)' : ''}"></span></div><b class="${x.done > x.planned && x.planned ? 'ws-late' : ''}">${fmtHours(x.done)} / ${fmtHours(x.planned)}</b></div>`).join('')}</div>`).join('') || '<p class="muted">Aucun module programmé.</p>'}</div>`;
    }
    root.innerHTML = tabs + body;
  }

  /* ---------- Exports Excel ---------- */
  async function exportRegister() {
    try {
      const ExcelJS = await CesameExcel.load(); const wb = new ExcelJS.Workbook(); const r = range();
      const stats = absenceStats(r, S.specialty).sort((a, b) => String(specName(a.learner.specialtyId)).localeCompare(String(specName(b.learner.specialtyId))) || String(a.learner.name).localeCompare(String(b.learner.name)));
      CesameExcel.sheet(wb, 'Synthèse', [{ header: 'Apprenant', key: 'n', width: 30 }, { header: 'Classe', key: 'c', width: 28 }, { header: 'Séances', key: 't', width: 10 }, { header: 'Absences', key: 'a', width: 10 }, { header: 'Retards', key: 'r', width: 10 }, { header: 'Excusés', key: 'e', width: 10 }, { header: 'Assiduité (%)', key: 'p', width: 12 }, { header: 'Dates d’absence', key: 'd', width: 80 }],
        stats.map(x => ({ n: x.learner.name, c: specName(x.learner.specialtyId), t: x.total, a: x.absent, r: x.retard, e: x.excuse, p: x.total ? Math.round((x.present + x.retard) / x.total * 100) : 100, d: x.dates.join(' · ') })), { highlight: row => row.a >= ALERT_ABSENCES });
      const sessions = (S.state.sessions || []).filter(s => inRange(s.session_date, r)); const label = { present: 'Présent', absent: 'Absent', retard: 'En retard', excuse: 'Excusé' };
      const detail = []; sessions.sort((a, b) => (a.session_date + a.start_time).localeCompare(b.session_date + b.start_time)).forEach(s => attendanceOf(s.id).forEach(a => { const l = learnerOf(a.learner_id); if (!l || (S.specialty && l.specialtyId !== S.specialty)) return; detail.push({ d: CesameExcel.toDate(s.session_date), h: `${s.start_time}-${s.end_time}`, m: s.module_name, f: teacherName(s.teacher_id), n: l.name, c: specName(l.specialtyId), s: label[a.status] }); }));
      CesameExcel.sheet(wb, 'Registre détaillé', [{ header: 'Date', key: 'd', date: true, width: 12 }, { header: 'Horaire', key: 'h', width: 13 }, { header: 'Module', key: 'm', width: 28 }, { header: 'Formateur', key: 'f', width: 24 }, { header: 'Apprenant', key: 'n', width: 30 }, { header: 'Classe', key: 'c', width: 28 }, { header: 'Statut', key: 's', width: 12 }], detail, { highlight: row => row.s === 'Absent' });
      await CesameExcel.download(wb, `registre-absences-${r[0]}-au-${r[1] > today() ? today() : r[1]}.xlsx`.replace('0000-01-01', 'debut'));
    } catch (e) { toast(e.message); }
  }
  async function exportHours() {
    try {
      const ExcelJS = await CesameExcel.load(); const wb = new ExcelJS.Workbook();
      CesameExcel.sheet(wb, 'Heures par module', [{ header: 'Formateur', key: 'f', width: 26 }, { header: 'Module', key: 'm', width: 30 }, { header: 'Spécialité', key: 's', width: 28 }, { header: 'Heures prévues', key: 'p', width: 12 }, { header: 'Heures faites', key: 'd', width: 12 }, { header: 'Reste à faire', key: 'r', width: 12 }, { header: 'Séances', key: 'c', width: 10 }],
        hoursByModule().map(x => ({ f: teacherName(x.module.teacherId), m: x.module.name, s: CesameScope.label(x.module, school().specialties(), 'Toutes spécialités'), p: x.planned, d: x.done, r: Math.max(0, x.planned - x.done), c: x.count })).sort((a, b) => a.f.localeCompare(b.f)));
      const all = (S.state.sessions || []).slice().sort((a, b) => (a.session_date + a.start_time).localeCompare(b.session_date + b.start_time));
      CesameExcel.sheet(wb, 'Séances', [{ header: 'Date', key: 'd', date: true, width: 12 }, { header: 'Horaire', key: 'h', width: 13 }, { header: 'Durée (h)', key: 'x', width: 10 }, { header: 'Module', key: 'm', width: 28 }, { header: 'Formateur', key: 'f', width: 24 }, { header: 'Classes', key: 'c', width: 40 }, { header: 'Contenu', key: 't', width: 40 }],
        all.map(s => ({ d: CesameExcel.toDate(s.session_date), h: `${s.start_time}-${s.end_time}`, x: Number(s.hours), m: s.module_name, f: teacherName(s.teacher_id), c: (s.specialty_ids || []).map(specName).join(', '), t: s.topic || '' })));
      await CesameExcel.download(wb, `heures-formateurs-${today()}.xlsx`);
    } catch (e) { toast(e.message); }
  }

  /* ---------- Événements ---------- */
  document.addEventListener('click', e => {
    let el;
    if (e.target.closest('[data-page="sessions"]')) setTimeout(() => { render(); load(true); }, 0);
    if ((el = e.target.closest('[data-goto-hours]'))) { S.tab = 'hours'; setPage('sessions'); render(); load(true); }
    if (e.target.closest('#seNew')) sessionForm();
    if ((el = e.target.closest('[data-se-tab]'))) { S.tab = el.dataset.seTab; render(); }
    if ((el = e.target.closest('[data-se-edit]'))) { const s = S.state.sessions.find(x => x.id === el.dataset.seEdit); if (s) sessionForm(s); }
    if ((el = e.target.closest('[data-se-delete]'))) { if (window.confirm('Supprimer cette séance et son appel ?')) post({ action: 'delete', id: el.dataset.seDelete }, 'Séance supprimée.'); }
    if ((el = e.target.closest('[data-se-wa]'))) { const x = (S.alerts || [])[Number(el.dataset.seWa)]; if (x) CesameWhatsApp.open(x.learner.guardianPhone || x.learner.phone, absenceMessage(x)); }
    if (e.target.closest('[data-se-export]')) exportRegister();
    if (e.target.closest('[data-se-export-hours]')) exportHours();
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-se-period]')) { S.period = e.target.value; if (S.period === 'custom' && !S.from) { S.from = addDays(today(), -30); S.to = today(); } render(); }
    if (e.target.matches('[data-se-from]')) { S.from = e.target.value; render(); }
    if (e.target.matches('[data-se-to]')) { S.to = e.target.value; render(); }
    if (e.target.matches('[data-se-spec]')) { S.specialty = e.target.value; render(); }
  });
  const loggedIn = () => data?.user && !document.querySelector('#appView')?.classList.contains('hidden');
  setInterval(() => { if (!document.hidden && loggedIn() && !S.open) load(true); }, 20000);
  const base = renderAll;
  renderAll = function () { base(); if (loggedIn() && !S.state && !S.loading) load(true); else if (!S.open) render(); };
})();
