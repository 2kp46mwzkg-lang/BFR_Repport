"""Tests automatiques de l'application « Fiche d'intervention SAV ».

Ils ouvrent l'application construite (docs/) dans un vrai navigateur (Chromium,
format téléphone) et rejouent les gestes du terrain : identité, intervention,
évènements avec photos, pièce, signature, rapport PDF et Word, historique…

Lancement (après `python build.py --sans-liste`) :
    pip install playwright pypdf
    python -m playwright install --with-deps chromium
    python tests/test_appli.py

Code de sortie 0 = tout est bon ; 1 = au moins un test a échoué (la GitHub
Action ne publie alors pas la nouvelle version).
"""
import asyncio
import base64
import functools
import html
import http.server
import io
import json
import os
import re
import sys
import threading
import traceback
import zipfile

from playwright.async_api import async_playwright
from pypdf import PdfReader

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.environ.get('BFR_SITE') or os.path.join(RACINE, 'docs')
PHOTOS = os.path.join(RACINE, 'tests', 'photos')
SORTIE = os.path.join(RACINE, 'tests', 'resultats')

# Clique tout seul « Confirmer » dans les boîtes de dialogue intégrées de l'appli.
AUTO_CONFIRMATION = """
setInterval(function () {
  var b = document.querySelector && document.querySelector('.dlg-fond [data-r="oui"]');
  if (b && !b.dataset.auto) { b.dataset.auto = '1'; setTimeout(function () { b.click(); }, 60); }
}, 100);
"""


# --------------------------------------------------------------------------
# Serveur web local sur docs/
# --------------------------------------------------------------------------
def demarrer_serveur():
    class Silencieux(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    gestion = functools.partial(Silencieux, directory=SITE)
    serveur = http.server.ThreadingHTTPServer(('127.0.0.1', 0), gestion)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    return serveur, 'http://127.0.0.1:%d/' % serveur.server_address[1]


# --------------------------------------------------------------------------
# Gestes de base
# --------------------------------------------------------------------------
class Telephone:
    """Un téléphone neuf (contexte de navigateur vierge) avec l'appli ouverte."""

    def __init__(self, navigateur, adresse):
        self.navigateur, self.adresse = navigateur, adresse
        self.erreurs, self.dialogues_natifs = [], []

    async def ouvrir(self):
        self.ctx = await self.navigateur.new_context(
            viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
            locale='fr-FR', accept_downloads=True)
        await self.ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort())
        await self.ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())
        await self.ctx.add_init_script(AUTO_CONFIRMATION)
        self.pg = await self.ctx.new_page()
        self.pg.on('pageerror', lambda e: self.erreurs.append(str(e)))
        self.pg.on('dialog', lambda d: (self.dialogues_natifs.append(d.message), asyncio.ensure_future(d.dismiss())))
        await self.pg.goto(self.adresse, wait_until='networkidle')
        return self

    async def fermer(self):
        await self.ctx.close()

    async def fermer_feuilles(self):
        await self.pg.evaluate('() => document.querySelectorAll(".sheet").forEach(s => s.remove())')

    async def identite(self, prenom='René', nom='TEST'):
        pg = self.pg
        await pg.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
        await pg.fill('[data-sk="technicien.prenom"]', prenom)
        await pg.fill('[data-sk="technicien.nom"]', nom)
        await pg.click('.sheet.open [data-a="ok"]')
        await pg.wait_for_timeout(500)

    async def menu(self, action):
        await self.fermer_feuilles()
        await self.pg.click('#btnMenu')
        await self.pg.wait_for_timeout(300)
        await self.pg.click('.sheet.open [data-a="%s"]' % action)
        await self.pg.wait_for_timeout(600)

    async def client(self, nom='ACME Industrie'):
        pg = self.pg
        await self.fermer_feuilles()
        await pg.click('[data-a="editer-client"] >> nth=0')
        await pg.wait_for_timeout(400)
        await pg.fill('#cliRecherche', nom)
        for cle, val in {'client.contact': 'M. Rivière', 'client.email': 'contact@exemple.fr',
                         'machine.designation': 'Presse 120 T', 'machine.serie': 'SN-0387'}.items():
            await pg.fill('.sheet.open [data-fk="%s"]' % cle, val)
        await pg.click('.sheet.open [data-a="ok"]')
        await pg.wait_for_timeout(400)
        await self.fermer_feuilles()

    async def evenement(self, texte, photos=(), categorie=None, nature=None, resultat=None, corrige=False):
        """Ajoute un évènement. nature : 'travail' ou 'constat' (sinon celle proposée
        par l'appli ; une catégorie donnée implique un constat)."""
        pg = self.pg
        if nature is None and categorie is not None:
            nature = 'constat'
        await self.fermer_feuilles()
        await pg.click('#btnAjouter')
        await pg.wait_for_timeout(300)
        if nature:
            await pg.click('[data-nature="%s"]' % nature)
            await pg.wait_for_timeout(150)
        await pg.click('[data-domaine] >> nth=0')
        await pg.wait_for_timeout(200)
        await pg.fill('#evTexte', texte)
        await pg.click('.assistant-nav [data-a="suivant"]')
        await pg.wait_for_timeout(300)
        if photos:
            async with pg.expect_file_chooser() as fc:
                await pg.click('[data-a="photo-lib"]')
            await (await fc.value).set_files([os.path.join(PHOTOS, p) for p in photos])
            for _ in photos:   # l'éditeur d'annotation s'ouvre pour chaque photo
                await pg.wait_for_selector('[data-a="valider"]:visible', timeout=10000)
                await pg.click('[data-a="valider"]:visible')
                await pg.wait_for_timeout(500)
        await pg.click('.assistant-nav [data-a="suivant"]')
        await pg.wait_for_timeout(200)
        if resultat and await pg.query_selector('[data-resultat="%s"]' % resultat):
            await pg.click('[data-resultat="%s"]' % resultat)
            await pg.wait_for_timeout(200)
        if corrige and await pg.query_selector('#evCorrige'):
            await pg.check('#evCorrige')
            await pg.wait_for_timeout(100)
        cats = await pg.query_selector_all('[data-categorie]')
        if cats and categorie is not None:
            await cats[min(categorie, len(cats) - 1)].click()
            await pg.wait_for_timeout(200)
        if await pg.query_selector('.assistant-bar'):
            await pg.click('.assistant-bar [data-a="enregistrer"]')
        await pg.wait_for_timeout(500)

    async def images_affichees(self):
        return await self.pg.evaluate(
            '() => [...document.images].filter(i => i.src.startsWith("data:image/jpeg")).length')

    async def rapport_stocke(self):
        return await self.pg.evaluate('() => JSON.parse(localStorage["sav3.rapport"] || "{}")')

    async def telecharger(self, selecteur):
        async with self.pg.expect_download(timeout=30000) as dl:
            await self.pg.click(selecteur)
        d = await dl.value
        os.makedirs(SORTIE, exist_ok=True)
        chemin = os.path.join(SORTIE, d.suggested_filename)
        await d.save_as(chemin)
        return chemin


def verifier(condition, message):
    if not condition:
        raise AssertionError(message)


# --------------------------------------------------------------------------
# Tests
# --------------------------------------------------------------------------
async def test_identite_et_numeros(nav, adresse):
    """On ne démarre pas sans nom ; numéro = initiales-AAMMJJ-NN, unique."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await pg.wait_for_selector('.sheet.open', timeout=8000)
    await pg.click('.sheet.open [data-a="fermer"]')          # « Plus tard »
    await pg.wait_for_timeout(400)
    await pg.click('[data-a="chrono-demarrer"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.query_selector('.sheet.open [data-sk="technicien.code"]'),
             'la fiche « Mes informations » doit s\'ouvrir avant de démarrer')
    verifier(not await pg.query_selector('[data-a="chrono-pause"]'), 'le chrono ne doit pas démarrer sans nom')
    await t.identite()
    verifier(await pg.query_selector('[data-a="chrono-pause"]'), 'le chrono doit démarrer après l\'identité')
    await pg.wait_for_timeout(1000)
    n1 = (await t.rapport_stocke()).get('numero', '')
    verifier(re.match(r'^RT-\d{6}-01$', n1), 'numéro attendu RT-AAMMJJ-01, obtenu %r' % n1)
    await t.evenement('Premier constat')
    await t.menu('nouveau')
    n2 = (await t.rapport_stocke()).get('numero', '')
    verifier(n2 == n1[:-2] + '02', 'nouvelle intervention : %r attendu, %r obtenu' % (n1[:-2] + '02', n2))
    await t.fermer()
    return t


async def test_photos_conservees(nav, adresse):
    """Les photos des rapports de l'historique reviennent à la réouverture."""
    t = await Telephone(nav, adresse).ouvrir()
    await t.identite()
    for k in range(3):
        await t.evenement('Rapport %d' % k, ['paysage-1.jpg', 'portrait.jpg'])
        if k < 2:
            await t.menu('nouveau')
    await t.pg.reload(wait_until='networkidle')
    await t.pg.wait_for_timeout(1500)
    await t.fermer_feuilles()
    verifier(await t.images_affichees() >= 2, 'photos du rapport en cours absentes après rechargement')
    for k in range(3):
        await t.menu('historique')
        boutons = await t.pg.query_selector_all('[data-ouvrir]')
        verifier(len(boutons) == 3, '3 rapports attendus dans l\'historique, %d trouvés' % len(boutons))
        await boutons[k].click()
        await t.pg.wait_for_timeout(1500)
        verifier(await t.images_affichees() >= 2, 'rapport %d rouvert sans ses photos' % k)
    # l'enregistrement en base est léger (images rangées à part)
    tailles = await t.pg.evaluate('''() => new Promise(res => {
      const q = indexedDB.open("bfr_sav_v3");
      q.onsuccess = () => { const rq = q.result.transaction(["rapports"]).objectStore("rapports").getAll();
        rq.onsuccess = () => res(rq.result.map(r => JSON.stringify(r).length)); };
    })''')
    verifier(tailles and max(tailles) < 100000, 'rapports en base trop lourds (photos non séparées) : %s' % tailles)
    # copie de secours de l'historique (localStorage) sans les photos : elle ne remplit plus les 5 Mo
    await t.pg.wait_for_timeout(1200)
    photos_locales = await t.pg.evaluate('''() => (localStorage["sav3.rapports"] || "").split("data:image/jpeg").length - 1''')
    verifier(photos_locales == 0, 'l\'historique du localStorage contient encore %d photo(s)' % photos_locales)
    await t.fermer()
    return t


async def test_rapport_pdf_et_word(nav, adresse):
    """Rapport complet : numérotation continue, mise en page selon les photos, Word valide."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    await t.evenement('Courroie détendue, sans photo.', [], 0)
    await t.evenement('Fuite sur le vérin, une photo.', ['paysage-1.jpg'], 0)
    await t.evenement('Carter fissuré, deux photos.', ['paysage-2.jpg', 'portrait.jpg'], 1)
    # pièce rattachée à la machine, avec sa photo
    await t.fermer_feuilles()
    await pg.click('#btnAjouterPiece')
    await pg.wait_for_timeout(300)
    await pg.fill('#pcDenom', 'Joint de vérin')
    await pg.fill('#pcRef', 'JV-42')
    await pg.set_input_files('#pcPhotoGal', os.path.join(PHOTOS, 'portrait.jpg'))
    await pg.wait_for_timeout(1200)
    await pg.click('[data-a="sauvegarder-piece"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.query_selector('#cardPieces img'), 'la photo de la pièce n\'apparaît pas dans l\'écran')
    await pg.select_option('[data-k="travauxTermines"]', 'Partiellement')
    await pg.wait_for_timeout(1000)
    chemin_docx = await t.telecharger('[data-a="word"] >> visible=true >> nth=0')
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')   # confirmations auto
    await pg.wait_for_selector('[data-a="dl"]', timeout=30000)
    chemin_pdf = await t.telecharger('[data-a="dl"] >> visible=true')
    # « Travaux terminés » survit à la correction automatique faite à la soumission
    await pg.wait_for_timeout(1000)
    verifier((await t.rapport_stocke()).get('travauxTermines') == 'Partiellement',
             'Travaux terminés modifié à la soumission : %r' % (await t.rapport_stocke()).get('travauxTermines'))
    await t.fermer_feuilles()
    verifier(await pg.input_value('[data-k="travauxTermines"]') == 'Partiellement',
             'la liste « Travaux terminés » ne montre plus le choix après la soumission')

    texte = '\n'.join(page.extract_text() or '' for page in PdfReader(chemin_pdf).pages)
    numeros = [int(n) for n in re.findall(r'(?m)^\s*(\d+)\. [A-ZÉÈ]', texte)]
    uniques = sorted(set(numeros))
    verifier(uniques == list(range(1, len(uniques) + 1)), 'sections non numérotées en continu : %s' % numeros)
    verifier('Machine (N° série)' in texte or 'MACHINE (N° SÉRIE)' in texte.upper(), 'colonne machine des pièces absente du PDF')
    plat = re.sub(r'\s+', ' ', texte)
    verifier(re.search(r'Travaux terminés\s*:\s*Partiellement', plat), '« Travaux terminés : Partiellement » absent du PDF')
    # pied de page : le site de Blyes seulement, pas le siège social
    verifier('01150 Blyes' in texte and 'Coulommiers' not in texte, 'pied de page du PDF : site de Blyes seul attendu')
    # photo de la pièce dans le PDF : vignette convertie en 500 px de large
    largeurs = set()
    for page in PdfReader(chemin_pdf).pages:
        xobjets = (page.get('/Resources') or {}).get('/XObject') or {}
        for ref in xobjets.values():
            o = ref.get_object()
            if o.get('/Subtype') == '/Image':
                largeurs.add(int(o.get('/Width', 0)))
    verifier(500 in largeurs, 'photo de la pièce absente du PDF (images trouvées, largeurs : %s)' % sorted(largeurs))
    nb_pages = len(PdfReader(chemin_pdf).pages)
    verifier(nb_pages <= 6, 'mise en page compacte attendue (≤ 6 pages), %d pages' % nb_pages)

    with zipfile.ZipFile(chemin_docx) as z:
        verifier(z.testzip() is None, 'fichier Word corrompu')
        rels = z.read('word/_rels/document.xml.rels').decode('utf-8')
        doc = z.read('word/document.xml').decode('utf-8')
        cibles = set(re.findall(r'Target="(media/[^"]+)"', rels))
        utilisees = set(re.findall(r'r:embed="([^"]+)"', doc))
        declarees = set(re.findall(r'Id="([^"]+)"[^>]*Target="media/', rels))
        verifier(utilisees <= declarees, 'images du Word non déclarées : %s' % (utilisees - declarees))
        verifier(len(utilisees) >= 4, 'Word : 4 photos attendues (3 d\'évènements + 1 de pièce), %d trouvées' % len(utilisees))
        verifier(all(('word/' + c) in z.namelist() for c in cibles), 'image du Word manquante dans le fichier')
        doc_texte = html.unescape(re.sub(r'<[^>]+>', '', doc))
        verifier('Travaux terminés : Partiellement' in doc_texte, '« Travaux terminés : Partiellement » absent du Word')
        pieds = ''.join(z.read(n).decode('utf-8') for n in z.namelist() if re.match(r'word/footer\d*\.xml$', n))
        verifier('01150 Blyes' in pieds and 'Coulommiers' not in pieds, 'pied de page du Word : site de Blyes seul attendu')

    # dossier .zip de toutes les photos de l'intervention
    await t.fermer_feuilles()
    chemin_zip = await t.telecharger('[data-a="photos-zip"] >> visible=true >> nth=0')
    with zipfile.ZipFile(chemin_zip) as z:
        verifier(z.testzip() is None, 'dossier photos (.zip) corrompu')
        noms = z.namelist()
        photos = [n for n in noms if n.endswith('.jpg')]
        verifier(len(photos) == 4, 'dossier photos : 4 photos attendues, %d trouvées (%s)' % (len(photos), noms))
        verifier(sum(n.startswith('1-Evenements/') for n in photos) == 3, 'photos d\'évènements mal rangées : %s' % noms)
        verifier(sum(n.startswith('2-Pieces/') for n in photos) == 1, 'photo de pièce mal rangée : %s' % noms)
        verifier('Liste-des-photos.csv' in noms, 'index des photos absent')
        index = z.read('Liste-des-photos.csv').decode('utf-8-sig')
        verifier('Joint de vérin' in index and 'JV-42' in index, 'index des photos incomplet')
    # rapport enregistré par une ancienne version (« Oui. ») : le choix est retrouvé
    await pg.evaluate('''() => { const r = JSON.parse(localStorage["sav3.rapport"]);
      r.travauxTermines = "Oui."; localStorage["sav3.rapport"] = JSON.stringify(r); }''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1500)
    await t.fermer_feuilles()
    verifier(await pg.input_value('[data-k="travauxTermines"]') == 'Oui', 'valeur « Oui. » d\'une ancienne version non retrouvée')
    await t.fermer()
    return t


async def test_historique_et_menage(nav, adresse):
    """Recherche dans l'historique ; ménage des rapports terminés anciens seulement."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.evenement('Rapport du jour', ['paysage-1.jpg'])
    await pg.wait_for_timeout(1200)
    await pg.evaluate('''async () => {
      for (let k = 1; k <= 3; k++) {
        const r = { id: 'ancien' + k, numero: 'RT-250101-0' + k, cree: '2025-01-0' + k + 'T08:00:00Z',
          maj: '2025-01-0' + k + 'T09:00:00Z', date: '2025-01-0' + k, statut: k < 3 ? 'terminé' : 'brouillon',
          client: { nom: 'Client ancien ' + k }, machine: { designation: 'M' + k },
          evenements: [{ id: 'e' + k, domaine: 'MECANIQUE', categorie: 'INFO', texte: 'ancien', photos: [] }],
          photosLibres: [], pieces: [] };
        await RapportDB.sauverRapport(r);
        const l = JSON.parse(localStorage['sav3.rapports'] || '[]'); l.push(r);
        localStorage['sav3.rapports'] = JSON.stringify(l);
      }
    }''')
    await t.menu('historique')
    await pg.fill('#histRecherche', 'ancien 2')
    await pg.wait_for_timeout(300)
    trouves = await pg.evaluate('() => [...document.querySelectorAll("#histListe strong")].map(e => e.textContent)')
    verifier(len(trouves) == 1 and 'Client ancien 2' in trouves[0], 'recherche incorrecte : %s' % trouves)
    await pg.fill('#histRecherche', '')
    await t.telecharger('[data-a="menage"]')            # la sauvegarde est exigée d'abord
    await pg.wait_for_timeout(2500)
    restants = await pg.evaluate('() => [...document.querySelectorAll("#histListe strong")].map(e => e.textContent)')
    verifier(not any('Client ancien 1' in r or 'Client ancien 2' in r for r in restants), 'rapports anciens non supprimés : %s' % restants)
    verifier(any('Client ancien 3' in r for r in restants), 'un brouillon ancien ne doit jamais être supprimé')
    await t.fermer()
    return t


async def test_reglages(nav, adresse):
    """Message e-mail conservé, adresse SAV non imposée, réglages d'équipe."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await pg.evaluate('''() => { const s = JSON.parse(localStorage["sav3.settings"]);
      s.mail.corps = "Bonjour, voici le rapport. Cordialement"; s.mail.destinataireSAV = "";
      localStorage["sav3.settings"] = JSON.stringify(s); }''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1000)
    reglages = await pg.evaluate('() => JSON.parse(localStorage["sav3.settings"])')
    verifier(reglages['mail']['corps'].endswith('Cordialement'), 'le message e-mail personnalisé a été effacé')
    verifier(reglages['mail']['destinataireSAV'] == '', 'une adresse SAV a été imposée')
    # export puis import des réglages d'équipe
    await t.menu('reglages')
    await pg.fill('[data-sk="mail.destinataireSAV"]', 'responsable@exemple.fr')
    await pg.click('.sheet.open [data-a="enregistrer"]')
    await pg.wait_for_timeout(500)
    await t.menu('reglages')
    chemin = await t.telecharger('[data-a="equipe-export"]')
    equipe = json.load(open(chemin, encoding='utf-8'))
    verifier('technicien' not in equipe, 'les réglages d\'équipe ne doivent pas contenir l\'identité du technicien')
    await pg.evaluate('''() => { const s = JSON.parse(localStorage["sav3.settings"]); s.mail.destinataireSAV = "";
      localStorage["sav3.settings"] = JSON.stringify(s); }''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1000)
    await t.menu('reglages')
    await pg.set_input_files('#equipeImport', chemin)
    await pg.wait_for_timeout(800)
    sav = await pg.evaluate('() => JSON.parse(localStorage["sav3.settings"]).mail.destinataireSAV')
    verifier(sav == 'responsable@exemple.fr', 'import des réglages d\'équipe : %r' % sav)
    # assistant d'évènement : domaine obligatoire dès l'étape 1
    await t.fermer_feuilles()
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    etape = await pg.inner_text('#assistantProgres')
    verifier('1/4' in etape, 'l\'assistant ne doit pas passer à l\'étape 2 sans domaine (%s)' % etape)
    await t.fermer()
    return t


async def test_sav_et_audit(nav, adresse):
    """Travaux réalisés et constats séparés, type d'intervention, bouton de bascule."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    verifier((await t.rapport_stocke()).get('typeIntervention') == 'sav',
             'un nouveau rapport doit être de type « SAV / dépannage »')
    # assistant : en SAV, « Travail réalisé » est proposé d'office
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    verifier(await pg.query_selector('.nature.travail.on'), 'en SAV, l\'assistant doit proposer « Travail réalisé »')
    await pg.click('.assistant-bar [data-a="fermer"]')
    await pg.wait_for_timeout(300)
    verifier(len((await t.rapport_stocke()).get('evenements', [])) == 0, 'un évènement abandonné vide doit disparaître')
    # passage en « SAV + audit »
    await pg.click('[data-a="editer-client"] >> nth=0')
    await pg.wait_for_timeout(400)
    await pg.select_option('.sheet.open [data-fk="typeIntervention"]', 'mixte')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(400)
    await t.fermer_feuilles()
    await t.evenement('Remplacement de la courroie et réglage de la tension.', ['paysage-1.jpg'],
                      nature='travail', resultat='resolu')
    await t.evenement('Vidange préventive du groupe hydraulique, prévue au planning.', [],
                      nature='travail', resultat='termine')
    await t.evenement('Capot de protection absent sur la transmission.', [], categorie=0, corrige=True)
    await t.evenement('Roulement bruyant côté moteur.', [], categorie=2)
    await t.evenement('Graissage des paliers effectué.', [], categorie=4)
    # le dernier, saisi comme « Informatif », est en fait un travail : bouton de bascule
    await pg.wait_for_timeout(1000)   # enregistrement différé (0,8 s)
    r = await t.rapport_stocke()
    graissage = [e for e in r['evenements'] if e['texte'].startswith('Graissage')][0]
    verifier(graissage.get('nature') == 'constat', 'le graissage doit d\'abord être un constat')
    await pg.click('[data-ev="%s"] [data-a="basculer-nature"]' % graissage['id'])
    await pg.wait_for_timeout(1200)
    verifier(not await pg.query_selector('.assistant'), 'le bouton de bascule ne doit pas ouvrir l\'assistant')
    r = await t.rapport_stocke()
    natures = {e['texte'].split()[0]: e.get('nature') for e in r['evenements']}
    verifier(natures.get('Graissage') == 'travail', 'bascule en travail non enregistrée : %s' % natures)
    nb_travaux = await pg.inner_text('.ev-groupe-titre.travaux .compte')
    nb_constats = await pg.inner_text('.ev-groupe-titre.constats .compte')
    verifier((nb_travaux, nb_constats) == ('3', '2'), 'listes séparées attendues 3 + 2 : %s + %s' % (nb_travaux, nb_constats))
    vidange = [e for e in r['evenements'] if e['texte'].startswith('Vidange')][0]
    verifier(vidange.get('resultat') == 'termine', 'résultat « Terminé » non enregistré : %r' % vidange.get('resultat'))
    corrige = [e for e in r['evenements'] if e['texte'].startswith('Capot')][0]
    verifier(corrige.get('corrige') is True, '« Corrigé sur place » non enregistré')
    await pg.fill('[data-k="actions"]', 'Remise en état de la transmission.')
    await pg.wait_for_timeout(300)

    chemin_docx = await t.telecharger('[data-a="word"] >> visible=true >> nth=0')
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pg.wait_for_selector('[data-a="dl"]', timeout=30000)
    chemin_pdf = await t.telecharger('[data-a="dl"] >> visible=true')
    texte = '\n'.join(page.extract_text() or '' for page in PdfReader(chemin_pdf).pages)
    plat = re.sub(r'\s+', ' ', texte).upper()
    verifier("COMPTE RENDU D'INTERVENTION ET D'AUDIT" in plat.replace('’', "'"), 'titre « SAV + audit » absent du PDF')
    i_travaux = plat.find('. TRAVAUX RÉALISÉS')
    i_constats = plat.find('. CONSTATS — SÉCURITÉ')
    verifier(0 <= i_travaux < i_constats, 'la partie Travaux réalisés doit précéder les constats (%d, %d)' % (i_travaux, i_constats))
    verifier('REMISE EN ÉTAT DE LA TRANSMISSION' in plat[i_travaux:i_constats], 'résumé des travaux absent de leur partie')
    verifier('GRAISSAGE DES PALIERS' in plat[i_travaux:i_constats], 'le travail basculé doit être dans la partie Travaux')
    verifier('RÉSULTAT : RÉSOLU' in plat, 'résultat du travail absent du PDF')
    verifier('RÉSULTAT : TERMINÉ' in plat[i_travaux:i_constats], 'résultat « Terminé » (travail prévu) absent du PDF')
    verifier("CORRIGÉ SUR PLACE PENDANT L'INTERVENTION" in plat.replace('’', "'"), 'mention « corrigé sur place » absente du PDF')
    numeros = [int(n) for n in re.findall(r'(?m)^\s*(\d+)\. [A-ZÉÈ]', texte)]
    uniques = sorted(set(numeros))
    verifier(uniques == list(range(1, len(uniques) + 1)), 'sections non numérotées en continu : %s' % numeros)
    with zipfile.ZipFile(chemin_docx) as z:
        verifier(z.testzip() is None, 'fichier Word corrompu')
        doc = html.unescape(re.sub(r'<[^>]+>', '', z.read('word/document.xml').decode('utf-8')))
        for attendu in ("Compte rendu d'intervention et d'audit", 'Travaux réalisés', 'Résultat : Résolu', 'Résultat : Terminé',
                        "Corrigé sur place pendant l'intervention", 'Constats — Sécurité et urgences'):
            verifier(attendu in doc, 'Word : « %s » absent' % attendu)
        verifier(doc.find('Travaux réalisés') < doc.find('Constats — Sécurité'), 'Word : ordre des parties incorrect')
    # en audit, l'assistant propose « Constat »
    await t.fermer_feuilles()
    await pg.click('[data-a="editer-client"] >> nth=0')
    await pg.wait_for_timeout(400)
    await pg.select_option('.sheet.open [data-fk="typeIntervention"]', 'audit')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(400)
    await t.fermer_feuilles()
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    verifier(await pg.query_selector('.nature.constat.on'), 'en audit, l\'assistant doit proposer « Constat »')
    await pg.click('.assistant-bar [data-a="fermer"]')
    await t.fermer()
    return t


# Faux moteur de reconnaissance vocale : le test décide de ce qui est « entendu »
# et quand le navigateur coupe la session (silence), comme sur un téléphone.
FAUX_MICRO = """
window.__recs = [];
class FauxMicro {
  constructor() { window.__recs.push(this); this.actif = false; }
  start() { if (window.__refusRelance && window.__recs.length > 1) throw new Error('refus'); this.actif = true; }
  stop() { if (!this.actif) return; this.actif = false; setTimeout(() => this.onend && this.onend(), 10); }
  abort() { this.stop(); }
  dire(morceaux) {
    const results = morceaux.map(([t, f]) => { const r = [{ transcript: t }]; r.isFinal = f; return r; });
    this.onresult && this.onresult({ results: results, resultIndex: 0 });
  }
  silence() {
    this.actif = false;
    this.onerror && this.onerror({ error: 'no-speech' });
    this.onend && this.onend();
  }
}
window.SpeechRecognition = FauxMicro; window.webkitSpeechRecognition = FauxMicro;
window.__dernier = () => window.__recs[window.__recs.length - 1];
"""


async def test_dictee(nav, adresse):
    """La dictée continue après un silence ; elle ne s'arrête qu'avec le bouton."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await pg.add_init_script(FAUX_MICRO)
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(800)
    await t.fermer_feuilles()
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('[data-nature="constat"]')
    await pg.click('[data-domaine] >> nth=0')
    await pg.wait_for_timeout(300)
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_timeout(200)
    verifier(await pg.query_selector('.dictee-active'), 'le témoin « À l\'écoute » doit s\'afficher')
    await pg.evaluate('() => __dernier().dire([["courroie détendue", true]])')
    # le navigateur coupe après un silence : la dictée doit repartir toute seule
    await pg.evaluate('() => __dernier().silence()')
    await pg.wait_for_timeout(400)
    nb = await pg.evaluate('() => __recs.length')
    verifier(nb == 2, 'la dictée doit être relancée après un silence (%d session(s))' % nb)
    verifier('Arrêter la dictée' in await pg.inner_text('[data-a="dictee"]'), 'le bouton doit rester sur « Arrêter la dictée »')
    await pg.evaluate('() => __dernier().dire([["traces de patinage sur la poulie", true]])')
    texte = await pg.input_value('#evTexte')
    verifier(texte.startswith('courroie détendue') and texte.endswith('traces de patinage sur la poulie'),
             'les phrases dictées avant et après la pause doivent se suivre : %r' % texte)
    # correction à la main pendant l'écoute, puis la suite de la dictée s'y ajoute
    await pg.fill('#evTexte', 'Courroie détendue (flèche 12 mm).')
    await pg.evaluate('() => __dernier().dire([["traces de patinage sur la poulie", true], ["bruit au démarrage", true]])')
    texte = await pg.input_value('#evTexte')
    # (après un point, la suite dictée commence par une majuscule)
    verifier(texte == 'Courroie détendue (flèche 12 mm). Bruit au démarrage',
             'correction à la main écrasée ou doublon : %r' % texte)
    # arrêt par le bouton : plus de relance
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_timeout(400)
    verifier(await pg.evaluate('() => __recs.length') == 2, 'aucune relance après « Arrêter la dictée »')
    verifier('Dicter' in await pg.inner_text('[data-a="dictee"]'), 'le bouton doit revenir sur « Dicter »')
    verifier(not await pg.query_selector('.dictee-active'), 'le témoin d\'écoute doit disparaître')
    # relances impossibles (téléphone qui refuse) : arrêt propre, texte conservé
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_timeout(200)
    await pg.evaluate('() => { window.__refusRelance = true; __dernier().silence(); }')
    await pg.wait_for_timeout(1200)
    verifier('Dicter' in await pg.inner_text('[data-a="dictee"]'), 'relance refusée : la dictée doit se mettre en pause')
    verifier((await pg.input_value('#evTexte')).startswith('Courroie détendue'), 'texte perdu après l\'échec de relance')
    # sessions qui s'arrêtent aussitôt sans rien entendre, en boucle : pause au bout de 4
    await pg.evaluate('() => { window.__refusRelance = false; }')
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_timeout(100)
    for _ in range(4):
        await pg.evaluate('() => __dernier().silence()')
        await pg.wait_for_timeout(750)
    verifier('Dicter' in await pg.inner_text('[data-a="dictee"]'), 'relances en boucle : la dictée doit se mettre en pause')
    # changer d'étape arrête la dictée
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_timeout(200)
    avant = await pg.evaluate('() => __recs.length')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    await pg.evaluate('() => __dernier().onend && __dernier().onend()')
    await pg.wait_for_timeout(300)
    verifier(await pg.evaluate('() => __recs.length') == avant, 'la dictée doit s\'arrêter en quittant l\'étape Annotation')
    await pg.click('.assistant-bar [data-a="enregistrer"]')
    await pg.wait_for_timeout(1200)
    ev = (await t.rapport_stocke())['evenements'][0]
    verifier(ev['texte'].startswith('Courroie détendue (flèche 12 mm).'), 'texte dicté non enregistré : %r' % ev['texte'])
    await t.fermer()
    return t


DONNEES = os.path.join(RACINE, 'tests', 'donnees')


async def test_import_clients(nav, adresse):
    """Import de la liste clients : classeur .xlsx (logos, techniciens), CSV d'Excel, nettoyage."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    # ancienne version : un .xlsx importé comme un CSV laissait une liste illisible
    await pg.evaluate('''() => localStorage.setItem("sav3.clientsListe",
      JSON.stringify([{ nom: "PK\\u0003\\u0004\\u0014", adresse: "x" }, { nom: "\\uFFFD\\u0001", adresse: "y" }]))''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(800)
    verifier(await pg.evaluate('() => localStorage.getItem("sav3.clientsListe")') is None,
             'la liste illisible d\'une ancienne version doit être écartée')
    # 1. classeur .xlsx choisi dans les réglages
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(DONNEES, 'clients-exemple.xlsx'))
    await pg.wait_for_timeout(1500)
    liste = await pg.evaluate('() => Clients.base()')
    noms = [c['nom'] for c in liste]
    verifier(noms == ['FROMAGERIE DU JURA', 'LAITERIE DES ALPES', 'BISCUITERIE NORD', 'CONSERVERIE ÉTÉ'],
             'clients du classeur mal lus : %s' % noms)
    jura = liste[0]
    verifier(jura['contact'] == 'Paul MARTIN' and jura['tel'] == '06 12 34 56 78' and jura['ville'] == 'LONS-LE-SAUNIER',
             'fiche client mal découpée : %s' % {k: jura[k] for k in ('contact', 'tel', 'ville')})
    verifier(jura['logo'].startswith('data:image/png;base64,'), 'logo du classeur non repris')
    techs = await pg.evaluate('() => Clients.listeTechniciens().map(t => t.nom)')
    verifier(techs == ['Jean DUPONT', 'Marie DURAND'], 'techniciens du classeur : %s' % techs)
    # recherche « 3 lettres » dans la fiche client
    await t.fermer_feuilles()
    await pg.click('[data-a="editer-client"] >> nth=0')
    await pg.wait_for_timeout(400)
    await pg.fill('#cliRecherche', 'lai')
    await pg.wait_for_timeout(400)
    verifier('LAITERIE DES ALPES' in await pg.inner_text('.sheet.open'), 'le client importé n\'est pas proposé à la saisie')
    # collègue sur site : propositions de l'appli (plus de liste native <datalist>, noire en mode sombre)
    verifier(not await pg.query_selector('datalist'), 'il ne doit plus y avoir de <datalist> natif')
    await pg.click('#btnAjouterTechnicien')
    await pg.wait_for_timeout(300)
    await pg.click('[data-t-k="nom"][data-t-i="1"]')
    await pg.type('[data-t-k="nom"][data-t-i="1"]', 'mar')
    await pg.wait_for_timeout(300)
    props = await pg.eval_on_selector_all('.sugg-champ:not([hidden]) [data-sugg-val]', 'els => els.map(e => e.dataset.suggVal)')
    verifier(props == ['Marie DURAND'], 'propositions de collègues : %s' % props)
    await pg.click('.sugg-champ [data-sugg-val="Marie DURAND"]')
    await pg.wait_for_timeout(300)
    verifier(await pg.input_value('[data-t-k="nom"][data-t-i="1"]') == 'Marie DURAND', 'collègue choisi non inscrit dans le champ')
    verifier(not await pg.query_selector('.sugg-champ:not([hidden])'), 'la liste de propositions doit se fermer après le choix')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(1200)
    techs = [x.get('nom') for x in (await t.rapport_stocke()).get('techniciens', [])]
    verifier('Marie DURAND' in techs, 'collègue choisi non enregistré dans le rapport : %s' % techs)
    await t.fermer_feuilles()
    # 2. même classeur sur un navigateur sans DecompressionStream (anciens iPhone)
    b64 = base64.b64encode(open(os.path.join(DONNEES, 'clients-exemple.xlsx'), 'rb').read()).decode()
    res = await pg.evaluate('''async (b64) => {
      const bin = atob(b64); const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const sauve = window.DecompressionStream; window.DecompressionStream = undefined;
      try { return await Clients.importerFichier(u.buffer); } finally { window.DecompressionStream = sauve; }
    }''', b64)
    verifier(res.get('n') == 4 and res.get('logos') == 1, 'lecture sans DecompressionStream : %s' % res)
    # 2 bis. nouvelle présentation du classeur : une ligne par contact
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(DONNEES, 'clients-contacts-exemple.xlsx'))
    await pg.wait_for_timeout(1500)
    liste = await pg.evaluate('() => Clients.base()')
    vus = [(c['nom'], c['contact']) for c in liste]
    verifier(vus == [('FROMAGERIE DU JURA', 'M. Paul MARTIN'), ('FROMAGERIE DU JURA', 'Mme Sophie LEROY'),
                     ('LAITERIE DES ALPES', 'Mme Julie BERNARD'), ('NOUVEAU CLIENT SA', 'M. Luc PETIT')],
             'contacts du classeur mal lus : %s' % vus)
    paul, sophie = liste[0], liste[1]
    verifier((paul['fonction'], paul['tel'], paul['email'], paul['autresContacts']) ==
             ('Responsable maintenance', '06 12 34 56 78', 'paul.martin@exemple.fr', 'Tél. 03 84 00 00 00'),
             'fiche contact mal remplie : %s' % paul)
    verifier(sophie['tel'] == '06 98 76 54 32', 'mobile mal formaté : %r' % sophie['tel'])
    # adresse et logo de l'ancienne liste repris pour un client déjà connu
    verifier(paul['adresse'].startswith('12 rue des Sapins') and paul['logo'].startswith('data:image/png'),
             'adresse/logo de l\'ancienne liste non repris : %r' % paul['adresse'])
    verifier(liste[3]['adresse'] == '', 'un nouveau client ne doit pas recevoir d\'adresse inventée')
    # les deux contacts d'un même client restent proposés, même après en avoir choisi un
    await t.fermer_feuilles()
    for passage in range(2):
        await pg.click('[data-a="editer-client"] >> nth=0')
        await pg.wait_for_timeout(400)
        await pg.fill('#cliRecherche', 'fro')
        await pg.wait_for_timeout(400)
        details = await pg.eval_on_selector_all('#cliSug .sug-detail', 'els => els.map(e => e.textContent)')
        verifier(len(details) == 2 and any('Paul MARTIN' in d for d in details) and any('Sophie LEROY' in d for d in details),
                 'passage %d : les deux contacts doivent être proposés : %s' % (passage, details))
        if passage == 0:
            await pg.click('#cliSug .suggestion >> nth=1')            # Mme Sophie LEROY
            await pg.wait_for_timeout(300)
            verifier(await pg.input_value('.sheet.open [data-fk="client.contact"]') == 'Mme Sophie LEROY',
                     'contact choisi non repris dans la fiche')
            await pg.click('.sheet.open [data-a="ok"]')
            await pg.wait_for_timeout(600)
        await t.fermer_feuilles()
    # recherche par le prénom du contact (après « Mme »)
    trouves = await pg.evaluate('() => Clients.chercher("sophie").map(c => c.contact)')
    verifier(trouves == ['Mme Sophie LEROY'], 'recherche par prénom du contact : %s' % trouves)
    # 3. CSV enregistré par Excel (séparateur « ; », encodage Windows)
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(DONNEES, 'clients-exemple-excel.csv'))
    await pg.wait_for_timeout(1000)
    noms = await pg.evaluate('() => Clients.base().map(c => c.nom)')
    verifier('CONSERVERIE ÉTÉ' in noms and len(noms) == 4, 'CSV Excel (accents) mal lu : %s' % noms)
    # 3 bis. mémoire du navigateur (localStorage) pleine : l'import passe quand même
    #        (la liste est rangée dans IndexedDB) et elle est retrouvée après rechargement
    await pg.evaluate('''() => {
      let i = 0;
      for (const taille of [262144, 16384, 1024, 64, 1]) {   // rempli jusqu'au dernier caractère
        const bloc = "x".repeat(taille);
        try { for (;;) localStorage.setItem("remplissage_" + (i++), bloc); } catch (e) {}
      }
      return i; }''')
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(DONNEES, 'clients-contacts-exemple.xlsx'))
    await pg.wait_for_timeout(1500)
    contacts = await pg.evaluate('() => Clients.base().map(c => c.contact)')
    verifier('Mme Sophie LEROY' in contacts, 'import refusé quand le localStorage est plein : %s' % contacts)
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(800)
    noms = await pg.evaluate('async () => { await Clients.pret; return Clients.base().map(c => c.contact); }')
    verifier('Mme Sophie LEROY' in noms, 'liste perdue après rechargement : %s' % noms)
    await pg.evaluate('''() => Object.keys(localStorage).filter(k => k.indexOf("remplissage_") === 0)
      .forEach(k => localStorage.removeItem(k))''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(800)
    await t.fermer_feuilles()
    # 4. un fichier qui n'est pas une liste : message, liste conservée
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(PHOTOS, 'portrait.jpg'))
    await pg.wait_for_timeout(1000)
    verifier(len(await pg.evaluate('() => Clients.base()')) == 4,
             'une image ne doit pas remplacer la liste clients')
    await t.fermer()
    return t


async def test_annuaire(nav, adresse):
    """Annuaire : recherche sans perdre le clavier, chaque contact modifiable sans écraser les autres."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.menu('reglages')
    await pg.set_input_files('#clientsImport', os.path.join(DONNEES, 'clients-contacts-exemple.xlsx'))
    await pg.wait_for_timeout(1500)
    await t.menu('annuaire')
    # la recherche ne redessine pas le champ (sinon le clavier de l'iPhone se ferme à chaque lettre)
    await pg.evaluate('() => { window.__champ = document.querySelector("#inputRechercheAnnuaire"); }')
    await pg.click('#inputRechercheAnnuaire')
    await pg.keyboard.type('fro')
    await pg.wait_for_timeout(300)
    meme = await pg.evaluate('() => window.__champ === document.querySelector("#inputRechercheAnnuaire")')
    verifier(meme, 'le champ de recherche de l\'annuaire est redessiné à chaque lettre')
    cartes = await pg.eval_on_selector_all('#listeCartesClients .card', 'els => els.map(e => e.textContent)')
    verifier(len(cartes) == 2, 'recherche « fro » : 2 contacts attendus, %d cartes' % len(cartes))

    async def ouvrir(contact):
        idx = await pg.evaluate('''(nom) => [...document.querySelectorAll("#listeCartesClients .card")]
          .findIndex(e => e.textContent.indexOf(nom) >= 0)''', contact)
        verifier(idx >= 0, 'carte de %s introuvable' % contact)
        await pg.click('#listeCartesClients .card >> nth=%d' % idx)
        await pg.wait_for_timeout(300)
        verifier(await pg.input_value('#annContact') == contact,
                 'la fiche ouverte n\'est pas celle de %s : %r' % (contact, await pg.input_value('#annContact')))

    async def enregistrer():
        await pg.click('[data-a="enregistrer-client"]')
        await pg.wait_for_timeout(400)

    def fiches():
        return pg.evaluate('''() => Clients.liste().filter(c => c.nom === "FROMAGERIE DU JURA")
          .map(c => ({ contact: c.contact, tel: c.tel, fonction: c.fonction, notes: c.autresContacts || "" }))''')

    # 1. le 2e contact s'ouvre bien (avant : la carte ouvrait toujours le 1er contact du client)
    await ouvrir('Mme Sophie LEROY')
    await pg.fill('#annTel', '06 00 00 00 01')
    await pg.fill('#annNotes', "Badge à demander à l'accueil")
    await enregistrer()
    # 2. modifier l'autre contact ne doit pas effacer la modification précédente
    await pg.fill('#inputRechercheAnnuaire', 'fro')
    await pg.wait_for_timeout(300)
    await ouvrir('M. Paul MARTIN')
    verifier(await pg.input_value('#annNotes') == "Badge à demander à l'accueil", 'notes du client non enregistrées')
    await pg.fill('#annFonction', 'Chef de maintenance')
    await enregistrer()
    f = {x['contact']: x for x in await fiches()}
    verifier(f.get('Mme Sophie LEROY', {}).get('tel') == '06 00 00 00 01', 'modification de Sophie perdue : %s' % f)
    verifier(f.get('M. Paul MARTIN', {}).get('fonction') == 'Chef de maintenance' and f['M. Paul MARTIN']['tel'] == '06 12 34 56 78',
             'fiche de Paul incorrecte : %s' % f.get('M. Paul MARTIN'))
    # 3. ajouter un contact à un client existant
    await pg.fill('#inputRechercheAnnuaire', 'fro')
    await pg.wait_for_timeout(300)
    await ouvrir('M. Paul MARTIN')
    await pg.click('[data-a="ajouter-contact-client"]')
    await pg.wait_for_timeout(300)
    verifier(await pg.input_value('#annContact') == '' and await pg.input_value('#annNom') == 'FROMAGERIE DU JURA',
             'le nouveau contact doit partir d\'une fiche vide du même client')
    await pg.fill('#annContact', 'M. Marc BLANC')
    await pg.fill('#annTel', '06 55 44 33 22')
    await enregistrer()
    # 4. renommer un contact : pas de doublon
    await pg.fill('#inputRechercheAnnuaire', 'fro')
    await pg.wait_for_timeout(300)
    await ouvrir('M. Paul MARTIN')
    await pg.fill('#annContact', 'M. Paul MARTIN-DUVAL')
    await enregistrer()
    contacts = sorted(x['contact'] for x in await fiches())
    verifier(contacts == ['M. Marc BLANC', 'M. Paul MARTIN-DUVAL', 'Mme Sophie LEROY'], 'contacts après modifications : %s' % contacts)
    # les propositions de la fiche client suivent l'annuaire
    trouves = await pg.evaluate('() => Clients.chercher("fro").map(c => c.contact + " " + c.tel)')
    verifier(len(trouves) == 3 and 'Mme Sophie LEROY 06 00 00 00 01' in trouves, 'propositions après annuaire : %s' % trouves)
    # la sauvegarde complète emporte l'annuaire : liste clients et fiches complétées
    await t.fermer_feuilles()
    await pg.click('#btnMenu')
    await pg.wait_for_timeout(300)
    chemin = await t.telecharger('.sheet.open [data-a="export"]')
    await t.fermer()
    t2 = await Telephone(nav, adresse).ouvrir()
    await t2.identite()
    await t2.fermer_feuilles()
    await t2.pg.click('#btnMenu')
    await t2.pg.wait_for_timeout(300)
    async with t2.pg.expect_file_chooser() as fc:
        await t2.pg.click('.sheet.open [data-a="import"]')
    await (await fc.value).set_files(chemin)
    await t2.pg.wait_for_timeout(2500)
    trouves = await t2.pg.evaluate('() => Clients.chercher("fro").map(c => c.contact + " " + c.tel)')
    verifier(len(trouves) == 3 and 'Mme Sophie LEROY 06 00 00 00 01' in trouves,
             'annuaire non rétabli par la sauvegarde sur un autre téléphone : %s' % trouves)
    await t2.fermer()
    return t2


async def test_chrono_plusieurs_jours(nav, adresse):
    """Chrono : une journée par jour (pause du soir, reprise le lendemain, chrono oublié)."""
    from datetime import datetime
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    await pg.clock.install(time=datetime(2026, 10, 12, 7, 0))

    async def a(heure, action):
        await pg.clock.set_system_time(heure)
        await t.fermer_feuilles()
        await pg.click('[data-a="%s"] >> nth=0' % action)
        await pg.wait_for_timeout(500)

    async def etat():
        await pg.wait_for_timeout(1000)
        r = await t.rapport_stocke()
        return r, [(j['date'], j['debut'], j['fin'], round(j['dureeMs'] / 3600000, 2)) for j in r.get('jours', [])]

    # 0. même jour : Terminer puis Reprendre = une pause, pas de deuxième journée
    await a(datetime(2026, 10, 12, 8, 0), 'chrono-demarrer')
    await a(datetime(2026, 10, 12, 12, 0), 'chrono-terminer')
    await a(datetime(2026, 10, 12, 13, 0), 'chrono-reprendre')
    await a(datetime(2026, 10, 12, 17, 0), 'chrono-terminer')
    r, jours = await etat()
    verifier(not r.get('multiJours') and len(r['chrono']['pauses']) == 1,
             'même jour : une pause attendue, pas de nouvelle journée (%s, %s)' % (r.get('multiJours'), jours))
    duree = await pg.evaluate('() => Report.dureeTotale(JSON.parse(localStorage["sav3.rapport"]))')
    verifier(round(duree / 3600000, 2) == 8.0, 'même jour : 8 h attendues, %s' % (duree / 3600000))
    # 1. le lendemain, « Reprendre » ouvre le jour 2 ; le jour 1 rejoint le relevé
    await a(datetime(2026, 10, 13, 8, 0), 'chrono-reprendre')
    r, jours = await etat()
    verifier(r.get('multiJours') and jours == [('2026-10-12', '08:00', '17:00', 8.0)],
             'jour 1 attendu dans le relevé : %s' % jours)
    barre = await pg.inner_text('#chronoBarre')
    verifier(r['chrono'].get('jourEnCours') and 'JOUR 2' in barre.upper(), 'le jour 2 doit être en cours : %s / %r' % (r['chrono'], barre))
    # 2. pause le soir, reprise le lendemain matin : nouvelle journée automatique
    await a(datetime(2026, 10, 13, 17, 30), 'chrono-pause')
    await a(datetime(2026, 10, 14, 7, 45), 'chrono-pause')
    r, jours = await etat()
    verifier(jours[-1] == ('2026-10-13', '08:00', '17:30', 9.5), 'pause du soir : jour 2 attendu 08:00-17:30 : %s' % jours)
    verifier('JOUR 3' in (await pg.inner_text('#chronoBarre')).upper(), 'le jour 3 doit commencer à la reprise')
    await a(datetime(2026, 10, 14, 11, 45), 'chrono-terminer')
    r, jours = await etat()
    verifier(len(jours) == 3 and jours[-1] == ('2026-10-14', '07:45', '11:45', 4.0), 'jour 3 : %s' % jours)
    # 3. chrono oublié la veille : on demande la fin de journée et l'heure de reprise
    await a(datetime(2026, 10, 15, 8, 0), 'chrono-reprendre')
    await pg.clock.set_system_time(datetime(2026, 10, 16, 9, 0))
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(800)
    await t.fermer_feuilles()
    verifier(await pg.query_selector('.chrono-oubli'), 'le chrono oublié la veille doit être signalé')
    await pg.click('[data-a="chrono-terminer"]')
    await pg.wait_for_selector('#oubliFin', timeout=4000)
    await pg.fill('#oubliFin', '16:00')
    await pg.fill('#oubliReprise', '08:30')
    await pg.click('[data-a="oubli-ok"]')
    await pg.wait_for_timeout(500)
    await a(datetime(2026, 10, 16, 12, 30), 'chrono-terminer')
    r, jours = await etat()
    verifier(jours[-2:] == [('2026-10-15', '08:00', '16:00', 8.0), ('2026-10-16', '08:30', '12:30', 4.0)],
             'chrono oublié : journées attendues 15/10 08:00-16:00 et 16/10 08:30-12:30 : %s' % jours)
    duree = await pg.evaluate('() => Report.dureeTotale(JSON.parse(localStorage["sav3.rapport"]))')
    verifier(round(duree / 3600000, 2) == 33.5, 'total 8 + 9,5 + 4 + 8 + 4 = 33,5 h attendu : %s' % (duree / 3600000))
    # 4. le rapport liste les 5 journées
    await t.fermer_feuilles()
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pg.wait_for_selector('[data-a="dl"]', timeout=30000)
    chemin_pdf = await t.telecharger('[data-a="dl"] >> visible=true')
    texte = re.sub(r'\s+', ' ', '\n'.join(page.extract_text() or '' for page in PdfReader(chemin_pdf).pages))
    for d in ('12/10/2026', '13/10/2026', '14/10/2026', '15/10/2026', '16/10/2026'):
        verifier(d in texte, 'journée du %s absente du relevé du PDF' % d)
    verifier('5 Journées' in texte or '5 journées' in texte.lower(), 'nombre de journées absent du PDF')
    await t.fermer()
    # « Ajuster » (intervention d'une journée) : heures affichées en heure locale, rien ne bouge à l'enregistrement
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await pg.clock.install(time=datetime(2026, 10, 20, 7, 0))
    await a(datetime(2026, 10, 20, 8, 0), 'chrono-demarrer')
    await a(datetime(2026, 10, 20, 17, 0), 'chrono-terminer')
    await a(datetime(2026, 10, 20, 17, 5), 'chrono-ajuster')
    debut_affiche = await pg.input_value('#ajDebut')
    verifier(debut_affiche == '2026-10-20T08:00', 'Ajuster : début affiché %r au lieu de 2026-10-20T08:00' % debut_affiche)
    avant = (await t.rapport_stocke())['chrono']['debut']
    await pg.click('[data-a="ok-ajust"]')
    await pg.wait_for_timeout(1200)
    apres = (await t.rapport_stocke())['chrono']['debut']
    verifier(avant[:16] == apres[:16], 'Ajuster sans rien changer a déplacé le début : %s -> %s' % (avant, apres))
    await t.fermer()
    return t


async def signer_participant(pg):
    """Signe du doigt sur l'écran d'émargement ouvert, puis valide."""
    await pg.wait_for_selector('#sigPartCanvas', timeout=5000)
    box = await pg.locator('#sigPartCanvas').bounding_box()
    await pg.mouse.move(box['x'] + 40, box['y'] + 130)
    await pg.mouse.down()
    for k in range(1, 25):
        await pg.mouse.move(box['x'] + 40 + k * 10, box['y'] + 130 - (k % 5) * 15)
    await pg.mouse.up()
    await pg.wait_for_timeout(150)
    await pg.click('.sig-participant [data-a="valider"]')
    await pg.wait_for_timeout(400)


async def test_formation(nav, adresse):
    """Formation des opérateurs : programme, évaluation et émargement de chaque
    participant, conservés (base photos), imprimés dans le PDF, le Word et la
    version traduite."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    # onglet « Formations » de la liste, avec son bouton ; une formation abandonnée vide disparaît
    await pg.click('[data-a="ajouter-formation"] >> nth=0')
    await pg.wait_for_timeout(300)
    verifier(await pg.query_selector('.nature.formation.on'), 'la formation doit être choisie d\'office')
    await pg.click('.assistant-bar [data-a="fermer"]')
    await pg.wait_for_timeout(300)
    verifier(len((await t.rapport_stocke()).get('evenements', [])) == 0, 'une formation abandonnée vide doit disparaître')

    # étape 1 : l'intitulé est obligatoire
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('[data-nature="formation"]')
    await pg.wait_for_timeout(150)
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(200)
    verifier(await pg.query_selector('#fmIntitule'), 'sans sujet, l\'assistant doit rester sur la première étape')
    # plusieurs sujets : chaque bouton s'allume ou s'éteint
    for sujet in ['Changement de format', 'Conduite de la machine', 'Nettoyage et hygiène', 'Nettoyage et hygiène']:
        await pg.click('[data-intitule="%s"]' % sujet)
        await pg.wait_for_timeout(120)
    verifier(len(await pg.query_selector_all('.fm-puce.on[data-intitule]')) == 2, 'deux sujets doivent être choisis')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(250)
    # étape 2 : horaires, programme, évaluation, documents
    await pg.fill('#fmDebut', '09:00')
    await pg.fill('#fmFin', '11:30')
    verifier('2 h 30' in await pg.inner_text('#fmDuree'), 'durée de la session non calculée')
    for pt in ['securite', 'conduite', 'format']:
        await pg.check('[data-point="%s"]' % pt)
    await pg.fill('#fmPoint', 'Gestion des bourrages')
    await pg.press('#fmPoint', 'Enter')
    await pg.wait_for_timeout(200)
    await pg.check('[data-methode="pratique"]')
    await pg.check('[data-doc="manuel"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(250)
    # étape 3 : participants, évaluation, émargement
    for nom in ['Julie MARTIN', 'Paul LEROY']:
        await pg.fill('#fmNom', nom)
        await pg.press('#fmNom', 'Enter')
        await pg.wait_for_timeout(250)
    await pg.fill('#fmNom', 'julie martin')                 # doublon refusé
    await pg.click('[data-a="fm-ajouter"]')
    await pg.wait_for_timeout(200)
    verifier(len(await pg.query_selector_all('.fm-participant')) == 2, 'un participant en double ne doit pas être ajouté')
    await pg.click('[data-eval="acquis"][data-p="0"]')
    await pg.click('[data-eval="consolider"][data-p="1"]')
    await pg.wait_for_timeout(200)
    await pg.click('[data-a="fm-signer-tous"]')
    await signer_participant(pg)
    await signer_participant(pg)
    verifier(len(await pg.query_selector_all('.fm-sig img')) == 2, 'les deux signatures d\'émargement doivent s\'afficher')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(250)
    verifier(await pg.query_selector('.fm-statut.ok'), 'la formation complète doit être signalée au bilan')
    await pg.click('.assistant-nav [data-a="enregistrer"]')
    await pg.wait_for_timeout(1200)
    verifier(await pg.inner_text('.ev-groupe-titre.formations .compte') == '1', 'la formation doit apparaître dans l\'onglet Formations')
    verifier('Formation complète' in await pg.inner_text('.ev-carte.formation'), 'la carte doit indiquer une formation complète')
    r = await t.rapport_stocke()
    f = [e for e in r['evenements'] if e.get('nature') == 'formation'][0]['formation']
    verifier([p['evaluation'] for p in f['participants']] == ['acquis', 'consolider'], 'évaluations : %s' % f['participants'])
    # les signatures sont dans le rapport en mémoire et dans la base d'images ; la copie locale n'en garde que la date
    sig = await pg.evaluate('''() => APP.rapport.evenements.filter(e => e.nature === 'formation')[0].formation.participants.map(p => String(p.signature || '').slice(0, 15))''')
    verifier(all(x.startswith('data:image/jpeg') for x in sig) and all(p['signeA'] for p in f['participants']),
             'signatures d\'émargement non enregistrées : %s' % sig)
    verifier(not any(p.get('signature') for p in f['participants']), 'image de signature restée dans la copie locale du rapport')
    verifier([p['libelle'] for p in f['points']][-1] == 'Gestion des bourrages', 'point ajouté à la main absent : %s' % f['points'])
    verifier(f.get('sujets') == ['Conduite de la machine', 'Changement de format'], 'sujets : %s' % f.get('sujets'))
    # formation enregistrée avant le choix multiple : son intitulé devient son sujet
    ancien = await pg.evaluate('''() => Report.formationDe({ nature: "formation", formation: { intitule: "Changement de format" } })''')
    verifier(ancien['sujets'] == ['Changement de format'] and ancien['titre'] == 'Changement de format',
             'ancienne formation mal relue : %s' % ancien)

    # base : enregistrement léger (signatures rangées avec les photos), relu complet
    await pg.wait_for_timeout(1000)
    lu = await pg.evaluate('''async (id) => {
      const brut = await new Promise(res => { const q = indexedDB.open("bfr_sav_v3");
        q.onsuccess = () => { const rq = q.result.transaction(["rapports"]).objectStore("rapports").get(id);
          rq.onsuccess = () => res(rq.result); }; });
      const complet = await RapportDB.getRapport(id);
      const sigs = (x) => x.evenements.filter(e => e.nature === "formation")[0].formation.participants.map(p => (p.signature || "").slice(0, 15));
      return { brut: sigs(brut), complet: sigs(complet) };
    }''', r['id'])
    verifier(lu['brut'] == ['', ''], 'signatures encore dans l\'enregistrement du rapport : %s' % lu['brut'])
    verifier(all(s.startswith('data:image/jpeg') for s in lu['complet']), 'signatures non relues de la base : %s' % lu['complet'])
    hist = await pg.evaluate('() => (localStorage["sav3.rapports"] || "").split("data:image/jpeg").length - 1')
    verifier(hist == 0, 'l\'historique du localStorage contient %d signature(s)' % hist)

    # PDF : partie Formation, émargement avec signatures, mention de validation
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pg.wait_for_selector('[data-a="dl"]', timeout=30000)
    chemin_pdf = await t.telecharger('[data-a="dl"] >> visible=true')
    lecteur = PdfReader(chemin_pdf)
    plat = re.sub(r'\s+', ' ', '\n'.join(page.extract_text() or '' for page in lecteur.pages))
    for attendu in ['FORMATION DES OPÉRATEURS', "Feuille d'émargement", 'Julie MARTIN', 'Paul LEROY', 'À consolider',
                    'Émargement : 2/2', 'Conduite de la machine, Changement de format', '09:00 - 11:30 (2 h 30)', 'Gestion des bourrages',
                    'ont suivi la formation décrite', 'Opérateurs formés']:
        verifier(attendu.upper() in plat.upper(), '« %s » absent du PDF' % attendu)
    largeurs = [int(o.get_object().get('/Width', 0)) for page in lecteur.pages
                for o in ((page.get('/Resources') or {}).get('/XObject') or {}).values()
                if o.get_object().get('/Subtype') == '/Image']
    # (les logos font 460 px de large ; aucune autre image dans ce rapport que les signatures)
    verifier(len([w for w in largeurs if w != 460]) >= 2, 'signatures d\'émargement absentes du PDF (largeurs : %s)' % largeurs)
    # Word : feuille d'émargement avec les deux signatures
    await t.fermer_feuilles()
    chemin_docx = await t.telecharger('[data-a="word"] >> visible=true >> nth=0')
    with zipfile.ZipFile(chemin_docx) as z:
        verifier(z.testzip() is None, 'fichier Word corrompu')
        doc = z.read('word/document.xml').decode('utf-8')
        doc_texte = html.unescape(re.sub(r'<[^>]+>', '', doc))
        for attendu in ["Feuille d'émargement", 'Julie MARTIN', 'À consolider', 'Programme de la formation']:
            verifier(attendu in doc_texte, '« %s » absent du Word' % attendu)
        verifier(len(set(re.findall(r'r:embed="([^"]+)"', doc))) >= 2, 'signatures d\'émargement absentes du Word')
    # version anglaise : libellés de la formation traduits
    b64 = await pg.evaluate('''async () => {
      const r = JSON.parse(localStorage["sav3.rapport"]), s = JSON.parse(localStorage["sav3.settings"]);
      const res = await Report.genererPDF(r, s, { langue: "en", suffixe: true });
      const buf = new Uint8Array(await res.blob.arrayBuffer());
      let bin = ""; for (let k = 0; k < buf.length; k++) bin += String.fromCharCode(buf[k]);
      return btoa(bin);
    }''')
    en = re.sub(r'\s+', ' ', '\n'.join(pg_.extract_text() or '' for pg_ in PdfReader(io.BytesIO(base64.b64decode(b64))).pages))
    for attendu in ['OPERATOR TRAINING', 'Attendance sheet', 'Needs reinforcement', 'Machine operation, Format changeover', 'Topics',
                    'attended the training described']:
        verifier(attendu.upper() in en.upper(), '« %s » absent de la version anglaise' % attendu)
    await t.fermer()
    return t


async def test_fiche_responsable_sav(nav, adresse):
    """Le responsable SAV prépare la fiche et l'envoie par un lien ; le technicien
    ouvre le lien, l'intervention est créée pré-remplie ; il indique les pièces
    laissées sur site, seules celles-ci sont au rapport."""
    a = await Telephone(nav, adresse).ouvrir()
    pa = a.pg
    await a.ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=adresse.rstrip('/'))
    await a.identite('Marc', 'DUPUIS')
    await pa.evaluate('APP.sauver(true)')
    rapport_tech = await a.rapport_stocke()
    verifier(rapport_tech.get('id'), 'rapport du technicien non enregistré')
    # rôle « Responsable SAV » (l'application se recharge)
    await a.menu('reglages')
    await pa.click('#cardRole input[value="rsav"]')
    await pa.wait_for_timeout(2500)
    await pa.wait_for_load_state('networkidle')
    verifier(await pa.evaluate('document.body.classList.contains("mode-rsav")'), 'le mode Responsable SAV doit être actif')
    verifier(not await pa.is_visible('#btnAjouter'), 'pas d\'ajout d\'évènement pour le responsable SAV')
    verifier(await pa.evaluate('JSON.parse(localStorage["sav3.settings"]).technicien.fonction') == 'Responsable SAV',
             'la fonction doit devenir « Responsable SAV »')
    await a.client('FROMAGERIE DU JURA')
    await pa.click('[data-a="editer-client"] >> nth=0')
    await pa.wait_for_timeout(300)
    verifier(not await pa.query_selector('.sheet.open [data-fk="numero"]'), 'pas de n° de rapport dans une fiche')
    await pa.fill('.sheet.open [data-fk="objet"]', 'Bruit anormal sur la découpe')
    await pa.fill('.sheet.open [data-fk="date"]', '2099-03-15')
    await pa.click('.sheet.open [data-a="ok"]')
    await pa.wait_for_timeout(300)
    for nom, ref, q in [('Roulement SKF 6205', 'SKF-6205-2RS', '4'), ('Courroie SPZ 1250', 'SPZ-1250', '1')]:
        await pa.click('#btnAjouterPiece')
        await pa.wait_for_timeout(300)
        verifier(not await pa.query_selector('#pcPhotoZone'), 'pas de photo pour une pièce à emporter')
        await pa.fill('#pcDenom', nom)
        await pa.fill('#pcRef', ref)
        await pa.fill('#pcQte', q)
        await pa.click('[data-a="sauvegarder-piece"]')
        await pa.wait_for_timeout(300)
    verifier(await pa.is_visible('#ficheManque'), 'l\'e-mail du technicien manque : l\'écran doit le dire')
    await pa.fill('[data-k="envoi.nom"]', 'René TISSOT')
    await pa.fill('[data-k="envoi.fonction"]', 'Technicien SAV')
    await pa.fill('[data-k="envoi.tel"]', '06 11 22 33 44')
    await pa.fill('[data-k="envoi.email"]', 'rene@exemple.fr')
    # fiche complète d'un deuxième technicien sur site
    await pa.click('[data-a="fiche-ajouter-tech"]')
    await pa.wait_for_timeout(300)
    await pa.fill('[data-k="envoi.equipe.0.nom"]', 'Thomas BERNARD')
    await pa.fill('[data-k="envoi.equipe.0.fonction"]', 'Automaticien')
    await pa.fill('[data-k="envoi.equipe.0.tel"]', '06 99 88 77 66')
    await pa.fill('[data-k="envoi.equipe.0.email"]', 'thomas@exemple.fr')
    await pa.fill('[data-k="envoi.consignes"]', 'Badge à l\'accueil.\nAppeler M. Rivière en arrivant.')
    verifier(not await pa.is_visible('#ficheManque'), 'tout est renseigné : plus rien ne doit manquer')
    await pa.wait_for_timeout(900)
    await pa.click('[data-a="fiche-copier-lien"]')
    await pa.wait_for_timeout(800)
    lien = await pa.input_value('#ficheLien')
    verifier('#fiche=z' in lien and len(lien) < 2000, 'lien de fiche inattendu (%d caractères) : %s' % (len(lien), lien[:80]))
    verifier(await pa.evaluate('navigator.clipboard.readText()') == lien, 'le lien doit être copié')
    await pa.click('[data-a="fiche-copier-message"]')
    await pa.wait_for_timeout(800)
    message = await pa.evaluate('navigator.clipboard.readText()')
    for attendu in ['Bonjour René,', 'Client : FROMAGERIE DU JURA', '4 × Roulement SKF 6205 (réf. SKF-6205-2RS)',
                    'prévue le 15/03/2099', 'Appeler M. Rivière', lien.split('#')[0] + '#fiche=z', 'Marc DUPUIS — Responsable SAV',
                    'Avec : Thomas BERNARD (Automaticien — 06 99 88 77 66)']:
        verifier(attendu in message, '« %s » absent du message de la fiche' % attendu[:60])
    # fiches rangées à part : le rapport du technicien n'est pas touché
    verifier((await a.rapport_stocke()).get('id') == rapport_tech.get('id'), 'le rapport du technicien a été modifié')
    fiche = await pa.evaluate('JSON.parse(localStorage["sav3.fiche"])')
    verifier(fiche['client']['nom'] == 'FROMAGERIE DU JURA', 'fiche en préparation non enregistrée')
    await a.menu('historique')
    verifier('FROMAGERIE DU JURA' in await pa.inner_text('.sheet.open'), 'la fiche doit être dans « Fiches préparées »')
    await a.fermer_feuilles()
    # le décodage marche aussi sans DecompressionStream (navigateur ancien)
    lu = await pa.evaluate('(l) => APP.Fiche.decoder(l, true).then(f => [f.client.nom, f.pieces.length, f.par.nom])', lien)
    verifier(lu == ['FROMAGERIE DU JURA', 2, 'Marc DUPUIS'], 'décodage de secours : %s' % lu)
    # navigateur sans compression : lien plus long, lu de la même façon
    brut = await pa.evaluate('''async () => { const C = window.CompressionStream; window.CompressionStream = undefined;
        try { return await APP.lienFiche(); } finally { window.CompressionStream = C; } }''')
    verifier('#fiche=j' in brut, 'lien sans compression attendu')
    verifier(await pa.evaluate('(l) => APP.Fiche.decoder(l).then(f => f.machines[0].serie)', brut) == 'SN-0387', 'lien non compressé illisible')

    # ---------- technicien : le lien crée l'intervention ----------
    b = await Telephone(nav, lien).ouvrir()
    pb = b.pg
    await pb.wait_for_timeout(2500)          # premier lancement : l'appli peut se recharger une fois
    await pb.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    verifier('Badge à l\'accueil' in await pb.inner_text('.sheet.open'), 'consignes absentes de la fiche reçue')
    verifier('#fiche' not in pb.url, 'le lien doit être retiré de l\'adresse')
    await pb.click('.sheet.open [data-a="fiche-creer"]')
    await pb.wait_for_timeout(800)
    await b.identite('René', 'TISSOT')
    await pb.wait_for_timeout(600)
    r = await b.rapport_stocke()
    verifier(r['client']['nom'] == 'FROMAGERIE DU JURA' and r['client']['contact'] == 'M. Rivière', 'client : %s' % r['client'])
    verifier(r['machines'][0]['serie'] == 'SN-0387' and r['objet'] == 'Bruit anormal sur la découpe', 'machine / objet non repris')
    verifier(r['date'] == '2099-03-15' and r['typeIntervention'] == 'sav', 'date prévue / type : %s %s' % (r['date'], r.get('typeIntervention')))
    verifier([(t['nom'], t['fonction']) for t in r['techniciens']] == [('René TISSOT', 'Technicien SAV'), ('Thomas BERNARD', 'Automaticien')],
             'techniciens : %s' % r['techniciens'])
    verifier([(p['denomination'], p['quantite'], p['prevue'], p['statut']) for p in r['pieces']] ==
             [('Roulement SKF 6205', 4, True, ''), ('Courroie SPZ 1250', 1, True, '')], 'pièces : %s' % r['pieces'])
    verifier('Appeler M. Rivière' in r['fiche']['consignes'], 'consignes non reprises')
    verifier('Appeler M. Rivière' in await pb.inner_text('#zoneEntete'), 'consignes absentes de l\'écran')
    verifier(not await pb.query_selector('.fiche-recue-carte'), 'la fiche utilisée doit quitter l\'écran')
    # le même lien rouvert : signalé comme déjà utilisé
    await pb.goto(lien)
    await pb.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    verifier('déjà servi' in await pb.inner_text('.sheet.open'), 'une fiche déjà utilisée doit être signalée')
    await b.fermer_feuilles()
    # pièces : une laissée sur site, l'autre rapportée
    await pb.click('[data-a="piece-statut"][data-statut="laissee"] >> nth=0')
    await pb.wait_for_timeout(300)
    await pb.click('[data-a="piece-statut"][data-statut="rapportee"] >> nth=1')
    await pb.wait_for_timeout(1000)
    verifier([p['statut'] for p in (await b.rapport_stocke())['pieces']] == ['laissee', 'rapportee'], 'choix des pièces non enregistré')
    await pb.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pb.wait_for_selector('[data-a="dl"]', timeout=30000)
    chemin_pdf = await b.telecharger('[data-a="dl"] >> visible=true')
    plat = re.sub(r'\s+', ' ', '\n'.join(page.extract_text() or '' for page in PdfReader(chemin_pdf).pages))
    verifier('Roulement SKF 6205' in plat, 'la pièce laissée sur site doit être au rapport')
    verifier('Courroie SPZ 1250' not in plat, 'la pièce rapportée ne doit pas être au rapport')
    # iPhone (application de l'écran d'accueil) : coller le lien reçu
    await b.menu('recevoir-fiche')
    await pb.fill('#ficheColle', 'Bonjour René,\nTouchez ce lien :\n' + lien + '\nMarc')
    await pb.click('[data-a="fiche-lire"]')
    await pb.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=5000)
    await b.fermer()

    # nouvelle fiche : les fiches techniciens déjà saisies sont proposées
    await pa.click('[data-a="fiche-nouvelle"]')
    await pa.wait_for_timeout(600)
    await pa.click('[data-a="fiche-ajouter-tech"]')
    await pa.wait_for_timeout(300)
    await pa.type('[data-k="envoi.equipe.0.nom"]', 'thom')
    await pa.wait_for_selector('#zoneEvenements [data-tech-nom="Thomas BERNARD"]', timeout=3000)
    await pa.click('#zoneEvenements [data-tech-nom="Thomas BERNARD"]')
    await pa.wait_for_timeout(1000)
    eq = (await pa.evaluate('JSON.parse(localStorage["sav3.fiche"])'))['envoi']['equipe'][0]
    verifier((eq['nom'], eq['fonction'], eq['tel'], eq['email']) == ('Thomas BERNARD', 'Automaticien', '06 99 88 77 66', 'thomas@exemple.fr'),
             'fiche technicien proposée incomplète : %s' % eq)
    await pa.click('[data-a="fiche-destinataire"][data-nom="René TISSOT"]')
    await pa.wait_for_timeout(600)
    verifier(await pa.input_value('[data-k="envoi.tel"]') == '06 11 22 33 44', 'le destinataire choisi doit remplir sa fiche')

    # retour en « Technicien » sur le premier appareil : son rapport revient
    await a.menu('reglages')
    await pa.click('#cardRole input[value="technicien"]')
    await pa.wait_for_timeout(2500)
    await pa.wait_for_load_state('networkidle')
    verifier(not await pa.evaluate('document.body.classList.contains("mode-rsav")'), 'le mode Technicien doit revenir')
    await a.fermer_feuilles()
    verifier(await pa.is_visible('#btnAjouter'), 'l\'ajout d\'évènement doit revenir')
    verifier((await a.rapport_stocke()).get('id') == rapport_tech.get('id'), 'le rapport du technicien doit revenir')
    await a.fermer()
    a.erreurs += b.erreurs
    a.dialogues_natifs += b.dialogues_natifs
    return a


async def test_balayage_formation_fiches(nav, adresse):
    """Revue du 29/10 : cas limites des formations et des fiches, écrans de 320 px."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    # --- formation : comptes, sujets, horaires, domaine ---
    res = await pg.evaluate('''() => {
      const S = APP.reglages;
      const p = (nom) => ({ id: nom, nom: nom, evaluation: 'acquis', signeA: 'x' });
      const f = (id, part, extra) => Object.assign({ id: id, nature: 'formation', heure: '2026-10-29T08:00:00Z', domaine: 'MECANIQUE',
        formation: Object.assign({ sujets: ['Conduite de la machine'], debut: '09:00', fin: '11:00', points: [{ id: 'a', libelle: 'x' }],
          methodes: ['pratique'], participants: part }, extra || {}) });
      const e = Report.etat({ evenements: [f('f1', [p('Julie MARTIN'), p('Paul LEROY')]), f('f2', [p('julie martin')])], chrono: {} }, S);
      const inconnu = Report.formationDe({ formation: { sujets: ['Sujet retiré de la liste', 'Changement de format'] } });
      const inverse = Report.bilanFormation(f('f3', [p('A')], { debut: '10:00', fin: '09:00' }));
      const nul = Report.bilanFormation(f('f4', [p('A')], { debut: '10:00', fin: '10:00' }));
      return { distincts: e.formes.distincts, n: e.formes.n, meca: e.parDomaine.MECANIQUE || 0,
        sujets: inconnu.sujets, inverse: inverse.complet, nul: nul.complet, manques: nul.manques };
    }''')
    verifier(res['distincts'] == 2 and res['n'] == 3, 'opérateurs distincts : %s' % res)
    verifier(res['meca'] == 0, 'une formation ne doit pas compter dans la répartition par domaine : %s' % res)
    verifier(res['sujets'] == ['Changement de format', 'Sujet retiré de la liste'], 'sujet hors liste perdu : %s' % res['sujets'])
    verifier(not res['inverse'] and not res['nul'] and 'horaires' in ' '.join(res['manques']), 'horaires incohérents acceptés : %s' % res)
    # sujet unique trop long pour le bandeau : imprimé en entier dans la fiche de session
    b64 = await pg.evaluate('''async () => {
      const r = JSON.parse(JSON.stringify(APP.rapport));
      r.typeIntervention = 'sav';
      r.evenements = [{ id: 'f9', nature: 'formation', heure: new Date().toISOString(), formation: {
        sujets: [], intitule: 'Remise en route complète de la ligne de découpe après arrêt prolongé et redémarrage progressif',
        debut: '09:00', fin: '10:00', participants: [] } }];
      const res = await Report.genererPDF(r, APP.reglages, {});
      const buf = new Uint8Array(await res.blob.arrayBuffer());
      let bin = ''; for (let k = 0; k < buf.length; k++) bin += String.fromCharCode(buf[k]);
      return btoa(bin); }''')
    plat = re.sub(r'\s+', ' ', '\n'.join(x.extract_text() or '' for x in PdfReader(io.BytesIO(base64.b64decode(b64))).pages))
    verifier('après arrêt prolongé et redémarrage progressif' in plat, 'sujet long coupé dans le PDF')

    # --- liens de fiche : encodés, coupés, sans deflate-raw, champs douteux ---
    res = await pg.evaluate('''async () => {
      const F = APP.Fiche;
      const base = 'https://exemple.fr/app/#fiche=';
      const code = await F.encoder({ t: 'fiche-bfr', v: 1, id: 'r1', cree: 5, langue: 'xx', client: { nom: 'ACME', tel: 33 },
        machines: [null, { designation: 'Presse' }], pieces: [null, { denomination: 'Joint', quantite: 'abc' }], techniciens: ['Luc', { nom: '' }] });
      const lien = base + code;
      const out = {};
      const f = await F.decoder(lien);
      out.propre = [f.cree, f.langue, f.client.tel, f.machines.length, f.pieces.length, f.pieces[0].quantite, f.techniciens.length];
      out.encode = (await F.decoder('https://safelinks.exemple/?url=' + encodeURIComponent(lien))).client.nom;
      out.coupe = (await F.decoder('Bonjour,\\n' + base + code.slice(0, 30) + '\\n' + code.slice(30) + '\\nMarc')).client.nom;
      // texte brut coupé tous les 76 caractères (Outlook sur PC), lien entre chevrons
      const long = await F.encoder({ t: 'fiche-bfr', v: 1, id: 'r2', client: { nom: 'ACME' },
        consignes: Array.from({ length: 300 }, (_, k) => ((k * 7919) % 100003).toString(36)).join(' ') });
      out.longueur = long.length;
      out.outlook = (await F.decoder('Bonjour,\\nTouchez ce lien :\\n' + ('<' + base + long + '>').match(/.{1,76}/g).join('\\n') + '\\n\\nMarc')).client.nom;
      const D = window.DecompressionStream;
      window.DecompressionStream = function () { throw new TypeError('deflate-raw non pris en charge'); };
      try { out.ancien = (await F.decoder(lien)).client.nom; } finally { window.DecompressionStream = D; }
      return out; }''')
    verifier(res['propre'] == ['5', '', '33', 1, 1, 1, 1], 'champs du lien mal vérifiés : %s' % res['propre'])
    verifier(res['longueur'] > 76 * 8, 'lien de test trop court : %s' % res['longueur'])
    verifier(res['encode'] == 'ACME' and res['coupe'] == 'ACME' and res['ancien'] == 'ACME' and res['outlook'] == 'ACME',
             'lien encodé/coupé/ancien navigateur : %s' % res)

    # --- écrans de 320 px : rien ne dépasse ---
    await pg.set_viewport_size({'width': 320, 'height': 640})
    await t.evenement('Remplacement du roulement.', nature='travail', resultat='resolu')
    await pg.click('[data-a="ajouter-formation"] >> nth=0')
    await pg.wait_for_timeout(300)
    await pg.click('[data-intitule="Conduite de la machine"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    largeurs = await pg.evaluate('''() => { const nav = document.querySelector('.assistant-nav').getBoundingClientRect();
      const dates = [...document.querySelectorAll('.fm-horaires input')].map(i => i.getBoundingClientRect().width);
      return { nav: nav.right, boutons: [...document.querySelectorAll('.assistant-nav .btn')].map(b => Math.round(b.getBoundingClientRect().right)), dates: dates }; }''')
    verifier(max(largeurs['boutons']) <= 320, 'barre de l\'assistant hors de l\'écran : %s' % largeurs)
    verifier(min(largeurs['dates']) >= 110, 'champs de date et d\'heure trop étroits : %s' % largeurs['dates'])
    await pg.click('.assistant-bar [data-a="enregistrer"]')
    await pg.wait_for_timeout(600)
    await t.fermer_feuilles()
    await pg.click('#btnAjouterPiece')
    await pg.wait_for_timeout(300)
    await pg.fill('#pcDenom', 'Courroie crantée HTD 8M très longue dénomination')
    await pg.fill('#pcRef', 'HTD-8M-1200-ZZ')
    await pg.click('[data-a="sauvegarder-piece"]')
    await pg.wait_for_timeout(500)
    debord = await pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    verifier(debord <= 0, 'l\'écran principal déborde de %d px à 320 px' % debord)
    bouton = await pg.evaluate('''() => { const b = document.querySelector('#cardPieces [data-a="supprimer-piece"]').getBoundingClientRect();
      return b.right <= document.documentElement.clientWidth; }''')
    verifier(bouton, 'le bouton de suppression de la pièce doit être visible sans défilement')
    verifier(not await pg.query_selector('[data-a="horodater"]'), 'bouton « Horodater » sans effet encore présent')
    await pg.set_viewport_size({'width': 390, 'height': 844})

    # --- responsable SAV : ancien format, propositions, fiche incomplète conservée, message court ---
    await pg.evaluate('''() => { const s = JSON.parse(localStorage["sav3.settings"]); s.role = "rsav"; localStorage["sav3.settings"] = JSON.stringify(s);
      localStorage["sav3.fiche"] = JSON.stringify({ id: 'rold', client: { nom: 'ACME' }, envoi: { nom: 'René TISSOT', email: 'r@x.fr', autres: 'Thomas BERNARD, Julie MARTIN', consignes: '' } });
      localStorage["sav3.techniciensFiches"] = JSON.stringify([{ nom: 'Luc PETIT', fonction: 'Mécanicien', tel: '', email: '' },
        { nom: 'René TISSOT', fonction: 'Automaticien', tel: '06', email: 'r@x.fr' }]); }''')
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1200)
    await t.fermer_feuilles()
    noms = await pg.evaluate('[...document.querySelectorAll("[data-k$=\\".nom\\"][data-k^=\\"envoi.equipe\\"]")].map(i => i.value)')
    verifier(noms == ['Thomas BERNARD', 'Julie MARTIN'], 'collègues d\'une fiche de l\'ancien format perdus : %s' % noms)
    # propositions : le destinataire n'est pas reproposé ; un choix remplace toute la fiche
    await pg.click('[data-k="envoi.equipe.0.nom"]')
    await pg.fill('[data-k="envoi.equipe.0.nom"]', '')
    await pg.type('[data-k="envoi.equipe.0.nom"]', 'r')
    await pg.wait_for_timeout(300)
    verifier(not await pg.query_selector('#zoneEvenements [data-tech-nom="René TISSOT"]'), 'le destinataire ne doit pas être reproposé')
    await pg.fill('[data-k="envoi.email"]', 'ancien@x.fr')
    await pg.fill('[data-k="envoi.nom"]', '')
    await pg.type('[data-k="envoi.nom"]', 'Luc')
    await pg.wait_for_selector('#zoneEvenements [data-tech-nom="Luc PETIT"]', timeout=3000)
    await pg.click('#zoneEvenements [data-tech-nom="Luc PETIT"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.input_value('[data-k="envoi.email"]') == '', 'l\'e-mail du technicien précédent doit être effacé')
    # message trop long pour la messagerie : version courte, lien compris
    await pg.fill('[data-k="envoi.email"]', 'luc@x.fr')
    await pg.fill('[data-k="envoi.consignes"]', 'Consigne très détaillée. ' * 70)
    await pg.wait_for_timeout(900)
    mail = await pg.evaluate('APP.mailFiche()')
    verifier(mail['court'] and len(mail['url']) <= 2600 and '%23fiche%3D' in mail['url'], 'message de fiche trop long : %d car.' % len(mail['url']))
    # fiche avec seulement le technicien : conservée dans « Fiches préparées »
    await pg.click('[data-a="fiche-nouvelle"]')
    await pg.wait_for_timeout(600)
    await pg.fill('[data-k="envoi.nom"]', 'Julie MARTIN')
    await pg.wait_for_timeout(1000)
    await pg.click('[data-a="fiche-nouvelle"]')
    await pg.wait_for_timeout(800)
    fiches = await pg.evaluate('JSON.parse(localStorage["sav3.fiches"]).map(f => f.envoi && f.envoi.nom)')
    verifier('Julie MARTIN' in fiches, 'une fiche avec seulement le technicien a été jetée : %s' % fiches)
    await t.fermer()
    return t


async def test_techniciens_et_numero(nav, adresse):
    """Responsable SAV : sa liste de techniciens rangée par site, et le N° d'intervention
    de la fiche, qui devient le numéro du rapport du technicien."""
    a = await Telephone(nav, adresse).ouvrir()
    pa = a.pg
    await a.ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=adresse.rstrip('/'))
    await a.identite('Marc', 'DUPUIS')
    await a.menu('reglages')
    await pa.click('#cardRole input[value="rsav"]')
    await pa.wait_for_timeout(2500)
    await pa.wait_for_load_state('networkidle')
    await a.fermer_feuilles()

    # ---------- « Mes techniciens » ----------
    await a.menu('techniciens')
    verifier('Votre liste est vide' in await pa.inner_text('.sheet.open'), 'liste vide : explication attendue')

    async def ajouter(nom, fonction, site, tel, email):
        await pa.click('.sheet.open [data-a="tech-ajouter"]')
        await pa.wait_for_selector('#techNom')
        await pa.fill('#techNom', nom)
        await pa.fill('#techFonction', fonction)
        await pa.fill('#techSite', site)
        await pa.fill('#techTel', tel)
        await pa.fill('#techEmail', email)
        await pa.click('.sheet.open [data-a="tech-enregistrer"]')
        await pa.wait_for_timeout(300)
    await ajouter('Thomas BERNARD', 'Automaticien', 'Blyes', '06 99 88 77 66', 'thomas@exemple.fr')
    await ajouter('Julie MARTIN', 'Mécanicienne', 'Coulommiers', '06 55 44 33 22', 'julie@exemple.fr')
    await ajouter('Luc PETIT', 'Électricien', 'blyes', '', '')           # même site, écrit autrement
    await ajouter('Paul LEROY', 'Régleur', 'Agence Sud', '', 'paul@exemple.fr')
    # doublon et nom vide refusés
    await ajouter('thomas bernard', 'Autre', '', '', '')
    verifier(await pa.is_visible('#techNom'), 'un doublon ne doit pas être enregistré')
    await pa.fill('#techNom', '')
    await pa.click('.sheet.open [data-a="tech-enregistrer"]')
    await pa.wait_for_timeout(300)
    verifier(await pa.is_visible('#techNom'), 'un technicien sans nom ne doit pas être enregistré')
    await pa.click('.sheet.open [data-a="tech-retour"]')
    await pa.wait_for_timeout(300)
    liste = await pa.evaluate('JSON.parse(localStorage["sav3.techniciensFiches"])')
    verifier(sorted((t['nom'], t['site']) for t in liste) == [('Julie MARTIN', 'Coulommiers'), ('Luc PETIT', 'Blyes'),
             ('Paul LEROY', 'Agence Sud'), ('Thomas BERNARD', 'Blyes')], 'liste enregistrée : %s' % liste)
    titres = await pa.eval_on_selector_all('.sheet.open .tech-groupe-titre', 'els => els.map(e => e.textContent.replace(/\\s+/g, " ").trim())')
    verifier(titres == ['Agence Sud 1', 'Blyes 2', 'Coulommiers 1'], 'regroupement par site : %s' % titres)
    # filtre par site, puis recherche
    await pa.click('.sheet.open [data-a="tech-site"][data-site="blyes"]')
    await pa.wait_for_timeout(200)
    noms = await pa.eval_on_selector_all('.sheet.open .tech-nom', 'els => els.map(e => e.innerText)')
    verifier(noms == ['Luc PETIT', 'Thomas BERNARD'], 'filtre Blyes : %s' % noms)
    await pa.click('.sheet.open [data-a="tech-site"][data-site=""]')
    await pa.fill('#techRech', 'mécani')
    await pa.wait_for_timeout(200)
    verifier(await pa.eval_on_selector_all('.sheet.open .tech-nom', 'els => els.map(e => e.innerText)') == ['Julie MARTIN'], 'recherche par fonction')
    await pa.fill('#techRech', '')
    await pa.wait_for_timeout(200)
    # modifier puis retirer
    await pa.click('.sheet.open [data-a="tech-modifier"][data-nom="Luc PETIT"]')
    await pa.wait_for_selector('#techSite')
    await pa.click('.sheet.open [data-a="tech-choisir-site"][data-site="Coulommiers"]')
    await pa.click('.sheet.open [data-a="tech-enregistrer"]')
    await pa.wait_for_timeout(300)
    await pa.click('.sheet.open [data-a="tech-modifier"][data-nom="Luc PETIT"]')
    await pa.wait_for_selector('[data-a="tech-supprimer"]')
    await pa.click('.sheet.open [data-a="tech-supprimer"]')
    await pa.wait_for_timeout(600)
    noms = sorted(t['nom'] for t in await pa.evaluate('JSON.parse(localStorage["sav3.techniciensFiches"])'))
    verifier(noms == ['Julie MARTIN', 'Paul LEROY', 'Thomas BERNARD'], 'technicien retiré : %s' % noms)
    # petit écran : la liste tient dans la largeur
    await pa.set_viewport_size({'width': 320, 'height': 640})
    await pa.wait_for_timeout(300)
    deb = await pa.evaluate('''() => { const p = document.querySelector('.sheet.open .panel');
      return [...p.querySelectorAll('.tech-carte .btn')].filter(b => b.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length
        + Math.max(0, p.scrollWidth - p.clientWidth); }''')
    verifier(deb == 0, 'la liste des techniciens déborde à 320 px')
    await pa.set_viewport_size({'width': 390, 'height': 844})
    await a.fermer_feuilles()

    # ---------- la fiche : destinataire et technicien sur site depuis la liste ----------
    await a.client('FROMAGERIE DU JURA')
    await pa.click('[data-a="fiche-liste-tech"]')
    await pa.wait_for_selector('.sheet.open .tech-carte')
    await pa.click('.sheet.open [data-a="tech-dest"][data-nom="Thomas BERNARD"]')
    await pa.wait_for_timeout(300)
    await pa.click('.sheet.open [data-a="tech-equipe"][data-nom="Julie MARTIN"]')
    await pa.wait_for_timeout(300)
    etats = await pa.eval_on_selector_all('.sheet.open .tech-etat', 'els => els.map(e => e.innerText)')
    verifier(sorted(etats) == ['destinataire', 'sur site'], 'états dans la liste : %s' % etats)
    await a.fermer_feuilles()
    verifier(await pa.input_value('[data-k="envoi.email"]') == 'thomas@exemple.fr' and await pa.input_value('[data-k="envoi.site"]') == 'Blyes',
             'le destinataire choisi dans la liste doit remplir sa fiche (avec le site)')
    verifier(await pa.input_value('[data-k="envoi.equipe.0.nom"]') == 'Julie MARTIN', 'technicien sur site ajouté depuis la liste')
    # propositions par site : « agen » → Paul LEROY (Agence Sud) ; Julie, déjà dans la fiche, n'est pas reproposée
    await pa.click('[data-a="fiche-ajouter-tech"]')
    await pa.wait_for_timeout(300)
    await pa.type('[data-k="envoi.equipe.1.nom"]', 'agen')
    await pa.wait_for_selector('#zoneEvenements [data-tech-nom="Paul LEROY"]', timeout=3000)
    await pa.click('#zoneEvenements [data-tech-nom="Paul LEROY"]')
    await pa.wait_for_timeout(500)
    verifier(await pa.input_value('[data-k="envoi.equipe.1.site"]') == 'Agence Sud', 'site repris par la proposition')

    # ---------- N° d'intervention ----------
    await pa.click('[data-a="editer-client"] >> nth=0')
    await pa.wait_for_timeout(300)
    verifier(not await pa.query_selector('.sheet.open [data-a="num-suivant"]'), 'pas de proposition sans fiche numérotée')
    await pa.fill('.sheet.open [data-fk="numeroIntervention"]', 'INT-2026-0042')
    await pa.fill('.sheet.open [data-fk="date"]', '2099-04-02')
    await pa.click('.sheet.open [data-a="ok"]')
    await pa.wait_for_timeout(500)
    verifier('N° INT-2026-0042' in await pa.inner_text('#hdrNum'), 'le N° d\'intervention doit être en tête : %s' % await pa.inner_text('#hdrNum'))
    verifier('INT-2026-0042' in await pa.inner_text('#zoneEntete'), 'N° d\'intervention absent du récapitulatif')
    await pa.wait_for_timeout(900)
    await pa.click('[data-a="fiche-copier-message"]')
    await pa.wait_for_timeout(800)
    message = await pa.evaluate('navigator.clipboard.readText()')
    # copie « riche » : un vrai lien cliquable une fois collé dans Outlook ou Gmail ; lien entre chevrons dans le texte brut
    html_copie = await pa.evaluate('''async () => { const it = (await navigator.clipboard.read())[0];
      return it.types.includes('text/html') ? await (await it.getType('text/html')).text() : ''; }''')
    verifier('>Ouvrir la fiche d\'intervention N° INT-2026-0042 — FROMAGERIE DU JURA</a>' in html_copie and '#fiche=' in html_copie,
             'lien cliquable absent de la copie : %s' % html_copie[:200])
    verifier(re.search(r'<https?://[^\s>]+#fiche=[zj][A-Za-z0-9_-]+>', message), 'lien sans chevrons dans le message')
    for attendu in ['Voici la fiche de l\'intervention N° INT-2026-0042 prévue le 02/04/2099',
                    'Avec : Julie MARTIN (Mécanicienne — Coulommiers — 06 55 44 33 22) ; Paul LEROY (Régleur — Agence Sud)']:
        verifier(attendu in message, '« %s » absent du message' % attendu[:70])
    mail = await pa.evaluate('APP.mailFiche()')
    verifier('N%C2%B0%20INT-2026-0042' in mail['url'], 'N° d\'intervention absent de l\'objet de l\'e-mail')
    await pa.click('[data-a="fiche-copier-lien"]')
    await pa.wait_for_timeout(800)
    lien = await pa.input_value('#ficheLien')
    lu = await pa.evaluate('(l) => APP.Fiche.decoder(l).then(f => [f.numero, f.pour.site, f.techniciens.map(t => t.site)])', lien)
    verifier(lu == ['INT-2026-0042', 'Blyes', ['Coulommiers', 'Agence Sud']], 'contenu du lien : %s' % lu)
    # fiche suivante : numéro proposé, numéro déjà donné signalé
    await pa.click('[data-a="fiche-nouvelle"]')
    await pa.wait_for_timeout(800)
    await pa.click('[data-a="editer-client"] >> nth=0')
    await pa.wait_for_timeout(300)
    prop = await pa.query_selector('.sheet.open [data-a="num-suivant"]')
    verifier(prop and 'INT-2026-0043' in await prop.inner_text(), 'numéro suivant attendu : INT-2026-0043')
    await prop.click()
    verifier(await pa.input_value('.sheet.open [data-fk="numeroIntervention"]') == 'INT-2026-0043', 'numéro proposé non repris')
    await pa.fill('.sheet.open [data-fk="numeroIntervention"]', 'int-2026-0042')
    await pa.wait_for_timeout(200)
    verifier(await pa.is_visible('#numInterAlerte') and 'FROMAGERIE DU JURA' in await pa.inner_text('#numInterAlerte'),
             'un numéro déjà donné doit être signalé')
    await a.fermer_feuilles()
    await a.menu('historique')
    verifier('N° INT-2026-0042 — FROMAGERIE DU JURA' in await pa.inner_text('.sheet.open'), 'N° absent des fiches préparées')
    await a.fermer_feuilles()

    # ---------- technicien : le N° d'intervention devient celui du rapport ----------
    b = await Telephone(nav, lien).ouvrir()
    pb = b.pg
    await pb.wait_for_timeout(2500)
    await pb.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    verifier('INT-2026-0042' in await pb.inner_text('.sheet.open'), 'N° absent de la fiche reçue')
    await pb.click('.sheet.open [data-a="fiche-creer"]')
    await pb.wait_for_timeout(800)
    await b.identite('Thomas', 'BERNARD')
    await pb.wait_for_timeout(600)
    r = await b.rapport_stocke()
    verifier(r['numero'] == 'INT-2026-0042' and r['numeroAuto'] is False, 'numéro du rapport : %s (%s)' % (r['numero'], r.get('numeroAuto')))
    verifier([t['nom'] for t in r['techniciens']] == ['Thomas BERNARD', 'Julie MARTIN', 'Paul LEROY'], 'collègues : %s' % r['techniciens'])
    b64 = await pb.evaluate('''async () => { const res = await Report.genererPDF(APP.rapport, APP.reglages, {});
      const buf = new Uint8Array(await res.blob.arrayBuffer()); let s = ''; for (let k = 0; k < buf.length; k++) s += String.fromCharCode(buf[k]);
      return btoa(s); }''')
    plat = re.sub(r'\s+', ' ', '\n'.join(x.extract_text() or '' for x in PdfReader(io.BytesIO(base64.b64decode(b64))).pages))
    verifier('INT-2026-0042' in plat, 'N° d\'intervention absent du rapport PDF')
    # une seconde intervention depuis la même fiche : numéro distinct
    await pb.goto(lien)
    await pb.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    await pb.click('.sheet.open [data-a="fiche-creer"]')
    await pb.wait_for_timeout(1000)
    verifier((await b.rapport_stocke())['numero'] == 'INT-2026-0042-2', 'seconde intervention : numéro attendu INT-2026-0042-2')
    await b.fermer()
    await a.fermer()
    a.erreurs += b.erreurs
    a.dialogues_natifs += b.dialogues_natifs
    return a


async def texte_genere(pg, word=False, langue=None):
    """Texte du PDF (ou du Word) du rapport en cours, généré dans la page."""
    b64 = await pg.evaluate('''async ([word, langue]) => {
      const o = langue ? { langue: langue, suffixe: true } : {};
      const res = await (word ? Report.genererDOCX(APP.rapport, APP.reglages, o) : Report.genererPDF(APP.rapport, APP.reglages, o));
      const buf = new Uint8Array(await res.blob.arrayBuffer());
      let bin = ''; for (let k = 0; k < buf.length; k++) bin += String.fromCharCode(buf[k]);
      return btoa(bin); }''', [word, langue])
    brut = base64.b64decode(b64)
    if word:
        with zipfile.ZipFile(io.BytesIO(brut)) as z:
            return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', z.read('word/document.xml').decode('utf-8'))))
    return re.sub(r'\s+', ' ', '\n'.join(x.extract_text() or '' for x in PdfReader(io.BytesIO(brut)).pages))


async def test_pause_journee(nav, adresse):
    """Une seule journée sur site : la pause se saisit dans « Ajuster » et figure dans le rapport."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    await pg.click('[data-a="chrono-demarrer"]')
    await pg.wait_for_timeout(300)
    await pg.click('[data-a="chrono-terminer"]')
    await pg.wait_for_timeout(500)
    await t.fermer_feuilles()
    await pg.click('[data-a="chrono-ajuster"]')
    await pg.wait_for_selector('#ajPause')
    verifier(await pg.is_visible('#ajPause'), 'champ Pause absent pour une seule journée')
    await pg.fill('#ajDebut', '2026-12-17T08:00')
    await pg.fill('#ajFin', '2026-12-17T17:00')
    await pg.fill('#ajPause', '60')
    await pg.wait_for_timeout(150)
    verifier(await pg.input_value('#ajDuree') == '8 h 00 (8,00 h)', 'durée recalculée : %s' % await pg.input_value('#ajDuree'))
    # une pause plus longue que la journée est refusée
    await pg.fill('#ajPause', '600')
    await pg.click('.sheet.open [data-a="ok-ajust"]')
    await pg.wait_for_timeout(300)
    verifier(await pg.is_visible('#ajPause'), 'une pause plus longue que la journée doit être refusée')
    await pg.fill('#ajPause', '45')
    await pg.click('.sheet.open [data-a="ok-ajust"]')
    await pg.wait_for_timeout(500)
    etat = await pg.evaluate('''() => ({ duree: Report.dureeTotale(APP.rapport), pause: Report.pauseMinutesJour(APP.rapport),
      note: document.querySelector('#chronoBarre').innerText })''')
    verifier(etat['pause'] == 45 and etat['duree'] == (9 * 60 - 45) * 60000, 'pause ou durée fausse : %s' % etat)
    verifier('pause 45 min' in etat['note'], 'pause absente du chrono : %s' % etat['note'])
    pdf = await texte_genere(pg)
    verifier('08:00 - 17:00 (Pause 45 min)' in pdf and '8 h 15' in pdf, 'pause absente du PDF')
    verifier('(Pause 45 min)' in await texte_genere(pg, word=True), 'pause absente du Word')
    # remise à zéro de la pause
    await pg.click('[data-a="chrono-ajuster"]')
    await pg.wait_for_selector('#ajPause')
    verifier(await pg.input_value('#ajPause') == '45', 'la pause enregistrée doit être reproposée')
    await pg.fill('#ajPause', '0')
    await pg.click('.sheet.open [data-a="ok-ajust"]')
    await pg.wait_for_timeout(400)
    verifier(await pg.evaluate('Report.pauseMinutesJour(APP.rapport)') == 0, 'pause non effacée')
    await t.fermer()
    return t


async def test_demande_client(nav, adresse):
    """Évènement « Demande client » : devis de pièces avec demandeur et délai, dans le rapport."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite()
    await t.client()
    await t.fermer_feuilles()
    await pg.click('[data-a="ajouter-demande"] >> nth=0')
    await pg.wait_for_selector('[data-type-demande="devis-pieces"]')
    verifier(await pg.inner_text('#assistantTitre') == 'Demande client', 'titre de l\'assistant')
    # le type est obligatoire
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(200)
    verifier(await pg.query_selector('[data-type-demande]'), 'on ne doit pas passer sans type de demande')
    await pg.click('[data-type-demande="devis-pieces"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    await pg.fill('#evTexte', 'Kit d\'usure à garder en stock pour la découpe.')
    await pg.fill('#dmPcDenom', 'Courroie crantée HTD 8M')
    await pg.fill('#dmPcRef', 'HTD-8M-1200')
    await pg.fill('#dmPcQte', '2')
    await pg.click('[data-a="dm-ajouter-piece"]')
    await pg.wait_for_timeout(200)
    await pg.fill('#dmPcDenom', 'Roulement 6204')
    await pg.press('#dmPcDenom', 'Enter')
    await pg.wait_for_timeout(200)
    verifier(len(await pg.query_selector_all('.dm-piece')) == 2, 'pièces demandées non ajoutées')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    verifier(await pg.input_value('#dmDemandeur') == 'M. Rivière', 'le contact du client doit être proposé comme demandeur')
    await pg.fill('#dmFonction', 'Responsable maintenance')
    await pg.click('[data-delai="urgent"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    await pg.click('.assistant-nav [data-a="enregistrer"]')
    await pg.wait_for_timeout(500)
    ev = await pg.evaluate('APP.rapport.evenements.find(e => e.nature === "demande")')
    verifier(ev and ev['demande']['type'] == 'devis-pieces' and ev['demande']['delai'] == 'urgent'
             and [p['quantite'] for p in ev['demande']['pieces']] == [2, 1], 'demande mal enregistrée : %s' % ev)
    carte = await pg.inner_text('.ev-carte.demande')
    for attendu in ['Devis pièces', 'M. Rivière', '2 × Courroie crantée HTD 8M', 'Délai : Urgent']:
        verifier(attendu in carte, '« %s » absent de la carte' % attendu)
    verifier('1' in await pg.inner_text('.ev-groupe-titre.demandes'), 'compteur des demandes')
    pdf = await texte_genere(pg)
    for attendu in ['DEMANDES DU CLIENT', 'DEVIS PIÈCES', 'Demandé par : M. Rivière (Responsable maintenance)',
                    '2 × Courroie crantée HTD 8M — réf. HTD-8M-1200', '1 × Roulement 6204', 'Délai souhaité : Urgent',
                    'Demandes du client 1 — Devis pièces']:
        verifier(attendu.upper() in pdf.upper(), '« %s » absent du PDF' % attendu)
    word = await texte_genere(pg, word=True)
    for attendu in ['Demandes du client', 'Demandé par : M. Rivière', 'Délai souhaité : Urgent']:
        verifier(attendu in word, '« %s » absent du Word' % attendu)
    en = await texte_genere(pg, langue='en')
    for attendu in ['CUSTOMER REQUESTS', 'PARTS QUOTATION', 'Requested by', 'Requested lead time: urgent']:
        verifier(attendu.upper() in en.upper(), '« %s » absent de la version anglaise' % attendu)
    # une demande ne fausse ni les constats ni la répartition par domaine
    e = await pg.evaluate('(() => { const x = Report.etat(APP.rapport, APP.reglages); return [x.constats.length, x.demandes.length]; })()')
    verifier(e == [0, 1], 'une demande comptée comme constat : %s' % e)
    await t.fermer()
    return t


async def test_collegue_soi_meme(nav, adresse):
    """Fiche du SAV ouverte par son destinataire : il n'est jamais son propre collègue."""
    async def lien_fiche(pg, pour, avec):
        code = await pg.evaluate('''([pour, avec]) => APP.Fiche.encoder({ t: 'fiche-bfr', v: 1, id: 'f' + Math.random().toString(36).slice(2),
          cree: new Date().toISOString(), client: { nom: 'ACME' }, machines: [{ designation: 'Presse' }],
          pour: pour, techniciens: avec })''', [pour, avec])
        return adresse.rstrip('/') + '/#fiche=' + code
    # 1. identité déjà remplie, nom écrit à l'envers par le SAV
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    lien = await lien_fiche(pg, {'nom': 'TISSOT René', 'email': 'rene@exemple.fr'}, [{'nom': 'Julie MARTIN', 'fonction': 'Mécanicienne'}])
    await pg.goto(lien)
    await pg.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    on = await pg.inner_text('.sheet.open .fiche-moi .fm-puce.on')
    verifier(on == 'TISSOT René', '« Vous êtes » doit proposer le destinataire reconnu : %s' % on)
    await pg.click('.sheet.open [data-a="fiche-creer"]')
    await pg.wait_for_timeout(800)
    noms = await pg.evaluate('APP.rapport.techniciens.filter(x => !x.principal).map(x => x.nom)')
    verifier(noms == ['Julie MARTIN'], 'collègues : %s' % noms)
    # le rapport n'affiche jamais l'auteur parmi ses collègues (ancien rapport)
    await pg.evaluate('''() => { APP.rapport.techniciens.push({ id: 'tx', nom: 'rené tissot', fonction: 'x', principal: false }); }''')
    verifier(await pg.evaluate('Report.collegues(APP.rapport, APP.reglages).map(x => x.nom)') == ['Julie MARTIN'], 'filet de sécurité du rapport')
    await t.fermer()
    # 2. identité vide : le destinataire, c'est moi ; « Mes informations » sont pré-remplies
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    lien = await lien_fiche(pg, {'nom': 'Thomas BERNARD', 'fonction': 'Automaticien', 'tel': '06 99 88 77 66'}, [{'nom': 'Julie MARTIN'}])
    await pg.goto(lien)
    await pg.wait_for_timeout(1500)
    await t.fermer_feuilles()
    await pg.goto(lien)
    await pg.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    await pg.click('.sheet.open [data-a="fiche-creer"]')
    await pg.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    verifier(await pg.input_value('[data-sk="technicien.prenom"]') == 'Thomas' and await pg.input_value('[data-sk="technicien.nom"]') == 'BERNARD',
             'identité non pré-remplie depuis la fiche')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(500)
    noms = await pg.evaluate('APP.rapport.techniciens.map(x => (x.principal ? "*" : "") + x.nom)')
    verifier(noms == ['*Thomas BERNARD', 'Julie MARTIN'], 'techniciens : %s' % noms)
    verifier(await pg.evaluate('APP.rapport.numero.indexOf("TB-") === 0'), 'numéro sans les initiales : %s' % await pg.evaluate('APP.rapport.numero'))
    await t.fermer()
    # 3. collègue en copie : il se choisit, le destinataire devient son collègue
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('Julie', 'M.')
    lien = await lien_fiche(pg, {'nom': 'Thomas BERNARD'}, [{'nom': 'Julie MARTIN'}])
    await pg.goto(lien)
    await pg.wait_for_selector('.sheet.open [data-moi="1"]', timeout=8000)
    await pg.click('.sheet.open [data-moi="1"]')
    await pg.click('.sheet.open [data-a="fiche-creer"]')
    await pg.wait_for_timeout(800)
    noms = await pg.evaluate('APP.rapport.techniciens.filter(x => !x.principal).map(x => x.nom)')
    verifier(noms == ['Thomas BERNARD'], 'collègue en copie : %s' % noms)
    # changer d'identité retire le doublon de soi-même
    await pg.evaluate('APP.rapport.techniciens.push({ id: "t9", nom: "MARTIN Julie", principal: false })')
    await t.menu('identite')
    await pg.fill('[data-sk="technicien.nom"]', 'MARTIN')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(400)
    verifier(await pg.evaluate('APP.rapport.techniciens.filter(x => !x.principal).map(x => x.nom)') == ['Thomas BERNARD'],
             'soi-même encore parmi les collègues après « Mes informations »')
    await t.fermer()
    return t


async def test_synchro_pc_telephone(nav, adresse):
    """Fichier commun : fusion sans doublon dans les deux sens, suppressions suivies, photos transmises."""
    pc = await Telephone(nav, adresse).ouvrir()
    tel = await Telephone(nav, adresse).ouvrir()
    a, b = pc.pg, tel.pg
    await pc.identite('René', 'TISSOT')
    await pc.client('ACME')
    await pc.evenement('Contrôle des carters.', nature='constat', categorie=4)
    # le PC crée le fichier commun (accès direct au fichier simulé, comme Chrome/Edge sur PC)
    await a.evaluate('''() => {
      window.__fichierSynchro = '';
      const h = { name: 'synchro-bfr.json', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([window.__fichierSynchro], 'synchro-bfr.json'),
        createWritable: async () => ({ write: async (b) => { window.__fichierSynchro = await b.text(); }, close: async () => {} }) };
      window.showSaveFilePicker = async () => h; window.showOpenFilePicker = async () => [h]; }''')
    await pc.menu('synchro')
    await a.click('.sheet.open [data-sync="creer"]')
    await a.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    f1 = await a.evaluate('window.__fichierSynchro')
    verifier(len(json.loads(f1)['rapports']) == 1, 'fichier commun créé sans le rapport')
    await pc.fermer_feuilles()
    # nouvelle intervention sur le PC (DELTA, avec photo) : ACME passe dans l'historique
    await pc.menu('nouveau')
    await a.wait_for_timeout(600)
    await pc.fermer_feuilles()
    await pc.client('DELTA')
    await pc.evenement('Remplacement du capteur.', photos=['paysage-1.jpg'], nature='travail', resultat='resolu')
    # le téléphone : rapport GAMMA en cours, puis ouvre le fichier commun (parcours téléphone)
    await b.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await tel.fermer_feuilles()                 # « Mes informations » pas encore remplies sur le téléphone
    await tel.client('GAMMA')
    await tel.evenement('Bruit sur le réducteur.', nature='constat', categorie=4)
    await b.evaluate('() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; }')   # comme sur iPhone
    await tel.menu('synchro')
    verifier(await b.is_visible('.sheet.open [data-sync="ouvrir"]'), 'parcours téléphone attendu sans accès direct au fichier')
    await b.set_input_files('#syncFichier', files=[{'name': 'synchro-bfr.json', 'mimeType': 'application/json', 'buffer': f1.encode('utf-8')}])
    await b.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    verifier('1 nouveau rapport' in await b.inner_text('#syncResultat'), 'résumé : %s' % await b.inner_text('#syncResultat'))
    verifier(await b.evaluate('APP.rapport.client.nom') == 'GAMMA', 'le rapport en cours du téléphone ne doit pas changer')
    verifier(await b.evaluate('APP.reglages.technicien.nom') == 'TISSOT', 'réglages (identité) non repris du PC')
    async with b.expect_download(timeout=15000) as dl:
        await b.click('.sheet.open [data-sync="enregistrer"]')
    f2 = open(await (await dl.value).path(), encoding='utf-8').read()
    verifier(sorted(r['client']['nom'] for r in json.loads(f2)['rapports']) == ['ACME', 'GAMMA'], 'fichier après le téléphone')
    await tel.fermer_feuilles()
    # le PC : synchro (fichier relu et réécrit), puis suppression d'ACME et modification de DELTA
    await a.evaluate('(t) => { window.__fichierSynchro = t; }', f2)
    await pc.menu('synchro')
    await a.click('.sheet.open [data-sync="maintenant"]')
    await a.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    await pc.fermer_feuilles()
    acme = await a.evaluate('JSON.parse(localStorage["sav3.rapports"]).find(r => r.client.nom === "ACME").id')
    await pc.menu('historique')
    await a.click('.sheet.open [data-suppr="%s"]' % acme)
    await a.wait_for_timeout(600)
    await pc.fermer_feuilles()
    await pc.evenement('Essais en production : OK.', nature='travail', resultat='resolu')
    await pc.menu('synchro')
    await a.click('.sheet.open [data-sync="maintenant"]')
    await a.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    f4 = await a.evaluate('window.__fichierSynchro')
    d4 = json.loads(f4)
    verifier(sorted(r['client']['nom'] for r in d4['rapports']) == ['DELTA', 'GAMMA'] and acme in d4['supprimes']['r'],
             'fichier après le PC : %s' % sorted(r['client']['nom'] for r in d4['rapports']))
    # le téléphone reçoit tout : ACME supprimé, DELTA à jour avec sa photo, aucun doublon
    await tel.fermer_feuilles()
    await tel.menu('synchro')
    await b.set_input_files('#syncFichier', files=[{'name': 'synchro-bfr.json', 'mimeType': 'application/json', 'buffer': f4.encode('utf-8')}])
    await b.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    hist = await b.evaluate('JSON.parse(localStorage["sav3.rapports"]).map(r => r.client.nom).sort()')
    verifier(hist == ['DELTA', 'GAMMA'], 'téléphone après synchro : %s' % hist)
    delta = await b.evaluate('''async () => { const id = JSON.parse(localStorage["sav3.rapports"]).find(r => r.client.nom === "DELTA").id;
      const r = await RapportDB.getRapport(id); return { evs: r.evenements.length, photo: !!(r.evenements[0].photos[0] || {}).dataUrl }; }''')
    verifier(delta == {'evs': 2, 'photo': True}, 'DELTA sur le téléphone : %s' % delta)
    # une deuxième synchro de suite ne change rien (rien de « plus récent » inventé)
    texte = await b.evaluate('(t) => APP.synchro.avec(t).then(r => r.resume.join(" "))', f4)
    verifier('Rien de nouveau' in texte, 'synchro répétée : %s' % texte)
    # règles de fusion : fiches SAV et techniciens (la plus récente gagne, suppressions datées)
    regles = await b.evaluate('''() => {
      const vide = { r: {}, f: {}, t: {} };
      const loc = { rapports: [], fiches: [{ id: 'f1', maj: '2026-01-02', x: 1 }],
        techniciens: [{ nom: 'Luc PETIT', maj: '2026-01-01' }, { nom: 'Paul', maj: '2026-01-05' }], annuaire: { fiches: {} }, reglages: {}, supprimes: vide };
      const dist = { fiches: [{ id: 'f1', maj: '2026-01-03', x: 2 }, { id: 'f2', maj: '2026-01-01' }],
        techniciens: [{ nom: 'luc petit', maj: '2026-01-04', site: 'Blyes' }], supprimes: { t: { paul: '2026-01-06' }, f: { f2: '2026-01-02' } } };
      const r = APP.synchro.fusion(loc, dist).fichier;
      return { f: r.fiches.map(x => x.id + ':' + (x.x || '')), t: r.techniciens.map(x => x.nom + ':' + (x.site || '')) }; }''')
    verifier(regles == {'f': ['f1:2'], 't': ['luc petit:Blyes']}, 'règles de fusion : %s' % regles)
    # première fois sur un téléphone, dossier partagé encore vide : créer le fichier commun puis l'enregistrer
    neuf = await Telephone(nav, adresse).ouvrir()
    c = neuf.pg
    await c.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await neuf.fermer_feuilles()
    await neuf.client('EPSILON')
    await c.evaluate('() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; }')
    await neuf.menu('synchro')
    verifier(await c.is_visible('.sheet.open [data-sync="ouvrir"]') and await c.is_visible('.sheet.open .sync-enregistrer'),
             'les deux boutons (mettre à jour / envoyer) doivent être visibles')
    async with c.expect_download(timeout=15000) as dl:
        await c.click('.sheet.open .sync-enregistrer')
    cree = json.loads(open(await (await dl.value).path(), encoding='utf-8').read())
    verifier(cree['type'] == 'synchro-bfr' and [r['client']['nom'] for r in cree['rapports']] == ['EPSILON'], 'fichier créé depuis le téléphone')
    await neuf.fermer()
    # téléphone dont le navigateur propose l'accès direct : on ne s'en sert pas (« accès refusé » sur téléphone)
    ctx = await nav.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='fr-FR',
                                user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')
    await ctx.add_init_script(AUTO_CONFIRMATION)
    m = await ctx.new_page()
    await m.goto(adresse, wait_until='networkidle')
    await m.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await m.evaluate('() => { document.querySelectorAll(".sheet").forEach(s => s.remove()); window.showOpenFilePicker = async () => { throw new Error("ne doit pas servir"); }; }')
    await m.click('#btnMenu'); await m.wait_for_timeout(300)
    await m.click('.sheet.open [data-a="synchro"]'); await m.wait_for_timeout(400)
    verifier(await m.query_selector('.sheet.open [data-sync="ouvrir"]') and not await m.query_selector('.sheet.open [data-sync="choisir"]'),
             'sur téléphone, la synchro doit passer par « Ouvrir / Enregistrer »')
    # Android : « Enregistrer » passe par la fenêtre « Enregistrer sous » du système (dossier partagé au choix)
    await m.evaluate('''() => { window.__ecrit = null; window.showSaveFilePicker = async () => ({
      createWritable: async () => ({ write: async (b) => { window.__ecrit = await b.text(); }, close: async () => {} }) }); }''')
    await m.set_input_files('#syncFichier', files=[{'name': 'synchro-bfr.json', 'mimeType': 'application/json', 'buffer': ('\ufeff' + f4).encode('utf-8')}])
    await m.wait_for_selector('.sheet.open .sync-pret', timeout=15000)
    verifier(await m.is_visible('.sheet.open [data-sync="ouvrir"]') and await m.is_visible('.sheet.open .sync-envoyer'), 'Android : recevoir et envoyer visibles')
    await m.click('.sheet.open .sync-enregistrer')
    await m.wait_for_timeout(800)
    ecrit = await m.evaluate('window.__ecrit')
    verifier(ecrit and sorted(x['client']['nom'] for x in json.loads(ecrit)['rapports']) == ['DELTA', 'GAMMA'], 'fichier non écrit par « Enregistrer sous »')
    # Android : « Envoyer vers OneDrive » partage un .txt (Android ne partage pas les .json)
    await m.evaluate('''() => { window.__partage = null; navigator.canShare = (d) => d.files[0].name.endsWith('.txt');
      navigator.share = async (d) => { window.__partage = { nom: d.files[0].name, texte: await d.files[0].text() }; }; }''')
    await m.click('.sheet.open .sync-envoyer')
    await m.wait_for_timeout(800)
    partage = await m.evaluate('window.__partage')
    verifier(partage and partage['nom'] == 'synchro-bfr-telephone.txt' and json.loads(partage['texte'])['type'] == 'synchro-bfr', 'envoi vers OneDrive : %s' % (partage or {}).get('nom'))
    await ctx.close()
    # PC, dossier partagé : le fichier du PC et celui envoyé par le téléphone sont réunis en un seul
    dos = await Telephone(nav, adresse).ouvrir()
    q = dos.pg
    await q.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await dos.fermer_feuilles()
    await q.evaluate('''([pc, tel]) => {
      const fichiers = { 'synchro-bfr.json': pc, 'synchro-bfr-telephone 1.txt': tel, 'notes.txt': 'autre' };
      window.__dossier = fichiers;
      const fh = (nom) => ({ kind: 'file', name: nom, getFile: async () => new File([fichiers[nom]], nom),
        createWritable: async () => ({ write: async (b) => { fichiers[nom] = await b.text(); }, close: async () => {} }) });
      const d = { kind: 'directory', name: 'Synchro BFR', queryPermission: async () => 'granted',
        entries: async function* () { for (const n of Object.keys(fichiers)) yield [n, fh(n)]; },
        getFileHandle: async (n, o) => { if (!(n in fichiers)) { if (o && o.create) fichiers[n] = ''; else throw new Error('absent'); } return fh(n); },
        removeEntry: async (n) => { delete fichiers[n]; } };
      window.showDirectoryPicker = async () => d; }''', [f1, partage['texte']])
    await dos.menu('synchro')
    await q.click('.sheet.open [data-sync="dossier"]')
    await q.wait_for_selector('#syncResultat:not([hidden])', timeout=15000)
    reste = await q.evaluate('Object.keys(window.__dossier).sort()')
    verifier(reste == ['notes.txt', 'synchro-bfr.json'], 'dossier après synchro : %s' % reste)
    noms = sorted(x['client']['nom'] for x in json.loads(await q.evaluate('window.__dossier["synchro-bfr.json"]'))['rapports'])
    verifier(noms == ['ACME', 'DELTA', 'GAMMA'] or noms == ['DELTA', 'GAMMA'], 'fichier unique du dossier : %s' % noms)
    verifier('réunis en un seul' in await q.inner_text('#syncResultat'), 'résumé du dossier : %s' % await q.inner_text('#syncResultat'))
    await dos.fermer()
    # PC dont le navigateur refuse l'accès au fichier : bascule sur « Ouvrir / Enregistrer »
    refus = await Telephone(nav, adresse).ouvrir()
    r = refus.pg
    await r.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await refus.fermer_feuilles()
    await r.evaluate('''() => { const h = { name: 'synchro-bfr.json', queryPermission: async () => 'prompt', requestPermission: async () => 'denied',
      getFile: async () => new File([''], 'synchro-bfr.json'), createWritable: async () => { throw new Error('non'); } };
      window.showOpenFilePicker = async () => [h]; window.showSaveFilePicker = async () => h; }''')
    await refus.menu('synchro')
    await r.click('.sheet.open [data-sync="choisir"]')
    await r.wait_for_selector('#syncResultat:not([hidden])', timeout=10000)
    verifier("refuse l'accès direct" in await r.inner_text('#syncResultat') and await r.query_selector('.sheet.open [data-sync="ouvrir"]'),
             'accès refusé : bascule attendue vers « Ouvrir / Enregistrer »')
    await refus.fermer()
    await pc.fermer()
    await tel.fermer()
    pc.erreurs += tel.erreurs
    return pc


async def test_copies_et_correcteur(nav, adresse):
    """Destinataires en copie seulement (ni technicien sur site, ni dans le rapport) ; correcteur."""
    t = await Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME')
    # --- rapport : copie propre à l'intervention ---
    await pg.click('[data-a="editer-client"] >> nth=0')
    await pg.wait_for_timeout(300)
    await pg.fill('.sheet.open [data-fk="copies"]', 'commercial@societe.fr, pas-une-adresse ; atelier@client.fr')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(400)
    d = await pg.evaluate('APP.destinatairesMail()')
    verifier('commercial@societe.fr' in d['cc'] and 'atelier@client.fr' in d['cc'] and not any('pas-une' in x for x in d['cc']),
             'copies du rapport : %s' % d['cc'])
    verifier(await pg.evaluate('APP.rapport.techniciens.length') == 1, 'une copie ne doit pas devenir un technicien')
    pdf = await texte_genere(pg)
    verifier('commercial@societe.fr' not in pdf and 'atelier@client.fr' not in pdf, 'les copies ne doivent pas figurer dans le rapport')
    # --- correcteur de l'application (dans le téléphone) ---
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('[data-nature="constat"]')
    await pg.click('[data-domaine] >> nth=0')
    await pg.wait_for_timeout(200)
    await pg.fill('#evTexte', 'les verin sont deteriore, controle de l etancheite a faire')
    await pg.click('.assistant [data-a="corriger"]')
    await pg.wait_for_selector('.sheet.open .cor-item', timeout=5000)
    verifier(len(await pg.query_selector_all('.sheet.open #corTexte mark')) >= 3, 'fautes non surlignées')
    verifier('Vérification de base' in await pg.inner_text('#corEtat'), 'correcteur de base attendu (en ligne non activé)')
    await pg.click('.sheet.open [data-cor="tout"]')
    await pg.wait_for_timeout(300)
    await pg.click('.sheet.open [data-a="fermer"]')
    await pg.wait_for_timeout(300)
    texte = await pg.input_value('#evTexte')
    # règles sûres seulement : accents, apostrophe, majuscule (les accords ne sont plus touchés)
    verifier("vérin" in texte and "contrôle" in texte and "l'étanchéité" in texte and texte.startswith('Les'), 'texte non corrigé : %s' % texte)
    verifier("vérin" in await pg.evaluate('APP.rapport.evenements[APP.rapport.evenements.length - 1].texte'), 'correction non enregistrée')
    await pg.click('.assistant-bar [data-a="enregistrer"]')
    await pg.wait_for_timeout(400)
    # --- LanguageTool (simulé ici) : accords ; noms et références jamais signalés ---
    requetes = []
    async def lt(route):
        requetes.append(route.request.post_data or '')
        phrase = 'Le capteur ACME sont encrassé.'
        await route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps({'matches': [
            {'message': 'Accord sujet-verbe', 'offset': phrase.index('sont'), 'length': 4, 'replacements': [{'value': 'est'}], 'rule': {'issueType': 'grammar'}},
            {'message': 'Faute de frappe ?', 'offset': phrase.index('ACME'), 'length': 4, 'replacements': [{'value': 'ACNE'}], 'rule': {'issueType': 'misspelling'}}]}))
    await pg.route('https://api.languagetool.org/**', lt)
    await t.menu('reglages')
    await pg.check('#chkCorrecteur')
    await pg.wait_for_timeout(200)
    await t.fermer_feuilles()
    verifier(await pg.evaluate('APP.reglages.correcteur.enLigne') is True, 'réglage du correcteur non enregistré')
    await pg.fill('[data-k="resumeTechnicien"]', 'Le capteur ACME sont encrassé.')
    await pg.click('[data-a="corriger-champ"][data-cible="resumeTechnicien"]')
    await pg.wait_for_selector('.sheet.open .cor-item', timeout=5000)
    verifier(requetes and 'language=fr' in requetes[0], 'requête LanguageTool : %s' % requetes)
    marques = await pg.eval_on_selector_all('.sheet.open #corTexte mark.lt', 'els => els.map(e => e.textContent)')
    verifier(marques == ['sont'], 'fautes en ligne surlignées : %s' % marques)
    verifier('LanguageTool' in await pg.inner_text('#corEtat'), 'source LanguageTool non indiquée')
    await pg.click('.sheet.open [data-cor="appliquer"][data-k="0"]')
    await pg.wait_for_timeout(200)
    await pg.click('.sheet.open [data-a="fermer"]')
    await pg.wait_for_timeout(300)
    resume = await pg.evaluate('APP.rapport.resumeTechnicien')
    verifier(resume == 'Le capteur ACME est encrassé.', 'correction en ligne non appliquée : %s' % resume)
    # --- fiche du SAV : copie de l'e-mail, et du rapport si demandé ---
    await pg.evaluate("() => { const s = JSON.parse(localStorage['sav3.settings']); s.role = 'rsav'; localStorage['sav3.settings'] = JSON.stringify(s); }")
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1200)
    await t.fermer_feuilles()
    await t.client('BETA')
    await pg.fill('[data-k="envoi.nom"]', 'Thomas BERNARD')
    await pg.fill('[data-k="envoi.email"]', 'thomas@exemple.fr')
    await pg.fill('[data-k="envoi.copies"]', 'direction@societe.fr')
    await pg.check('[data-kb="envoi.copiesRapport"]')
    await pg.wait_for_timeout(900)
    mail = await pg.evaluate('APP.mailFiche()')
    verifier('direction%40societe.fr' in mail['url'], "copie absente de l'e-mail de la fiche")
    lien = await pg.evaluate('APP.lienFiche()')
    f = await pg.evaluate('(l) => APP.Fiche.decoder(l)', lien)
    verifier(f['copiesRapport'] == ['direction@societe.fr'] and [x['nom'] for x in f['techniciens']] == [], 'fiche : %s / %s' % (f['copiesRapport'], f['techniciens']))
    await t.fermer()
    b = await Telephone(nav, lien).ouvrir()
    await b.pg.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    verifier('direction@societe.fr' in await b.pg.inner_text('.sheet.open'), 'copie absente de la fiche reçue')
    await b.pg.click('.sheet.open [data-a="fiche-creer"]')
    await b.pg.wait_for_timeout(800)
    r = await b.pg.evaluate('({ copies: APP.rapport.copies, techs: APP.rapport.techniciens.filter(x => !x.principal).map(x => x.nom) })')
    verifier(r == {'copies': 'direction@societe.fr', 'techs': []}, 'rapport créé depuis la fiche : %s' % r)
    await b.fermer()
    return t


TESTS = [test_identite_et_numeros, test_photos_conservees, test_rapport_pdf_et_word,
         test_historique_et_menage, test_reglages, test_sav_et_audit, test_dictee, test_import_clients,
         test_annuaire, test_chrono_plusieurs_jours, test_formation, test_fiche_responsable_sav,
         test_balayage_formation_fiches, test_techniciens_et_numero, test_pause_journee, test_demande_client,
         test_collegue_soi_meme, test_synchro_pc_telephone, test_copies_et_correcteur]
# Tests des corrections du bilan du 17/12/2026 : fichier voisin, mêmes outils.
import test_correctifs_bilan as _bilan
_bilan.brancher(sys.modules[__name__])
TESTS = TESTS + _bilan.TESTS
# BFR_TEST=nom_du_test : ne lancer qu'un seul test (ex. BFR_TEST=test_rapport_pdf_et_word)
if os.environ.get('BFR_TEST'):
    TESTS = [f for f in TESTS if f.__name__ == os.environ['BFR_TEST']]


async def principal():
    if not os.path.isfile(os.path.join(SITE, 'index.html')):
        print('docs/index.html absent : lancez d\'abord  python build.py --sans-liste')
        return 1
    serveur, adresse = demarrer_serveur()
    echecs = 0
    async with async_playwright() as p:
        nav = await p.chromium.launch()
        for test in TESTS:
            nom = test.__name__
            try:
                tel = await test(nav, adresse)
                problemes = []
                if tel.erreurs:
                    problemes.append('erreurs JavaScript : %s' % tel.erreurs[:3])
                if tel.dialogues_natifs:
                    problemes.append('boîtes natives (bloquées dans un artefact) : %s' % tel.dialogues_natifs[:3])
                if problemes:
                    raise AssertionError(' ; '.join(problemes))
                print('OK      %s' % nom)
            except Exception as e:
                echecs += 1
                print('ÉCHEC   %s : %s' % (nom, e))
                if not isinstance(e, AssertionError):
                    traceback.print_exc()
        await nav.close()
    serveur.shutdown()
    print('\n%d test(s), %d échec(s)' % (len(TESTS), echecs))
    return 1 if echecs else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(principal()))
