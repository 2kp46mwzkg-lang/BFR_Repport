# Installer l'application sur un téléphone (Android)

Application d'intervention SAV — BFR Systems. Elle remplace le carnet à souche :
chrono des heures sur site, photos annotées, évènements, signature du client au doigt,
rapport PDF + Word envoyé au client et au responsable SAV. **Elle fonctionne sans réseau.**

---

## 1. Installer (2 minutes, une seule fois par téléphone)

1. Ouvrir l'adresse de l'application **dans Chrome**.
2. Menu **⋮** (en haut à droite) → **Ajouter à l'écran d'accueil** → **Installer**.
3. L'icône apparaît sur l'écran d'accueil : l'application s'ouvre comme les autres,
   en plein écran, et démarre **sans connexion** (les données restent dans le téléphone).

> **Important** : garder toujours la même adresse. Si l'adresse change, le téléphone voit
> un « nouveau site » et il faut réinstaller + réimporter la liste clients (5 minutes).

## 2. Renseigner mes informations (une seule fois)

**☰ → Mes informations** : prénom, nom, téléphone, e-mail (et poste si besoin).
Elles sont mémorisées dans le téléphone et reprises automatiquement sur chaque rapport
(contact technique, e-mail, téléphone imprimés en page 1).

L'application ne démarre pas d'intervention tant que le nom n'est pas renseigné.

**Code dans le n° de rapport** : par défaut, vos initiales (René TEST → `RT-261007-01`).
Deux techniciens n'ont ainsi jamais le même numéro le même jour. Si un collègue a les mêmes
initiales que vous, choisissez un autre code (2 à 4 lettres ou chiffres) dans le même écran.

## 2 bis. Importer les réglages d'équipe (une seule fois)

L'adresse du responsable SAV et les autres réglages communs ne sont **pas** dans
l'application publiée. Le responsable fournit un fichier `reglages-equipe-AAAA-MM-JJ.json`
(créé depuis son téléphone : ☰ → Réglages → **Exporter les réglages d'équipe**).

Dans l'application : **☰ → Réglages → Réglages d'équipe → Importer les réglages d'équipe**,
puis choisir le fichier. Vos informations personnelles ne sont pas touchées.

## 3. Charger la liste des clients (une seule fois)

La liste des clients n'est **pas** dans l'application publiée : chacun la charge sur son
téléphone. Elle reste ensuite dans le téléphone et s'utilise **hors connexion**.

1. Récupérer le fichier de la liste, fourni par le responsable SAV :
   - le classeur des clients lui-même (`.xlsx`, Excel ou téléchargé depuis Google Sheets :
     Fichier → Télécharger → Microsoft Excel). Colonnes reconnues par leur titre : une ligne
     par contact (Client, Titre, Nom, Prénom, Fonction, Téléphone, Mobile, Email) ou
     l'ancienne présentation (Client, Adresse, Contact, Logo, rubrique Techniciens) ;
   - ou `clients-bfr-AAAA-MM-JJ.json`, ou un export CSV du classeur.
   On le reçoit par mail, messagerie d'équipe ou Bluetooth.
   *Un collègue qui l'a déjà peut aussi vous l'envoyer : ☰ → Réglages → **Exporter la liste
   actuelle** — le fichier obtenu s'importe de la même façon.*
2. Dans l'application : **☰ → Réglages → Liste clients**.
3. Appuyer sur **📥 Mettre à jour la liste (classeur Excel .xlsx, CSV ou JSON)** et choisir le
   fichier (sur iPhone : « Parcourir » → l'app Fichiers, ou directement depuis la pièce jointe
   du mail → partager → enregistrer dans Fichiers).
4. Le message **« 114 client(s) chargé(s), 2 logo(s), 15 technicien(s) — disponible hors
   connexion »** confirme le chargement.
5. Vérifier : dans une intervention, **Client & machine → Client**, taper 3 lettres (`ENT`, `CFR`…)
   → les propositions apparaissent avec la ville et le contact.

**Mise à jour de la liste** (nouveau client, adresse corrigée) : même écran, réimporter le
nouveau fichier — il remplace l'ancien. Le bouton **Revenir à la liste d'origine** efface la
liste importée si nécessaire.

## 4. Sur le terrain

- **Démarrer / arrêter** le chrono à l'arrivée et au départ : les heures sur site se calculent
  toutes seules (pauses déduites). Au démarrage, le rapport prend la **date du jour**, même
  s'il a été préparé quelques jours avant. À « Terminer », l'application demande si les
  **travaux sont terminés** (Oui / Partiellement / Non).
- **Intervention sur plusieurs jours (multi-jours)** : appuyer sur **« ✏️ Ajuster »** ou le chrono,
  cocher **« Intervention sur plusieurs jours (multi-jours) »** et renseigner les horaires, temps de
  pause et travaux réalisés pour chaque journée. Les heures cumulées se calculent automatiquement
  et sont détaillées dans un tableau dédié du rapport, rangé par date. Rien n'est modifié tant
  que vous n'avez pas touché **« Enregistrer »** (« Annuler » annule vraiment).
- **Intervention sur plusieurs machines** : dans la fiche *Client & machine*, appuyer sur
  **« ➕ Ajouter une autre machine »** (machine, modèle, n° de série). Lors de l'ajout d'un
  évènement, un sélecteur permet de rattacher le constat / la photo à la machine concernée.
- **Intervention en équipe (binôme / collègues sur site)** : dans la fiche client, appuyer sur
  **« ➕ Ajouter un collègue sur site »** (autocomplétion des techniciens BFR et spécialité :
  automaticien, mécanicien...). Le technicien principal reste le signataire et interlocuteur,
  et les collègues accompagnants sont mentionnés dans les contacts et signatures du rapport.
- **Ajouter un évènement** : domaine (mécanique / électrique / automatisme) → texte **ou dictée
  vocale** → photo (annotation au doigt) → catégorie (Sécurité, Urgent, Priorité haute, Basse,
  Informatif). Chaque évènement reste **modifiable à tout moment**.
- **Formation des opérateurs** : onglet *Formations* → **« Nouvelle formation »** : un ou plusieurs sujets →
  programme (horaires, points abordés, méthode d'évaluation, documents remis) → chaque
  participant avec sa fonction, son évaluation (Acquis / À consolider / Non acquis) et **sa
  signature au doigt** (« Faire signer à la suite » pour passer le téléphone) → bilan. Le
  rapport contient la feuille d'émargement signée.
- **Pièces de rechange** : bouton **« ➕ Ajouter pièce de rechange »** (dénomination, référence, quantité)
  pour les pièces neuves remplacées ou laissées dans le stock client. Elles figurent dans un tableau
  dédié du rapport et la signature du client vaut acceptation du devis final.
- **Photos complémentaires** (vue d'ensemble, plaque de la machine…) : carte du même nom, sous
  les pièces de rechange ; elles sont imprimées à la fin du rapport.
- **Fin d'intervention** : point avec le client, explication de vive voix, puis le client
  **coche la case d'accord** et **signe** au doigt sur l'écran.
- **Client étranger** : dans *Client & machine*, cocher **« Traduire le rapport dans la langue
  du client »** et choisir la langue (anglais, allemand, néerlandais, espagnol, italien,
  portugais). Deux rapports sont alors créés : le français **et** la version du client. La
  langue est retenue pour ce client (reproposée la fois suivante). Les **libellés** du rapport
  sont toujours traduits. Les **commentaires saisis** ne le sont sur un téléphone que si vous
  activez *Réglages → Traduction du rapport → service en ligne* (il faut du réseau ; vos textes
  sont alors envoyés à ce service). Sinon ils restent en français, et l'application le dit.
  L'écran d'envoi indique combien de textes ont été traduits.
- **Soumettre le rapport** : le PDF (+ Word) est créé dans le téléphone, puis envoyé au client
  et au responsable SAV par mail / partage Android (Gmail). L'envoi demande du réseau ;
  **la création du rapport, elle, marche hors connexion**. Vos textes partent tels que vous
  les avez écrits : le bouton **« Corriger »** propose des corrections, il n'en fait aucune
  sans vous.
- **Historique** : les rapports sont conservés dans le téléphone (relisibles, réexportables).

## 4 bis. Fiche préparée par le responsable SAV

Le responsable SAV peut préparer l'intervention à l'avance (client, machine, date, objet,
pièces à emporter, consignes) et vous l'envoyer par e-mail.

- **Touchez le lien de l'e-mail** : l'application affiche la fiche reçue → **« Créer
  l'intervention »**. Tout est déjà rempli ; les consignes sont rappelées en tête.
- **Lien pas cliquable** (sur PC, par exemple) : copiez le message en entier, ouvrez
  l'application dans le navigateur, puis **Menu → Recevoir une fiche** et collez.
- **N° d'intervention** : si le responsable SAV en a donné un, c'est le numéro de votre
  rapport (il remplace la numérotation automatique pour cette intervention).
- **Vous êtes** : touchez votre nom parmi les personnes de la fiche (le destinataire est
  proposé). Les autres sont vos collègues sur site ; vous n'apparaissez jamais comme votre
  propre collègue.

- **Pièces à emporter** : sur place, touchez pour chacune **« Laissée sur site »** ou
  **« Rapportée »** (modifiez la quantité si vous n'en laissez qu'une partie). Seules les
  pièces laissées sur site sont dans le rapport du client.
- **iPhone, application installée sur l'écran d'accueil** : le lien s'ouvre dans Safari.
  Touchez « Copier la fiche », puis dans l'application : **Menu → Recevoir une fiche** et
  collez.

## 4 ter. Synchroniser le PC et le téléphone

☰ → **Synchroniser PC ⇄ téléphone**. Les deux appareils partagent un fichier commun
(`synchro-bfr.json`) rangé dans votre OneDrive (ou iCloud Drive, Google Drive). Mettez d'abord
l'application à jour sur **les deux** appareils (☰ → Actualiser).

- **Sur le PC** (Chrome ou Edge) : **« Choisir le dossier partagé (OneDrive…) et
  synchroniser »** une fois ; ensuite **« Synchroniser maintenant »**. La première fois, le
  fichier commun est créé dans ce dossier.
- **Sur un téléphone Android** : **« Choisir le fichier et mettre à jour »** (le fichier commun,
  dans OneDrive), puis **« Envoyer vers OneDrive… »** et ranger le fichier dans le dossier
  partagé (ou « Enregistrer sur le téléphone », puis le déplacer). Au tour suivant, le PC
  réunit ce fichier avec le sien.
- **Sur un iPhone** : **« Choisir le fichier et mettre à jour »** (Fichiers → OneDrive), puis
  **« Enregistrer le fichier commun »** au même endroit en **remplaçant** l'ancien.
- Rien ne passe par l'e-mail ; la version la plus récente de chaque rapport est gardée, sans
  doublon. Vos **réglages ne sont jamais vidés** par l'autre appareil.
- Le fichier commun reste **léger** : il ne transporte les photos que tant que l'autre appareil
  ne les a pas. Ce n'est donc **pas une sauvegarde** (voir § 5). Sur un **nouvel appareil**,
  les rapports arrivent d'abord, leurs photos au tour suivant : synchronisez l'ancien
  appareil, puis de nouveau le nouveau.

## 5. Précautions

- Ne pas faire **« Effacer les données »** sur ce site (Chrome → Paramètres du site) : cela
  viderait la liste importée et les rapports. Si cela arrive : réimporter le fichier de la liste.
- Mettre l'application à jour = **rouvrir l'application avec du réseau** (elle vérifie la
  nouvelle version au lancement et la recharge si besoin) ; la liste clients importée et les
  rapports enregistrés sont conservés. Le **n° de version** en cours figure dans
  ☰ → *Mode d'emploi*, tout en bas.
- **Sauvegarde** : ☰ → *Exporter la sauvegarde*, régulièrement (tous les rapports avec leurs
  photos). À l'import, un rapport plus récent sur le téléphone n'est pas remplacé, et vos
  réglages ne sont repris qu'avec votre accord.
- Aucune donnée client n'est envoyée à un serveur : rapports et listes restent dans les
  téléphones, les mails partent du compte mail du technicien. Deux options, désactivées au
  départ, envoient du texte à un service extérieur quand vous les activez : le correcteur
  complet (LanguageTool) et la traduction en ligne des commentaires (MyMemory).

## 6. En cas de souci

- **Aucune proposition de client** : la liste n'est pas chargée (revoir § 3).
- **L'adresse ne s'ouvre pas** : vérifier la connexion (Chrome « Actualiser ») ; l'application
  installée, elle, fonctionne hors connexion.
- **Le mail ne part pas** : la création du rapport est bonne, choisir Gmail / Outlook dans la
  fenêtre de partage, ou réessayer avec du réseau ; le PDF est disponible dans l'application.
- **La version traduite n'est pas complète** (commentaires restés en français) : l'écran
  d'envoi le signale et dit combien de textes sont traduits. Sur un téléphone, les
  commentaires ne sont traduits que si *Réglages → Traduction du rapport → service en ligne*
  est activé, avec du réseau ; le service gratuit est limité à environ 5 000 caractères par
  jour. Les libellés du rapport sont de toute façon traduits.
- **L'application est restée sur l'ancienne version** (pas de nouveauté affichée) : comparer
  le n° de version de ☰ → *Mode d'emploi* avec celui annoncé par le responsable. Si le
  téléphone est en retard : rouvrir l'application **avec du réseau**, la fermer, la rouvrir
  (après une mise en ligne, un téléphone peut demander ces deux ouvertures ; ensuite la
  nouvelle version est prise au lancement). En dernier recours, dans Chrome :
  Paramètres → Confidentialité → **Effacer les données de navigation** → cocher
  **« Données des sites »** : ⚠️ cela vide aussi la liste clients importée et les rapports —
  réimporter la liste (§ 3) et ressaisir vos informations après.
