/* Contrat de prestation pédagogique : impression ou enregistrement PDF depuis le navigateur. */
(() => {
  const safe=value=>escape(value||'');
  const formatDate=value=>new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'long',year:'numeric'}).format(new Date(`${value}T12:00:00`));
  const monthLabel=key=>{const [y,m]=key.split('-').map(Number);return new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(y,m-1,15));};
  const cap=t=>t.charAt(0).toUpperCase()+t.slice(1);
  /* Modules du formateur : la programmation (page Modules) fait foi ; à défaut, la liste enregistrée sur sa fiche. */
  const teacherModules=teacher=>{const programmed=(Array.isArray(data.trainingModules)?data.trainingModules:[]).filter(m=>m.teacherId===teacher.id);return programmed.length?programmed:(Array.isArray(teacher.modules)?teacher.modules:[]);};
  /* Un contrat par mois : les modules sont regroupés selon le mois où ils commencent. */
  function contractsOf(teacher){
    const groups=new Map();
    teacherModules(teacher).forEach(m=>{const key=(m.periodStart||'').slice(0,7)||'sans-date';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(m);});
    return [...groups.entries()].map(([key,modules])=>({key,modules,label:key==='sans-date'?'Contrat (période à préciser)':`Contrat de ${monthLabel(key)}`,start:modules.map(m=>m.periodStart).filter(Boolean).sort()[0]||'',end:modules.map(m=>m.periodEnd).filter(Boolean).sort().slice(-1)[0]||'',hours:modules.reduce((t,m)=>t+Number(m.hours||0),0),amount:modules.reduce((t,m)=>t+Number(m.amount||0),0)})).sort((a,b)=>b.key.localeCompare(a.key));
  }
  const shortD=v=>v?new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(`${v}T12:00:00`)):'?';
  /* Fenêtre : liste des contrats du formateur, période par période. */
  const box=document.createElement('div');box.className='modal hidden';box.id='contractModal';
  box.innerHTML='<div class="modal-card ws-card"><button type="button" class="close" data-contract-close>×</button><p class="eyebrow green">CONTRATS</p><h2 id="contractTitle"></h2><div id="contractList"></div></div>';
  document.body.appendChild(box);
  box.addEventListener('click',e=>{if(e.target===box||e.target.closest('[data-contract-close]'))box.classList.add('hidden');const b=e.target.closest('[data-contract-open]');if(b){const t=data.teachers.find(x=>x.id===b.dataset.teacher);const c=t&&contractsOf(t).find(x=>x.key===b.dataset.contractOpen);if(c)printContract(t,c);}});
  window.openTeacherContract=function(id){
    const teacher=data.teachers.find(item=>item.id===id);if(!teacher){toast('Formateur introuvable.');return;}
    const list=contractsOf(teacher);
    if(!list.length){printContract(teacher,null);return;}
    const showMoney=!document.body.classList.contains('teachers-limited');
    document.querySelector('#contractTitle').textContent=`Contrats de ${teacher.name}`;
    document.querySelector('#contractList').innerHTML=`<p class="muted">Un contrat par mois, selon les modules programmés pour ce formateur (page « Gérer les modules »).</p><div class="ws-list">${list.map(c=>`<article class="ws-item"><div class="ws-item-head"><strong>${safe(cap(c.label))}</strong><button class="primary small" data-contract-open="${c.key}" data-teacher="${teacher.id}">Ouvrir / imprimer</button></div><div class="ws-meta">du ${shortD(c.start)} au ${shortD(c.end)} · ${c.modules.length} module(s) · ${c.hours} h${showMoney?` · ${money(c.amount)}`:''}${showMoney&&window.cesameTeacherPay?' · '+window.cesameTeacherPay.statusChip(teacher,c.key):''}</div><div class="ws-meta">${c.modules.map(m=>safe(m.name)).join(' · ')}</div></article>`).join('')}</div>`;
    box.classList.remove('hidden');
  };
  window.cesameContracts={contractsOf,monthLabel,cap};
  function printContract(teacher,contract){
    if(!teacher.cni){const cni=window.prompt(`Saisissez le numéro de CNI de ${teacher.name} :`,'');if(cni===null)return;teacher.cni=cni.trim();save();if(typeof syncNow==='function')syncNow();}
    const modules=contract?contract.modules:[];
    const total=modules.reduce((sum,item)=>sum+Number(item.amount||0),0)||(contract?0:Number(teacher.due||0));
    const specs=data.schooling?.specialties||[];
    const labels=[...new Set(modules.map(m=>CesameScope.label(m,specs,'')).filter(Boolean))];
    const specialty={name:labels.length?labels.join(' ; '):CesameScope.label(teacher,specs,'à préciser')};
    const period=contract&&contract.start?`du ${formatDate(contract.start)} au ${formatDate(contract.end||contract.start)}`:'pour la période définie avec le Centre';
    const reference=`CES-FOR-${teacher.id}${contract&&contract.key!=='sans-date'?'-'+contract.key.replace('-',''):''}`;
    const rows=modules.length?modules.map(item=>`<tr><td>${safe(item.name)}</td><td>${item.hours||0} heures</td><td>${money(item.amount||0)}</td></tr>`).join(''):`<tr><td>${safe(teacher.course||'Module à préciser')}</td><td>À préciser</td><td>${money(total)}</td></tr>`;
    const popup=window.open('','_blank','width=860,height=900');
    if(!popup){toast('Autorisez les fenêtres contextuelles pour ouvrir le contrat.');return;}
    popup.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${safe(contract?cap(contract.label):'Contrat')} — ${safe(teacher.name)}</title><style>body{font-family:Arial,sans-serif;color:#142b21;max-width:760px;margin:35px auto;line-height:1.55}h1{text-align:center;font-size:20px;text-transform:uppercase;margin:0}h2{font-size:16px;color:#087e64;margin-top:24px}.head{text-align:center;border-bottom:3px solid #087e64;padding-bottom:16px}.head small{letter-spacing:2px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;background:#f2f8f5;padding:14px;margin:24px 0}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #aebfb6;padding:8px;text-align:left}th{background:#e7f3ec}.sign{display:grid;grid-template-columns:1fr 1fr;gap:80px;margin-top:75px}.sign div{border-top:1px solid #333;text-align:center;padding-top:8px;font-size:13px}@media print{body{margin:20px}}</style></head><body><div class="head"><small>CESAME — CENTRE DE SPÉCIALISATION ET D’APPRENTISSAGE</small><h1>Contrat de prestation pédagogique</h1>${contract&&contract.key!=='sans-date'?`<p style="margin:6px 0 0;font-weight:bold">${safe(cap(monthLabel(contract.key)))}</p>`:''}</div><div class="meta"><div><b>Référence :</b> ${reference}</div><div><b>Date :</b> ${formatDate(new Date().toISOString().slice(0,10))}</div><div><b>Formateur :</b> ${safe(teacher.name)}</div><div><b>CNI :</b> ${safe(teacher.cni||'À compléter')}</div></div><p>Entre le <b>Centre de Spécialisation et d’Apprentissage (CESAME)</b>, ci-après « le Centre », et <b>${safe(teacher.name)}</b>, titulaire de la CNI n° <b>${safe(teacher.cni||'À compléter')}</b>, ci-après « le Formateur », il a été convenu ce qui suit :</p><h2>Article 1 — Objet de la prestation</h2><p>Le Formateur est chargé d’intervenir dans la spécialité <b>${safe(specialty?.name||'à préciser')}</b>, ${period}, selon le programme pédagogique du Centre.</p><h2>Article 2 — Modules confiés</h2><table><thead><tr><th>Module</th><th>Quota horaire</th><th>Rémunération prévue</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="2">Montant total prévisionnel</th><th>${money(total)}</th></tr></tfoot></table><h2>Article 3 — Engagements du Formateur</h2><p>Le Formateur s’engage à assurer les enseignements confiés, respecter les horaires, le règlement intérieur, les exigences pédagogiques et la confidentialité des informations relatives aux apprenants.</p><h2>Article 4 — Rémunération</h2><p>La rémunération est fixée à <b>${money(total)}</b>, sous réserve de la réalisation effective et de la validation des heures et modules prévus. Les modalités de règlement sont arrêtées par le Centre.</p><h2>Article 5 — Fin de prestation</h2><p>Le présent contrat prend fin après l’exécution des modules confiés, sauf prolongation ou rupture anticipée convenue entre les parties.</p><p>Fait à Bertoua, le ${formatDate(new Date().toISOString().slice(0,10))}, en deux exemplaires.</p><div class="sign"><div>Pour le CESAME<br><br>Nom et signature</div><div>Le Formateur<br><br>${safe(teacher.name)}<br>Signature</div></div><script>window.print()<\/script></body></html>`);
    popup.document.close();
  }
})();
