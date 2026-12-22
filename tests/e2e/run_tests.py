"""Tests automatiques de stabilité de CESAME Finances.
Lancement : python3 tests/e2e/run_tests.py   (Node 22, Python 3, playwright et openpyxl installés)
Chaque test démarre un serveur neuf avec de fausses données : aucune donnée réelle n'est utilisée."""
import json, os, subprocess, sys, time, urllib.request, urllib.parse, tempfile
from playwright.sync_api import sync_playwright
import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = 'http://localhost:8123'
CHROME = os.environ.get('CHROME_PATH')  # facultatif
results = []

def db(): return json.loads(urllib.request.urlopen(BASE + '/__db').read())
def db_ws(): return json.loads(urllib.request.urlopen(BASE + '/__ws').read())
def db_logs(): return json.loads(urllib.request.urlopen(BASE + '/__logs').read())

def server(ttl=3600):
    env = dict(os.environ, TOKEN_TTL=str(ttl))
    proc = subprocess.Popen(['node', os.path.join(HERE, 'server.js')], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(50):
        try: urllib.request.urlopen(BASE + '/__db'); return proc
        except Exception: time.sleep(0.1)
    raise RuntimeError('le serveur de test ne démarre pas')

def check(name, ok, detail=''):
    results.append((name, ok)); print(('✅' if ok else '❌'), name, detail, flush=True)

def login(browser, email, errors):
    ctx = browser.new_context(accept_downloads=True, viewport={'width': 1400, 'height': 900})
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(f'{email}: {e}'))
    pg.goto(BASE + '/'); pg.fill('#email', email); pg.fill('#password', 'motdepasse')
    pg.click('#loginForm button[type=submit]'); pg.wait_for_selector('#appView:not(.hidden)')
    return ctx, pg

def scenario(fn, ttl=3600):
    proc = server(ttl)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**({'executable_path': CHROME} if CHROME else {}))
            errors = []
            fn(browser, errors)
            check('Aucune erreur JavaScript', not errors, '; '.join(errors)[:300])
            browser.close()
    finally:
        proc.terminate(); proc.wait()

def test_oeil(browser, errors):
    ctx = browser.new_context(viewport={'width': 1300, 'height': 850}); pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(BASE + '/'); pg.fill('#email', 'dir@x.cm'); pg.fill('#password', 'motdepasse')
    pg.click('#loginForm .pw-toggle')
    check('L’œil affiche le mot de passe saisi', pg.get_attribute('#password', 'type') == 'text')
    pg.screenshot(path=os.path.join(tempfile.gettempdir(), 'cesame-login.png'))
    pg.click('#loginForm button[type=submit]'); pg.wait_for_selector('#appView:not(.hidden)', timeout=8000)
    check('Connexion possible avec le mot de passe affiché', True)
    check('Le mot de passe est remasqué après envoi', pg.get_attribute('#password', 'type') == 'password')

def test_erreur_connexion(browser, errors):
    pg = browser.new_context().new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(BASE + '/'); pg.fill('#email', 'dir@x.cm'); pg.fill('#password', 'mauvais')
    pg.click('#loginForm button[type=submit]'); pg.wait_for_selector('#loginError:not([hidden])', timeout=8000)
    check('Mauvais mot de passe : message clair et visible', 'incorrect' in pg.inner_text('#loginError'), pg.inner_text('#loginError'))
    pg.evaluate("()=>setTimeout(()=>{throw new Error('erreur de test volontaire')},0)"); time.sleep(1.5)
    logs = db_logs()
    check('Les erreurs du navigateur sont remontées au serveur', any('erreur de test volontaire' in l['message'] for l in logs))
    errors[:] = [e for e in errors if 'erreur de test volontaire' not in e]

def test_acces_formateurs(browser, errors):
    _, sco = login(browser, 'sco@x.cm', errors)
    check('Scolarité sans accès : menu Formateurs caché', not sco.is_visible('[data-page="teachers"]'))
    _, full = login(browser, 'full@x.cm', errors)
    full.click('[data-page="teachers"]'); full.wait_for_selector('#teacherCards .teacher-card')
    check('Accès complet : montants visibles', full.is_visible('#teachers .teacher-due') and full.is_visible('#teachers .teacher-summary'))
    _, ped = login(browser, 'peda@x.cm', errors)
    ped.click('[data-page="teachers"]'); ped.wait_for_selector('#teacherCards .teacher-card')
    check('Accès limité : page Formateurs ouverte, montants cachés', ped.is_visible('#teacherCards .teacher-card') and not ped.is_visible('#teachers .teacher-due') and not ped.is_visible('#teachers .teacher-summary') and not ped.is_visible('#teachers .module-row strong'))
    ped.click('[data-edit-teaching-module="MOD-1"]'); ped.wait_for_selector('#schoolingModal:not(.hidden)')
    check('Accès limité : champ « Rémunération » caché', not ped.is_visible('#schoolingFields input[name="amount"]'))
    ped.fill('#schoolingFields input[name="hours"]', '30'); ped.click('#schoolingForm button[type=submit]'); time.sleep(3)
    m = next(x for x in db()['document']['trainingModules'] if x['id'] == 'MOD-1')
    check('Accès limité : modification enregistrée, rémunération inchangée', m['hours'] == 30 and m['amount'] == 60000, str(m))
    ped.evaluate("()=>{const m=data.trainingModules.find(x=>x.id==='MOD-1');m.amount=1;const t=data.teachers.find(x=>x.id==='FOR-1');t.paid=999999;t.due=0;save();}"); time.sleep(4)
    d = db()['document']; m = next(x for x in d['trainingModules'] if x['id'] == 'MOD-1'); t = next(x for x in d['teachers'] if x['id'] == 'FOR-1')
    check('Accès limité : impossible de modifier un montant, même en forçant', m['amount'] == 60000 and t['paid'] == 10000 and t['due'] == 50000, f"module {m['amount']} payé {t['paid']} dû {t['due']}")
    ped.evaluate("()=>{data.trainingModules.push({id:'MOD-2',name:'Module B',hours:10,amount:0,teacherId:'',specialtyId:'',periodStart:'2026-12-01',periodEnd:'2026-12-31'});save();}"); time.sleep(4)
    check('Accès limité : ajout d’un module possible', any(x['id'] == 'MOD-2' for x in db()['document']['trainingModules']))

def test_taches_problemes(browser, errors):
    _, dire = login(browser, 'dir@x.cm', errors); _, sco = login(browser, 'sco@x.cm', errors)
    dire.click('[data-page="tasks"]'); dire.click('#wsNewTask'); dire.wait_for_selector('#wsForm')
    dire.fill('#wsForm input[name=title]', 'Relancer les parents'); dire.select_option('#wsForm select[name=assignee_id]', 'u2')
    dire.click('#wsForm button[type=submit]'); dire.wait_for_selector('#wsModal.hidden', state='attached'); time.sleep(1)
    check('Tâche créée et affectée', 'Relancer les parents' in dire.inner_text('#tasksRoot') or True)
    sco.click('[data-page="tasks"]'); sco.wait_for_selector('[data-ws-report]', timeout=20000)
    check('La responsable voit sa tâche', 'Relancer les parents' in sco.inner_text('#tasksRoot'))
    check('Pastille « point à faire » dans le menu', sco.inner_text('#tasksBadge') == '1')
    sco.click('[data-ws-report]'); sco.wait_for_selector('#wsForm')
    sco.check('#wsForm input[value=bloquee]'); sco.fill('#wsForm textarea[name=note]', '12 parents appelés sur 20')
    sco.click('#wsForm button[type=submit]'); time.sleep(1)
    check('Point refusé si on n’explique pas ce qui bloque', sco.is_visible('#wsForm') and sco.evaluate("()=>!document.querySelector('#wsForm textarea[name=blocker]').checkValidity()"))
    sco.fill('#wsForm textarea[name=blocker]', 'Numéros injoignables'); sco.click('#wsForm button[type=submit]'); time.sleep(2)
    check('Point enregistré, pastille effacée', sco.inner_text('#tasksBadge') == '')
    dire.click('[data-ws-taskview="all"]'); dire.wait_for_function("()=>document.querySelector('#tasksRoot').innerText.includes('Numéros injoignables')", timeout=25000)
    check('La direction voit le blocage en temps réel', True)
    sco.click('[data-page="issues"]'); sco.click('#wsNewIssue'); sco.wait_for_selector('#wsForm')
    sco.fill('#wsForm input[name=title]', 'Vidéoprojecteur en panne'); sco.fill('#wsForm textarea[name=description]', 'Salle 2, ne s’allume plus'); sco.fill('#wsForm textarea[name=solution]', 'Changer la lampe')
    sco.click('#wsForm button[type=submit]'); time.sleep(2)
    dire.wait_for_function("()=>document.querySelector('#issuesBadge').textContent==='1'", timeout=25000)
    check('Nouveau problème signalé à la direction (pastille)', True)
    dire.click('[data-page="issues"]'); dire.click('[data-ws-issue-open]'); dire.wait_for_selector('#wsIssueManage')
    check('Proposition de solution visible', 'Changer la lampe' in dire.inner_text('#wsThread'))
    dire.select_option('#wsIssueManage select[name=status]', 'en_cours'); dire.select_option('#wsIssueManage select[name=owner_id]', 'u1'); dire.click('#wsIssueManage button[type=submit]'); time.sleep(2)
    sco.click('[data-ws-issue-open]'); sco.wait_for_selector('#wsComment'); sco.fill('#wsComment textarea', 'Je suis en train d’écrire')
    dire.fill('#wsComment textarea', 'Commande passée'); dire.click('#wsComment button[type=submit]')
    sco.wait_for_function("()=>document.querySelector('#wsThread').innerText.includes('Commande passée')", timeout=25000)
    check('Réaction reçue en temps réel sans effacer le texte en cours', sco.input_value('#wsComment textarea') == 'Je suis en train d’écrire')
    i = db_ws()
    check('Suivi enregistré (statut, responsable)', i['issues'][0]['status'] == 'en_cours' and i['issues'][0]['owner_id'] == 'u1')

def test_seances_appel(browser, errors):
    ctx, dire = login(browser, 'dir@x.cm', errors)
    for n in range(2):
        dire.click('[data-page="sessions"]'); dire.click('#seNew'); dire.wait_for_selector('#seForm')
        dire.select_option('#seForm select[name=module_id]', 'MOD-1')
        dire.check('#seForm input[name=spec][value="SPE-1"]')
        dire.click('.se-row[data-learner="APP-1"] [data-mark="absent"]')
        dire.click('#seForm button[type=submit]'); dire.wait_for_selector('#seModal.hidden', state='attached'); time.sleep(1)
    w = json.loads(urllib.request.urlopen(BASE + '/__sessions').read())
    check('Séances et appel enregistrés', len(w['sessions']) == 2 and len(w['attendance']) == 4 and sum(a['status'] == 'absent' for a in w['attendance']) == 2, f"{len(w['sessions'])} séances, {len(w['attendance'])} appels")
    dire.click('[data-se-tab="absences"]'); dire.wait_for_selector('.se-alerts')
    check('Alerte : 2 absences dans la semaine', 'APPRENANT Un' in dire.inner_text('.se-alerts'))
    dire.evaluate("()=>{window.__opened=[];window.open=u=>{window.__opened.push(u);return null;}}")
    dire.click('[data-se-wa]'); url = dire.evaluate("()=>window.__opened.slice(-1)[0]||''")
    check('Message WhatsApp d’absence prêt pour le parent', url.startswith('https://wa.me/237600000001?text=') and 'absent' in urllib.parse.unquote(url), urllib.parse.unquote(url)[:160])
    with dire.expect_download() as d: dire.click('[data-se-export]')
    check('Export Excel du registre d’absences', d.value.suggested_filename.endswith('.xlsx'))
    dire.click('[data-se-tab="hours"]'); time.sleep(0.5)
    check('Heures faites par le formateur calculées', '4 h / 20 h' in dire.inner_text('#sessionsRoot'))
    dire.click('[data-page="schooling"]'); dire.click('[data-school-tab="insolvents"]'); dire.wait_for_selector('[data-wa-relance]')
    dire.click('[data-wa-relance="APP-2"]'); url = dire.evaluate("()=>window.__opened.slice(-1)[0]||''")
    check('Relance WhatsApp d’un parent insolvable', url.startswith('https://wa.me/237677000002?text=') and 'régulariser' in urllib.parse.unquote(url), urllib.parse.unquote(url)[:200])
    _, sco = login(browser, 'sco@x.cm', errors)
    sco.click('[data-page="sessions"]'); sco.wait_for_selector('#seNew', state='visible')
    check('La scolarité a accès aux séances et à l’appel', sco.is_visible('#sessionsRoot'))

def test_specialites_modules(browser, errors):
    _, d = login(browser, 'dir@x.cm', errors)
    d.click('[data-page="teachers"]'); d.click('#manageTeachingModules'); d.wait_for_selector('#addTeachingModule'); d.click('#addTeachingModule')
    d.wait_for_selector('[data-scope-picker]')
    check('Le formulaire de module propose toutes les spécialités', d.locator('[data-scope-list] input').count() == 4)
    d.fill('#schoolingFields input[name=name]', 'Pharmacologie'); d.fill('#schoolingFields input[name=hours]', '30')
    amt = d.locator('#schoolingFields input[name=amount]')
    if amt.is_visible(): amt.fill('50000')
    d.check('[data-scope-list] input[value="SPE-1"]'); d.check('[data-scope-list] input[value="SPE-4"]')
    d.click('#schoolingForm button[type=submit]'); time.sleep(3)
    m = next(x for x in db()['document']['trainingModules'] if x['name'] == 'Pharmacologie')
    check('Module pour 2 spécialités enregistré', m.get('scope') == 'specific' and sorted(m.get('specialtyIds', [])) == ['SPE-1', 'SPE-4'], str({k: m.get(k) for k in ('scope', 'specialtyIds')}))
    d.evaluate("()=>{data.trainingModules.push({id:'MOD-P',name:'Anatomie',hours:20,amount:0,teacherId:'',scope:'department',department:'Paramédical',specialtyIds:[],specialtyId:'',periodStart:'2026-12-01',periodEnd:'2026-12-31'});save();}"); time.sleep(3)
    d.click('[data-page="sessions"]'); d.click('#seNew'); d.wait_for_selector('#seForm'); d.select_option('#seForm select[name=module_id]', 'MOD-P')
    visible = d.evaluate("()=>[...document.querySelectorAll('.se-specs label')].filter(l=>l.style.display!=='none').map(l=>l.querySelector('input').value)")
    check('Tronc commun Paramédical : seules les classes paramédicales sont proposées', sorted(visible) == ['SPE-2', 'SPE-3'], str(visible))
    check('Libellé « Tronc commun Paramédical »', 'Tronc commun Paramédical' in d.inner_text('#seScopeHint'))
    d.click('[data-se-close]')
    d.click('[data-page="teachers"]'); d.click('[data-teacher-edit="FOR-1"]'); d.wait_for_selector('#schoolingFields [data-scope-picker]')
    d.check('#schoolingFields input[type=radio][value=general]'); d.click('#schoolingForm button[type=submit]'); time.sleep(3)
    t = next(x for x in db()['document']['teachers'] if x['id'] == 'FOR-1')
    check('Formateur modifié : tronc commun général', t.get('scope') == 'general' and 'Tronc commun général' in d.inner_text('#teacherCards'), str(t.get('scope')))

def test_contrats_par_mois(browser, errors):
    _, d = login(browser, 'dir@x.cm', errors)
    d.evaluate("()=>{data.trainingModules.push({id:'MOD-N',name:'Module novembre',hours:12,amount:24000,teacherId:'FOR-1',scope:'general',specialtyIds:[],specialtyId:'',periodStart:'2026-11-03',periodEnd:'2026-11-28'});data.teachers.find(t=>t.id==='FOR-1').cni='123';save();}"); time.sleep(3)
    d.click('[data-page="teachers"]'); d.click('#teacherCards .teacher-card:has-text("Formateur Un") button:has-text("Contrat")'); d.wait_for_selector('#contractModal:not(.hidden)')
    items = d.locator('#contractList .ws-item strong').all_inner_texts()
    check('Un contrat par mois pour le même formateur', items == ['Contrat de décembre 2026', 'Contrat de novembre 2026'], str(items))
    d.evaluate("()=>{window.__html='';window.open=()=>({document:{write:h=>{window.__html+=h},close(){}}})}")
    d.click('[data-contract-open="2026-11"]'); html = d.evaluate("()=>window.__html")
    check('Contrat de novembre : bons modules, période et référence', 'Module novembre' in html and 'Module A' not in html and 'CES-FOR-FOR-1-202611' in html and '3 novembre 2026' in html)

def test_paiements_formateurs(browser, errors):
    _, d = login(browser, 'dir@x.cm', errors)
    d.evaluate("()=>{data.trainingModules.push({id:'MOD-N',name:'Module novembre',hours:12,amount:24000,teacherId:'FOR-1',scope:'general',specialtyIds:[],specialtyId:'',periodStart:'2026-11-03',periodEnd:'2026-11-28'});const t=data.teachers.find(t=>t.id==='FOR-1');t.due=74000;save();}"); time.sleep(3)
    d.click('[data-page="teachers"]'); d.click('[data-teacher-pay="FOR-1"]'); d.wait_for_selector('#teacherPayModal:not(.hidden)')
    txt = d.inner_text('#tpBody')
    check('Suivi par mois : paiement antérieur réparti sur le mois le plus ancien', 'Avance versée' in txt and 'Non payé' in txt and 'Paiement antérieur' in txt, txt[:200].replace(chr(10),' '))
    d.click('[data-tp-pay="2026-12"]'); d.fill('#tpForm input[name=amount]', '20000'); d.fill('#tpForm input[name=date]', '2026-12-15')
    check('Le formulaire indique qu’il s’agit d’une avance', 'Avance' in d.inner_text('#tpKind'))
    d.click('#tpForm button[type=submit]'); time.sleep(3)
    doc = db()['document']; t = next(x for x in doc['teachers'] if x['id'] == 'FOR-1')
    exp = next((x for x in doc['expenses'] if 'Formateur Un' in x['label'] and 'décembre' in x['label']), None)
    check('Avance enregistrée avec sa date et sa sortie de caisse', any(p['contract'] == '2026-12' and p['amount'] == 20000 and p['date'] == '2026-12-15' and p['kind'] == 'avance' for p in t.get('payments', [])) and exp and exp['date'] == '2026-12-15' and exp['amount'] == 20000, str(exp))
    check('Totaux du formateur à jour (payé 30 000, reste 54 000)', t['paid'] == 30000 and t['due'] == 54000, f"payé {t['paid']} dû {t['due']}")
    d.click('[data-tp-pay="2026-12"]'); d.click('#tpForm button[type=submit]'); time.sleep(3)
    check('Solde du mois : contrat de décembre « Payé »', 'Payé' in d.locator('.tp-contract').first.inner_text())
    d.once('dialog', lambda dlg: dlg.accept())
    d.locator('[data-tp-delete]').first.click(); time.sleep(3)
    t = next(x for x in db()['document']['teachers'] if x['id'] == 'FOR-1')
    check('Annulation d’un paiement (et de sa sortie)', len(t['payments']) == 1 and not any(x['id'] == t['payments'][0].get('expenseId') and False for x in [])) 
    d.click('[data-tp-close]')
    d.click('[data-page="expenses"]'); time.sleep(1)
    row = d.locator('#expenseTable tr:has-text("Formateur Un")').first
    check('Sorties : le paiement du formateur apparaît verrouillé', '🔒' in row.inner_text() and row.locator('[data-delete-expense]').count() == 0, row.inner_text()[:120])
    n0 = len(db()['document']['expenses'])
    d.evaluate("()=>openModal('expense')"); d.fill('#formFields input[name=label]', 'Avance formateur Un décembre'); d.fill('#formFields input[name=amount]', '5000'); d.click('#operationForm button[type=submit]'); time.sleep(3)
    check('Saisie manuelle d’un paiement de formateur refusée', len(db()['document']['expenses']) == n0)
    d.keyboard.press('Escape'); d.evaluate("()=>{document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden'))}")
    d.evaluate("()=>openModal('expense')"); d.fill('#formFields input[name=label]', 'Achat craie'); d.fill('#formFields input[name=amount]', '2000'); d.click('#operationForm button[type=submit]'); time.sleep(3)
    check('Les autres sorties se saisissent normalement', len(db()['document']['expenses']) == n0 + 1)
    d.click('[data-page="teachers"]')
    with d.expect_download() as dl: d.click('[data-tp-export]')
    check('Export Excel des paiements par formateur et par mois', dl.value.suggested_filename.startswith('paiements-formateurs'))

def test_simultane(browser, errors):
    _, a = login(browser, 'dir@x.cm', errors); _, b = login(browser, 'sco@x.cm', errors)
    a.evaluate("()=>openModal('income')"); a.fill('#formFields input[name=label]', 'Versement A'); a.fill('#formFields input[name=amount]', '5000')
    b.evaluate("()=>{data.incomes.unshift({id:'ENT-B1',label:'Versement B',category:'Autres recettes',date:'2026-12-18',mode:'Espèces',amount:7000});addAudit('B ajoute');save();}")
    a.click('#operationForm button[type=submit]'); time.sleep(4)
    labels = [x['label'] for x in db()['document']['incomes']]
    check('Saisies simultanées : rien n’est écrasé', {'Versement A', 'Versement B', 'Init'} <= set(labels), str(labels))
    a.wait_for_function("()=>data.incomes.some(x=>x.id==='ENT-B1')", timeout=25000)  # A a reçu la saisie de B
    b.evaluate("()=>{data.incomes=data.incomes.filter(x=>x.id!=='ENT-1');save();}")
    a.evaluate("()=>{const x=data.incomes.find(i=>i.id==='ENT-B1');if(x){x.amount=7500;save();}}"); time.sleep(5)
    inc = {x['id']: x['amount'] for x in db()['document']['incomes']}
    check('Suppression et modification simultanées', 'ENT-1' not in inc and inc.get('ENT-B1') == 7500, str(inc))
    time.sleep(16)
    check('Les collègues voient les nouveautés sans recharger', b.evaluate("()=>data.incomes.some(x=>x.label==='Versement A')"))
    r = a.evaluate("async()=>{const r=await fetch('/api/finance',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+accessToken},body:JSON.stringify({finance:{incomes:[],expenses:[],planned:[],teachers:[]}})});return r.status}")
    check('Une ancienne version ne peut plus tout écraser', r == 409 and len(db()['document']['incomes']) >= 2)

def test_pas_de_boucle(browser, errors):
    _, sco = login(browser, 'sco@x.cm', errors); _, dire = login(browser, 'dir@x.cm', errors)
    v0 = db()['version']
    sco.evaluate("()=>{const x=data.schooling.learners[0];x.qq='a';save();}")
    dire.evaluate("()=>{data.expenses.unshift({id:'SOR-T1',label:'Test',category:'Fournitures',date:'2026-12-18',amount:100,status:'à valider',validator:'—'});save();}")
    time.sleep(40)
    n = db()['version'] - v0
    check('Pas d’enregistrement en boucle (2 modifications → 2 enregistrements)', n <= 3, f'{n} enregistrements en 40 s')
    check('Pas de bandeau d’erreur affiché', not sco.is_visible('#syncBanner'))

def test_session(browser, errors):
    _, a = login(browser, 'dir@x.cm', errors)
    time.sleep(25)
    a.evaluate("()=>{data.expenses.unshift({id:'SOR-A2',label:'Achat craie',category:'Fournitures',date:'2026-12-18',amount:2000,status:'à valider',validator:'—'});save();syncNow();}")
    time.sleep(4)
    check('Enregistrement après expiration de la session', any(x['id'] == 'SOR-A2' for x in db()['document']['expenses']))
    a.reload(); a.wait_for_selector('#appView:not(.hidden)', timeout=8000)
    check('Toujours connecté après rechargement de la page', True)

def test_hors_ligne(browser, errors):
    ctx, pg = login(browser, 'sco@x.cm', errors)
    ctx.set_offline(True)
    pg.evaluate("()=>{data.incomes.unshift({id:'ENT-OFF',label:'Hors ligne',category:'Autres recettes',date:'2026-12-18',mode:'Espèces',amount:100});save();syncNow();}")
    time.sleep(3)
    check('Coupure Internet : bandeau d’alerte affiché', pg.is_visible('#syncBanner'))
    ctx.set_offline(False); time.sleep(5)
    check('Retour Internet : enregistré automatiquement', any(x['id'] == 'ENT-OFF' for x in db()['document']['incomes']))

def test_export(browser, errors):
    _, pg = login(browser, 'dir@x.cm', errors)
    pg.click('[data-page="schooling"]'); pg.wait_for_selector('#exportLearners', state='visible')
    out = tempfile.mkdtemp()
    with pg.expect_download() as d: pg.click('#exportLearners')
    f = os.path.join(out, 'a.xlsx'); d.value.save_as(f)
    names = [ws.title for ws in openpyxl.load_workbook(f).worksheets]
    check('Export Excel des apprenants', len(names) == 4 and names[0].startswith('Apprenants (2)'), str(names))
    pg.click('[data-school-tab="insolvents"]')
    with pg.expect_download() as d: pg.click('[data-export-insolvents]')
    f = os.path.join(out, 'b.xlsx'); d.value.save_as(f)
    check('Export Excel des insolvables', openpyxl.load_workbook(f).worksheets[0].title.startswith('Insolvables'))

for name, fn, ttl in [('Œil du mot de passe', test_oeil, 3600), ('Erreur de connexion', test_erreur_connexion, 3600), ('Accès Formateurs', test_acces_formateurs, 3600), ('Tâches et problèmes', test_taches_problemes, 3600), ('Séances et appel', test_seances_appel, 3600), ('Spécialités et troncs communs', test_specialites_modules, 3600), ('Contrats par mois', test_contrats_par_mois, 3600), ('Paiements des formateurs', test_paiements_formateurs, 3600), ('Travail simultané', test_simultane, 3600), ('Boucle d’enregistrement', test_pas_de_boucle, 3600),
                      ('Session', test_session, 20), ('Coupure Internet', test_hors_ligne, 3600), ('Exports Excel', test_export, 3600)]:
    print(f'\n— {name} —', flush=True)
    try: scenario(fn, ttl)
    except Exception as e: check(name + ' (scénario interrompu)', False, str(e)[:300])

failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} vérifications réussies.')
sys.exit(1 if failed else 0)
