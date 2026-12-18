# Corrections du bilan du 17/12/2026 — les 35 défauts relevés

Chaque correction a son test automatique dans `tests/test_correctifs_bilan.py` (le numéro est
celui du bilan). À faire sur **les deux** appareils : ☰ → Actualiser, avant de synchroniser.

**Textes et enregistrement**
- **1. Plus aucune correction automatique.** L'aperçu et la soumission ne touchent plus aux
  textes (« la ligne était à l'arrêt » devenait « était àée l'arrêt »). Le bouton *Corriger*
  ne propose que des corrections sûres (accents des termes techniques, apostrophes,
  majuscules) ; LanguageTool reste en option.
- **2. Enregistrement.** Les copies du rapport gardées dans la mémoire locale n'ont plus de
  photos (elles sont dans la base d'images) : elle ne se remplit plus. Au lancement, la
  version la plus récente fait foi ; si rien ne peut être enregistré, l'application le dit.
  Mémoire locale pleine au dernier octet : l'application ne s'ouvre plus vide.
- **5. Signature effacée** (et photo de pièce supprimée) : elles ne reviennent plus au
  lancement suivant ; le rapport n'est plus « signé ».
- **7. PDF** : ≤ ≥ ≠ → Ω, le signe moins typographique et les espaces fines sont imprimés
  (« <= », « >= », « ohm »…) au lieu de disparaître.

**Synchronisation et sauvegarde**
- **3. Réglages** réunis un par un : une valeur renseignée n'est jamais remplacée par une
  valeur vide, « Mes informations » ne sont complétées que pour la même personne.
- **4. Doublons d'une même fiche** : seule une intervention restée telle que reçue est
  retirée ; une intervention préparée, ou créée exprès en plus, reste. L'appareil dont
  l'intervention est retirée ouvre celle qui reste.
- **14. Liste clients** : elle passe enfin sur l'appareil qui n'en a pas.
- **15. Sauvegarde** : un rapport rétabli par l'import ne redisparaît plus à la synchro ;
  l'import garde la version la plus récente, l'intervention en cours, et demande avant de
  reprendre les réglages. L'export contient aussi les fiches et techniciens du responsable SAV,
  dont le menu propose maintenant « Exporter la sauvegarde » et « Importer une sauvegarde ».
- **16. Même numéro sur deux appareils** : le rapport le plus récent est renuméroté (annoncé).
- **26. Fichier commun léger** : il ne transporte une photo que tant que l'autre appareil ne
  l'a pas (essai : 101 rapports et 781 photos, 0,3 Mo au lieu de 374 Mo ; synchro courante en
  moins d'une seconde). Les images ne sont plus toutes chargées en mémoire à chaque synchro.
  Dossier du PC : le résumé dit ce que chaque fichier a apporté.

**Le rapport**
- **6. Traduction** : sur un appareil sans traducteur intégré, les commentaires ne partent
  vers le service en ligne que si le réglage *Traduction du rapport* est activé (désactivé
  par défaut). L'écran d'envoi dit combien de textes ont été traduits ; une version
  incomplète est annoncée avant d'être créée. « Préparer la langue » n'est proposé que là où
  il y a quelque chose à préparer.
- **8. Date** : au premier démarrage du chrono, le rapport, « Fait le » et le numéro
  automatique passent au jour de l'intervention.
- **9, 10, 11. Relevé des journées** : totaux exacts (plus de « 6 h 59 » pour trois fois
  2 h 20, ni de « 23 h 60 »), journées rangées par date, *Ajuster* ne change rien avant
  « Enregistrer » et la première journée reprend le chrono avec sa pause.
- **12. Accord du client** : la case doit être cochée pour valider la signature.
- **13. E-mail** : le texte personnalisé est utilisé tel quel, même avec « Cordialement » ou
  `{{technicien}}`.
- **17. « Une page par évènement »** : un évènement long se poursuit sur la page suivante.
- **18. Catégorie ajoutée dans les réglages** : imprimée aussi en audit et en SAV + audit
  (partie « Autres points relevés »).
- **20. Word** : les deux signatures sont dans leurs cases ; « Signature non recueillie » y
  figure comme dans le PDF.
- **27. Cadre du technicien** : la ligne de contact tient dans le cadre.
- **31. Versions traduites** : « Technicien SAV », « Responsable SAV », « au », « Page » (pied
  du Word), « N° de série : … », « Édité le … à … », « Photos » et « en cours » du Word.
- **33. « Travaux terminés »** n'est plus mis à « Oui » d'office : la question est posée à
  « Terminer », rappelée à la soumission.

**La saisie**
- **19.** Une pièce demandée, un participant ou un point de programme tapés sans « Ajouter »
  sont ajoutés en quittant l'étape.
- **21.** Deux personnes au même téléphone ou à la même adresse restent deux personnes.
- **22. Dictée** : « nous nous sommes », « deux points de graissage », « mise au point »,
  « 0 virgule 5 » ne sont plus abîmés ; « à la ligne » fonctionne ; un texte déjà terminé
  par un point n'est plus rogné par la phrase suivante.
- **23.** Message de fiche collé : lu même avec un « % » dans le texte.
- **24.** Un rapport sans client mais avec du contenu figure dans « Rapports enregistrés ».
- **25. Photos complémentaires** : carte et bouton sur l'écran principal (appareil photo ou
  galerie).
- **28.** Cartes d'évènement : l'heure n'est plus coupée sur les écrans de moins de 390 px.
- **29.** « Relire » s'active dès qu'il y a du texte.
- **30. Temps de route** : le retour estimé suit l'aller tant qu'il n'a pas été saisi ; la
  mention « retour estimé » disparaît une fois le retour réel confirmé ; « Observations
  trajet » toujours visible.
- **34.** « Corriger » pendant la dictée : l'écran montre que la dictée est arrêtée.
- **35.** Responsable SAV : 200 fiches préparées gardées (80 avant), avec un message au-delà ;
  la fiche ouverte n'est plus remplacée par une fiche vierge après une synchro.

**Notices**
- **32.** Aide de la synchronisation, mode d'emploi, README et guide d'installation remis à
  jour (parcours réels sur PC, Android et iPhone, traduction, correcteur, sauvegarde).

**Points signalés par la relecture du code** (hors des 35 défauts)
- **Annuaire à la synchro.** Une fiche client ne change de date que si son contenu change :
  rouverte sans rien modifier sur un appareil, elle ne l'emporte plus sur celle corrigée
  entre-temps sur l'autre. La fiche « Client & machine » d'un rapport n'écrit dans l'annuaire
  que les champs modifiés pendant la saisie (un ancien rapport rouvert n'y remet plus ses
  vieilles coordonnées). Une fiche réinitialisée ne revient plus à la synchro suivante : elle
  est retirée aussi de l'autre appareil, sauf si elle y a été modifiée depuis ; rétablie par
  une sauvegarde, elle reste.
- **Photos manquantes sur un appareil** : reçues du fichier commun, elles sont enregistrées
  sur l'appareil. Un échec d'écriture des photos (mémoire de l'appareil pleine) est signalé.
- **Résumé de la synchro** : les rapports retirés de l'appareil par le ménage ne sont plus
  comptés comme « nouveaux ».
- **PDF ou Word déjà produit** : il n'est plus resservi après un changement de « Mes
  informations » ou une nouvelle traduction.
- **Numéro automatique** : enregistrer « Mes informations » un autre jour ne change plus la
  date du numéro d'un rapport.

**Premier lancement.** La page ne se recharge plus une seconde après la première ouverture sur
un appareil neuf : ce qui venait d'être tapé dans « Mes informations » était perdu. Une vraie
nouvelle version recharge toujours la page. Sur un appareil neuf, ou pour un réglage apporté
par une mise à jour, ce qui est saisi dans les réglages n'est plus confondu avec la valeur par
défaut jusqu'à la réouverture de l'application (la synchro pouvait alors le traiter comme
jamais renseigné).

# Pause sur une journée, demandes du client, synchro PC ⇄ téléphone — 17/12/2026

- **Pause sur une seule journée** : *Ajuster* (après « Terminer ») a maintenant un champ
  **Pause (min)**, comme chaque journée du relevé multi-jours. La durée sur site est recalculée
  en direct ; une pause plus longue que la journée est refusée. La pause est imprimée à côté
  des horaires (« 08:00 - 17:00 (Pause 45 min) ») dans le PDF et le Word, rappelée sous le
  chrono, et disponible pour l'e-mail (`{{pause}}`).
  - Correction : une pause placée plus tard que l'heure actuelle (horaires saisis à
    l'avance) n'était pas déduite.
- **Nouvel évènement « Demande client »** (bouton *Nouvelle demande* ou 4e nature de
  l'assistant) : devis pièces, devis intervention, audit, formation, modification /
  amélioration, autre demande.
  - détail écrit ou dicté, **pièces demandées** (désignation, référence, quantité),
    **demandeur** (le contact du client est proposé), fonction, téléphone ou e-mail,
    **délai souhaité** (Urgent, Sous une semaine, Sous un mois, Sans urgence), photos ;
  - onglet *Demandes du client* sur l'écran principal ;
  - partie **Demandes du client** dans le PDF et le Word (bandeau bleu par demande),
    ligne dans la synthèse, variables d'e-mail `{{nbDemandes}}` et `{{demandes}}`,
    traduite dans les 6 langues ; une demande n'est jamais comptée comme constat.
- **Le technicien n'est plus collègue de lui-même** en ouvrant une fiche du SAV :
  - la fiche reçue demande **« Vous êtes »** parmi ses personnes (destinataire proposé, ou
    celui dont le nom — même écrit « NOM Prénom », accents et casse ignorés —, l'e-mail ou
    le téléphone correspond à *Mes informations*) ; les autres deviennent les collègues ;
  - *Mes informations* vides : pré-remplies avec la fiche de la personne choisie (et le
    numéro du rapport prend ses initiales) ;
  - *Mes informations* modifiées ensuite : le doublon de soi-même est retiré du rapport ;
  - filet de sécurité dans le PDF et le Word : l'auteur n'est jamais listé parmi ses
    collègues (rapports déjà créés compris).
- **Synchroniser PC ⇄ téléphone** (Menu) : un fichier commun `synchro-bfr.json` rangé dans
  OneDrive / iCloud Drive / Google Drive, sans e-mail ni serveur.
  - fusion **sans doublon** : la version la plus récente de chaque rapport, fiche SAV, fiche
    d'annuaire et technicien gagne ; les suppressions suivent ; les photos manquantes d'un
    côté sont reprises de l'autre ; une même fiche du SAV ouverte sur les deux appareils ne
    laisse qu'une intervention ;
  - PC (Chrome, Edge) : le fichier est retrouvé et réécrit tout seul ; téléphone : ouvrir le
    fichier, puis l'enregistrer au même endroit ;
  - **première fois** (dossier partagé encore vide, rien à ouvrir) : l'écran propose d'abord
    « Créer le fichier commun », puis un seul bouton « Enregistrer le fichier commun » ;
    l'autre appareil l'ouvre ensuite ; le sélecteur de fichier n'a plus de filtre (l'iPhone
    grisait parfois les .json) ;
  - rôle et icône propres à chaque appareil ; une intervention ouverte n'est jamais supprimée
    par une synchro ; le ménage d'un téléphone ne touche que ce téléphone ;
  - la date de modification d'un rapport ne bouge plus quand rien n'a changé (sinon une
    simple ouverture rendait un rapport « plus récent » à tort).
- **Lien de la fiche cliquable sur PC** : Outlook coupe le texte brut tous les 76 caractères,
  et le long lien de la fiche n'était plus cliquable. Désormais :
  - dans l'e-mail, le lien est écrit entre chevrons `<…>` (notation standard qui garde un
    lien entier même coupé sur plusieurs lignes) ;
  - « Copier le message » et « Copier le lien » copient un **vrai lien cliquable**
    (« Ouvrir la fiche d'intervention N° … — client ») : collé dans Outlook, Gmail ou Teams,
    il se clique ; ailleurs, c'est le texte brut ;
  - « Envoyer par e-mail » sur PC copie aussi ce message à lien cliquable, à coller (Ctrl+V)
    si la messagerie affiche un lien inerte ;
  - côté technicien, *Menu → Recevoir une fiche* recolle un lien coupé en beaucoup de
    morceaux (jusqu'à 80 lignes, avant 6) ; le message le rappelle en fin de texte.
- **Destinataires en copie seulement** :
  - fiche du responsable SAV : « Autres destinataires en copie » (ex. commercial) : ils
    reçoivent l'e-mail de la fiche sans être techniciens sur site ni figurer dans le compte
    rendu ; case « Les mettre aussi en copie du rapport du technicien » ;
  - rapport : « Copie du rapport à » (Client & machine → Intervention) pour cette
    intervention : en Cc de l'e-mail du rapport, jamais imprimé dans le rapport.
- **Correcteur d'orthographe** : bouton **Corriger** sous le texte des évènements (travaux,
  constats, demandes, formations), du compte rendu et des consignes du SAV.
  - fautes surlignées dans le texte, chacune avec sa correction à accepter ou à ignorer,
    et « Tout corriger » ;
  - de base, le correcteur de l'application (dans le téléphone, hors connexion) : accents des
    termes techniques, pluriels, participes, apostrophes, majuscules ;
  - à activer (Réglages → Correcteur, ou depuis la fenêtre) : **LanguageTool** pour les
    accords et toute l'orthographe ; le texte n'est envoyé qu'en touchant « Corriger » ;
  - jamais signalés : noms du client, des contacts, des machines et des techniciens,
    références et codes ; vérification du navigateur activée en français dans les textes.
- **Synchro sur téléphone : « Accès refusé »** corrigé : sur téléphone, l'application passe
  toujours par « Ouvrir » puis « Enregistrer » (l'accès direct au fichier est réservé au PC) ;
  si un navigateur refuse l'accès direct, elle bascule seule sur ce parcours.
- 5 nouveaux tests (19 en tout).

# Responsable SAV : liste de techniciens par site, N° d'intervention — 29/10/2026

- **Mes techniciens** (Menu du responsable SAV, ou bouton **Ma liste** dans le bloc
  Techniciens de la fiche) : la liste des techniciens, chacun avec nom, fonction / spécialité,
  **site de rattachement**, téléphone et e-mail.
  - rangée **par site**, avec filtre par site (puces « Tous », « Blyes 2 »…) et recherche
    (nom, fonction, site, téléphone, e-mail) ;
  - **Destinataire** ou **+ Sur site** met le technicien dans la fiche en cours (fiche
    complète, site compris) ;
  - ajouter, modifier, retirer ; nom obligatoire, doublon refusé, un site écrit autrement
    (« blyes ») reprend l'orthographe déjà utilisée ; les sites connus se choisissent d'un
    toucher ;
  - les techniciens du fichier clients (noms) peuvent être repris dans la liste en un geste ;
  - dans la fiche, les propositions se font dès les premières lettres **du nom ou du site** ;
    un technicien saisi à la main y entre à l'envoi de la fiche.
- Le **site** de chaque technicien voyage dans la fiche (message : « Avec : Julie MARTIN
  (Mécanicienne — Coulommiers — 06 …) »).
- **N° d'intervention** (Client & machine → Intervention), facultatif et au format de
  l'entreprise (ex. `INT-2026-0042`) :
  - **« Proposer INT-2026-0043 »** : le numéro qui suit celui de la dernière fiche numérotée ;
  - un numéro déjà donné à une autre fiche est signalé sous le champ ;
  - affiché en tête de l'écran, dans « Fiches préparées », dans l'objet et le texte de
    l'e-mail, et dans la fiche reçue par le technicien ;
  - il **devient le numéro du rapport** du technicien (PDF, Word, e-mails) à la création de
    l'intervention ; une seconde intervention créée depuis la même fiche prend `-2`.
- Correction générale : un élément masqué (bouton, rangée) restait affiché quand son style
  l'imposait (ex. « Préparer la langue sur ce téléphone »).
- Données personnelles : nom réel retiré des tests et de la notice (nom fictif).

# Balayage complet (bugs et ergonomie) — 29/10/2026

Revue de toute l'application, dans les deux rôles, à 320, 390 et 1280 px de large.

**Fiches du responsable SAV**
- **Liens reçus abîmés par la messagerie** : un lien réécrit par Outlook (« safelinks »,
  caractères encodés) ou coupé sur deux lignes est maintenant reconnu ; les navigateurs
  sans décompression intégrée utilisent celle de l'application.
- **Contenu du lien vérifié** à la réception : textes, langue, date, pièces et machines
  nettoyés ; une valeur incohérente ne peut plus bloquer l'écran ni la création.
- **E-mail trop long** : au-delà de ce que la messagerie accepte, le message envoyé est
  raccourci (le lien et l'essentiel restent ; le détail est dans la fiche) et le message
  complet est copié en même temps, pour le coller si besoin.
- **Envoi plus rapide et fiable sur iPhone** : le lien est préparé pendant la saisie, la
  copie se fait dans le toucher (exigé par Safari) ; une erreur de partage est signalée.
- **Propositions de techniciens** : un choix remplace toute la fiche (un ancien e-mail ne
  reste plus), le destinataire et les techniciens déjà dans la fiche ne sont plus reproposés.
- **Fiches de l'ancien format** : les collègues saisis en texte libre sont repris en fiches.
- Une fiche avec seulement le technicien renseigné n'est plus jetée en passant à la suivante ;
  « Mémoire pleine » signalé au lieu d'un échec silencieux ; le logo du client ne voyage plus
  dans la fiche (lien plus court).
- « Copier la fiche » côté technicien recopie exactement le lien reçu.

**Formations**
- Les **opérateurs formés** sont comptés une seule fois même s'ils ont suivi plusieurs
  sessions (synthèse, PDF, Word, variables d'e-mail).
- Un **sujet retiré de la liste** reste dans la formation (il était effacé).
- **Horaires incohérents** (fin avant le début, plus de 12 h) signalés dans le bilan.
- Un sujet unique trop long pour le bandeau est imprimé en entier dans la fiche de session.
- Les formations ne faussent plus la répartition des travaux par domaine.

**Ergonomie**
- **Pièces** : tableau remplacé par des cartes lisibles sur téléphone (photo, quantité,
  référence, machine, boutons Modifier / Supprimer toujours visibles).
- **Assistant** : barre du bas qui tient sur les petits écrans (Supprimer en icône),
  date et horaires de formation lisibles à 320 px, bilan mieux réparti.
- Aucun débordement horizontal à 320 px (évènements, formations, pieds de cartes).
- Bouton « Horodater » sans effet retiré ; annuaire vide expliqué (comment importer) ;
  aide et réglages adaptés au rôle (technicien ou responsable SAV).

# Fiches d'intervention préparées par le responsable SAV — 29/10/2026

Le responsable SAV prépare l'intervention, le technicien la reçoit prête.

- **Rôle de l'appareil** (Réglages → « Rôle sur cet appareil ») : *Technicien* ou
  *Responsable SAV*. Changer de rôle recharge l'application ; les rapports du technicien et
  les fiches du responsable SAV sont rangés à part, rien n'est perdu en changeant.
- **Responsable SAV** : un écran « Fiche d'intervention à préparer » :
  - client (annuaire), contact, adresse, lieu, machine(s), date prévue, type, objet, langue ;
  - **pièces à emporter** (dénomination, référence, quantité, machine) ;
  - **fiches techniciens complètes**, comme les collègues sur site : le destinataire et
    « + Ajouter un technicien sur site », chacun avec nom, fonction / spécialité, téléphone
    et e-mail. Les fiches déjà saisies (et la liste des techniciens BFR) sont proposées dès
    les premières lettres du nom et remplissent toute la fiche ; les techniciens qui ont un
    e-mail reçoivent la fiche en copie ;
  - **consignes** (accès, EPI, contact à l'arrivée…) ;
  - **Envoyer par e-mail** (message tout prêt avec le résumé et le lien), **Copier le
    lien**, **Copier le message**, **Partager** ; liste des **fiches préparées** (rouvrir,
    modifier, renvoyer).
- **Le lien** contient la fiche elle-même, compressée, après le « # » : elle n'est déposée
  sur aucun serveur (le site ne reçoit jamais cette partie de l'adresse). Environ
  700 caractères pour une fiche courante.
- **Technicien** : en touchant le lien, l'application présente la fiche reçue
  (client, machine, date, pièces à emporter, consignes) puis **crée l'intervention
  pré-remplie** : client, machines, type, objet, date prévue, collègues (avec leur fonction,
  téléphone et e-mail ; un collègue en copie retrouve le destinataire en collègue), pièces, consignes
  (rappelées en tête de l'intervention). L'intervention en cours reste dans l'historique.
  Une fiche reçue reste à l'écran tant qu'elle n'est pas utilisée ; un lien déjà utilisé est
  signalé.
- **iPhone, application installée sur l'écran d'accueil** : le lien s'ouvre dans Safari ;
  « Copier la fiche » puis, dans l'application, Menu → **Recevoir une fiche** (coller).
- **Pièces préparées** : pour chacune, le technicien touche **Laissée sur site** ou
  **Rapportée** (et ajuste la quantité laissée). Seules les pièces laissées sur site
  figurent dans le rapport du client ; une pièce sans choix est signalée avant la
  soumission.

# Formation des opérateurs — 29/10/2026

Nouvel onglet **Formations** dans les évènements, pour prouver qu'un opérateur a été formé.

- **Assistant en 4 étapes** (troisième choix « Formation » de « Ajouter un évènement », ou
  bouton « Nouvelle formation » de l'onglet) :
  1. **sujets**, un ou plusieurs (Conduite de la machine, Changement de format, Nettoyage
     et hygiène, Maintenance de premier niveau, Sécurité de la machine, Prise en main après
     mise en service), plus un sujet ou une précision écrits à la main, et machine concernée ;
  2. **programme** : date, heures de début et de fin (durée calculée), formateur, points
     abordés à cocher (sécurité, présentation, marche/arrêt, conduite, format, alarmes,
     nettoyage, maintenance) ou ajoutés à la main, **méthode d'évaluation** (mise en pratique,
     observation au poste, questions orales, questionnaire écrit), **documents remis**,
     contenu et observations (texte ou dictée) ;
  3. **participants et émargement** : nom, fonction, **évaluation** (Acquis / À consolider /
     Non acquis) et **signature au doigt** de chaque participant sous la mention « J'atteste
     avoir suivi la formation … ». « Faire signer à la suite » fait passer le téléphone de
     main en main ; « Reprendre les participants » recopie la liste d'une autre session ;
  4. **bilan** : ce qui manque pour valider la formation (horaires, programme, évaluations,
     signatures…), et photos de la session.
- **Rapport (PDF, Word, version traduite)** : partie « Formation des opérateurs » avec, pour
  chaque session, la fiche (formateur, date et horaires, méthode, documents), le programme,
  la **feuille d'émargement** (n°, nom, fonction, évaluation, signature), le bilan et
  l'attestation des participants et du formateur. La synthèse compte les opérateurs formés et
  la validation finale ajoute : « Le client confirme que les opérateurs listés … ont suivi la
  formation décrite ».
- **Soumission** : une formation incomplète (signature ou évaluation manquante…) est signalée
  avant l'envoi.
- Les signatures des participants sont rangées avec les photos (enregistrement léger, reprises
  dans la sauvegarde) ; tous les libellés sont traduits dans les 6 langues du rapport.

Correction : le titre « Validation » pouvait rester seul en bas de page quand la mention du
client était longue (pièces, trajet) : il réserve maintenant la hauteur exacte du bloc.

# Revue complète — 29/10/2026

Corrections
- **« Ajuster » (intervention d'une journée) décalait les heures.** Les champs date-heure
  affichaient l'heure UTC (06:00 au lieu de 08:00) et chaque « Enregistrer » avançait le
  début et la fin de 1 à 2 heures. Ils affichent maintenant l'heure locale.
- **iPhone : zoom à chaque champ touché.** Safari zoome la page quand un champ est écrit en
  moins de 16 px (ils étaient à 15,5 px) ; les champs passent à 16 px sur iPhone et iPad.
- **Signature du client :** les champs « Nom du signataire » et « Fonction » n'avaient pas le
  style des autres champs (petits cadres) ; chaque ouverture laissait un écouteur actif.
- **Envoi :** le lien « Repli direct » ouvrait la messagerie deux fois.
- **PDF :** le titre « Pièces de rechange » (ou d'un texte comme « Travaux à prévoir ») pouvait
  rester seul en bas de page, son contenu partant sur la page suivante.
- **Trajet d'une intervention sur plusieurs jours :** l'heure de départ du retour est
  proposée à la fin du dernier jour (elle était vide) et l'arrivée aller au début du premier.

Amélioration
- **La sauvegarde complète emporte l'annuaire** : fiches complétées sur le terrain
  (téléphones, e-mails, contacts ajoutés, logos) et liste clients importée. À l'import, les
  fiches les plus récentes l'emportent ; la liste clients est reprise si le téléphone n'en a
  pas encore. Avant, changer de téléphone faisait perdre tout l'annuaire.

Nettoyage : code mort et doublons signalés par l'analyse automatique (aucune variable non
définie, aucune erreur JavaScript en parcourant tous les écrans).

# Chrono sur plusieurs jours et annuaire — 16/10/2026

## Chrono : une journée par jour
- **Pause le soir, « Reprendre » le lendemain** : la journée de la veille s'arrête au début
  de la pause et rejoint le relevé des journées ; une nouvelle journée commence à la reprise.
  Avant, tout restait dans le même jour (de 8 h le lundi à 17 h le mardi).
- **« Terminer » puis « Reprendre »** : nouveau bouton après « Terminer ».
  - le même jour (pause déjeuner, aller-retour à l'atelier) : l'interruption est déduite
    comme une pause, on reste sur une seule journée ;
  - un autre jour : la journée précédente rejoint le relevé et le **jour 2** commence.
- **Chrono oublié la veille** : bandeau « Chrono lancé le … et jamais arrêté » ; « Corriger »
  (ou « Terminer » / « Pause ») demande l'heure de fin de cette journée et l'heure de reprise
  du jour. Un bouton permet de garder un travail continu (travail de nuit).
- Pendant une journée, le chrono affiche « Jour N — sur site depuis … », le temps de la
  journée, les jours précédents et le cumul. Le rapport (PDF, Word, e-mail) liste toutes les
  journées, celle en cours comprise (« en cours »), et le total cumulé.
- Une pause en cours n'est plus comptée comme du temps sur site ; une journée saisie à la
  main qui passe minuit (travail de nuit) est bien calculée.
- La date du jour est prise à l'heure française (entre minuit et 2 h, c'était la veille).

## Annuaire clients
- La **recherche** ne referme plus le clavier de l'iPhone à chaque lettre (le champ était
  redessiné à chaque frappe).
- **Client à plusieurs contacts** : « Modifier » ouvre bien le contact de la carte (avant,
  toujours le premier contact du client) ; modifier un contact n'efface plus les
  modifications faites sur un autre ; renommer un contact ne crée pas de doublon.
- Nouveau bouton **« Ajouter un autre contact pour ce client »**.
- Les **notes / autres contacts** saisis dans l'annuaire sont enfin enregistrés.
- Modifier un autre contact du client de l'intervention en cours ne remplace plus le contact
  de l'intervention (seuls adresse, lieu, logo et notes sont mis à jour).
- Message clair si l'enregistrement échoue (mémoire du navigateur pleine).

# « Liste trop lourde » — 16/10/2026

- **Cause :** la liste clients était enregistrée dans le localStorage du navigateur, limité
  à environ 5 Mo et **partagé** avec les rapports. Or l'appli y gardait aussi une copie
  de secours de l'historique **avec toutes les photos** : sur un téléphone qui a déjà servi,
  ces 5 Mo étaient pleins, et une liste de quelques centaines de Ko ne rentrait plus.
- La liste clients (et celle des techniciens) est maintenant rangée dans la base
  **IndexedDB** du navigateur, comme les rapports et les photos : plus de limite de 5 Mo.
  Une liste déjà chargée par une ancienne version y est déplacée automatiquement.
- La copie de secours de l'historique dans le localStorage est faite **sans les photos**
  (elles sont dans la base IndexedDB) : les Mo libérés servent de nouveau aux réglages et
  aux fiches clients, qui pouvaient eux aussi ne plus s'enregistrer.
- Les **logos** lourds du classeur sont réduits à 400 px à l'import (un logo de 4 Mo
  devient ~50 Ko) au lieu d'être écartés au-delà de 400 Ko.
- Message d'erreur plus juste si l'enregistrement échoue malgré tout (navigation privée).

# Nouvelle présentation du classeur clients — 15/10/2026

- Le classeur avec **une ligne par contact** s'importe : colonnes **Client, Titre, Nom,
  Prénom, Fonction, Téléphone, Mobile, Email** (dans n'importe quel ordre, reconnues par leur
  titre ; Adresse, Code postal, Ville, Pays et Logo sont aussi lus s'ils existent).
  - Contact = « Titre Prénom Nom » (« M. Paul MARTIN ») : le rapport écrit donc
    « À l'attention de M. Paul MARTIN ».
  - Téléphone du contact = le **mobile** s'il existe (pour le SMS d'arrivée sur site), sinon
    le fixe ; le fixe est gardé dans « autres contacts ».
  - Numéros remis en forme (« 06 12 34 56 78 »), y compris un mobile saisi comme un nombre
    dans Excel (le 0 perdu est rétabli).
  - Cellule « Client » fusionnée sur plusieurs contacts : chaque contact est rattaché au bon client.
  - E-mail du contact repris dans la fiche (et dans le rapport).
- Ce classeur n'ayant pas d'adresses ni de logos, ceux de la **liste déjà chargée** sont
  repris pour les clients qui y figuraient.
- Plusieurs contacts pour un même client : **tous restent proposés** quand on tape le nom du
  client (avec leur fonction), même après en avoir choisi un. Avant, le contact choisi une
  fois remplaçait les autres dans les propositions.
- Recherche aussi par le prénom ou le nom du contact (« sophie » trouve « Mme Sophie LEROY »).
- L'ancienne présentation (Client, Adresse, Contact, Logo) reste acceptée.

# Listes de propositions — 15/10/2026

- Les propositions des champs **Collègue sur site**, **Machine / équipement** et **Lieu
  d'intervention** s'affichaient dans le menu natif du navigateur (`<datalist>`) : noir en
  mode sombre (iPhone, Android, Windows), police et couleurs impossibles à régler. Elles sont
  remplacées par la même liste que celle des clients : fond blanc, noms en bleu BFR, 8
  propositions au plus, filtrées dès la première lettre (sans tenir compte des accents).
- Les messages en haut de l'écran (« 114 client(s) chargé(s)… ») ne se replient plus en
  une bulle étroite et haute : ils prennent la largeur du texte.

# Import de la liste clients — 15/10/2026

- **Le classeur Excel s'importe tel quel** (Réglages → Liste clients → « Mettre à jour la
  liste ») : fichier `.xlsx` d'Excel ou téléchargé depuis Google Sheets, sans passer par un
  export CSV. Avant, seuls le CSV et le JSON étaient lus : sur iPhone le `.xlsx` n'était pas
  sélectionnable, et sur ordinateur (Edge, Chrome) il était lu comme du texte et donnait une
  liste de « clients » illisibles.
- Les **logos** posés dans la colonne Logo du classeur sont repris avec chaque client.
- La rubrique **« Techniciens »** du classeur alimente la liste des collègues proposés sur
  le terrain (« Ajouter un collègue sur site »).
- Les colonnes sont reconnues par leur titre (Client, Adresse, Contact, Logo).
- CSV enregistré par Excel sous Windows (accents en encodage Windows, séparateur « ; ») :
  les accents sont maintenant corrects.
- Un fichier qui n'est pas une liste (image, ancien .xls…) affiche un message clair et ne
  remplace plus la liste en place ; une liste illisible importée par l'ancienne version est
  écartée automatiquement.
- Fonctionne hors connexion et sans bibliothèque externe ; sur les iPhone plus anciens
  (sans décompression intégrée au navigateur), l'appli décompresse le classeur elle-même.
- « Exporter la liste actuelle » inclut aussi la liste des techniciens.

# « Travaux terminés » — 15/10/2026

- **L'appli « oubliait » le choix Travaux terminés.** La correction automatique du
  français, lancée à chaque Aperçu PDF et à chaque Soumettre, traitait ce choix comme un
  texte et lui ajoutait un point : « Oui » devenait « Oui. ». La liste ne reconnaissait plus
  la valeur et réaffichait « — choisir — ». Le correcteur (et la traduction automatique) ne
  touchent plus à ce champ, et les rapports déjà abîmés (« Oui. ») retrouvent leur choix à
  l'ouverture.
- **« Travaux terminés » et « Fait le » apparaissent enfin dans le rapport** (ils étaient
  enregistrés mais jamais imprimés) : en tête de la partie Validation, juste au-dessus des
  signatures (Oui en vert, Partiellement en orange, Non en rouge), et dans la synthèse.
  Traduits dans les 6 langues ; variables {{travauxTermines}} et {{faitLe}} pour l'e-mail.

# Pied de page — 15/10/2026

- Le pied de page du PDF et du Word n'indique plus que **BFR SYSTEMS — 50 allée des
  érables, 01150 Blyes, France** (le siège social de Coulommiers est retiré).
- Réglages → Compte rendu : les deux champs « siège / 2e site » sont remplacés par
  **« Adresse(s) du pied de page »** (une ligne par adresse, deux au plus ; vide = Blyes).
  Ce réglage fait partie des réglages d'équipe.
- Le pied de page du Word est traduit dans la langue du client, comme celui du PDF.

# Dictée — 15/10/2026

- **La dictée ne s'arrête plus quand on se tait.** Le moteur de reconnaissance du
  téléphone coupe après quelques secondes de silence ; l'appli le relance aussitôt, sans
  perdre le texte. On a donc le temps de réfléchir entre deux phrases, et la dictée ne
  s'arrête qu'en touchant **« Arrêter la dictée »**.
- Témoin rouge « À l'écoute » sous les boutons tant que la dictée est active.
- On peut corriger le texte à la main pendant l'écoute : la suite de la dictée s'ajoute
  après la correction, sans l'écraser ni doubler de mots.
- Garde-fous : arrêt si le micro est refusé ou absent (message explicite), mise en pause si
  le téléphone refuse les relances en boucle, arrêt en quittant l'étape Annotation, arrêt
  après 3 minutes sans aucune parole (téléphone oublié dans la poche).

# Travaux réalisés et constats — 15/10/2026

Un rapport SAV ne se mélange plus avec un audit.

- **Chaque évènement a une nature**, choisie en haut de la première étape de l'assistant :
  - 🔧 **Travail réalisé** (ce que le technicien a fait) : pas de priorité, mais un
    **résultat** à l'étape 4 — **Terminé** (travail prévu : entretien, remplacement
    planifié…) / Résolu / Partiellement résolu / À surveiller (dépannage) ;
  - 🔍 **Constat** (ce qu'il a observé) : les priorités habituelles (Sécurité, Urgent,
    Haute, Basse, Informatif) et une case **« Corrigé sur place »** (mention verte
    « Corrigé sur place pendant l'intervention » dans le rapport).
- **Type d'intervention** dans la fiche Client & machine : SAV / dépannage, Audit,
  SAV + audit. Il donne le titre du rapport (« Compte rendu d'intervention »,
  « Rapport d'audit », « Compte rendu d'intervention et d'audit »), l'ordre des parties
  et la nature proposée par défaut dans l'assistant (SAV → travail, audit → constat,
  SAV + audit → la même que le dernier évènement).
  - SAV : Synthèse → Travaux réalisés → Points relevés (tous les constats, les plus
    prioritaires d'abord) → Travaux à prévoir → Pièces → Photos → Validation ;
  - Audit : Synthèse → constats par priorité → Travaux réalisés → … ;
  - SAV + audit : Synthèse → Travaux réalisés → Constats — Sécurité et urgences /
    Priorité haute / Priorité basse / Informations complémentaires → ….
  Le champ « Travaux réalisés » du compte rendu devient le résumé imprimé en tête de la
  partie Travaux réalisés.
- **Écran principal** : deux listes, « Travaux réalisés (n) » et « Constats (n) ». Chaque
  carte a un bouton **« En travail » / « En constat »** pour reclasser un évènement d'un
  appui (pratique pour les « Informatif » qui décrivaient en fait un travail).
- Synthèse du rapport : case verte « Travaux réalisés » + ligne « Constats corrigés sur
  place » ; les compteurs de priorités ne comptent que les constats.
- Les anciens rapports ne changent pas (leurs évènements sont des constats, plan standard)
  tant qu'on n'y ajoute pas de travail réalisé.
- Traductions des nouveaux libellés (EN, DE, NL, ES, IT, PT) ; les titres de parties
  renumérotés (« 3. Points de priorité haute ») sont de nouveau traduits.

Corrections
- Après avoir écrit dans un champ du compte rendu (Travaux réalisés, à prévoir…), le premier
  appui sur « Soumettre », « Word » ou « Aperçu PDF » était perdu (l'écran se redessinait
  sous le doigt). Corrigé.
- Le texte des cartes d'évènements prenait la hauteur minimale de la zone de saisie
  (cartes inutilement hautes). Corrigé.
- Aperçu débrief d'un évènement : les retours à la ligne du texte sont respectés.
- Word : propriétés de texte écrites dans l'ordre attendu par Word (fichier plus robuste).

# Correction et nouveautés du 14/10/2026

- **Dossier photos (.zip)** : bouton « Toutes les photos — dossier .zip » sous Soumettre le
  rapport (et dans l'écran d'envoi). Le zip contient `1-Evenements/`, `2-Pieces/`,
  `3-Photos-complementaires/`, des noms de fichiers parlants (n°, catégorie ou dénomination,
  référence) et `Liste-des-photos.csv` (ouvrable dans Excel : heure, domaine, catégorie,
  machine, texte, référence, quantité, légende).
- **Photos des pièces en grand** dans le tableau du PDF (2,5 cm au lieu de 1,3 cm, dénomination
  sur plusieurs lignes) et du Word (2,6 cm).

- PDF : les photos des pièces de rechange n'apparaissaient jamais dans le tableau des
  pièces (la case affichait « — »). Le code lisait un champ d'image inexistant
  (`jp.bytes`) au lieu de convertir l'image obtenue (`jp.dataUrl`). Défaut présent
  depuis la première version ; un test vérifie désormais la photo dans le PDF et le Word.

# Améliorations du 07/10/2026

## Rapport PDF et Word
- Mise en page des évènements selon le nombre de photos : 0 photo = texte seul,
  1 photo = texte à gauche et photo à droite, 2 photos = côte à côte, 3-4 = grille.
  Les évènements se suivent ; un évènement n'est jamais coupé entre deux pages.
  L'ancienne mise en page (une page par évènement) reste au choix dans Réglages.
- Word : les photos placées dans un tableau (pièces, évènements) sont enfin déclarées
  dans le fichier (elles pouvaient apparaître vides) ; légende toujours avec sa photo.

## Numéros de rapport uniques
- Le numéro contient le code du technicien : `RT-261007-01` (initiales par défaut,
  modifiable dans Mes informations). Plus de doublons entre techniciens le même jour.

## Historique
- La liste « Rapports enregistrés » ne charge plus aucune photo (résumés seulement) ;
  les photos sont chargées à la réouverture d'un rapport.
- Les rapports sont enregistrés sans leurs images (rangées à part) : base plus légère.
- Recherche par client, n°, machine ou date.
- Ménage des rapports terminés de plus de 6 mois, uniquement après une sauvegarde
  complète exportée ; les brouillons ne sont jamais supprimés.
- Supprimer un rapport supprime aussi ses photos.

## Réglages et ergonomie
- Plus aucune adresse e-mail dans le code publié ; nouveau fichier « réglages d'équipe »
  (export / import) pour configurer un téléphone neuf.
- Impossible de démarrer une intervention ou de soumettre un rapport sans nom de technicien.
- Les messages s'affichent en haut de l'écran (ils ne cachent plus le champ en cours de saisie).
- Boîtes de dialogue intégrées à l'application (les fenêtres du navigateur sont bloquées
  dans certains cadres, ex. artefact Claude) ; enregistrement des fichiers compatible.

## Tests automatiques
- `tests/test_appli.py` (5 scénarios de terrain dans un vrai navigateur) ; la GitHub Action
  ne publie que si tous les tests passent.

# Fusion avec la version de Bertrand du 06/10/2026

Reprises telles quelles depuis le dépôt de Bertrand (4 envois du 05 et 06/10) :
- **Annuaire clients** (Menu → Annuaire clients, et bouton « Annuaire complet » dans la fiche
  client) : consulter, créer, modifier ou réinitialiser une fiche client hors intervention.
- **SMS d'arrivée sur site** : message pré-rempli (FR/EN/DE/NL) au contact du client, ouvert
  dans l'application SMS du téléphone.
- **Pièces de rechange rattachées à une machine** (N° de série en priorité) : nouvelle colonne
  « Machine (N° série) » dans l'écran, le PDF et le Word.
- Choix d'un client dans la liste : les coordonnées de l'ancien client ne restent plus.
- Aperçu du logo client mis à jour immédiatement.
- Assistant d'évènement : machines affichées avec leur N° de série.

Toutes nos corrections du 05/10 (ci-dessous) sont conservées. Fichiers générés (docs/,
CR-Intervention-SAV.html) reconstruits à partir des sources fusionnées.

# Corrections du 05/10/2026

## Images absentes dans les anciens rapports
- **Cause** : jusqu'à la version précédente (copie `depot-public/`), l'historique des rapports
  était enregistré **sans les photos** (seul le rapport en cours les gardait). Les rapports
  rangés avec cette version n'ont plus leurs images sur le téléphone : elles ne sont
  récupérables que dans les PDF déjà envoyés ou dans une sauvegarde JSON exportée à l'époque.
- **Garde-fou** : un enregistrement ne peut plus remplacer une photo conservée par une version
  vide (copie allégée du stockage, sauvegarde incomplète) : l'image existante est reprise.
- Les photos « complémentaires » étaient enregistrées sous la clé `phl_…` mais relues sous
  `phlib_…` : relecture corrigée (les deux clés sont essayées).
- Les identifiants des photos sont attribués avant la copie enregistrée.
- Historique : un rapport dont des photos sont introuvables l'indique clairement.

## Bugs
- Numérotation du rapport (PDF et Word) recalculée : plus de saut « 2. » → « 10. ».
- Le corps de mail personnalisé n'est plus effacé à chaque ouverture (migration exécutée
  une seule fois).
- L'e-mail du responsable SAV n'est plus imposé : champ vide = pas d'envoi au SAV.
- Assistant d'évènement : le domaine est exigé dès l'étape 1.
- Rapport fantôme vide (numéro en double) créé au premier lancement : supprimé.
- Polices Open Sans / Poppins mises en cache par le service worker (hors connexion).

## Données
- Demande de stockage permanent (`navigator.storage.persist`) : Android ne doit plus effacer
  les rapports quand la mémoire est pleine.
- Rappel de sauvegarde au démarrage et dans le menu si aucune sauvegarde depuis 7 jours.

## Dépôt
- Supprimés : `depot-public/` (ancienne version), copies du site à la racine, icônes
  `icon-192/512` inutilisées, bouton « Ajouter pièce » en double.
- `build.py` fonctionne sans le fichier de liste clients et n'écrit plus que dans `docs/`.
- Publication automatique : `.github/workflows/pages.yml`.
