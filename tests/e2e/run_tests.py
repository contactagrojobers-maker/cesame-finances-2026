"""Tests automatiques de stabilité de CESAME Finances.
Lancement : python3 tests/e2e/run_tests.py   (Node 22, Python 3, playwright et openpyxl installés)
Chaque test démarre un serveur neuf avec de fausses données : aucune donnée réelle n'est utilisée."""
import json, os, subprocess, sys, time, urllib.request, tempfile
from playwright.sync_api import sync_playwright
import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = 'http://localhost:8123'
CHROME = os.environ.get('CHROME_PATH')  # facultatif
results = []

def db(): return json.loads(urllib.request.urlopen(BASE + '/__db').read())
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

for name, fn, ttl in [('Œil du mot de passe', test_oeil, 3600), ('Erreur de connexion', test_erreur_connexion, 3600), ('Accès Formateurs', test_acces_formateurs, 3600), ('Travail simultané', test_simultane, 3600), ('Boucle d’enregistrement', test_pas_de_boucle, 3600),
                      ('Session', test_session, 20), ('Coupure Internet', test_hors_ligne, 3600), ('Exports Excel', test_export, 3600)]:
    print(f'\n— {name} —', flush=True)
    try: scenario(fn, ttl)
    except Exception as e: check(name + ' (scénario interrompu)', False, str(e)[:300])

failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} vérifications réussies.')
sys.exit(1 if failed else 0)
