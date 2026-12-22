/* Paiements des formateurs, contrat par contrat (un contrat = un mois) :
   montant prévu, avances, solde, reste à payer, dates de paiement. Chaque paiement crée aussi la sortie de caisse. */
(() => {
  const safe = v => (typeof escape === 'function' ? escape(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const C = () => window.cesameContracts;
  const CATEGORY = 'Rémunération formateurs';
  const MODES = ['Espèces', 'Mobile Money', 'Orange Money', 'Virement', 'Chèque'];
  const today = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Africa/Douala' });
  const shortD = v => v ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${v}T12:00:00`)) : '—';
  const canPay = () => !document.body.classList.contains('teachers-limited');
  const isManager = () => ['Promoteur', 'Directeur'].includes(data.user?.role);
  const paymentsOf = t => (Array.isArray(t.payments) ? t.payments : []);

  /* Situation de chaque contrat. Les paiements faits avant ce suivi (sans mois précisé) sont répartis
     automatiquement sur les contrats les plus anciens. */
  function ledger(teacher) {
    let contracts = C().contractsOf(teacher).slice().reverse(); /* du plus ancien au plus récent */
    /* Ancien formateur saisi sans modules : un seul « contrat » correspondant au montant convenu. */
    if (!contracts.length && Number(teacher.due || 0) + Number(teacher.paid || 0) > 0) contracts = [{ key: 'sans-module', label: 'Montant convenu (sans module programmé)', modules: [], start: '', end: '', hours: 0, amount: Number(teacher.due || 0) + Number(teacher.paid || 0) }];
    const assigned = paymentsOf(teacher).reduce((t, p) => t + Number(p.amount || 0), 0);
    let legacy = Math.max(0, Number(teacher.paid || 0) - assigned);
    const rows = contracts.map(c => {
      const pays = paymentsOf(teacher).filter(p => p.contract === c.key).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const direct = pays.reduce((t, p) => t + Number(p.amount || 0), 0);
      const fromLegacy = Math.min(legacy, Math.max(0, c.amount - direct)); legacy -= fromLegacy;
      const paid = direct + fromLegacy, rest = Math.max(0, c.amount - paid);
      const status = c.amount <= 0 ? 'nonchiffre' : rest <= 0 ? 'paye' : paid > 0 ? 'avance' : 'nonpaye';
      return { ...c, pays, legacy: fromLegacy, paid, rest, status };
    });
    return { rows: rows.reverse(), planned: rows.reduce((t, r) => t + r.amount, 0), paid: Number(teacher.paid || 0), rest: rows.reduce((t, r) => t + r.rest, 0), extra: legacy };
  }
  const STATUS = { paye: ['Payé', '#067647', '#e6f6ee'], avance: ['Avance versée', '#b26a00', '#fff4e0'], nonpaye: ['Non payé', '#b42318', '#fdecea'], nonchiffre: ['Montant à fixer', '#5b6b66', '#eef2f1'] };
  const chip = s => `<span class="ws-chip" style="color:${STATUS[s][1]};background:${STATUS[s][2]}">${STATUS[s][0]}</span>`;
  function statusChip(teacher, key) { const r = ledger(teacher).rows.find(x => x.key === key); return r ? `${chip(r.status)}${r.rest > 0 && r.paid > 0 ? ` reste ${money(r.rest)}` : ''}` : ''; }
  /* Le total payé et le reste dû du formateur suivent toujours ses contrats. */
  function recompute(teacher) {
    const l = ledger(teacher);
    if (C().contractsOf(teacher).length) teacher.due = Math.max(0, l.planned - Number(teacher.paid || 0));
  }

  /* ---------- Fenêtre ---------- */
  const box = document.createElement('div'); box.className = 'modal hidden'; box.id = 'teacherPayModal';
  box.innerHTML = '<div class="modal-card ws-card tp-card"><button type="button" class="close" data-tp-close>×</button><p class="eyebrow green">PAIEMENTS DU FORMATEUR</p><h2 id="tpTitle"></h2><div id="tpBody"></div></div>';
  document.body.appendChild(box);
  let current = null;
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-tp-close]')) { box.classList.add('hidden'); current = null; } });

  function show(teacherId) {
    const t = data.teachers.find(x => x.id === teacherId); if (!t) return;
    current = teacherId;
    const l = ledger(t);
    document.querySelector('#tpTitle').textContent = t.name;
    document.querySelector('#tpBody').innerHTML = `
      <div class="ws-stats tp-stats"><article><span>Prévu (contrats)</span><strong>${money(l.planned)}</strong></article><article><span>Déjà payé</span><strong>${money(l.paid)}</strong></article><article><span>Reste à payer</span><strong class="${l.rest ? 'ws-late' : ''}">${money(l.rest)}</strong></article></div>
      ${l.rows.length ? '' : '<p class="muted">Aucun module programmé pour ce formateur : programmez ses modules (avec dates et rémunération) dans « Gérer les modules ».</p>'}
      <div class="ws-list">${l.rows.map(r => `<article class="ws-item tp-contract ${r.status === 'nonpaye' ? 'ws-alert' : ''}">
        <div class="ws-item-head"><strong>${safe(C().cap(r.label))}</strong>${chip(r.status)}</div>
        <div class="ws-meta">du ${shortD(r.start)} au ${shortD(r.end)} · ${r.modules.map(m => safe(m.name)).join(', ')}</div>
        <div class="tp-figures"><span>Prévu <b>${money(r.amount)}</b></span><span>Payé <b>${money(r.paid)}</b></span><span>Reste <b class="${r.rest ? 'ws-late' : ''}">${money(r.rest)}</b></span></div>
        ${r.pays.length || r.legacy ? `<table class="tp-table"><thead><tr><th>Date</th><th>Type</th><th class="right">Montant</th><th>Mode</th><th>Note</th><th></th></tr></thead><tbody>${r.legacy ? `<tr><td>—</td><td>Paiement antérieur</td><td class="right">${money(r.legacy)}</td><td colspan="3" class="muted">Payé avant le suivi par mois, réparti automatiquement</td></tr>` : ''}${r.pays.map(p => `<tr><td>${shortD(p.date)}</td><td>${safe(p.kind === 'solde' ? 'Solde' : 'Avance')}</td><td class="right">${money(p.amount)}</td><td>${safe(p.mode || '')}</td><td>${safe(p.note || '')}${p.by ? ` <small class="muted">· ${safe(p.by)}</small>` : ''}</td><td class="right">${isManager() ? `<button class="action-mini" data-tp-delete="${p.id}" title="Annuler ce paiement">Annuler</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
        ${r.rest > 0 && canPay() ? `<div class="ws-actions"><button class="primary small" data-tp-pay="${r.key}">Enregistrer un paiement</button></div>` : ''}
      </article>`).join('')}</div>`;
    box.classList.remove('hidden');
  }

  function payForm(teacherId, key) {
    const t = data.teachers.find(x => x.id === teacherId); const r = t && ledger(t).rows.find(x => x.key === key); if (!r) return;
    document.querySelector('#tpBody').innerHTML = `<form id="tpForm" class="form-grid">
      <p class="wide"><b>${safe(C().cap(r.label))}</b> — prévu ${money(r.amount)}, déjà payé ${money(r.paid)}, <b>reste ${money(r.rest)}</b></p>
      <label>Montant versé<input name="amount" type="number" min="1" max="${r.rest}" step="1" required value="${r.rest}" /></label>
      <label>Date du paiement<input name="date" type="date" required value="${today()}" max="${today()}" /></label>
      <label>Mode<select name="mode">${MODES.map(m => `<option>${m}</option>`).join('')}</select></label>
      <label>Note (facultatif)<input name="note" maxlength="200" placeholder="Ex. avance demandée par le formateur" /></label>
      <p class="wide muted" id="tpKind"></p>
      <p id="tpError" class="login-error wide" hidden></p>
      <div class="form-actions wide"><button type="button" class="secondary" data-tp-back="${teacherId}">Retour</button><button type="submit" class="primary">Enregistrer le paiement</button></div></form>`;
    const form = document.querySelector('#tpForm');
    const kind = () => { const a = Number(form.amount.value || 0); document.querySelector('#tpKind').textContent = a >= r.rest ? 'Ce paiement solde le contrat de ce mois.' : `Avance : il restera ${money(r.rest - a)} à payer pour ce mois.`; };
    form.amount.oninput = kind; kind();
    form.onsubmit = e => {
      e.preventDefault();
      const amount = Math.round(Number(form.amount.value || 0)), err = document.querySelector('#tpError');
      if (!(amount > 0) || amount > r.rest) { err.textContent = `Le montant doit être compris entre 1 et ${money(r.rest)}.`; err.hidden = false; return; }
      const kindValue = amount >= r.rest ? 'solde' : 'avance';
      const expenseId = 'SOR-' + Date.now().toString().slice(-8);
      if (!Array.isArray(t.payments)) t.payments = [];
      const paymentId = 'PF-' + Date.now();
      t.payments.push({ id: paymentId, contract: key, amount, date: form.date.value, mode: form.mode.value, note: form.note.value.trim(), kind: kindValue, expenseId, by: data.user.name });
      data.expenses.unshift({ id: expenseId, label: `Rémunération — ${t.name} — ${C().cap(r.label)} (${kindValue === 'solde' ? 'solde' : 'avance'})`, category: CATEGORY, date: form.date.value, amount, status: 'payée', validator: data.user.name, mode: form.mode.value, source: 'teacher-payment', teacherId: t.id, paymentId });
      t.paid = Number(t.paid || 0) + amount; recompute(t);
      addAudit(`${data.user.name} a payé ${money(amount)} à ${t.name} pour le ${r.label.replace('Contrat de ', 'contrat de ')} (${kindValue})`);
      save(); renderAll(); if (typeof syncNow === 'function') syncNow();
      toast(kindValue === 'solde' ? 'Contrat du mois soldé.' : 'Avance enregistrée.');
      show(teacherId);
    };
  }

  function cancelPayment(teacherId, paymentId) {
    const t = data.teachers.find(x => x.id === teacherId); const p = t && paymentsOf(t).find(x => x.id === paymentId); if (!p) return;
    if (!window.confirm(`Annuler le paiement de ${money(p.amount)} du ${shortD(p.date)} ? La sortie de caisse correspondante sera aussi supprimée.`)) return;
    t.payments = paymentsOf(t).filter(x => x.id !== paymentId);
    data.expenses = data.expenses.filter(x => x.id !== p.expenseId);
    t.paid = Math.max(0, Number(t.paid || 0) - Number(p.amount || 0)); recompute(t);
    addAudit(`${data.user.name} a annulé un paiement de ${money(p.amount)} à ${t.name}`);
    save(); renderAll(); if (typeof syncNow === 'function') syncNow(); toast('Paiement annulé.'); show(teacherId);
  }

  async function exportAll() {
    try {
      const ExcelJS = await CesameExcel.load(); const wb = new ExcelJS.Workbook(); const rows = [], pays = [];
      data.teachers.forEach(t => { ledger(t).rows.forEach(r => { rows.push({ f: t.name, m: C().cap(r.label.replace('Contrat de ', '')), d: `${shortD(r.start)} – ${shortD(r.end)}`, mod: r.modules.map(m => m.name).join(', '), p: r.amount, v: r.paid, r: r.rest, s: STATUS[r.status][0], dates: [...r.pays.map(p => `${shortD(p.date)} : ${new Intl.NumberFormat('fr-FR').format(p.amount)} (${p.kind === 'solde' ? 'solde' : 'avance'}, ${p.mode || ''})`), ...(r.legacy ? ['paiement antérieur réparti'] : [])].join(' | ') }); r.pays.forEach(p => pays.push({ d: CesameExcel.toDate(p.date), f: t.name, m: C().cap(r.label), k: p.kind === 'solde' ? 'Solde' : 'Avance', a: Number(p.amount), mo: p.mode || '', n: p.note || '', by: p.by || '' })); }); });
      CesameExcel.sheet(wb, 'Par formateur et par mois', [{ header: 'Formateur', key: 'f', width: 26 }, { header: 'Mois', key: 'm', width: 16 }, { header: 'Période', key: 'd', width: 26 }, { header: 'Modules', key: 'mod', width: 40 }, { header: 'Prévu', key: 'p', money: true, width: 15 }, { header: 'Payé', key: 'v', money: true, width: 15 }, { header: 'Reste', key: 'r', money: true, width: 15 }, { header: 'Statut', key: 's', width: 15 }, { header: 'Paiements (dates)', key: 'dates', width: 70 }], rows, { highlight: x => x.r > 0 });
      CesameExcel.sheet(wb, 'Tous les paiements', [{ header: 'Date', key: 'd', date: true, width: 12 }, { header: 'Formateur', key: 'f', width: 26 }, { header: 'Contrat', key: 'm', width: 26 }, { header: 'Type', key: 'k', width: 10 }, { header: 'Montant', key: 'a', money: true, width: 15 }, { header: 'Mode', key: 'mo', width: 14 }, { header: 'Note', key: 'n', width: 30 }, { header: 'Saisi par', key: 'by', width: 20 }], pays.sort((a, b) => b.d - a.d));
      await CesameExcel.download(wb, `paiements-formateurs-${today()}.xlsx`);
    } catch (e) { toast(e.message); }
  }

  document.addEventListener('click', e => {
    let el;
    if ((el = e.target.closest('[data-teacher-pay]'))) { e.preventDefault(); e.stopImmediatePropagation(); show(el.dataset.teacherPay); return; }
    if ((el = e.target.closest('[data-tp-pay]'))) { payForm(current, el.dataset.tpPay); return; }
    if ((el = e.target.closest('[data-tp-back]'))) { show(el.dataset.tpBack); return; }
    if ((el = e.target.closest('[data-tp-delete]'))) { cancelPayment(current, el.dataset.tpDelete); return; }
    if (e.target.closest('[data-tp-export]')) exportAll();
  }, true);
  /* ---------- Les paiements de formateurs ne se saisissent pas à la main ---------- */
  /* Une sortie créée par « Paiements » d'un formateur est verrouillée dans la page Sorties :
     on la corrige ou on l'annule uniquement depuis Formateurs → Paiements. */
  const lockedIds = () => { const ids = new Set(); (data.teachers || []).forEach(t => paymentsOf(t).forEach(p => p.expenseId && ids.add(p.expenseId))); (data.expenses || []).forEach(e => { if (e.source === 'teacher-payment' || e.category === CATEGORY) ids.add(e.id); }); return ids; };
  const isLocked = id => lockedIds().has(id);
  function lockRows() {
    const ids = lockedIds(); if (!ids.size) return;
    document.querySelectorAll('#expenseTable tr').forEach(tr => {
      const b = tr.querySelector('[data-delete-expense],[data-edit-expense]'); if (!b) return;
      const id = b.dataset.deleteExpense || b.dataset.editExpense; if (!ids.has(id)) return;
      const cell = b.closest('td'); const e = data.expenses.find(x => x.id === id);
      cell.innerHTML = `<span class="tp-lock" title="Paiement de formateur : à modifier ou annuler depuis Formateurs → Paiements">🔒 Formateur</span>${e && e.teacherId ? ` <button class="action-mini" data-teacher-pay="${e.teacherId}">Voir</button>` : ''}`;
    });
  }
  if (typeof renderTables === 'function') { const baseRenderTables = renderTables; renderTables = function () { baseRenderTables.apply(this, arguments); lockRows(); }; }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-delete-expense],[data-edit-expense]'); if (!b) return;
    if (isLocked(b.dataset.deleteExpense || b.dataset.editExpense)) { e.preventDefault(); e.stopImmediatePropagation(); toast('Paiement de formateur : il se modifie ou s’annule depuis Formateurs → Paiements.'); }
  }, true);
  /* Saisie manuelle d'une sortie qui ressemble à un paiement de formateur : refusée. */
  const norm = v => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  function looksLikeTeacherPay(label) {
    const l = norm(label); if (!l) return false;
    const payWord = /(remuneration|paiement|payement|prestation|avance|solde|honoraire|salaire|motivation)/.test(l);
    if (/formateur|formatrice|enseignant/.test(l) && payWord) return true;
    return payWord && (data.teachers || []).some(t => { const n = norm(t.name).replace(/^(m|mme|mlle|mr|monsieur|madame)\.? /, ''); const first = n.split(' ')[0]; return (n.length >= 4 && l.includes(n)) || (first.length >= 4 && l.includes(first)); });
  }
  document.addEventListener('submit', e => {
    if (e.target.id !== 'operationForm' || typeof currentType === 'undefined' || currentType !== 'expense') return;
    const label = (e.target.querySelector('[name=label]') || {}).value;
    if (looksLikeTeacherPay(label)) {
      e.preventDefault(); e.stopImmediatePropagation();
      toast('Les paiements des formateurs ne se saisissent pas ici : utilisez Formateurs → Paiements. La sortie de caisse s’enregistre alors toute seule.');
    }
  }, true);
  window.cesameTeacherPay = { ledger, statusChip, show, recompute, looksLikeTeacherPay };
})();
