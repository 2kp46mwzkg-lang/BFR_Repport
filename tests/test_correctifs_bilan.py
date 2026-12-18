# -*- coding: utf-8 -*-
"""Tests des corrections issues du bilan du 17/12/2026.

Un test par défaut corrigé : chacun rejoue le cas qui échouait avant la correction.
Ce fichier est chargé par test_appli.py, dont il reprend les outils (téléphone simulé,
lecture du PDF et du Word) : il ne se lance pas seul.
"""
import asyncio
import base64
import io
import json
import os
import re

T = None          # module test_appli, branché par brancher()


def brancher(module):
    global T
    T = module


def verifier(condition, message):
    if not condition:
        if os.environ.get('BFR_TOUT_RELEVER'):       # relevé complet : tous les écarts d'un test, sans s'arrêter au premier
            print('ÉCART   ' + message, flush=True)
            return
        raise AssertionError(message)


async def pdf_du_rapport(pg, options='{}'):
    """Octets et nom du PDF généré par l'application pour le rapport ouvert."""
    res = await pg.evaluate('''async (o) => { const r = await Report.genererPDF(APP.rapport, APP.reglages, JSON.parse(o));
        const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s) + '|' + r.filename; }''', options)
    donnees, nom = res.split('|')
    return base64.b64decode(donnees), nom


def texte_pdf(octets):
    from pypdf import PdfReader
    return re.sub(r'[ \t]+', ' ', '\n'.join(p.extract_text() or '' for p in PdfReader(io.BytesIO(octets)).pages))


def texte_pdf_plat(octets):
    """Texte du PDF sur une seule ligne (les retours à la ligne de la mise en page ne comptent pas)."""
    return re.sub(r'\s+', ' ', texte_pdf(octets))


async def suivre_dialogues(pg):
    """Note le texte des boîtes de dialogue de l'application (elles sont fermées toutes seules)."""
    await pg.evaluate('''() => { window.__dialogues = []; new MutationObserver(() => { document.querySelectorAll('.dlg-fond').forEach(d => {
        if (!d.dataset.vu) { d.dataset.vu = '1'; window.__dialogues.push(d.innerText.trim()); } }); }).observe(document.body, { childList: true, subtree: true }); }''')


async def signer_client(pg, accord=True):
    """Signature du client au doigt sur l'écran de signature."""
    await pg.click('[data-a="signer"] >> visible=true >> nth=0')
    await pg.wait_for_selector('#sigCanvas')
    b = await pg.locator('#sigCanvas').bounding_box()
    await pg.mouse.move(b['x'] + 50, b['y'] + b['height'] / 2 + 20)
    await pg.mouse.down()
    for k in range(1, 20):
        await pg.mouse.move(b['x'] + 50 + k * 9, b['y'] + b['height'] / 2 + 20 - (k % 4) * 14)
    await pg.mouse.up()
    if accord and await pg.query_selector('#sigAccord'):
        await pg.check('#sigAccord')
    await pg.click('.assistant [data-a="valider"]')
    await pg.wait_for_timeout(900)


# --------------------------------------------------------------------------
# Lot 1 — textes et enregistrement
# --------------------------------------------------------------------------
PHRASES_JUSTES = [
    "À l'arrivée, la ligne était à l'arrêt sur défaut variateur du convoyeur d'amenée.",
    "Carter de protection de la zone de transfert absent : accès direct aux pièces en mouvement.",
    "Les capteurs étaient en défaut depuis lundi.", "La machine est à nouveau en production.",
    "Les moteurs sont en bon état.", "La courroie était trop tendue, elle a été remplacée.",
    "Les vérins ont été purgés et les raccords resserrés.",
    "Contrôle des sécurités : arrêts d'urgence testés un par un.", "Les bandes sont à remplacer sous 6 mois.",
    "La ligne a été remise en service à 16 h 30.", "Les trois moteurs étaient à l'arrêt.",
    "Vérification du serrage des bornes : 3 bornes étaient desserrées.",
    "La trieuse pondérale CW3-1 rejette les produits hors tolérance.",
    "La machine est en production. Remise en service de l'armoire de commande. Deux courroies usées remplacées. Roulement a remplacer sous 48 h.",
    "Boîtier de commande", "Serrage au couple de 45 Nm.", "Phase L en défaut, borne N et borne T contrôlées.",
    "Débit env. dix litres par minute, cf. notice.", "Mesure du pH : 7,2. mA en sortie : 12.",
    "La casse du roulement abime le joint, qui se deteriore vite.", "Axe S en butée. Touche C inactive.",
]
PHRASES_FAUTIVES = [
    ["les verin sont deteriore, controle de l etancheite a faire", "Les vérin sont deteriore, contrôle de l'étanchéité a faire"],
    ["fuite d huile sur le reducteur", "Fuite d'huile sur le réducteur"],
    ["c est le cable de la chaine qui est en defaut. il n est plus etanche", "C'est le câble de la chaîne qui est en défaut. Il n'est plus étanche"],
    ["Temperature  trop  haute apres l arret", "Température trop haute après l'arrêt"],
    ["Il n y a pas de fuite.", "Il n'y a pas de fuite."],
]


async def test_correction_jamais_automatique(nav, adresse):
    """Défaut 1 : plus aucune correction appliquée d'office ; le correcteur interne ne touche pas une phrase juste."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client()
    # 1. le moteur de correction, phrase par phrase
    res = await pg.evaluate('''([justes, fautives]) => ({
        abimees: justes.filter(p => CorrecteurFR.corrigerTexte(p, ['ACME Industrie']) !== p).map(p => p + ' => ' + CorrecteurFR.corrigerTexte(p)),
        ratees: fautives.filter(([p, attendu]) => CorrecteurFR.corrigerTexte(p) !== attendu).map(([p]) => p + ' => ' + CorrecteurFR.corrigerTexte(p)) })''',
                            [PHRASES_JUSTES, PHRASES_FAUTIVES])
    verifier(not res['abimees'], 'phrase juste modifiée par le correcteur : %s' % res['abimees'][:2])
    verifier(not res['ratees'], 'faute sûre mal corrigée : %s' % res['ratees'][:2])
    # 2. ni l'aperçu ni la soumission ne changent les textes saisis
    texte = "La ligne était à l'arrêt. Les moteurs sont en bon état, les pièces en mouvement sont protégées"
    faute = 'les verin sont a controler'
    await t.evenement(texte, [], nature='travail', resultat='resolu')
    await pg.fill('[data-k="actions"]', faute)
    await pg.wait_for_timeout(1000)
    await pg.click('[data-a="apercu"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(2500)
    await t.fermer_feuilles()
    await pg.evaluate('() => document.querySelectorAll(".assistant").forEach(s => s.remove())')
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pg.wait_for_selector('[data-a="dl"]', timeout=40000)
    await t.fermer_feuilles()
    r = await pg.evaluate('({ ev: APP.rapport.evenements[0].texte, actions: APP.rapport.actions })')
    verifier(r['ev'] == texte, 'texte de l\'évènement modifié sans demande : %s' % r['ev'])
    verifier(r['actions'] == faute, 'champ « Travaux réalisés » modifié sans demande : %s' % r['actions'])
    pdf = texte_pdf((await pdf_du_rapport(pg))[0])
    verifier("était à l'arrêt" in pdf.replace('’', "'") and 'en bon état' in pdf, 'phrase juste absente du PDF')
    # 3. le bouton « Corriger » ne propose rien sur une phrase juste
    await pg.fill('[data-k="resumeTechnicien"]', "La ligne était à l'arrêt sur défaut. Les moteurs sont en bon état.")
    await pg.click('[data-a="corriger-champ"][data-cible="resumeTechnicien"]')
    await pg.wait_for_timeout(1200)
    nb = await pg.evaluate("document.querySelectorAll('.sheet.open .cor-item').length")
    verifier(nb == 0, '%d proposition(s) sur une phrase juste' % nb)
    await t.fermer_feuilles()
    return t


async def test_enregistrement_memoire_pleine(nav, adresse):
    """Défaut 2 : les copies locales n'ont plus d'images ; mémoire locale pleine, rien n'est perdu au lancement suivant."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client()
    await t.evenement('Roulement remplacé.', ['paysage-1.jpg'], nature='travail', resultat='resolu')
    await pg.click('#btnAjouterPiece')
    await pg.wait_for_timeout(300)
    await pg.fill('#pcDenom', 'Roulement 6205')
    await pg.set_input_files('#pcPhotoGal', os.path.join(T.PHOTOS, 'portrait.jpg'))
    await pg.wait_for_timeout(1200)
    await pg.click('[data-a="sauvegarder-piece"]')
    await pg.wait_for_timeout(600)
    await signer_client(pg)
    await pg.wait_for_timeout(1200)
    # 1. plus aucune photo dans le localStorage (la signature du rapport en cours y reste)
    etat = await pg.evaluate('''() => { const c = JSON.parse(localStorage['sav3.rapport']); const h = localStorage['sav3.rapports'] || '';
        return { photoEv: c.evenements[0].photos[0].dataUrl, photoPiece: c.pieces[0].photo, signature: !!c.signatureClient.dataUrl, imagesHistorique: (h.match(/data:image/g) || []).length,
                 memoire: { ev: APP.rapport.evenements[0].photos[0].dataUrl.length > 100, piece: APP.rapport.pieces[0].photo.length > 100 } }; }''')
    verifier(etat['photoEv'] == '' and etat['photoPiece'] == '', 'une photo est restée dans la copie locale du rapport en cours')
    verifier(etat['imagesHistorique'] == 0, '%d image(s) dans la liste locale de l\'historique' % etat['imagesHistorique'])
    verifier(etat['memoire']['ev'] and etat['memoire']['piece'], 'photo perdue en mémoire')
    # 2. tout revient au lancement suivant
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1500)
    await t.fermer_feuilles()
    r = await pg.evaluate('''() => ({ ev: (APP.rapport.evenements[0].photos[0].dataUrl || '').length > 100, piece: (APP.rapport.pieces[0].photo || '').length > 100,
        signe: (APP.rapport.signatureClient.dataUrl || '').length > 100 })''')
    verifier(r['ev'] and r['piece'] and r['signe'], 'image non reprise après relance : %s' % r)
    # 3. localStorage plein : le rapport en cours ne peut plus y être écrit
    await suivre_dialogues(pg)
    await pg.evaluate('''() => { let bloc = 'x'.repeat(1024 * 1024), n = 0; try { for (;;) { localStorage.setItem('zz.plein.' + n, bloc); n++; } } catch (e) {}
        bloc = 'x'.repeat(1024); try { for (;;) { localStorage.setItem('zz.plein.k' + n, bloc); n++; } } catch (e) {}
        // jusqu'au dernier caractère : sinon quelques centaines d'octets libres suffisent parfois à l'écriture suivante
        try { for (;;) { localStorage.setItem('zz.plein.q' + n, 'x'.repeat(24)); n++; } } catch (e) {}
        try { for (;;) { localStorage.setItem('zz.plein.z' + n, ''); n++; } } catch (e) {} }''')
    await t.evenement('Constat saisi mémoire pleine.', [], categorie=0)
    await pg.fill('[data-k="resumeTechnicien"]', 'Synthèse saisie mémoire pleine.')
    await pg.wait_for_timeout(1500)
    avant = await pg.evaluate('''() => ({ ev: APP.rapport.evenements.length, resume: APP.rapport.resumeTechnicien,
        local: (JSON.parse(localStorage['sav3.rapport']).evenements || []).length, dialogues: window.__dialogues })''')
    verifier(avant['local'] < avant['ev'], 'le test ne sature pas le localStorage (copie locale à jour)')
    verifier(not avant['dialogues'], 'alerte affichée alors que la base a tout enregistré : %s' % avant['dialogues'])
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(2000)
    await t.fermer_feuilles()
    apres = await pg.evaluate('({ ev: APP.rapport.evenements.length, resume: APP.rapport.resumeTechnicien })')
    verifier(apres['ev'] == avant['ev'] and apres['resume'] == avant['resume'],
             'saisie perdue après relance mémoire pleine : %s -> %s' % (avant, apres))
    # 4. la base refuse aussi : l'utilisateur est prévenu
    await suivre_dialogues(pg)
    await pg.evaluate('''() => { RapportDB.sauverRapport = () => Promise.resolve(false); }''')
    await pg.fill('[data-k="resumeTechnicien"]', 'Autre saisie, base refusée.')
    await pg.wait_for_timeout(1800)
    d = await pg.evaluate('window.__dialogues')
    verifier(any('mémoire' in x for x in d), 'aucune alerte alors que rien ne peut être enregistré')
    await pg.evaluate('''() => { Object.keys(localStorage).filter(k => k.startsWith('zz.plein')).forEach(k => localStorage.removeItem(k)); }''')
    return t


async def test_signature_effacee(nav, adresse):
    """Défaut 5 : une signature effacée ou une photo de pièce retirée ne reviennent pas au lancement suivant."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client()
    await t.evenement('Roulement remplacé.', [], nature='travail', resultat='resolu')
    await pg.click('#btnAjouterPiece')
    await pg.wait_for_timeout(300)
    await pg.fill('#pcDenom', 'Roulement 6205')
    await pg.set_input_files('#pcPhotoGal', os.path.join(T.PHOTOS, 'portrait.jpg'))
    await pg.wait_for_timeout(1200)
    await pg.click('[data-a="sauvegarder-piece"]')
    await pg.wait_for_timeout(600)
    await signer_client(pg)
    await pg.wait_for_timeout(1500)
    verifier(await pg.evaluate('!!APP.rapport.signatureClient.dataUrl'), 'signature non recueillie')
    await pg.click('[data-a="effacer-signature"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(900)
    # photo de la pièce retirée
    await pg.click('[data-a="editer-piece"] >> nth=0')
    await pg.wait_for_selector('[data-a="supprimer-photo-pc"]')
    await pg.click('[data-a="supprimer-photo-pc"]')
    await pg.click('[data-a="sauvegarder-piece"]')
    await pg.wait_for_timeout(600)
    await pg.fill('[data-k="actions"]', 'Texte modifié après effacement.')
    await pg.wait_for_timeout(1500)
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(2000)
    await t.fermer_feuilles()
    r = await pg.evaluate('({ signature: !!APP.rapport.signatureClient.dataUrl, statut: APP.rapport.statut, photoPiece: APP.rapport.pieces[0].photo || null })')
    verifier(not r['signature'], 'la signature effacée est revenue après relance')
    verifier(r['statut'] != 'signé', 'le rapport est resté « signé »')
    verifier(not r['photoPiece'], 'la photo de pièce retirée est revenue après relance')
    pdf = texte_pdf((await pdf_du_rapport(pg))[0])
    verifier('Signature non recueillie' in pdf or 'bon pour accord' in pdf, 'bloc de validation absent')
    return t


async def test_symboles_dans_le_pdf(nav, adresse):
    """Défaut 7 : les symboles de mesure ne disparaissent plus du PDF."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client()
    await t.evenement('Jeu axial ≤ 0,05 mm, température ≥ 80 °C. Pression 4 → 6 bar. Isolement 500 MΩ. Dérive de −5 °C. Ø 12 mm, ±0,1 mm, 3 × 400 V.',
                      [], nature='travail', resultat='resolu')
    pdf = texte_pdf_plat((await pdf_du_rapport(pg))[0])
    for attendu in ('<= 0,05 mm', '>= 80 °C', '4 -> 6 bar', '500 Mohm', 'de -5 °C', 'Ø 12 mm', '±0,1 mm', '3 × 400 V'):
        verifier(attendu in pdf, 'symbole perdu dans le PDF : « %s » absent' % attendu)
    verifier('M?' not in pdf, 'un « ? » remplace encore un symbole')
    return t


# --------------------------------------------------------------------------
# Lot 2 — synchronisation et sauvegarde
# --------------------------------------------------------------------------
SYNCHRO = '''async (f) => { const r = await APP.synchro.avec(f, {}); return { texte: r.texte, resume: r.resume, stats: r.stats }; }'''


async def synchro(pg, fichier=''):
    """Une synchronisation avec le contenu du fichier commun ; renvoie le nouveau contenu et le résumé."""
    r = await pg.evaluate(SYNCHRO, fichier)
    await pg.wait_for_timeout(500)
    return r


async def refuser_dialogues(pg):
    """Les prochaines boîtes de dialogue de l'application reçoivent « non » (au lieu du « oui » automatique)."""
    await pg.evaluate('''() => { window.__refus = []; new MutationObserver(() => { document.querySelectorAll('.dlg-fond').forEach(d => {
        const oui = d.querySelector('[data-r="oui"]'), non = d.querySelector('[data-r="non"]');
        if (!oui || oui.dataset.auto || !non) return;
        oui.dataset.auto = '1'; window.__refus.push(d.innerText.trim()); setTimeout(() => non.click(), 40); }); }).observe(document.body, { childList: true, subtree: true }); }''')


async def test_synchro_reglages_liste_numeros(nav, adresse):
    """Défauts 3, 14 et 16 : la synchro ne vide plus les réglages de l'appareil déjà configuré, la liste
    clients passe sur l'autre appareil, et deux rapports créés le même jour ne gardent pas le même numéro."""
    tel = await T.Telephone(nav, adresse).ouvrir()
    a = tel.pg
    await a.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await a.fill('.sheet.open [data-sk="technicien.email"]', 'rene.tissot@exemple.fr')
    await tel.identite('René', 'TISSOT')
    await tel.menu('reglages')
    await a.wait_for_selector('#chkSAV')
    await a.fill('.sheet.open [data-sk="mail.destinataireSAV"]', 'sav@exemple.fr')
    await a.fill('#setCorps', 'Bonjour,\nCi-joint le compte rendu de notre passage.\nBien à vous.')
    await a.click('.sheet.open [data-a="enregistrer"]')
    await a.wait_for_timeout(700)
    await tel.menu('reglages')
    await a.wait_for_selector('#chkSAV')
    verifier(await a.input_value('.sheet.open [data-sk="mail.destinataireSAV"]') == 'sav@exemple.fr', 'réglage non enregistré avant le test')
    await a.set_input_files('#clientsImport', os.path.join(T.DONNEES, 'clients-exemple.xlsx'))
    await a.wait_for_timeout(1500)
    await tel.fermer_feuilles()
    await tel.client('ACME Industrie')
    await tel.evenement('Travail sur le téléphone.', nature='travail', resultat='resolu')
    # réglages faits avant l'arrivée de la synchro : pas de date de réglages
    await a.evaluate('() => localStorage.removeItem("sav3.reglagesMaj")')
    nb_clients = await a.evaluate('Clients.base().length')
    verifier(nb_clients > 3, 'liste clients non importée sur le téléphone (%s)' % nb_clients)

    pc = await T.Telephone(nav, adresse).ouvrir()
    b = pc.pg
    await pc.identite('René', 'TISSOT')
    await pc.menu('reglages')
    await b.wait_for_selector('#chkSAV')
    await b.fill('.sheet.open [data-sk="mail.assistantSAV"]', 'assistante@exemple.fr')
    await b.click('.sheet.open [data-a="enregistrer"]')
    await b.wait_for_timeout(700)
    await pc.fermer_feuilles()
    await pc.client('Durand Emballages')
    await pc.evenement('Travail sur le PC.', nature='travail', resultat='resolu')
    n_tel, n_pc = await a.evaluate('APP.rapport.numero'), await b.evaluate('APP.rapport.numero')
    verifier(n_tel == n_pc, 'le test suppose le même numéro sur les deux appareils (%s, %s)' % (n_tel, n_pc))

    f1 = (await synchro(a))['texte']                 # le téléphone crée le fichier commun
    r_pc = await synchro(b, f1)                      # le PC synchronise
    r_tel = await synchro(a, r_pc['texte'])          # le téléphone synchronise
    await synchro(b, r_tel['texte'])                 # et le PC de nouveau

    # défaut 3 : rien n'est vidé sur le téléphone, le PC reçoit ce qui lui manquait
    reg = '''() => { const s = JSON.parse(localStorage['sav3.settings']); return { sav: s.mail.destinataireSAV, corps: s.mail.corps, assistant: s.mail.assistantSAV,
        email: s.technicien.email, nom: s.technicien.nom }; }'''
    ra, rb = await a.evaluate(reg), await b.evaluate(reg)
    verifier(ra['sav'] == 'sav@exemple.fr' and ra['corps'].startswith('Bonjour,') and ra['email'] == 'rene.tissot@exemple.fr',
             'réglages du téléphone vidés par la synchro : %s' % ra)
    verifier(rb['sav'] == 'sav@exemple.fr' and rb['corps'].startswith('Bonjour,'), 'le PC n\'a pas reçu les réglages du téléphone : %s' % rb)
    verifier(ra['assistant'] == 'assistante@exemple.fr' and rb['assistant'] == 'assistante@exemple.fr', 'réglage fait sur le PC non transmis : %s / %s' % (ra, rb))
    verifier(rb['email'] == 'rene.tissot@exemple.fr', '« Mes informations » de la même personne non complétées sur le PC : %s' % rb)
    # défaut 14 : la liste clients est passée sur le PC
    nb_pc = await b.evaluate('Clients.base().length')
    verifier(nb_pc == nb_clients, 'liste clients non transmise au PC (%s au lieu de %s)' % (nb_pc, nb_clients))
    verifier('la liste clients' in ' '.join(r_pc['resume']), 'résumé du PC sans la liste clients : %s' % r_pc['resume'])
    # défaut 16 : deux numéros différents, les mêmes sur les deux appareils
    liste = '''() => JSON.parse(localStorage['sav3.rapports'] || '[]').map(r => r.numero + ' / ' + r.client.nom).sort()'''
    la, lb = await a.evaluate(liste), await b.evaluate(liste)
    verifier(la == lb and len(la) == 2, 'les deux appareils n\'ont pas la même liste : %s / %s' % (la, lb))
    verifier(la[0].split(' / ')[0] != la[1].split(' / ')[0], 'même numéro pour deux rapports : %s' % la)
    verifier(la[0].endswith('ACME Industrie') and la[0].startswith(n_tel), 'le premier rapport créé doit garder son numéro : %s' % la)
    verifier(await b.evaluate('APP.rapport.numero') != n_pc and await b.evaluate('APP.rapport.client.nom') == 'Durand Emballages',
             'le rapport ouvert sur le PC devait être renuméroté : %s' % await b.evaluate('APP.rapport.numero'))
    verifier('renuméroté' in ' '.join(r_pc['resume']), 'résumé sans la renumérotation : %s' % r_pc['resume'])
    verifier(await b.evaluate('APP.rapport.evenements.length') == 1, 'le rapport renuméroté a perdu son contenu')

    # fusion des réglages, cas par cas (fonction pure)
    cas = await a.evaluate('''() => {
      const base = (v, cles, maj) => ({ rapports: [], fiches: [], techniciens: [], annuaire: { fiches: {} }, supprimes: {}, reglages: { valeurs: v, cles: cles || {}, maj: maj || '' } });
      const f = (l, d) => APP.synchro.fusion(l, d, {}).fichier.reglages.valeurs;
      const moi = { technicien: { prenom: 'Julie', nom: 'MARTIN', email: '', tel: '' }, mail: { destinataireSAV: 'sav@exemple.fr', assistantSAV: 'a@exemple.fr' }, numeroPrefixe: 'JM' };
      const lui = { technicien: { prenom: 'René', nom: 'TISSOT', email: 'rene@exemple.fr', tel: '06 00 00 00 00' }, mail: { destinataireSAV: '', assistantSAV: 'b@exemple.fr' }, numeroPrefixe: '' };
      const r1 = f(base(moi), base(lui));
      const r2 = f(base(moi, { 'mail.assistantSAV': '2026-12-01T08:00:00.000Z' }), base(lui, { 'mail.assistantSAV': '2026-12-10T08:00:00.000Z', 'mail.destinataireSAV': '2026-12-10T08:00:00.000Z' }));
      const r3 = f(base(moi, { 'mail.destinataireSAV': '2026-12-12T08:00:00.000Z' }), base(lui, { 'mail.destinataireSAV': '2026-12-10T08:00:00.000Z' }));
      return { r1: r1, r2: r2, r3: r3 }; }''')
    verifier(cas['r1']['technicien'] == {'prenom': 'Julie', 'nom': 'MARTIN', 'email': '', 'tel': ''}, '« Mes informations » d\'une autre personne reprises : %s' % cas['r1']['technicien'])
    verifier(cas['r1']['mail']['destinataireSAV'] == 'sav@exemple.fr' and cas['r1']['numeroPrefixe'] == 'JM', 'valeur renseignée remplacée par une vide : %s' % cas['r1'])
    verifier(cas['r2']['mail']['assistantSAV'] == 'b@exemple.fr', 'la valeur la plus récente devait l\'emporter : %s' % cas['r2']['mail'])
    verifier(cas['r2']['mail']['destinataireSAV'] == '', 'une valeur vidée exprès, plus récemment, devait être reprise : %s' % cas['r2']['mail'])
    verifier(cas['r3']['mail']['destinataireSAV'] == 'sav@exemple.fr', 'une valeur vidée avant la saisie locale ne doit pas l\'effacer : %s' % cas['r3']['mail'])
    verifier(not pc.erreurs, 'erreurs JavaScript sur le second appareil : %s' % pc.erreurs)
    await tel.fermer()
    await pc.fermer()
    return tel


async def creer_depuis_fiche(tel, adresse, lien):
    await tel.pg.goto(adresse)
    await tel.pg.wait_for_timeout(500)
    await tel.pg.goto(lien)
    await tel.pg.wait_for_selector('.sheet.open [data-a="fiche-creer"]', timeout=8000)
    libelle = await tel.pg.inner_text('.sheet.open [data-a="fiche-creer"]')
    await tel.pg.click('.sheet.open [data-a="fiche-creer"]')
    await tel.pg.wait_for_timeout(900)
    await tel.fermer_feuilles()
    return libelle


async def test_synchro_doublons_de_fiche(nav, adresse):
    """Défaut 4 : une seconde intervention créée exprès depuis la même fiche n'est plus supprimée ; un vrai
    doublon (même fiche ouverte sur deux appareils, restée telle que reçue) disparaît sans rien perdre."""
    etat = '''() => ({ ouvert: APP.rapport.id, numero: APP.rapport.numero, aPrevoir: APP.rapport.aPrevoir, ev: APP.rapport.evenements.length, contact: APP.rapport.client.contact,
        liste: JSON.parse(localStorage['sav3.rapports'] || '[]').map(r => r.id).sort() })'''

    async def lien_fiche(pg, ident):
        code = await pg.evaluate('''(id) => APP.Fiche.encoder({ t: 'fiche-bfr', v: 1, id: id, cree: new Date().toISOString(), client: { nom: 'ACME', contact: 'M. Rivière' },
            machines: [{ designation: 'Presse' }], objet: 'Bruit anormal', pour: { nom: 'René TISSOT' }, techniciens: [] })''', ident)
        return adresse.rstrip('/') + '/#fiche=' + code

    # 1. seconde intervention créée exprès sur le même appareil
    un = await T.Telephone(nav, adresse).ouvrir()
    p1 = un.pg
    await un.identite('René', 'TISSOT')
    lien = await lien_fiche(p1, 'fiche-suite')
    await creer_depuis_fiche(un, adresse, lien)
    await un.evenement('Roulement remplacé.', nature='travail', resultat='resolu')
    premiere = await p1.evaluate('APP.rapport.id')
    await creer_depuis_fiche(un, adresse, lien)
    await p1.fill('[data-k="aPrevoir"]', 'Seconde visite : poser le carter commandé.')
    await p1.wait_for_timeout(1300)
    seconde = await p1.evaluate('APP.rapport.id')
    verifier(seconde != premiere, 'la seconde intervention n\'a pas été créée')
    r = await synchro(p1)
    e = await p1.evaluate(etat)
    verifier(e['ouvert'] == seconde and e['aPrevoir'].startswith('Seconde visite'), 'la seconde intervention ouverte a changé : %s' % e)
    verifier(sorted([premiere, seconde]) == e['liste'], 'une des deux interventions a disparu : %s' % e)
    verifier(sorted(x['id'] for x in json.loads(r['texte'])['rapports']) == sorted([premiere, seconde]), 'la seconde intervention manque dans le fichier commun')
    verifier('en double' not in ' '.join(r['resume']), 'la seconde intervention est prise pour un doublon : %s' % r['resume'])
    # … même sans rien y avoir saisi, et sans qu'elle soit ouverte
    await creer_depuis_fiche(un, adresse, lien)
    troisieme = await p1.evaluate('APP.rapport.id')
    await un.menu('nouveau')
    await p1.wait_for_timeout(700)
    await un.fermer_feuilles()
    r = await synchro(p1, r['texte'])
    verifier(troisieme in [x['id'] for x in json.loads(r['texte'])['rapports']], 'intervention créée exprès, sans saisie, retirée comme doublon')
    await un.fermer()

    # 2. la même fiche ouverte sur deux appareils, sans rien saisir : une seule intervention reste, la même partout
    pc = await T.Telephone(nav, adresse).ouvrir()
    tel = await T.Telephone(nav, adresse).ouvrir()
    a, b = pc.pg, tel.pg
    await pc.identite('René', 'TISSOT')
    await tel.identite('René', 'TISSOT')
    lien = await lien_fiche(a, 'fiche-double')
    await creer_depuis_fiche(pc, adresse, lien)
    await a.wait_for_timeout(300)
    await creer_depuis_fiche(tel, adresse, lien)
    ia, ib = await a.evaluate('APP.rapport.id'), await b.evaluate('APP.rapport.id')
    f = (await synchro(a))['texte']
    rb = await synchro(b, f)
    ra = await synchro(a, rb['texte'])
    ea, eb = await a.evaluate(etat), await b.evaluate(etat)
    verifier(ea['liste'] == [ia] and eb['liste'] == [ia], 'il devait rester la première intervention créée sur les deux appareils : %s / %s (créées : %s, %s)' % (ea, eb, ia, ib))
    verifier(eb['ouvert'] == ia and ea['ouvert'] == ia, 'l\'appareil dont l\'intervention est retirée doit afficher celle qui reste : %s / %s' % (ea, eb))
    verifier('en double' in ' '.join(rb['resume']), 'résumé sans le doublon retiré : %s' % rb['resume'])
    rb2 = await synchro(b, ra['texte'])
    verifier('en double' not in ' '.join(ra['resume'] + rb2['resume']), 'le doublon revient aux synchros suivantes : %s / %s' % (ra['resume'], rb2['resume']))
    await pc.fermer()
    await tel.fermer()

    # 3. l'un des deux appareils a seulement corrigé le contact du client : c'est son intervention qui reste
    pc = await T.Telephone(nav, adresse).ouvrir()
    tel = await T.Telephone(nav, adresse).ouvrir()
    a, b = pc.pg, tel.pg
    await pc.identite('René', 'TISSOT')
    await tel.identite('René', 'TISSOT')
    lien = await lien_fiche(a, 'fiche-contact')
    await creer_depuis_fiche(pc, adresse, lien)
    await a.wait_for_timeout(300)
    await creer_depuis_fiche(tel, adresse, lien)
    ib = await b.evaluate('APP.rapport.id')
    await b.click('[data-a="editer-client"] >> nth=0')
    await b.wait_for_timeout(400)
    await b.fill('.sheet.open [data-fk="client.contact"]', 'Mme Garnier')
    await b.click('.sheet.open [data-a="ok"]')
    await b.wait_for_timeout(900)
    await tel.fermer_feuilles()
    f = (await synchro(a))['texte']
    rb = await synchro(b, f)
    ra = await synchro(a, rb['texte'])
    ea, eb = await a.evaluate(etat), await b.evaluate(etat)
    verifier(ea['liste'] == [ib] and eb['liste'] == [ib], 'l\'intervention corrigée devait rester : %s / %s (corrigée : %s)' % (ea, eb, ib))
    verifier(ea['contact'] == 'Mme Garnier' and eb['contact'] == 'Mme Garnier', 'la correction du contact est perdue : %s / %s' % (ea, eb))
    verifier(not tel.erreurs, 'erreurs JavaScript sur le second appareil : %s' % tel.erreurs)
    await pc.fermer()
    await tel.fermer()
    return pc


async def test_sauvegarde_importee_sans_ecraser(nav, adresse):
    """Défaut 15 : un rapport supprimé puis rétabli par une sauvegarde ne redisparaît plus à la synchro ;
    l'import ne remplace ni l'identité, ni les réglages, ni l'intervention en cours sans le demander."""
    import tempfile
    tel = await T.Telephone(nav, adresse).ouvrir()
    a = tel.pg
    await tel.identite('Julie', 'MARTIN')
    await tel.client('ACME Industrie')
    await tel.evenement('Remplacement du capteur.', photos=['paysage-1.jpg'], nature='travail', resultat='resolu')
    ident = await a.evaluate('APP.rapport.id')
    await tel.fermer_feuilles()
    await a.click('#btnMenu')
    await a.wait_for_timeout(300)
    async with a.expect_download(timeout=30000) as dl:
        await a.click('.sheet.open [data-a="export"]')
    chemin = os.path.join(tempfile.mkdtemp(), 'sauvegarde.json')
    await (await dl.value).save_as(chemin)
    contenu = json.load(open(chemin, encoding='utf-8'))
    verifier(contenu.get('role') == 'technicien' and len(contenu['rapports']) == 1, 'sauvegarde inattendue : %s' % list(contenu))

    async def importer(pg, fichier):
        await pg.evaluate('() => document.querySelectorAll(".sheet").forEach(s => s.remove())')
        await pg.click('#btnMenu')
        await pg.wait_for_timeout(300)
        async with pg.expect_file_chooser() as fc:
            await pg.click('.sheet.open [data-a="import"]')
        await (await fc.value).set_files(fichier)
        await pg.wait_for_timeout(2500)
        await pg.evaluate('() => document.querySelectorAll(".sheet").forEach(s => s.remove())')

    liste = '''() => JSON.parse(localStorage['sav3.rapports'] || '[]').map(r => r.id)'''
    # le rapport est supprimé (la suppression part dans le fichier commun), puis rétabli par la sauvegarde
    await tel.menu('nouveau')
    await a.wait_for_timeout(700)
    await tel.menu('historique')
    await a.click('.sheet.open [data-suppr="%s"]' % ident)
    await a.wait_for_timeout(900)
    await tel.fermer_feuilles()
    verifier(ident not in await a.evaluate(liste), 'le rapport devait être supprimé')
    f0 = (await synchro(a))['texte']
    verifier(ident in json.loads(f0)['supprimes']['r'], 'la suppression devait figurer dans le fichier commun')
    await importer(a, chemin)
    verifier(ident in await a.evaluate(liste), 'le rapport n\'est pas revenu après l\'import')
    r = await synchro(a, f0)
    verifier(ident in await a.evaluate(liste), 'le rapport rétabli redisparaît à la synchro : %s' % r['resume'])
    fichier = json.loads(r['texte'])
    verifier(ident in [x['id'] for x in fichier['rapports']] and ident not in fichier['supprimes']['r'], 'le rapport rétabli n\'est pas revenu dans le fichier commun')
    # … y compris face à un autre appareil qui a encore la suppression en mémoire
    autre = await a.evaluate('''(x) => { const f = JSON.parse(x.f), f0 = JSON.parse(x.f0);
        const res = APP.synchro.fusion({ rapports: [], fiches: [], techniciens: [], annuaire: { fiches: {} }, reglages: {}, supprimes: f0.supprimes }, f, {});
        return res.fichier.rapports.map(r => r.id); }''', {'f': r['texte'], 'f0': f0})
    verifier(ident in autre, 'l\'autre appareil resupprimerait le rapport rétabli')
    await tel.menu('historique')
    await a.click('.sheet.open [data-ouvrir="%s"]' % ident)
    await a.wait_for_timeout(1200)
    await tel.fermer_feuilles()
    verifier(await a.evaluate('APP.rapport.evenements[0].photos[0].dataUrl.length') > 1000, 'la photo du rapport rétabli est absente')

    # une version plus récente sur l'appareil n'est pas remplacée par celle de la sauvegarde
    await tel.evenement('Essais en production : OK.', nature='travail', resultat='resolu')
    await a.wait_for_timeout(800)
    await suivre_dialogues(a)
    await importer(a, chemin)
    verifier(await a.evaluate('APP.rapport.evenements.length') == 2, 'la version plus récente du rapport a été remplacée par la sauvegarde')
    verifier(any('version plus récente' in d for d in await a.evaluate('window.__dialogues')), 'aucun message sur le rapport conservé : %s' % await a.evaluate('window.__dialogues'))

    # un autre appareil, déjà configuré, avec une intervention en cours
    pc = await T.Telephone(nav, adresse).ouvrir()
    b = pc.pg
    await pc.identite('René', 'TISSOT')
    await pc.menu('reglages')
    await b.wait_for_selector('#chkSAV')
    await b.fill('.sheet.open [data-sk="mail.destinataireSAV"]', 'sav@exemple.fr')
    await b.click('.sheet.open [data-a="enregistrer"]')
    await b.wait_for_timeout(700)
    await pc.fermer_feuilles()
    await pc.client('DELTA')
    await pc.evenement('Contrôle des carters.', nature='constat', categorie=4)
    await refuser_dialogues(b)
    await importer(b, chemin)
    refus = await b.evaluate('window.__refus')
    verifier(len(refus) == 1 and 'Julie MARTIN' in refus[0] and 'René TISSOT' in refus[0], 'question attendue avant de reprendre les réglages : %s' % refus)
    reg = await b.evaluate('''() => { const s = JSON.parse(localStorage['sav3.settings']); return [s.technicien.prenom, s.technicien.nom, s.mail.destinataireSAV]; }''')
    verifier(reg == ['René', 'TISSOT', 'sav@exemple.fr'], 'identité ou réglages remplacés malgré le refus : %s' % reg)
    verifier(await b.evaluate('APP.rapport.client.nom') == 'DELTA' and await b.evaluate('APP.rapport.evenements.length') == 1, 'l\'intervention en cours a été remplacée par l\'import')
    verifier(ident in await b.evaluate(liste), 'le rapport de la sauvegarde n\'est pas dans les rapports enregistrés')
    # accord donné : les réglages sont repris
    await b.reload(wait_until='networkidle')
    await importer(b, chemin)
    reg = await b.evaluate('''() => { const s = JSON.parse(localStorage['sav3.settings']); return [s.technicien.prenom, s.technicien.nom]; }''')
    verifier(reg == ['Julie', 'MARTIN'], 'réglages non repris après accord : %s' % reg)
    verifier(await b.evaluate('APP.rapport.client.nom') == 'DELTA', 'l\'intervention en cours ne devait pas changer : %s' % await b.evaluate('APP.rapport.client.nom'))
    verifier(not pc.erreurs, 'erreurs JavaScript sur le second appareil : %s' % pc.erreurs)
    await tel.fermer()
    await pc.fermer()
    return tel


async def test_synchro_fichier_leger(nav, adresse):
    """Défaut 26 : le fichier commun ne transporte les photos que tant que l'autre appareil ne les a pas ;
    aucun appareil ne perd d'image, et un nouvel appareil finit par tout recevoir."""
    pc = await T.Telephone(nav, adresse).ouvrir()
    a = pc.pg
    await pc.identite('René', 'TISSOT')
    await pc.client('ACME Industrie')
    await pc.evenement('Remplacement du capteur.', photos=['paysage-1.jpg', 'portrait.jpg'], nature='travail', resultat='resolu')
    ident = await a.evaluate('APP.rapport.id')

    def photos(texte, ident):
        r = [x for x in json.loads(texte)['rapports'] if x['id'] == ident][0]
        return [len(p.get('dataUrl') or '') for e in r['evenements'] for p in e.get('photos', [])]

    f1 = (await synchro(a))['texte']
    verifier(all(n > 1000 for n in photos(f1, ident)) and len(photos(f1, ident)) == 2, 'premier fichier : les photos doivent y être (%s)' % photos(f1, ident))
    tel = await T.Telephone(nav, adresse).ouvrir()
    b = tel.pg
    await tel.identite('René', 'TISSOT')
    r2 = await synchro(b, f1)
    verifier(len(await b.evaluate('APP.synchro.images()')) == 2, 'le téléphone n\'a pas reçu les 2 photos : %s' % await b.evaluate('APP.synchro.images()'))
    verifier(photos(r2['texte'], ident) == [0, 0], 'les deux appareils ont les photos : le fichier ne doit plus les porter (%s)' % photos(r2['texte'], ident))
    verifier(len(r2['texte']) < 60000, 'fichier commun encore lourd : %d caractères' % len(r2['texte']))
    r3 = await synchro(a, r2['texte'])
    verifier(len(await a.evaluate('APP.synchro.images()')) == 2, 'le PC a perdu des photos en lisant le fichier allégé')
    verifier(await a.evaluate('APP.rapport.evenements[0].photos.every(p => p.dataUrl.length > 1000)'), 'le rapport ouvert sur le PC a perdu ses photos')
    verifier(photos(r3['texte'], ident) == [0, 0], 'fichier du PC : photos inutiles (%s)' % photos(r3['texte'], ident))
    # le rapport, ouvert sur le téléphone, a bien ses photos (lues dans sa base)
    await tel.menu('historique')
    await b.click('.sheet.open [data-ouvrir="%s"]' % ident)
    await b.wait_for_timeout(1200)
    await tel.fermer_feuilles()
    verifier(await b.evaluate('APP.rapport.evenements[0].photos.every(p => p.dataUrl.length > 1000)'), 'photos absentes du rapport ouvert sur le téléphone')
    octets, _ = await pdf_du_rapport(b)
    verifier(octets.count(b'/Subtype /Image') + octets.count(b'/Subtype/Image') >= 2, 'le PDF du téléphone n\'a pas les 2 photos')

    # une photo ajoutée sur le PC : elle voyage, puis le fichier redevient léger
    await pc.evenement('Essais en production : OK.', photos=['paysage-2.jpg'], nature='travail', resultat='resolu')
    r4 = await synchro(a, r3['texte'])
    verifier(all(n > 1000 for n in photos(r4['texte'], ident)) and len(photos(r4['texte'], ident)) == 3, 'la nouvelle version doit voyager avec ses photos : %s' % photos(r4['texte'], ident))
    r5 = await synchro(b, r4['texte'])
    verifier(len(await b.evaluate('APP.synchro.images()')) == 3, 'le téléphone n\'a pas reçu la nouvelle photo')
    verifier(await b.evaluate('APP.rapport.evenements.length') == 2 and await b.evaluate('APP.rapport.evenements.every(e => e.photos.every(p => p.dataUrl.length > 1000))'),
             'le rapport ouvert sur le téléphone n\'a pas été mis à jour avec ses photos')
    verifier(photos(r5['texte'], ident) == [0, 0, 0], 'fichier après réception : %s' % photos(r5['texte'], ident))

    # un troisième appareil arrive : il reçoit d'abord le rapport sans photos, puis les photos au tour suivant
    tab = await T.Telephone(nav, adresse).ouvrir()
    c = tab.pg
    await tab.identite('René', 'TISSOT')
    r6 = await synchro(c, r5['texte'])
    verifier(len(await c.evaluate('APP.synchro.images()')) == 0 and 'sans toutes ses photos' in ' '.join(r6['resume']), 'nouvel appareil : message attendu, résumé %s' % r6['resume'])
    r7 = await synchro(a, r6['texte'])
    verifier(all(n > 1000 for n in photos(r7['texte'], ident)), 'le PC doit remettre les photos pour le nouvel appareil : %s' % photos(r7['texte'], ident))
    r8 = await synchro(c, r7['texte'])
    verifier(len(await c.evaluate('APP.synchro.images()')) == 3, 'le nouvel appareil n\'a pas reçu les photos au second tour')
    verifier('sans toutes ses photos' not in ' '.join(r8['resume']), 'message de photos manquantes alors que tout est arrivé : %s' % r8['resume'])
    # le téléphone, qui n'a rien de nouveau, ne perd rien en lisant ce fichier
    r9 = await synchro(b, r8['texte'])
    verifier(len(await b.evaluate('APP.synchro.images()')) == 3, 'le téléphone a perdu des photos')
    # une inscription abandonnée (ancien téléphone, plus vu depuis 2 mois) ne retient pas les photos dans le fichier
    avec_mort = json.loads(r9['texte'])
    avec_mort['appareils']['ancien'] = {'nom': 'Ancien téléphone', 'derniere': '2026-01-01T08:00:00.000Z'}
    r10 = await synchro(a, json.dumps(avec_mort))
    verifier(photos(r10['texte'], ident) == [0, 0, 0], 'une inscription abandonnée fait revenir les photos dans le fichier : %s' % photos(r10['texte'], ident))
    # seul autre appareil vu il y a 2 mois (l'utilisateur synchronise rarement) : il est encore attendu
    await pc.evenement('Contrôle final.', photos=['portrait.jpg'], nature='travail', resultat='resolu')
    rare = json.loads((await synchro(a, r10['texte']))['texte'])
    ancien = (await a.evaluate('new Date(Date.now() - 60 * 86400000).toISOString()'))
    for cle in list(rare['appareils']):
        if rare['appareils'][cle].get('nom') and cle != await a.evaluate('localStorage["sav3.appareilId"]'):
            rare['appareils'][cle]['derniere'] = ancien
    await a.evaluate('() => localStorage.removeItem("sav3.synchroAppareils")')
    r11 = await synchro(a, json.dumps(rare))
    verifier(all(n > 1000 for n in photos(r11['texte'], ident)[-1:]), 'la photo nouvelle doit rester dans le fichier pour l\'appareil vu il y a 2 mois : %s' % photos(r11['texte'], ident))
    verifier(not tel.erreurs and not tab.erreurs, 'erreurs JavaScript : %s %s' % (tel.erreurs, tab.erreurs))
    await pc.fermer()
    await tel.fermer()
    await tab.fermer()
    return pc


async def test_synchro_annuaire(nav, adresse):
    """Relecture du code (annuaire) : une fiche client rouverte sans rien y changer ne l'emporte plus sur
    celle corrigée sur l'autre appareil, et une fiche réinitialisée ne revient plus à la synchro."""
    tel = await T.Telephone(nav, adresse).ouvrir()
    a = tel.pg
    await tel.identite('René', 'TISSOT')
    await tel.client('ACME Industrie')
    await tel.evenement('Travail sur le téléphone.', nature='travail', resultat='resolu')
    pc = await T.Telephone(nav, adresse).ouvrir()
    b = pc.pg
    await pc.identite('René', 'TISSOT')
    f = (await synchro(a))['texte']
    f = (await synchro(b, f))['texte']                       # le PC reçoit le rapport et la fiche du client
    carte = '''() => { const m = Object.values(Clients.memo()).find(x => x && x.nom === 'ACME Industrie'); return m ? { email: m.email, tel: m.tel || '', maj: m.maj || '' } : null; }'''
    ca, cb = await a.evaluate(carte), await b.evaluate(carte)
    verifier(ca and cb and cb['email'] == 'contact@exemple.fr', 'la fiche d\'annuaire devait passer sur le second appareil : %s / %s' % (ca, cb))

    # 1. le téléphone corrige l'adresse du contact
    await a.click('[data-a="editer-client"] >> nth=0')
    await a.wait_for_timeout(400)
    await a.fill('.sheet.open [data-fk="client.email"]', 'atelier@exemple.fr')
    await a.click('.sheet.open [data-a="ok"]')
    await a.wait_for_timeout(500)
    await tel.fermer_feuilles()
    corrigee = await a.evaluate(carte)
    verifier(corrigee['email'] == 'atelier@exemple.fr' and corrigee['maj'] > ca['maj'], 'correction non enregistrée dans l\'annuaire : %s' % corrigee)
    # 2. plus tard, le PC prépare un rapport pour ce client, puis rouvre sa fiche, sans rien y changer
    await b.wait_for_timeout(1200)
    await pc.client('ACME Industrie')
    await b.click('[data-a="editer-client"] >> nth=0')
    await b.wait_for_timeout(400)
    await b.click('.sheet.open [data-a="ok"]')
    await b.wait_for_timeout(500)
    await pc.fermer_feuilles()
    inchangee = await b.evaluate(carte)
    verifier(inchangee['maj'] == cb['maj'], 'une fiche rouverte sans changement ne doit pas changer de date : %s → %s' % (cb['maj'], inchangee['maj']))
    # 3. synchro dans les deux sens : la correction du téléphone reste
    f = (await synchro(a, f))['texte']
    f = (await synchro(b, f))['texte']
    f = (await synchro(a, f))['texte']
    ca, cb = await a.evaluate(carte), await b.evaluate(carte)
    verifier(ca['email'] == 'atelier@exemple.fr' and cb['email'] == 'atelier@exemple.fr',
             'la fiche ancienne du PC l\'a emporté sur la correction du téléphone : %s / %s' % (ca, cb))
    # le rapport déjà préparé sur le PC garde ce qui y a été saisi (la synchro ne réécrit pas un rapport)
    verifier(await b.evaluate('APP.rapport.client.email') == 'contact@exemple.fr', 'le rapport du PC ne devait pas être modifié')
    # … et rouvrir sa fiche client sans rien changer ne remet pas l'ancienne adresse dans l'annuaire
    await b.click('[data-a="editer-client"] >> nth=0')
    await b.wait_for_timeout(400)
    await b.click('.sheet.open [data-a="ok"]')
    await b.wait_for_timeout(500)
    await pc.fermer_feuilles()
    cb = await b.evaluate(carte)
    verifier(cb['email'] == 'atelier@exemple.fr', 'fiche du rapport rouverte sans changement : l\'annuaire a repris l\'ancienne adresse (%s)' % cb)
    # une vraie modification dans la fiche du rapport, elle, va dans l'annuaire
    await b.click('[data-a="editer-client"] >> nth=0')
    await b.wait_for_timeout(400)
    await b.fill('.sheet.open [data-fk="client.tel"]', '04 74 00 00 00')
    await b.click('.sheet.open [data-a="ok"]')
    await b.wait_for_timeout(500)
    await pc.fermer_feuilles()
    cb = await b.evaluate(carte)
    verifier(cb['tel'] == '04 74 00 00 00', 'une modification faite dans la fiche du rapport doit être retenue : %s' % cb)
    verifier(cb['email'] == 'atelier@exemple.fr', 'modifier le téléphone ne doit pas remettre l\'ancienne adresse du rapport dans l\'annuaire : %s' % cb)
    f = (await synchro(b, f))['texte']
    f = (await synchro(a, f))['texte']
    ca = await a.evaluate(carte)
    verifier(ca['tel'] == '04 74 00 00 00' and ca['email'] == 'atelier@exemple.fr', 'modification du PC mal reçue par le téléphone : %s' % ca)

    # 4. fiche réinitialisée sur le téléphone : elle ne revient pas, et disparaît aussi du PC
    await a.wait_for_timeout(1100)
    await tel.menu('annuaire')
    await a.fill('#inputRechercheAnnuaire', 'acme')
    await a.wait_for_timeout(400)
    idx = await a.evaluate('''() => [...document.querySelectorAll("#listeCartesClients .card")].findIndex(e => e.textContent.indexOf("ACME Industrie") >= 0)''')
    verifier(idx >= 0, 'fiche ACME introuvable dans l\'annuaire')
    await a.click('#listeCartesClients .card >> nth=%d' % idx)
    await a.wait_for_timeout(400)
    await a.click('[data-a="reinitialiser-fiche"]')
    await a.wait_for_timeout(900)
    await tel.fermer_feuilles()
    verifier(await a.evaluate(carte) is None, 'la fiche devait être réinitialisée sur le téléphone')
    r_tel = await synchro(a, f)
    verifier(await a.evaluate(carte) is None, 'la fiche réinitialisée est revenue à la synchro (fichier commun)')
    r_pc = await synchro(b, r_tel['texte'])
    verifier(await b.evaluate(carte) is None, 'la fiche réinitialisée devait disparaître aussi du PC : %s' % await b.evaluate(carte))
    verifier('annuaire' in ' '.join(r_pc['resume']), 'résumé du PC sans la fiche d\'annuaire retirée : %s' % r_pc['resume'])
    r_tel = await synchro(a, r_pc['texte'])
    verifier(await a.evaluate(carte) is None, 'la fiche réinitialisée est revenue du PC')
    # 5. le client resservi après la réinitialisation : sa nouvelle fiche reste, sur les deux appareils
    await a.wait_for_timeout(1100)
    await a.click('[data-a="editer-client"] >> nth=0')
    await a.wait_for_timeout(400)
    await a.fill('.sheet.open [data-fk="client.email"]', 'accueil@exemple.fr')
    await a.click('.sheet.open [data-a="ok"]')
    await a.wait_for_timeout(500)
    await tel.fermer_feuilles()
    r_tel = await synchro(a, r_tel['texte'])
    await synchro(b, r_tel['texte'])
    ca, cb = await a.evaluate(carte), await b.evaluate(carte)
    verifier(ca and cb and ca['email'] == 'accueil@exemple.fr' and cb['email'] == 'accueil@exemple.fr',
             'fiche recréée après réinitialisation : %s / %s' % (ca, cb))
    verifier(not pc.erreurs, 'erreurs JavaScript sur le second appareil : %s' % pc.erreurs)
    await pc.fermer()
    return tel


# --------------------------------------------------------------------------
# Lot 3 — le rapport dit vrai
# --------------------------------------------------------------------------
SANS_TRADUCTEUR = """
try { delete window.Translator; } catch (e) {}
try { Object.defineProperty(window, 'Translator', { value: undefined, configurable: true, writable: true }); } catch (e) {}
try { if (window.ai) delete window.ai.translator; } catch (e) {}
"""


async def repondre_dialogues(pg, choix):
    """Aux prochaines questions à plusieurs réponses de l'application, répondre par le bouton n° `choix` (0 = le premier)."""
    await pg.evaluate('''(k) => { window.__questions = []; if (window.__obsQuestions) window.__obsQuestions.disconnect();
        window.__obsQuestions = new MutationObserver(() => { document.querySelectorAll('.dlg-fond').forEach(d => {
          const b = d.querySelector('[data-c="' + k + '"]'), oui = d.querySelector('[data-r="oui"]');
          if (!b || d.dataset.repondu) return;
          d.dataset.repondu = '1'; if (oui) oui.dataset.auto = '1'; window.__questions.push(d.innerText.trim()); setTimeout(() => b.click(), 40); }); });
        window.__obsQuestions.observe(document.body, { childList: true, subtree: true }); }''', choix)


def positions_texte(octets):
    """[(page, y, texte)] de chaque morceau de texte du PDF (y compté depuis le bas de la page)."""
    from pypdf import PdfReader
    out = []
    for n, page in enumerate(PdfReader(io.BytesIO(octets)).pages):
        def visite(texte, cm, tm, police, taille, n=n):
            if texte and texte.strip():
                out.append((n, tm[5], texte.strip()))
        page.extract_text(visitor_text=visite)
    return out


async def test_traduction_annoncee_juste(nav, adresse):
    """Défaut 6 : sur un appareil sans traducteur intégré, rien n'est annoncé qui ne soit fait ; le service en
    ligne ne sert que si le réglage est activé, et l'écran dit combien de textes ont été traduits."""
    from urllib.parse import urlparse, parse_qs
    t = await T.Telephone(nav, adresse).ouvrir()
    await t.ctx.add_init_script(SANS_TRADUCTEUR)
    recus, mode = [], {'v': 'ok'}

    async def mymemory(route):
        texte = parse_qs(urlparse(route.request.url).query).get('q', [''])[0]
        recus.append(texte)
        if mode['v'] == 'quota' and 'graiss' in texte.lower():
            corps = {'responseData': {'translatedText': 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.'}, 'responseStatus': 429}
        else:
            corps = {'responseData': {'translatedText': '[EN] ' + texte}, 'responseStatus': 200}
        await route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(corps))
    await t.ctx.route('https://api.mymemory.translated.net/**', mymemory)
    await t.pg.reload(wait_until='networkidle')
    pg = t.pg
    await t.identite('René', 'TISSOT')
    verifier(await pg.evaluate('Traduction.integre()') is False, 'le test suppose un appareil sans traducteur intégré')
    await t.client('ACME Industrie')
    await t.evenement('Intervention chez ACME Industrie : roulement du convoyeur remplacé.', nature='travail', resultat='resolu')
    await t.evenement('Jeu important sur le palier de sortie.', nature='constat', categorie=2)
    await pg.click('[data-a="editer-client"] >> nth=0')
    await pg.wait_for_selector('#langActive')
    await pg.check('#langActive')
    await pg.select_option('#langCode', 'en')
    await pg.wait_for_timeout(400)
    verifier(not await pg.is_visible('#langPret'), '« Préparer la langue » proposé alors qu\'il n\'y a rien à préparer sur cet appareil')
    etat = await pg.inner_text('#langEtat')
    verifier('seuls les libellés' in etat and 'hors connexion' not in etat, 'texte d\'état trompeur : %s' % etat)
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(400)
    await t.fermer_feuilles()

    async def soumettre():
        await t.fermer_feuilles()
        await suivre_dialogues(pg)
        await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
        await pg.wait_for_selector('#envoiTradBilan', timeout=40000)
        return await pg.inner_text('#envoiTrad'), await pg.evaluate('window.__dialogues')

    # 1. réglage par défaut : rien ne part en ligne, et c'est dit
    bilan, dialogues = await soumettre()
    verifier(recus == [], 'des textes sont partis au service en ligne sans que le réglage soit activé : %s' % recus[:2])
    verifier(any('traduction en ligne n\'est pas activée' in d for d in dialogues), 'aucune explication avant de créer la version : %s' % dialogues)
    verifier('incomplète' in bilan and '0 texte(s) saisi(s) traduit(s) sur 2' in bilan, 'bilan affiché : %s' % bilan)
    # 2. réglage activé, service disponible : tout est traduit, les noms sont masqués
    await t.menu('reglages')
    await pg.wait_for_selector('#chkTraduction')
    await pg.check('#chkTraduction')
    await pg.wait_for_timeout(400)
    bilan, dialogues = await soumettre()
    verifier(len(recus) == 2, 'requêtes au service : %s' % recus)
    verifier(not any('ACME' in r for r in recus), 'le nom du client est parti au service de traduction : %s' % recus)
    verifier('2 texte(s) saisi(s) traduits' in bilan and 'service en ligne' in bilan and 'incomplète' not in bilan, 'bilan affiché : %s' % bilan)
    verifier(not any('français' in d and 'traduit' in d for d in dialogues), 'question inutile alors que tout est traduit : %s' % dialogues)
    # 3. le service refuse une partie des textes (limite du jour) : c'est compté et dit
    mode['v'] = 'quota'
    await t.fermer_feuilles()
    await t.evenement('Graissage des paliers effectué.', nature='travail', resultat='termine')
    bilan, dialogues = await soumettre()
    verifier(any('2 texte(s) sur 3 ont été traduits' in d and 'limite gratuite' in d for d in dialogues), 'traduction incomplète non annoncée : %s' % dialogues)
    verifier('incomplète' in bilan and '2 texte(s) saisi(s) traduit(s) sur 3' in bilan, 'bilan affiché : %s' % bilan)
    await t.fermer_feuilles()
    return t


async def test_rapport_date_du_jour(nav, adresse):
    """Défauts 8 et 33 : un rapport préparé à l'avance est daté du jour passé sur site ; « Travaux terminés »
    n'est plus mis à « Oui » d'office."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    # rapport préparé trois jours plus tôt : date, « Fait le » et numéro automatique portent ce jour-là
    await pg.evaluate('''() => { const d = new Date(Date.now() - 3 * 86400000); const p = (n) => String(n).padStart(2, '0');
        const iso = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
        APP.rapport.date = iso; APP.rapport.faitLe = iso; APP.rapport.cree = d.toISOString();
        APP.rapport.numero = 'RT-' + iso.slice(2).replace(/-/g, '') + '-01'; APP.rapport.numeroAuto = true; APP.sauver(true); APP.rendreTout(); }''')
    ancien = await pg.evaluate('({ date: APP.rapport.date, numero: APP.rapport.numero })')
    aujourdhui = await pg.evaluate('''() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }''')
    # « Mes informations » enregistrées un autre jour : le numéro prend le nouveau code, pas la date du jour
    await t.menu('identite')
    await pg.wait_for_selector('.sheet.open [data-sk="technicien.code"]')
    await pg.fill('.sheet.open [data-sk="technicien.code"]', 'ZZ')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(600)
    await t.fermer_feuilles()
    recode = await pg.evaluate('APP.rapport.numero')
    verifier(recode == 'ZZ-' + ancien['date'][2:].replace('-', '') + '-01', 'numéro après changement de code : %s (rapport du %s)' % (recode, ancien['date']))
    ancien['numero'] = recode
    await repondre_dialogues(pg, 3)                       # « Travaux terminés ? » → « Plus tard »
    await pg.click('[data-a="chrono-demarrer"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(600)
    r = await pg.evaluate('({ date: APP.rapport.date, faitLe: APP.rapport.faitLe, numero: APP.rapport.numero })')
    verifier(r['date'] == aujourdhui and r['faitLe'] == aujourdhui, 'le rapport garde la date de préparation : %s (préparé le %s)' % (r, ancien['date']))
    verifier(r['numero'] != ancien['numero'] and aujourdhui[2:].replace('-', '') in r['numero'], 'le numéro automatique garde l\'ancienne date : %s' % r['numero'])
    await t.evenement('Roulement remplacé.', nature='travail', resultat='resolu')
    await pg.click('[data-a="chrono-terminer"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(700)
    verifier(any('Travaux terminés' in q for q in await pg.evaluate('window.__questions')), 'la question « Travaux terminés ? » n\'est pas posée à la fin de l\'intervention')
    verifier(await pg.evaluate('APP.rapport.travauxTermines') == '', '« Travaux terminés » rempli d\'office : %r' % await pg.evaluate('APP.rapport.travauxTermines'))
    octets, nom = await pdf_du_rapport(pg)
    texte = texte_pdf_plat(octets)
    fr = '/'.join(reversed(aujourdhui.split('-')))
    verifier('Travaux terminés' not in texte, '« Travaux terminés » imprimé sans réponse')
    verifier(fr in texte and '/'.join(reversed(ancien['date'].split('-'))) not in texte, 'le PDF porte encore la date de préparation')
    verifier(aujourdhui.replace('-', '') in nom, 'nom du fichier : %s' % nom)
    # à la soumission, la question est rappelée ; la réponse choisie est imprimée
    await repondre_dialogues(pg, 1)                       # « Partiellement »
    await pg.click('[data-a="soumettre"] >> visible=true >> nth=0')
    await pg.wait_for_selector('[data-a="dl"]', timeout=30000)
    verifier(any('Travaux terminés' in q for q in await pg.evaluate('window.__questions')), 'pas de rappel à la soumission')
    verifier(await pg.evaluate('APP.rapport.travauxTermines') == 'Partiellement', 'réponse non retenue : %r' % await pg.evaluate('APP.rapport.travauxTermines'))
    octets, _ = await pdf_du_rapport(pg)
    texte = texte_pdf_plat(octets)
    verifier(re.search(r'Travaux terminés\s*:\s*Partiellement', texte), 'réponse absente du PDF : %s' % texte[-400:])
    await t.fermer_feuilles()
    return t


async def test_releve_des_journees(nav, adresse):
    """Défauts 9, 10 et 11 : « Annuler » annule, la première journée reprend le chrono tel quel, le relevé est
    rangé par date et ses totaux sont justes."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    jour = await pg.evaluate('''() => { const d = new Date(Date.now() - 2 * 86400000); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }''')

    async def ajuster():
        await t.fermer_feuilles()
        await pg.click('[data-a="chrono-ajuster"] >> visible=true >> nth=0')
        await pg.wait_for_selector('#ajMultiJours')

    # journée unique : 08:00 – 17:00, 30 min de pause (le bouton « Ajuster » apparaît une fois le chrono lancé)
    await pg.click('[data-a="chrono-demarrer"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(400)
    await pg.click('[data-a="chrono-terminer"] >> visible=true >> nth=0')
    await pg.wait_for_timeout(700)
    await ajuster()
    await pg.fill('#ajDebut', jour + 'T08:00')
    await pg.fill('#ajFin', jour + 'T17:00')
    await pg.fill('#ajPause', '30')
    await pg.click('.sheet.open [data-a="ok-ajust"]')
    await pg.wait_for_timeout(500)
    etat = '''() => ({ multi: APP.rapport.multiJours, jours: (APP.rapport.jours || []).map(j => [j.date, j.debut, j.fin, j.pauseMinutes, Math.round((j.dureeMs || 0) / 60000)]),
        debut: APP.rapport.chrono.debut, minutes: Math.round(Report.dureeTotale(APP.rapport) / 60000) })'''
    e0 = await pg.evaluate(etat)
    verifier(e0['minutes'] == 510 and not e0['multi'], 'journée de départ : %s' % e0)
    # défaut 11 : cocher « plusieurs jours » puis « Annuler » ne change rien
    await ajuster()
    await pg.check('#ajMultiJours')
    await pg.wait_for_timeout(300)
    await pg.click('.sheet.open [data-a="fermer"]')
    await pg.wait_for_timeout(400)
    e1 = await pg.evaluate(etat)
    verifier(e1 == e0, '« Annuler » a modifié le rapport : %s -> %s' % (e0, e1))
    await pg.reload(wait_until='networkidle')
    await pg.wait_for_timeout(1200)
    await t.fermer_feuilles()
    verifier(await pg.evaluate(etat) == e0, 'modification enregistrée malgré « Annuler » : %s' % await pg.evaluate(etat))
    # « Enregistrer » : la première journée est celle du chrono (même pause), et une journée ajoutée à une date antérieure se range avant
    await ajuster()
    await pg.check('#ajMultiJours')
    await pg.wait_for_timeout(300)
    verifier(await pg.input_value('[data-j-k="pauseMinutes"][data-j-i="0"]') == '30', 'pause de la première journée : %s' % await pg.input_value('[data-j-k="pauseMinutes"][data-j-i="0"]'))
    await pg.click('#btnAjouterJour')
    await pg.wait_for_timeout(300)
    veille = await pg.evaluate('''(j) => { const d = new Date(j + 'T12:00:00'); d.setDate(d.getDate() - 1); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }''', jour)
    await pg.fill('[data-j-k="date"][data-j-i="1"]', veille)
    await pg.fill('[data-j-k="debut"][data-j-i="1"]', '09:00')
    await pg.fill('[data-j-k="fin"][data-j-i="1"]', '12:00')
    await pg.fill('[data-j-k="pauseMinutes"][data-j-i="1"]', '0')
    await pg.wait_for_timeout(300)
    await pg.click('.sheet.open [data-a="ok-ajust"]')
    await pg.wait_for_timeout(600)
    e2 = await pg.evaluate(etat)
    verifier(e2['multi'] and [j[0] for j in e2['jours']] == [veille, jour], 'relevé non rangé par date : %s' % e2)
    verifier(e2['jours'][1][1:] == ['08:00', '17:00', 30, 510] and e2['minutes'] == 510 + 180 and not e2['debut'], 'journée reprise du chrono : %s' % e2)
    octets, _ = await pdf_du_rapport(pg)
    texte = texte_pdf_plat(octets)
    fr = lambda d: '/'.join(reversed(d.split('-')))
    verifier(fr(veille) + ' au ' + fr(jour) in texte, 'dates d\'intervention dans le désordre')
    # défaut 9 : totaux
    for minutes_exactes, attendu, interdit in (([8380000] * 3, '7 h 00', '6 h 59'), ([29160000, 29520000, 27720000], '24 h 00', '23 h 60')):
        await pg.evaluate('''(ms) => { APP.rapport.jours = ms.map((m, k) => ({ id: 'j' + k, date: '2026-12-1' + (4 + k), debut: '08:00', fin: '17:00', pauseMinutes: 0, dureeMs: m, dureeHeures: Math.round(m / 36000) / 100 }));
            APP.rapport.multiJours = true; APP.sauver(true); }''', minutes_exactes)
        octets, _ = await pdf_du_rapport(pg)
        texte = texte_pdf_plat(octets)
        verifier(interdit not in texte, 'total faux dans le PDF : « %s »' % interdit)
        verifier(texte.count(attendu) >= 2, 'le total « %s » doit figurer dans l\'en-tête et dans le relevé (%d fois)' % (attendu, texte.count(attendu)))
        word = await pg.evaluate('''async () => { const r = await Report.genererDOCX(APP.rapport, APP.reglages, {}); const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }''')
        import zipfile
        doc = re.sub(r'<[^>]+>', '', zipfile.ZipFile(io.BytesIO(base64.b64decode(word))).read('word/document.xml').decode('utf-8'))
        verifier(interdit not in doc and attendu in doc, 'total faux dans le Word (« %s » attendu)' % attendu)
    return t


async def test_accord_client_obligatoire(nav, adresse):
    """Défaut 12 : la signature du client n'est acceptée que si la case d'accord est cochée."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    await t.evenement('Roulement remplacé.', nature='travail', resultat='resolu')
    await t.fermer_feuilles()
    await pg.click('[data-a="signer"] >> visible=true >> nth=0')
    await pg.wait_for_selector('#sigCanvas')
    b = await pg.locator('#sigCanvas').bounding_box()
    await pg.mouse.move(b['x'] + 50, b['y'] + b['height'] / 2)
    await pg.mouse.down()
    for k in range(1, 18):
        await pg.mouse.move(b['x'] + 50 + k * 9, b['y'] + b['height'] / 2 - (k % 4) * 12)
    await pg.mouse.up()
    await pg.click('.assistant [data-a="valider"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.query_selector('#sigCanvas') is not None, 'signature validée sans la case d\'accord')
    verifier(await pg.evaluate('APP.rapport.signatureClient.dataUrl') == '' and await pg.evaluate('APP.rapport.statut') != 'signé', 'signature enregistrée sans accord')
    verifier('accord' in await pg.inner_text('#toast'), 'aucun message : %s' % await pg.inner_text('#toast'))
    await pg.check('#sigAccord')
    await pg.click('.assistant [data-a="valider"]')
    await pg.wait_for_timeout(800)
    r = await pg.evaluate('({ signe: APP.rapport.signatureClient.dataUrl.length > 100, accord: APP.rapport.signatureClient.accord, statut: APP.rapport.statut })')
    verifier(r == {'signe': True, 'accord': True, 'statut': 'signé'}, 'après accord : %s' % r)
    return t


async def test_mail_personnalise_respecte(nav, adresse):
    """Défaut 13 : le texte d'e-mail des réglages est utilisé tel quel, même avec « Cordialement » ou {{technicien}}."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    await t.menu('reglages')
    await pg.wait_for_selector('#setCorps')
    await pg.fill('#setCorps', 'Bonjour,\nVoici le compte rendu n° {{numero}} de notre passage chez {{client}}.\nCordialement,\n{{technicien}}')
    await pg.click('.sheet.open [data-a="enregistrer"]')
    await pg.wait_for_timeout(700)
    corps = await pg.evaluate('Report.corpsMail(APP.rapport, APP.reglages, null)')
    verifier('Voici le compte rendu n° ' in corps and 'chez ACME Industrie' in corps, 'texte personnalisé remplacé par le texte par défaut : %s' % corps)
    verifier(corps.rstrip().endswith('Cordialement,\nRené TISSOT'), 'fin du texte personnalisé : %r' % corps[-60:])
    verifier('Veuillez trouver ci-joint' not in corps, 'texte par défaut utilisé')
    # sans texte personnalisé : le texte par défaut
    await pg.evaluate('() => { APP.reglages.mail.corps = ""; }')
    verifier('Veuillez trouver ci-joint' in await pg.evaluate('Report.corpsMail(APP.rapport, APP.reglages, null)'), 'texte par défaut absent')
    await t.fermer_feuilles()
    return t


async def test_mise_en_page_du_rapport(nav, adresse):
    """Défauts 17, 18, 20, 27 et 31 : évènement long en « une page par évènement », catégorie ajoutée imprimée en
    audit, signatures du Word dans leurs cases, ligne de contact dans le cadre, libellés traduits."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    long_texte = '\n'.join('Ligne %02d : contrôle du serrage et relevé des jeux sur le palier.' % k for k in range(1, 61))
    await t.evenement('Texte court.', ['paysage-1.jpg', 'portrait.jpg', 'paysage-2.jpg', 'paysage-1.jpg'], nature='travail', resultat='resolu')
    await pg.evaluate('''(txt) => { APP.rapport.evenements[0].texte = txt; APP.reglages.impression.miseEnPageEvenements = 'unParPage';
        APP.reglages.technicien.tel = '06 12 34 56 78'; APP.reglages.technicien.email = 'rene.tissot-maintenance@exemple-industrie-lyon.fr'; APP.sauver(true); }''', long_texte)
    octets, _ = await pdf_du_rapport(pg)
    pos = positions_texte(octets)
    # défaut 17 : chaque ligne du texte est imprimée une fois, au-dessus du pied de page, et les 4 photos sont dans la page
    lignes = [(n, y, x) for (n, y, x) in pos if x.startswith('Ligne ')]
    verifier(len(lignes) == 60, '%d ligne(s) du texte long imprimée(s) sur 60' % len(lignes))
    verifier(min(y for (_, y, _) in lignes) >= 48, 'texte imprimé dans le pied de page (y = %.0f)' % min(y for (_, y, _) in lignes))
    verifier(len(set(n for (n, _, _) in lignes)) >= 2, 'le texte long devait se poursuivre sur une autre page')
    legendes = [(n, y, x) for (n, y, x) in pos if re.match(r'Photo \d', x)]
    # (deux légendes sur la même ligne : le lecteur de PDF ne donne la position que de la première)
    hauteurs = [y for (_, y, _) in legendes if y > 0]
    verifier(len(legendes) == 4 and len(hauteurs) >= 2 and min(hauteurs) >= 60, 'photos hors de la page : %s' % [(n, round(y)) for (n, y, _) in legendes])
    # défaut 27 : la ligne de contact du technicien tient dans le cadre (fonction, puis contact sur la ligne suivante)
    largeur = await pg.evaluate('''() => { const colW = (595.28 - 2 * 34 - 10) / 2; return { colW: colW,
        une: Pdf.measure('Technicien SAV — 06 12 34 56 78 · rene.tissot-maintenance@exemple-industrie-lyon.fr', 8.5, false),
        contact: Pdf.measure('06 12 34 56 78 · rene.tissot-maintenance@exemple-industrie-lyon.fr', 8.5, false) }; }''')
    verifier(largeur['une'] > largeur['colW'] - 14, 'le test suppose une ligne de contact trop longue pour le cadre')
    contact = [x for (_, _, x) in pos if 'rene.tissot-maintenance' in x and '06 12 34 56 78' in x]
    verifier(contact and 'Technicien SAV' not in contact[-1], 'la ligne de contact n\'est pas passée à la ligne : %s' % contact)
    verifier(contact[-1].endswith('exemple-industrie-lyon.fr'), 'adresse e-mail coupée dans le cadre du technicien : %s' % contact[-1])
    # largeur réellement imprimée (taille de police relevée dans le PDF) : dans le cadre
    from pypdf import PdfReader
    tailles = []
    for page in PdfReader(io.BytesIO(octets)).pages:
        page.extract_text(visitor_text=lambda texte, cm, tm, police, taille: tailles.append(taille) if 'rene.tissot-maintenance' in (texte or '') and '06 12' in (texte or '') else None)
    verifier(tailles and largeur['contact'] * tailles[-1] / 8.5 <= largeur['colW'] - 13, 'la ligne de contact dépasse encore du cadre (taille %s)' % tailles[-1:])
    # défaut 18 : constat d'une catégorie ajoutée, rapport d'audit puis SAV + audit
    await pg.evaluate('''() => { APP.reglages.impression.miseEnPageEvenements = 'compacte';
        APP.reglages.categories = APP.reglages.categories.concat([{ id: 'HYGIENE', libelle: 'Hygiène', couleur: '#0e7490' }]);
        APP.rapport.evenements.push({ id: 'ev-hyg', nature: 'constat', categorie: 'HYGIENE', domaine: 'MECA', texte: 'Dépôt de produit sous le convoyeur de sortie.', photos: [], heure: new Date().toISOString() }); }''')
    for type_rapport in ('audit', 'mixte', 'sav'):
        await pg.evaluate('(x) => { APP.rapport.typeIntervention = x; }', type_rapport)
        octets, _ = await pdf_du_rapport(pg)
        verifier('Dépôt de produit sous le convoyeur' in texte_pdf_plat(octets), 'constat de la catégorie ajoutée absent du rapport « %s »' % type_rapport)
    # défauts 20 et 31 : Word allemand — signatures dans le tableau, libellés traduits
    await signer_client(pg)
    await pg.evaluate('''() => { const c = document.createElement('canvas'); c.width = 300; c.height = 120; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 120);
        x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.moveTo(20, 90); x.lineTo(120, 30); x.lineTo(200, 95); x.lineTo(280, 40); x.stroke();
        APP.reglages.technicien.signature = c.toDataURL('image/png'); }''')
    word = await pg.evaluate('''async () => { const r = await Report.genererDOCX(APP.rapport, APP.reglages, { langue: 'de' });
        const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }''')
    import zipfile
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(word)))
    doc = z.read('word/document.xml').decode('utf-8')
    pied = ''.join(z.read(n).decode('utf-8') for n in z.namelist() if 'footer' in n)
    dernier_tableau = doc[doc.rfind('<w:tbl>'):doc.rfind('</w:tbl>')]
    verifier(dernier_tableau.count('<w:drawing>') == 2, 'les deux signatures doivent être dans le tableau de validation (%d image(s))' % dernier_tableau.count('<w:drawing>'))
    verifier('<w:drawing>' not in doc[doc.rfind('</w:tbl>'):], 'une signature est encore posée sous le tableau')
    verifier('Seite ' in pied and 'Page ' not in pied, 'pied de page du Word non traduit')
    verifier('Servicetechniker' in doc and 'Technicien SAV' not in doc, 'fonction du technicien non traduite dans le Word')
    verifier('Fotos : ' in doc or 'Fotos: ' in doc, '« Photos » non traduit dans le Word')
    octets, _ = await pdf_du_rapport(pg, json.dumps({'langue': 'de', 'suffixe': True}))
    texte = texte_pdf_plat(octets)
    verifier('Servicetechniker' in texte and 'Technicien SAV' not in texte, 'fonction du technicien non traduite dans le PDF')
    verifier(' um ' in texte and not re.search(r'Erstellt am \S+ à ', texte), '« Édité le … à … » à moitié traduit')
    # sans signature du technicien : la mention est dans la case, pas d'image orpheline
    await pg.evaluate('''() => { APP.reglages.technicien.signature = ''; }''')
    word = await pg.evaluate('''async () => { const r = await Report.genererDOCX(APP.rapport, APP.reglages, {});
        const b = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }''')
    doc = zipfile.ZipFile(io.BytesIO(base64.b64decode(word))).read('word/document.xml').decode('utf-8')
    dernier_tableau = doc[doc.rfind('<w:tbl>'):doc.rfind('</w:tbl>')]
    verifier(dernier_tableau.count('<w:drawing>') == 1 and 'Signature non recueillie' in dernier_tableau, 'case du technicien sans signature : mention absente')
    await t.fermer_feuilles()
    return t


# --------------------------------------------------------------------------
# Lot 4 — la saisie
# --------------------------------------------------------------------------
async def test_saisie_en_attente_gardee(nav, adresse):
    """Défauts 19, 29 et 34 : une pièce demandée ou un participant tapés sans « Ajouter » ne sont plus perdus ;
    « Relire » suit le texte ; « Corriger » pendant la dictée remet l'écran d'accord avec le micro."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    await t.fermer_feuilles()
    # demande du client : la pièce est tapée, « Ajouter la pièce » n'est pas touché
    await pg.click('[data-a="ajouter-demande"] >> nth=0')
    await pg.wait_for_selector('[data-type-demande="devis-pieces"]')
    await pg.click('[data-type-demande="devis-pieces"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    await pg.fill('#dmPcDenom', 'Courroie crantée HTD 8M')
    await pg.fill('#dmPcRef', 'HTD-8M-1200')
    await pg.fill('#dmPcQte', '2')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(300)
    await pg.click('.assistant-bar [data-a="enregistrer"]')
    await pg.wait_for_timeout(500)
    ev = await pg.evaluate('APP.rapport.evenements.find(e => e.nature === "demande")')
    verifier(ev and [(p['denomination'], p['reference'], p['quantite']) for p in ev['demande']['pieces']] == [('Courroie crantée HTD 8M', 'HTD-8M-1200', 2)],
             'pièce demandée perdue : %s' % (ev and ev['demande']['pieces']))
    # formation : le participant est tapé, « Ajouter le participant » n'est pas touché
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('[data-nature="formation"]')
    await pg.wait_for_timeout(150)
    await pg.click('[data-intitule="Conduite de la machine"]')
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_timeout(250)
    await pg.click('.assistant-nav [data-a="suivant"]')
    await pg.wait_for_selector('#fmNom')
    await pg.fill('#fmNom', 'Paul LEROY')
    await pg.fill('#fmFonction', 'Conducteur de ligne')
    await pg.click('.assistant-bar [data-a="enregistrer"]')
    await pg.wait_for_timeout(600)
    f = await pg.evaluate('APP.rapport.evenements.find(e => e.nature === "formation").formation')
    verifier([(p['nom'], p['fonction']) for p in f['participants']] == [('Paul LEROY', 'Conducteur de ligne')], 'participant perdu : %s' % f['participants'])
    # « Relire » : actif dès qu'il y a du texte, grisé quand il n'y en a plus
    await pg.click('#btnAjouter')
    await pg.wait_for_timeout(300)
    await pg.click('[data-nature="travail"]')
    await pg.wait_for_timeout(150)
    await pg.click('[data-domaine] >> nth=0')
    await pg.wait_for_selector('#evTexte')
    verifier(await pg.is_disabled('[data-a="relire"]'), '« Relire » devait être grisé sans texte')
    await pg.fill('#evTexte', 'Roulement remplacé.')
    verifier(not await pg.is_disabled('[data-a="relire"]'), '« Relire » reste grisé après la saisie')
    await pg.fill('#evTexte', '')
    verifier(await pg.is_disabled('[data-a="relire"]'), '« Relire » devait redevenir grisé')
    # « Corriger » pendant la dictée : le micro s'arrête et l'écran le montre
    await pg.evaluate('''() => { window.SpeechRecognition = function () { this.start = () => {}; this.stop = () => {}; }; }''')
    await pg.fill('#evTexte', 'Remplacement du roulement cote moteur.')
    await pg.click('[data-a="dictee"]')
    await pg.wait_for_selector('.dictee-active')
    await pg.click('[data-a="corriger"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.query_selector('.dictee-active') is None, '« À l\'écoute » reste affiché alors que la dictée est arrêtée')
    verifier(await pg.input_value('#evTexte') == 'Remplacement du roulement cote moteur.', 'texte perdu en lançant la correction : %r' % await pg.input_value('#evTexte'))
    await t.fermer_feuilles()
    await pg.evaluate('() => document.querySelectorAll(".assistant, .dlg-fond").forEach(x => x.remove())')
    return t


async def test_dictee_prudente(nav, adresse):
    """Défaut 22 : le nettoyage du texte dicté ne supprime plus de mots réellement dits."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    cas = await pg.evaluate('''() => { const D = Assistant.dictee; const s = (base, dit) => D.fusion(base, D.ponctuation(D.repetitions(dit)));
      return {
        repetition: s('', 'nous nous sommes aperçus que le capteur était décalé'),
        begaiement: s('', 'le moteur le moteur est chaud est chaud'),
        deuxPoints: s('', 'contrôle de deux points de graissage'),
        deuxPointsDicte: s('', 'matériel nécessaire deux points clé de 13 virgule tournevis'),
        miseAuPoint: s('', 'mise au point terminée après essais'),
        point: s('', 'le moteur est chaud point il faut le remplacer'),
        decimale: s('', 'jeu mesuré 0 virgule 5 mm'),
        valeurs: s('', 'pression 6 bars 6 bars après réglage'),
        ligne: s('', 'première ligne à la ligne deuxième ligne'),
        suite: s('Dépose du moteur.', 'moteur envoyé en réparation chez le bobinier'),
        suite2: s('Réglage de la tension de la courroie.', 'la courroie est neuve'),
        redite: s('le moteur est chaud', 'moteur est chaud il faut le remplacer'),
        debut: s('Le moteur est HS. Remplacement prévu.', 'le moteur') }; }''')
    attendu = {
        'repetition': 'nous nous sommes aperçus que le capteur était décalé',
        'begaiement': 'le moteur est chaud',
        'deuxPoints': 'contrôle de deux points de graissage',
        'deuxPointsDicte': 'matériel nécessaire: clé de 13, tournevis',
        'miseAuPoint': 'mise au point terminée après essais',
        'point': 'le moteur est chaud. Il faut le remplacer',
        'decimale': 'jeu mesuré 0,5 mm',
        'valeurs': 'pression 6 bars 6 bars après réglage',
        'ligne': 'première ligne\ndeuxième ligne',
        'suite': 'Dépose du moteur. Moteur envoyé en réparation chez le bobinier',
        'suite2': 'Réglage de la tension de la courroie. La courroie est neuve',
        'redite': 'le moteur est chaud il faut le remplacer',
        'debut': 'Le moteur est HS. Remplacement prévu.'}
    for cle, texte in attendu.items():
        verifier(cas[cle] == texte, 'dictée « %s » : %r au lieu de %r' % (cle, cas[cle], texte))
    await t.fermer_feuilles()
    return t


async def test_personnes_fiche_historique(nav, adresse):
    """Défauts 21, 23, 24 et 35 : deux personnes au même téléphone restent deux personnes ; une fiche collée avec
    un « % » dans le message est lue ; un rapport sans client est dans l'historique ; plus de 80 fiches préparées."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    # défaut 21
    r = await pg.evaluate('''() => ({
      standard: Report.memePersonne({ nom: 'Julie MARTIN', tel: '04 74 00 00 00' }, { nom: 'René TISSOT', tel: '04 74 00 00 00' }),
      adresse: Report.memePersonne({ nom: 'Julie MARTIN', email: 'sav@exemple.fr' }, { nom: 'Paul LEROY', email: 'sav@exemple.fr' }),
      memeNom: Report.memePersonne({ nom: 'TISSOT René' }, { nom: 'René Tissot' }),
      abrege: Report.memePersonne({ nom: 'R. TISSOT', tel: '06 12 34 56 78' }, { nom: 'René TISSOT', tel: '+33 6 12 34 56 78' }),
      sansNom: Report.memePersonne({ nom: '', email: 'rene@exemple.fr' }, { nom: 'René TISSOT', email: 'rene@exemple.fr' }) })''')
    verifier(r == {'standard': False, 'adresse': False, 'memeNom': True, 'abrege': True, 'sansNom': True}, 'même personne : %s' % r)
    # … dans un rapport : la collègue joignable au même numéro que le technicien reste sur le rapport
    await t.client('ACME Industrie')
    await pg.evaluate('''() => { APP.reglages.technicien.tel = '04 74 00 00 00';
      APP.rapport.techniciens.push({ id: 't-julie', nom: 'Julie MARTIN', fonction: 'Technicien SAV', tel: '04 74 00 00 00', principal: false }); APP.sauver(true); }''')
    await pg.wait_for_timeout(1500)
    octets, _ = await pdf_du_rapport(pg)
    verifier('Julie MARTIN' in texte_pdf_plat(octets), 'la collègue au même numéro a disparu du rapport : %s' % await pg.evaluate('JSON.stringify(APP.rapport.techniciens)'))
    # défaut 23 : message collé, lien encodé par la messagerie et « % » dans le texte
    code = await pg.evaluate('''() => APP.Fiche.encoder({ t: 'fiche-bfr', v: 1, id: 'fiche-pct', cree: new Date().toISOString(), client: { nom: 'DELTA' }, machines: [{ designation: 'Presse' }],
        objet: 'Rendement tombé à 60 %', pour: { nom: 'René TISSOT' }, techniciens: [] })''')
    message = 'Bonjour René,\nLe rendement est tombé à 60 % depuis lundi.\nFiche : https://exemple.fr/appli/%23fiche%3D' + code + '\nMerci.'
    trouve = await pg.evaluate('(m) => APP.Fiche.codesDans(m)', message)
    verifier(trouve and trouve[0] == code, 'fiche non trouvée dans le message collé : %s' % trouve)
    # défaut 24 : un rapport sans client, avec du contenu, figure dans « Rapports enregistrés »
    await t.menu('nouveau')
    await pg.wait_for_timeout(700)
    await t.fermer_feuilles()
    await pg.fill('[data-k="resumeTechnicien"]', 'Passage rapide : rien à signaler sur la ligne 2.')
    await pg.wait_for_timeout(1500)
    sans_client = await pg.evaluate('APP.rapport.id')
    await t.menu('nouveau')
    await pg.wait_for_timeout(800)
    await t.menu('historique')
    await pg.wait_for_timeout(600)
    verifier(await pg.query_selector('.sheet.open [data-ouvrir="%s"]' % sans_client), 'le rapport sans client est absent de l\'historique')
    await t.fermer_feuilles()
    await t.fermer()

    # défaut 35 : responsable SAV, plus de 80 fiches préparées
    r = await T.Telephone(nav, adresse).ouvrir()
    p2 = r.pg
    await p2.evaluate('''() => { const s = JSON.parse(localStorage['sav3.settings'] || '{}'); s.role = 'rsav'; s.technicien = { prenom: 'Julie', nom: 'MARTIN' }; localStorage['sav3.settings'] = JSON.stringify(s);
        const fiches = []; for (let k = 0; k < 120; k++) fiches.push({ id: 'f' + k, cree: new Date(Date.now() - k * 3600000).toISOString(), maj: new Date(Date.now() - k * 3600000).toISOString(),
          numeroIntervention: 'INT-' + k, client: { nom: 'Client ' + k }, envoi: { nom: 'René TISSOT' }, evenements: [], pieces: [] });
        localStorage['sav3.fiches'] = JSON.stringify(fiches); }''')
    await p2.reload(wait_until='networkidle')
    await p2.wait_for_timeout(800)
    await r.fermer_feuilles()
    await p2.evaluate('''() => { APP.rapport.client.nom = 'Client nouveau'; APP.rapport.numeroIntervention = 'INT-NOUVELLE'; APP.sauver(true); }''')
    nb = await p2.evaluate('JSON.parse(localStorage["sav3.fiches"]).length')
    verifier(nb == 121, 'fiches préparées gardées : %d (121 attendues)' % nb)
    await r.fermer_feuilles()
    await r.fermer()
    return t


async def test_trajet_et_ecran_etroit(nav, adresse):
    """Défauts 25, 28 et 30 : photos complémentaires accessibles ; heure visible sur les cartes à 320 px ;
    le retour estimé suit l'aller, la mention « estimée » disparaît une fois le retour réel confirmé."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    await t.evenement('Carter de protection absent sur la zone de transfert.', nature='constat', categorie=0)
    await t.fermer_feuilles()
    # défaut 28 : à 320 px, l'heure de chaque carte est entièrement dans la carte
    for largeur in (320, 360, 390):
        await pg.set_viewport_size({'width': largeur, 'height': 800})
        await pg.wait_for_timeout(300)
        hors = await pg.evaluate('''() => [...document.querySelectorAll('.ev-carte')].filter(c => { const h = c.querySelector('.ev-heure'); if (!h) return false;
            const a = c.getBoundingClientRect(), b = h.getBoundingClientRect(); return b.right > a.right + 0.5 || b.left < a.left - 0.5 || b.width < 20; }).length''')
        verifier(hors == 0, 'heure coupée sur %d carte(s) à %d px' % (hors, largeur))
    await pg.set_viewport_size({'width': 390, 'height': 844})
    # défaut 25 : photos complémentaires
    await pg.click('[data-a="photos-libres"] >> visible=true')
    await pg.wait_for_selector('#plInputGal')
    await pg.set_input_files('#plInputGal', os.path.join(T.PHOTOS, 'paysage-1.jpg'))
    await pg.wait_for_selector('.sheet.open .photos .photo img', timeout=10000)
    await pg.fill('.sheet.open [data-leg="0"]', 'Vue d\'ensemble de la ligne')
    await pg.click('.sheet.open [data-a="fermer"]')
    await pg.wait_for_timeout(500)
    verifier('1 photo' in await pg.inner_text('#cardPhotosLibres'), 'le compteur de photos complémentaires ne suit pas : %s' % await pg.inner_text('#cardPhotosLibres'))
    octets, _ = await pdf_du_rapport(pg)
    verifier('Vue d\'ensemble de la ligne' in texte_pdf_plat(octets).replace('’', "'"), 'photo complémentaire absente du rapport')
    # défaut 30 : trajet
    await pg.evaluate('APP.feuilleTrajet()')
    await pg.wait_for_selector('#trAllerHeureDep')
    verifier(await pg.is_visible('#trNote'), 'le champ « Observations trajet » est caché tant que le retour réel n\'est pas coché')
    await pg.fill('#trAllerHeureDep', '06:30')
    await pg.fill('#trAllerHeureArr', '08:00')
    await pg.wait_for_timeout(200)
    verifier(await pg.input_value('#trAllerMin') == '90' and await pg.input_value('#trRetourMin') == '90', 'aller 90 min : retour %s' % await pg.input_value('#trRetourMin'))
    await pg.fill('#trAllerHeureArr', '07:55')
    await pg.wait_for_timeout(200)
    verifier(await pg.input_value('#trRetourMin') == '85', 'le retour estimé ne suit pas l\'aller corrigé : %s' % await pg.input_value('#trRetourMin'))
    await pg.fill('#trRetourMin', '100')            # saisi à la main : il ne suit plus
    await pg.fill('#trAllerHeureArr', '08:00')
    await pg.wait_for_timeout(200)
    verifier(await pg.input_value('#trRetourMin') == '100', 'un retour saisi à la main ne doit pas être remplacé : %s' % await pg.input_value('#trRetourMin'))
    await pg.fill('#trNote', 'Bouchon de 10 min sur la rocade')
    await pg.click('.sheet.open [data-a="sauvegarder-trajet"]')
    await pg.wait_for_timeout(600)
    verifier(await pg.evaluate('APP.rapport.trajet.note') == 'Bouchon de 10 min sur la rocade', 'observations du trajet non enregistrées')
    octets, _ = await pdf_du_rapport(pg)
    verifier('trajet retour est estimée' in texte_pdf_plat(octets), 'mention « retour estimé » absente tant que le retour n\'est pas confirmé')
    await pg.evaluate('APP.feuilleTrajet()')
    await pg.wait_for_selector('#trRetourCloture')
    await pg.check('#trRetourCloture')
    await pg.fill('#trRetourReelHeureDep', '17:00')
    await pg.fill('#trRetourReelHeureArr', '18:40')
    await pg.click('.sheet.open [data-a="sauvegarder-trajet"]')
    await pg.wait_for_timeout(600)
    octets, _ = await pdf_du_rapport(pg)
    verifier('trajet retour est estimée' not in texte_pdf_plat(octets), 'la mention « retour estimé » reste après confirmation du retour réel')
    await t.fermer_feuilles()
    return t


async def test_premier_lancement_sans_rechargement(nav, adresse):
    """Premier lancement sur un appareil neuf : la page ne se recharge plus une seconde après son ouverture
    (ce qui venait d'être tapé dans « Mes informations » était perdu). Une vraie nouvelle version, elle,
    recharge toujours la page."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await pg.wait_for_selector('.sheet.open [data-sk="technicien.prenom"]', timeout=8000)
    await pg.evaluate('() => { window.__memePage = true; }')
    await pg.fill('.sheet.open [data-sk="technicien.prenom"]', 'René')
    await pg.wait_for_timeout(3500)                      # le rechargement arrivait dans ce délai
    verifier(await pg.evaluate('() => window.__memePage === true'), 'la page s\'est rechargée après le premier lancement')
    # (le rechargement pouvait aussi tomber juste avant l'affichage de la fiche : la page en garde la trace)
    arrivee = await pg.evaluate('''() => (performance.getEntriesByType('navigation')[0] || {}).type''')
    verifier(arrivee == 'navigate', 'la page a été rechargée au premier lancement (arrivée : %s)' % arrivee)
    verifier(await pg.input_value('.sheet.open [data-sk="technicien.prenom"]') == 'René', 'le prénom tapé au premier lancement a été perdu')
    pret = await pg.evaluate('''async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active) && !!navigator.serviceWorker.controller; }''')
    verifier(pret, 'le fonctionnement hors connexion doit être prêt sans rechargement')
    await pg.fill('.sheet.open [data-sk="technicien.nom"]', 'TISSOT')
    await pg.click('.sheet.open [data-a="ok"]')
    await pg.wait_for_timeout(500)
    verifier(await pg.evaluate('APP.reglages.technicien.prenom') == 'René', 'identité non enregistrée')
    # un réglage saisi pendant cette première session ne devient pas sa propre valeur « par défaut »
    await t.menu('reglages')
    await pg.wait_for_selector('#chkSAV')
    await pg.fill('.sheet.open [data-sk="mail.destinataireSAV"]', 'sav@exemple.fr')
    await pg.click('.sheet.open [data-a="enregistrer"]')
    await pg.wait_for_timeout(700)
    await t.fermer_feuilles()
    repris = await pg.evaluate('''() => {
      const base = (v, cles) => ({ rapports: [], fiches: [], techniciens: [], annuaire: { fiches: {} }, supprimes: {}, reglages: { valeurs: v, cles: cles || {}, maj: '' } });
      const ici = { mail: { destinataireSAV: 'sav@exemple.fr' } }, autre = { mail: { destinataireSAV: '' } };
      return APP.synchro.fusion(base(ici), base(autre, { 'mail.destinataireSAV': '2026-12-10T08:00:00.000Z' }), {}).fichier.reglages.valeurs.mail.destinataireSAV; }''')
    verifier(repris == '', 'un réglage saisi à la première session est pris pour une valeur par défaut (fusion : %r)' % repris)
    # une autre version annoncée par le service : la page se recharge, comme avant
    await pg.evaluate('''() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'NOUVELLE_VERSION', version: 'autre-version' } }))''')
    await pg.wait_for_timeout(2500)
    verifier(await pg.evaluate('() => window.__memePage !== true'), 'une nouvelle version doit recharger la page')
    arrivee = await pg.evaluate('''() => (performance.getEntriesByType('navigation')[0] || {}).type''')
    verifier(arrivee == 'reload', 'après une nouvelle version, la page doit avoir été rechargée (arrivée : %s)' % arrivee)
    verifier(await pg.evaluate('APP.reglages.technicien.prenom') == 'René', 'identité perdue au rechargement')
    return t


async def test_points_de_relecture(nav, adresse):
    """Points signalés par la relecture du code : le PDF déjà produit n'est pas resservi après un changement
    de « Mes informations », et le résumé de la synchro ne compte pas comme « nouveaux » les rapports
    retirés de l'appareil par le ménage (ils restent dans le fichier commun)."""
    t = await T.Telephone(nav, adresse).ouvrir()
    pg = t.pg
    await t.identite('René', 'TISSOT')
    await t.client('ACME Industrie')
    await t.evenement('Contrôle du convoyeur.', nature='constat', categorie=4)

    # 1. PDF produit, puis téléphone du technicien corrigé : le PDF suivant porte le nouveau numéro
    async def telephone_technicien(numero):
        await t.menu('identite')
        await pg.wait_for_selector('.sheet.open [data-sk="technicien.tel"]')
        await pg.fill('.sheet.open [data-sk="technicien.tel"]', numero)
        await pg.click('.sheet.open [data-a="ok"]')
        await pg.wait_for_timeout(600)
        await t.fermer_feuilles()

    async def pdf_de_l_appli():
        donnees = await pg.evaluate('''async () => { const r = await APP.pdf(); const b = new Uint8Array(await r.blob.arrayBuffer());
            let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }''')
        return texte_pdf_plat(base64.b64decode(donnees))

    await telephone_technicien('06 11 22 33 44')
    avant = await pdf_de_l_appli()
    verifier('06 11 22 33 44' in avant, 'téléphone du technicien absent du PDF : %s' % avant[-400:])
    verifier(await pdf_de_l_appli() == avant, 'sans changement, le même PDF doit être resservi')
    await telephone_technicien('06 55 44 33 22')
    apres = await pdf_de_l_appli()
    verifier('06 55 44 33 22' in apres and '06 11 22 33 44' not in apres,
             'le PDF fait avant la correction de « Mes informations » a été resservi : %s' % apres[-400:])

    # 2. deux rapports terminés anciens, synchronisés, puis retirés de l'appareil par le ménage
    await pg.evaluate('''async () => {
      for (let k = 1; k <= 2; k++) {
        const r = { id: 'ancien' + k, numero: 'RT-250101-0' + k, cree: '2025-01-0' + k + 'T08:00:00Z',
          maj: '2025-01-0' + k + 'T09:00:00Z', date: '2025-01-0' + k, statut: 'terminé',
          client: { nom: 'Client ancien ' + k }, machine: { designation: 'M' + k },
          evenements: [{ id: 'e' + k, domaine: 'MECANIQUE', categorie: 'INFO', texte: 'ancien', photos: [] }],
          photosLibres: [], pieces: [] };
        await RapportDB.sauverRapport(r);
        const l = JSON.parse(localStorage['sav3.rapports'] || '[]'); l.push(r);
        localStorage['sav3.rapports'] = JSON.stringify(l);
      }
    }''')
    f = (await synchro(pg))['texte']
    verifier(sum(1 for r in json.loads(f)['rapports'] if r['id'].startswith('ancien')) == 2, 'les rapports anciens devaient être dans le fichier commun')
    await t.menu('historique')
    await t.telecharger('[data-a="menage"]')               # la sauvegarde est exigée d'abord
    await pg.wait_for_timeout(2500)
    await t.fermer_feuilles()
    ici = '''async () => (await RapportDB.rapportsLegers()).map(r => r.id).filter(i => i.indexOf('ancien') === 0)'''
    verifier(await pg.evaluate(ici) == [], 'le ménage devait retirer les rapports anciens de l\'appareil : %s' % await pg.evaluate(ici))
    r = await synchro(pg, f)
    resume = ' '.join(r['resume'])
    verifier(not re.search(r'nouveaux? rapport|rapports? (reçu|ajouté)', resume, re.I), 'après un ménage, le résumé annonce des rapports nouveaux alors que rien n\'est ajouté : %s' % r['resume'])
    verifier(await pg.evaluate(ici) == [], 'la synchro a remis sur l\'appareil les rapports retirés par le ménage')
    verifier(sum(1 for x in json.loads(r['texte'])['rapports'] if x['id'].startswith('ancien')) == 2, 'les rapports retirés par le ménage doivent rester dans le fichier commun')
    return t


TESTS = [test_correction_jamais_automatique, test_enregistrement_memoire_pleine, test_signature_effacee,
         test_symboles_dans_le_pdf,
         test_synchro_reglages_liste_numeros, test_synchro_doublons_de_fiche, test_sauvegarde_importee_sans_ecraser,
         test_synchro_fichier_leger, test_synchro_annuaire,
         test_traduction_annoncee_juste, test_rapport_date_du_jour, test_releve_des_journees, test_accord_client_obligatoire,
         test_mail_personnalise_respecte, test_mise_en_page_du_rapport,
         test_saisie_en_attente_gardee, test_dictee_prudente, test_personnes_fiche_historique, test_trajet_et_ecran_etroit,
         test_premier_lancement_sans_rechargement, test_points_de_relecture]
