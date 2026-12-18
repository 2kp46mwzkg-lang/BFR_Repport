# Fiche d'intervention S.A.V. — application terrain

Application web pour **téléphone** qui remplace le carnet à souche papier de BFR Systems :
saisie de la fiche, **signature du client au doigt**, génération du **PDF** de la fiche
(reproduction de la fiche papier + annexes) et **envoi par e-mail** au client et au
responsable SAV.

- Fonctionne **hors connexion** (atelier, sous-sol, zone sans réseau).
- Aucune donnée n'est envoyée à un serveur : tout est calculé **dans le téléphone**.
- Un seul code source, zéro dépendance à l'exécution (le moteur PDF est écrit sur mesure).

> Exemples de résultat (mêmes données) : [`exemples/CR-exemple-demonstration.pdf`](exemples/CR-exemple-demonstration.pdf) et [`exemples/CR-exemple-demonstration.docx`](exemples/CR-exemple-demonstration.docx)

---

## 1. Installation pour l'équipe — 5 minutes

> **Dépôt public, liste clients à part.** Cette image de l'application est publiée **sans la
> liste des clients** : ni dans les fichiers, ni dans l'historique du dépôt. Chaque technicien
> l'importe **une fois sur son téléphone** (☰ → Réglages → *Liste clients*) ; elle reste ensuite
> disponible hors connexion. La marche à suivre est dans
> **[`INSTALLATION-COLLEAGUES.md`](INSTALLATION-COLLEAGUES.md)**, la mise en ligne dans
> `GITHUB-depot-public.md` (conservé hors de ce dépôt).
> Site hors des moteurs de recherche (`noindex`). Code de l'application : public ; **données
> clients : jamais** (elles restent dans les téléphones).

Le principe reste le même : l'application se sert depuis une adresse web interne, et chaque
technicien l'ajoute à son écran d'accueil. Elle se comporte alors comme une application
installée et démarre sans réseau.

1. Pousser le dépôt sur GitHub (**dépôt public**).
2. Sur GitHub : **Settings → Pages → Source : *GitHub Actions***. Le fichier
   `.github/workflows/pages.yml` reconstruit l'application (`build.py --sans-liste`) et publie
   `docs/` à chaque modification poussée sur `main`.
   *(Variante sans Actions : Source : *Deploy from a branch* → `main` → `/docs`, après avoir
   lancé `python3 build.py` soi-même.)*
3. Diffuser l'adresse obtenue aux techniciens
   (`https://<compte>.github.io/<dépôt>/`) : elle s'installe comme une application.
4. Chaque technicien importe la liste clients une fois — voir
   **[`INSTALLATION-COLLEAGUES.md`](INSTALLATION-COLLEAGUES.md)**.

### Installer sur le téléphone Android (à faire une fois par téléphone)

1. Ouvrir l'adresse ci-dessus **dans Chrome**.
2. Menu **⋮** → **Ajouter à l'écran d'accueil** → *Installer*.
3. Ouvrir l'application depuis l'icône (elle démarre même sans réseau).
4. **☰ → Mes informations** : la fiche s'ouvre d'elle-même au premier lancement — Prénom, Nom,
   Téléphone, E-mail, puis la signature si on le souhaite. *(Une signature se photographie sur
   une feuille blanche ou s'importe depuis un scan.)* Ces valeurs sont conservées sur le
   téléphone et réutilisées pour toutes les interventions suivantes.
5. **☰ → Réglages** : logo et coordonnées de la société, e-mail du responsable SAV, canevas du
   rapport.

> Le PDF, la signature et les photos sont fabriqués localement : l'application fonctionne
> intégralement hors connexion. Seul l'envoi du mail nécessite du réseau.

### Variante sans hébergement

Le fichier **`CR-Intervention-SAV.html`** (à la racine du dépôt) est l'application complète
en un seul fichier : envoyez-le par mail ou copiez-le sur le téléphone, puis ouvrez-le avec
Chrome. Pratique pour dépanner, mais sans mémorisation entre deux ouvertures (utiliser le
bouton 💾 / l'export JSON du menu ☰). **L'installation PWA via GitHub Pages est recommandée.**

---

## 2. Utilisation sur le terrain

**Autocomplétion des clients** : dans *Client & machine*, tapez **3 lettres** du nom
(ex. `ENT`, `CFR`, `LAC`) → la liste BFR propose les correspondances (nom · ville · contact).
Le choix remplit d'un coup le nom, l'adresse, la ville, le contact (nom seul), la fonction et
le téléphone du client. Ce qui manque à la liste (téléphone, e-mail, logo, contact) se saisit
à la main : c'est **mémorisé dans le téléphone** et reproposé aux interventions suivantes.
La liste se met à jour depuis ☰ → Réglages → *Liste clients* : le classeur des clients s'importe
**tel quel en .xlsx** (Excel ou Google Sheets), ou en CSV / JSON. Les colonnes sont reconnues par
leur titre : une ligne par contact (*Client, Titre, Nom, Prénom, Fonction, Téléphone, Mobile,
Email*) ou l'ancienne présentation (*Client, Adresse, Contact, Logo*, rubrique *Techniciens*).
Quand un client a plusieurs contacts, tous sont proposés. La liste reste disponible hors connexion.

**Avant la première intervention** : ☰ → **Mes informations** (la fiche s'ouvre toute seule
au premier lancement). On y saisit **Prénom, Nom, Téléphone, E-mail**, la fonction et — si
on veut — une photo de sa signature. Ces informations sont **mémorisées dans le téléphone**
et reprises automatiquement dans chaque nouveau rapport, sans jamais avoir à les retaper.

Déroulé de l'intervention, calqué sur la fiche papier :

| Étape | Contenu |
|---|---|
| **Client & machine(s)** | Client par **autocomplétion** (3 lettres), contact sur site, fonction, téléphone du client, e-mail, adresse, lieu d'intervention, logo du client (facultatif), machine principale (désignation, modèle, n° de série) et bouton **➕ Ajouter une autre machine** pour les interventions multi-machines, collègues accompagnants sur site (**➕ Ajouter un collègue**), **type d'intervention** (SAV / dépannage, Audit, SAV + audit : titre du rapport et ordre des parties), objet de la demande, N° de rapport `AAMMJJ-NN` généré automatiquement |
| **Chrono & Multi-jours** | Bouton **Démarrer l'intervention** : l'heure de début est horodatée. Pauses et fin d'intervention ; la durée sur site est calculée pauses déduites. **Plusieurs jours** : une pause le soir reprise le lendemain, ou **Reprendre** après « Terminer » un autre jour, ouvre automatiquement une nouvelle journée (la précédente rejoint le relevé des journées) ; un chrono oublié la veille est signalé et corrigé en deux heures (fin d'hier, reprise aujourd'hui). Bouton **✏️ Ajuster / Relevé jours** pour corriger les journées à la main ; sur **une seule journée**, *Ajuster* a aussi un champ **Pause (min)** (durée recalculée en direct), et la pause est imprimée à côté des horaires (« 08:00 - 17:00 (Pause 45 min) ») |
| **Ajouter un évènement** | Assistant en 4 étapes : **1. nature** — 🔧 *Travail réalisé* (ce qu'on a fait) ou 🔍 *Constat* (ce qu'on a observé) — et **domaine** (mécanique / électrique / automatisme) et **machine concernée** (sélecteur dédié en intervention multi-machines) → **2. annotation** écrite ou dictée (la dictée continue pendant les pauses et ne s'arrête qu'avec le bouton « Arrêter la dictée »), avec relecture vocale → **3. photo** prise au téléphone puis **annotée au doigt** (flèche, cercle, crayon, texte, 5 couleurs) → **4. résultat** d'un travail (Terminé pour un travail prévu ; Résolu, Partiellement résolu, À surveiller pour un dépannage) ou **catégorie** d'un constat (🛑 Sécurité, ⚠️ Urgent, 🔺 Priorité haute, 🔽 Priorité basse, ℹ️ Informatif) avec la case **« Corrigé sur place »**. L'écran principal range les évènements en trois listes, *Travaux réalisés*, *Constats* et *Formations* ; le bouton **En travail / En constat** d'une carte la change de liste. L'évènement est **modifiable à tout moment** : on appuie dessus pour rouvrir l'assistant |
| **Demande client** | 💬 Quatrième nature d'évènement (ou bouton **Nouvelle demande** de l'onglet *Demandes du client*), en 4 étapes : **1. type** — devis pièces, devis intervention, audit, formation, modification / amélioration, autre — et machine → **2. détail** écrit ou dicté et **pièces demandées** (désignation, référence, quantité) → **3. demandeur** (le contact du client est proposé), fonction, téléphone ou e-mail, **délai souhaité** (Urgent, Sous une semaine, Sous un mois, Sans urgence) → **4. photos**. Le rapport a une partie **Demandes du client** (bandeau bleu par demande, délai en couleur) et une ligne dans la synthèse ; variables d'e-mail `{{nbDemandes}}` et `{{demandes}}` |
| **Formation des opérateurs** | 🎓 Troisième nature d'évènement (ou bouton **Nouvelle formation** de l'onglet *Formations*), en 4 étapes : **1. sujets** (un ou plusieurs, plus un sujet libre) et machine → **2. programme** (date, début, fin, formateur, points abordés cochés ou ajoutés, méthode d'évaluation, documents remis, observations dictées) → **3. participants et émargement** : nom, fonction, **Acquis / À consolider / Non acquis** et **signature au doigt** de chacun (« Faire signer à la suite », reprise des participants d'une autre session) → **4. bilan** de ce qui manque pour valider la formation, et photos. Le rapport imprime la fiche de session, le programme, la **feuille d'émargement** avec les signatures, le bilan et l'attestation ; la validation du client confirme que les opérateurs listés ont été formés |
| **Compte rendu** | Résumé / synthèse, travaux réalisés (résumé imprimé en tête de la partie Travaux réalisés), travaux à prévoir (base du devis), note interne |
| **Pièces de rechange** | Bouton **➕ Ajouter pièce de rechange** : référence, quantité, dénomination des pièces neuves échangées ou laissées dans le stock client. Tableau dédié sur le rapport ; la signature du client vaut pour acceptation du devis final |
| **Langue du client** | Case à cocher **« Traduire le rapport dans la langue du client »** (anglais, allemand, néerlandais, espagnol, italien, portugais). Décochée = **un seul rapport, en français**. Cochée = **deux rapports** : le français (version de référence) **et** la version dans la langue du client |
| **Signature** | Point client de vive voix puis **signature au doigt** sur l'écran, horodatée, nom et fonction du signataire |
| **Aperçu** | 👁️ **Aperçu PDF dans l'application** : les pages sont dessinées à l'écran (sans visionneuse PDF, que Chrome bloque), exactement comme le PDF final — puis téléchargement ou ouverture dans un onglet |
| **Soumettre le rapport** | PDF **et** version Word, **calqués sur le modèle « Compte rendu d'intervention » BFR** : logo en en-tête, bloc client, titre cyan, « Votre contact : », page destinataire « À Blyes, le … / À l'attention de … », bandeaux cyan par section, pied de page « BFR SYSTEMS — 50 allée des érables, 01150 Blyes » (modifiable dans Réglages) |

Les catégories pilotent directement la mise en forme du PDF : compteurs par gravité en
synthèse, sections dédiées par catégorie, bandeau d'alerte en tête de liste dans l'application.
Le type d'intervention organise le rapport : en **SAV**, les travaux réalisés d'abord puis
les points relevés ; en **audit**, les constats par priorité d'abord ; en **SAV + audit**, une
partie travaux puis une partie constats. Un ancien rapport (sans type) garde le plan standard.

### Dossier photos

Sous **Soumettre le rapport**, le bouton **« Toutes les photos — dossier .zip »** télécharge
toutes les photos de l'intervention, rangées en `1-Evenements/`, `2-Pieces/` et
`3-Photos-complementaires/`, avec des noms parlants et un index `Liste-des-photos.csv`
(ouvrable dans Excel). Pratique pour archiver l'affaire ou transmettre les photos au bureau.
Les **photos complémentaires** (vue d'ensemble, plaque de la machine…) s'ajoutent dans la carte
du même nom, sous les pièces de rechange ; elles sont imprimées à la fin du rapport.

### Envoi du rapport

Bouton orange **📤 Envoyer** :

- le PDF est généré puis **partagé** (Gmail ou autre application, pièce jointe déjà prête) ;
- choisir les destinataires : le **client** (adresse saisie dans la fiche) et le
  **responsable SAV** (adresse enregistrée dans les réglages) ;
- le texte du mail est pré-rempli : synthèse des contrôles, écarts relevés, travaux à prévoir.

Autres options : **👁️ Aperçu** (contrôle avant envoi), **⬇️ PDF**, **✉️ E-mail** (destinataires
et texte pré-remplis), **📋 Copier le texte**.

### Rapport dans la langue du client

Dans *Client & machine*, la carte **Langue du client** :

- **case décochée** (client français) → **un seul rapport, en français** : rien ne change ;
- **case cochée** + choix de la langue → **deux rapports** sont créés et **joints au même
  mail** (client et responsable SAV dans le même message) : le rapport français
  (`Rapport_…pdf`) et sa version traduite (`Rapport_…_NL.pdf`, `_EN`, `_DE`, `_ES`, `_IT`, `_PT`).

Ce qui est traduit :

- **tous les libellés** du rapport (titres, tableaux, sections, mentions, pied de page,
  phrases du mail) par les **packs de langue embarqués** — donc **toujours disponibles,
  même sans réseau** ;
- **les textes saisis par le technicien** (objet, travaux, observations des évènements,
  synthèse, légendes, travaux à prévoir), selon l'appareil :
  - **traducteur intégré de Chrome** quand l'appareil l'a (aujourd'hui : Chrome sur
    ordinateur) : rien ne sort de l'appareil. Le bouton **« Préparer la langue sur cet
    appareil »** télécharge la langue une fois ; ensuite la traduction marche hors connexion ;
  - sinon, **service en ligne MyMemory**, seulement si le réglage *Réglages → Traduction du
    rapport → « Traduire les commentaires par un service en ligne »* est activé (désactivé par
    défaut). Il faut du réseau ; les textes saisis sont envoyés à ce service, le client, le
    contact, le lieu, la machine et le n° de série étant masqués avant l'envoi. Gratuit jusqu'à
    environ 5 000 caractères par jour ;
  - sinon les commentaires **restent en français** (libellés traduits), et l'application le dit
    avant de créer la version du client.

  Les **données du terrain ne sont jamais traduites** : nom du client, adresses, contacts,
  machine, n° de série, dates, heures, signature.

L'écran d'envoi indique **combien de textes ont réellement été traduits** ; si certains sont
restés en français (pas de réseau, limite du service atteinte), c'est annoncé avant l'envoi et
la version est marquée « incomplète ». La langue est **mémorisée par client**.

Avant l'envoi, l'**aperçu** permet de relire les deux versions (boutons *Français* / *Nederlands*,
*English*…) et de corriger un mot si besoin (on rouvre l'évènement, on corrige, on resoumet).

Tout est **enregistré automatiquement** dans le téléphone : les textes dans la mémoire locale
du navigateur, les photos et signatures dans sa base d'images. Si l'une des deux est pleine,
l'autre fait foi au lancement suivant, et l'application prévient quand rien ne peut plus être
enregistré. Le menu **☰** permet de créer une nouvelle fiche, rouvrir une fiche précédente
(historique), exporter/importer une sauvegarde JSON (à faire régulièrement) et adapter les
réglages.

**Sauvegarde.** L'export contient tous les rapports avec leurs photos, l'annuaire, les
réglages et, pour un responsable SAV, ses fiches et sa liste de techniciens. À l'import :
un rapport déjà présent dans une version plus récente est conservé ; l'intervention en cours
reste ouverte ; les réglages et « Mes informations » ne sont repris qu'après accord (sauf
appareil neuf) ; un rapport supprimé puis rétabli par l'import revient pour de bon, y compris
après la synchronisation suivante.

---

### Fiches préparées par le responsable SAV

Dans **Réglages → Rôle sur cet appareil**, choisir *Responsable SAV* : l'écran devient
« Fiche d'intervention à préparer » (client, machine, **N° d'intervention**, date prévue, type,
objet, **pièces à emporter**, **fiches techniciens** — destinataire et techniciens sur site avec
fonction, site, téléphone, e-mail —, **consignes**). **Envoyer par e-mail** ouvre la
messagerie avec un message tout prêt et un lien. Le technicien touche le lien : son
application crée l'intervention pré-remplie. Il indique ensuite pour chaque pièce préparée
**Laissée sur site** ou **Rapportée** ; seules les pièces laissées sont dans le rapport.

- La fiche est **dans le lien** (après `#fiche=`, compressée) : aucun serveur, aucune base
  en ligne ; elle ne voyage que dans l'e-mail.
- **Lien cliquable partout** : dans l'e-mail, le lien est entre chevrons `<…>` (Outlook sur PC
  le garde entier malgré sa coupure des lignes à 76 caractères) ; *Copier le message* et
  *Copier le lien* copient un vrai lien cliquable (« Ouvrir la fiche d'intervention… ») à
  coller dans Outlook, Gmail ou Teams. Lien resté inerte : copier tout le message, puis
  *Menu → Recevoir une fiche* (le lien coupé en morceaux est recollé).
- L'adresse mise dans le lien est celle de la page ; dans un aperçu (artefact), la renseigner
  dans *Réglages → Rôle* (ou par le fichier « réglages d'équipe », clé `lienApp`).
- iPhone avec l'application sur l'écran d'accueil : le lien s'ouvre dans Safari ; *Copier la
  fiche*, puis dans l'application *Menu → Recevoir une fiche*.
- **Mes techniciens** (Menu, ou *Ma liste* sur la fiche) : la liste du responsable SAV,
  rangée et filtrée par **site** (chaque technicien a son site de rattachement), avec
  recherche ; *Destinataire* ou *+ Sur site* met le technicien dans la fiche. Les techniciens
  sont aussi proposés dès les premières lettres du nom ou du site. Un technicien saisi à la
  main dans une fiche envoyée entre dans la liste (`sav3.techniciensFiches`).
- **N° d'intervention** (facultatif, format libre, ex. `INT-2026-0042`) : « Proposer » donne le
  numéro qui suit celui de la dernière fiche numérotée ; un numéro déjà donné est signalé. Il
  part dans le lien et **devient le numéro du rapport** du technicien (PDF, Word, e-mails) ;
  une seconde intervention créée depuis la même fiche prend `-2`, `-3`…
- Les fiches du responsable SAV (`sav3.fiche`, `sav3.fiches`) sont rangées à part des
  rapports du technicien : on peut changer de rôle sans rien perdre.
- **Vous êtes** : à l'ouverture d'une fiche, le technicien indique qui il est parmi les
  personnes de la fiche (le destinataire est proposé, ou celui dont le nom, l'e-mail ou le
  téléphone correspond à *Mes informations*, même écrit « NOM Prénom ») ; les autres deviennent
  ses collègues sur site. *Mes informations* vides : elles sont pré-remplies avec sa fiche.
  Un technicien n'apparaît jamais comme son propre collègue dans le rapport.

### Synchroniser le PC et le téléphone

☰ → **Synchroniser PC ⇄ téléphone**. Un **fichier commun** (`synchro-bfr.json`) rangé dans un
dossier que les deux appareils voient (OneDrive, iCloud Drive, Google Drive…) :

- *Synchroniser* = lire le fichier, **fusionner sans doublon**, mettre l'appareil à jour,
  réécrire le fichier. Pour chaque rapport, fiche SAV, fiche d'annuaire ou technicien, la
  version la plus récente est gardée ; une suppression sur un appareil se répercute sur l'autre,
  y compris une fiche d'annuaire réinitialisée. Une fiche d'annuaire ne change de date que si
  son contenu change : la rouvrir sans rien modifier ne la fait pas passer devant une
  correction faite sur l'autre appareil.
- **PC (Chrome, Edge)** : « Choisir le dossier partagé (OneDrive…) et synchroniser » une fois,
  puis *Synchroniser maintenant*. L'application lit tous les fichiers de synchro du dossier
  (le sien, ceux envoyés par le téléphone) et n'en laisse qu'un.
- **Téléphone Android** : « Choisir le fichier et mettre à jour », puis « Envoyer vers
  OneDrive… » (ou « Enregistrer sur le téléphone ») et ranger le fichier dans le dossier
  partagé. **iPhone** : « Choisir le fichier et mettre à jour », puis « Enregistrer le fichier
  commun » au même endroit, à la place de l'ancien.
- **Réglages** : réunis un par un. Une valeur renseignée n'est jamais remplacée par une valeur
  vide ; entre deux valeurs différentes, la plus récemment modifiée est gardée ; « Mes
  informations » d'un appareil ne sont complétées que s'il s'agit de la même personne.
  Restent propres à chaque appareil : le rôle (technicien / responsable SAV) et l'icône.
- **Même fiche du SAV ouverte sur les deux appareils** : l'intervention restée telle que reçue
  disparaît au profit de celle qui a été remplie (l'appareil qui l'affichait ouvre l'autre).
  Une intervention où quelque chose a été saisi, ou créée exprès en plus d'une autre, n'est
  jamais retirée.
- **Même numéro sur deux rapports** (créés le même jour sur deux appareils) : le premier créé
  garde le sien, l'autre prend le numéro libre suivant, et c'est annoncé. Un numéro saisi à
  la main ou un rapport déjà signé ne sont pas renumérotés : ils sont signalés.
- **Photos** : chaque appareil inscrit dans le fichier les rapports qu'il a reçus et les
  images qui lui manquent ; le fichier ne transporte une image que tant qu'un autre appareil
  ne l'a pas. Il reste donc léger (quelques centaines de Ko pour une centaine de rapports).
  Ce n'est **pas une sauvegarde** : utiliser « Exporter la sauvegarde ». Un nouvel appareil
  reçoit d'abord les rapports, puis leurs photos au tour suivant.
- Le *ménage* d'un téléphone ne retire les rapports que de ce téléphone (ils restent dans le
  fichier). La liste clients importée fait partie de la synchro (case à décocher) : ranger le
  fichier dans un dossier de confiance (OneDrive professionnel).
- Mettre l'application à jour sur **les deux** appareils avant de synchroniser : une ancienne
  version garde ses anciennes règles.
- Pas de Bluetooth : une application web n'y a pas accès sur iPhone, et Windows n'envoie pas
  de fichier à un iPhone par Bluetooth ; le dossier partagé fait le même travail, sans e-mail.

### Correcteur d'orthographe

Bouton **Corriger** sous les textes (évènements, compte rendu, consignes du SAV) : fautes
surlignées, correction à accepter ou ignorer, « Tout corriger ». **Aucun texte n'est modifié
sans que le technicien l'ait demandé** : ni à l'aperçu, ni à la soumission. De base, le
correcteur de l'application travaille hors connexion et se limite aux corrections sûres :
accents des termes techniques, apostrophes, majuscules de début de phrase. Réglages →
*Correcteur* : **LanguageTool** en plus (accords, orthographe complète, conjugaison) ; le texte
ne lui est envoyé qu'en touchant « Corriger ». Noms (client, contacts, machines, techniciens),
références et codes ne sont jamais signalés.

### Destinataires en copie seulement

- Fiche du responsable SAV : *Autres destinataires en copie* (et, si coché, en copie du
  rapport du technicien) ; ni techniciens sur site, ni dans le compte rendu.
- Rapport : *Copie du rapport à* (Client & machine) pour une intervention : Cc de l'e-mail,
  jamais imprimé.

## 3. Code source et mises à jour

Ce dépôt est une **image publiable** produite depuis le dépôt de travail interne par
`outils/preparer_depot_public.py` : le script recopie les fichiers publiables, reconstruit
l'application **sans la liste clients** (`python3 build.py --sans-liste`) et **refuse de
produire le dossier si un nom de client y subsiste**. Toute modification du code se fait donc
dans le dépôt de travail, puis se publie ici :

```bash
git add -A && git commit -m "mise à jour" && git push
```

La GitHub Action reconstruit et publie : la nouvelle version est en ligne en 1 à 2 minutes
(onglet *Actions* pour suivre). Le code source (`app/`) est la **seule** source : il n'y a
plus de copie à la racine du dépôt ni de dossier `depot-public/` à tenir à jour. Chaque téléphone la prend **à sa prochaine ouverture avec du réseau** (le service
worker va d'abord chercher la nouvelle version, puis sert le cache hors connexion). Le n° de
version en cours s'affiche dans ☰ → *Mode d'emploi* : si un téléphone reste en retard, le
rouvrir avec du réseau une seconde fois suffit. La liste importée sur chaque téléphone et les
rapports enregistrés ne sont pas touchés.

## 4. Structure du projet

```
CR-Intervention-SAV.html   application complète en 1 fichier (usage « à la main »)
docs/                      site publié (GitHub Pages) : installable, hors connexion
app/index.html             gabarit HTML
app/src/style.css          mise en forme (interface tactile, gros boutons)
app/src/pdf.js             moteur de génération PDF (aucune dépendance)
app/src/report.js          mise en page du rapport + texte des e-mails
app/src/clients.js         recherche client (3 lettres) + import du fichier de liste
app/src/langues.js         packs de langue du rapport (6 langues, hors connexion)
app/src/traduction.js      traduction des commentaires (traducteur de l'appareil, ou service en ligne si activé)
app/src/app.js             interface, signature, photos, temps, sauvegarde, envoi
build.py                   assemble le fichier unique et le site docs/ (icônes incluses)
.github/workflows/         publication automatique sur GitHub Pages
modele/                    modèle « Compte rendu d'intervention » de référence
exemples/                  rapports de démonstration (PDF + Word)
```

### Modifier l'application

```bash
python3 build.py        # régénère CR-Intervention-SAV.html et docs/
```

Sans le fichier `app/src/clients-data.js` (jamais publié), le build se fait automatiquement
sans liste clients.

### Tests automatiques

`tests/test_appli.py` ouvre l'application construite dans un vrai navigateur (format
téléphone) et rejoue les gestes du terrain : identité et numéros de rapport, photos des
rapports de l'historique, rapport PDF et Word (numérotation, mise en page selon les photos,
images du Word), recherche et ménage de l'historique, réglages d'équipe, SAV et audit,
dictée, import et annuaire des clients, chrono sur plusieurs jours, formation des opérateurs
(émargement, PDF, Word, version anglaise), fiche préparée par le responsable SAV et ouverte
par le technicien (deux téléphones, pièces laissées ou rapportées), liste des techniciens du
responsable SAV rangée par site et N° d'intervention repris dans le rapport, cas limites des
liens de fiche et écrans de 320 px, pause d'une journée unique, demandes du client (PDF, Word,
version anglaise), technicien jamais collègue de lui-même, synchronisation PC ⇄ téléphone
(deux appareils, suppressions, photos, synchro répétée sans effet, accès refusé), destinataires
en copie seulement et correcteur d'orthographe.

`tests/test_correctifs_bilan.py` (chargé par le précédent) rejoue un par un les défauts du
bilan du 17/12/2026 : textes jamais corrigés d'office, mémoire locale pleine, signature
effacée, symboles du PDF, réglages et liste clients à la synchro, doublons d'une même fiche,
numéros identiques, sauvegarde importée, fichier commun léger, traduction annoncée juste,
date du rapport, relevé des journées, accord du client, e-mail personnalisé, mise en page
(évènement long, catégorie ajoutée, signatures du Word), saisie en attente, dictée, trajet,
écran de 320 px, annuaire à la synchro (fiche corrigée, fiche réinitialisée), premier lancement
sans rechargement, PDF refait après un changement de « Mes informations », résumé de synchro
après un ménage.

```bash
pip install playwright pypdf
python -m playwright install --with-deps chromium
python build.py --sans-liste
python tests/test_appli.py      # « 40 test(s), 0 échec(s) » attendu
```

La GitHub Action (`.github/workflows/pages.yml`) lance ces tests à chaque envoi sur `main`
et **ne publie la nouvelle version que s'ils passent tous**. Les PDF et Word générés pendant
les tests sont téléchargeables dans l'onglet *Actions* (« rapports-de-test »).

L'outil de préparation du fichier de liste clients reste dans le dépôt de travail interne.

### Personnalisation sans toucher au code

Tout se règle depuis **☰ → Réglages** dans l'application, et ces réglages sont sauvegardés
dans le téléphone (ils ne modifient pas le dépôt) :

- **identité du technicien** (Prénom, Nom, Fonction, Téléphone, E-mail, signature) — ☰ → *Mes informations*,
  utilisée dans l'en-tête et dans le bloc de signature de chaque rapport ;
- **réglages d'équipe** : un fichier JSON (☰ → Réglages → *Exporter / Importer les réglages
  d'équipe*) qui configure un téléphone neuf comme les autres (adresses d'envoi, société,
  mise en page, canevas, domaines, catégories), sans l'identité du technicien. Aucune adresse
  e-mail n'est écrite dans le code publié ;
- **mise en page des évènements** dans le PDF et le Word : compacte (selon le nombre de
  photos) ou une page par évènement ;
- e-mail du responsable SAV, copie systématique, objet et corps du mail (avec variables
  `{{affaire}}`, `{{client}}`, `{{date}}`, `{{heures}}`, `{{ecarts}}`, `{{recommandations}}`…) ;
- **canevas du rapport** (ordre et contenu des sections) en JSON ;
- **domaines** (mécanique / électrique / automatisme) et **catégories** (libellé, icône, couleur) en JSON ;
- mention légale de signature du client ;
- **liste clients** (import du classeur .xlsx, d'un CSV ou d'un JSON, disponible hors connexion).

Pour changer les valeurs par défaut **pour tous les techniciens** (nouvelle installation),
modifier `settingsDefaut` dans `app/src/app.js` puis relancer `build.py`.

---

## 5. Feuille de route

- [x] **Rapport dans la langue du client** (6 langues, libellés + commentaires, envoi unique).
- [ ] Chiffrage des pièces et de la main-d'œuvre (total HT/TTC, proposition de devis).
- [ ] Suivi du parc : historique par ligne/machine, alertes de périodicité.
- [ ] Envoi automatique par le serveur (SMTP) avec archivage central et copie au SAV.
- [ ] Référentiel clients/machines partagé (import CSV).
