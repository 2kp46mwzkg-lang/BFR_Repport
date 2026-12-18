/* =========================================================================
   correcteur-fr.js — Vérification de base du français (règles sûres)
   -------------------------------------------------------------------------
   Sert au bouton « Corriger » : il PROPOSE des corrections que le technicien
   accepte ou ignore. Rien n'est jamais appliqué tout seul.

   Seules des règles sans ambiguïté sont gardées :
     1. Accents des termes techniques (verin -> vérin, etancheite -> étanchéité)
     2. Apostrophes oubliées (« d etancheite » -> « d'étanchéité »)
     3. Majuscule en début de texte et après un point
     4. Espaces doubles

   Les accords (pluriels, participes, infinitifs) ont été retirés : appliqués
   par motifs, ils abîmaient des phrases justes (« était à l'arrêt » devenait
   « était àée l'arrêt »). Ils relèvent du correcteur en ligne, en option.

   Les noms propres, références et nombres avec unité ne sont jamais touchés.
   ========================================================================= */
(function (global) {
  'use strict';

  /* Lettres françaises : les limites de mots « \b » ignorent les accents, d'où
     ces deux gardes utilisées partout à la place. */
  const AVANT = '(?<![A-Za-zÀ-ÖØ-öø-ÿ0-9])';
  const APRES = '(?![A-Za-zÀ-ÖØ-öø-ÿ0-9])';
  const MOT = '[A-Za-zÀ-ÖØ-öø-ÿ]+';

  /* -----------------------------------------------------------------------
     1. Accents des termes techniques.
     Uniquement des formes qui n'existent pas sans accent : « casse »,
     « abime » ou « deteriore » sont absents, car ils peuvent être un nom ou
     un verbe au présent aussi bien qu'un participe.
     ----------------------------------------------------------------------- */
  const ACCENTS_TECH = {
    'verin': 'vérin', 'verins': 'vérins',
    'etancheite': 'étanchéité', 'etancheites': 'étanchéités',
    'etanche': 'étanche', 'etanches': 'étanches',
    'mecanique': 'mécanique', 'mecaniques': 'mécaniques',
    'electrique': 'électrique', 'electriques': 'électriques',
    'reducteur': 'réducteur', 'reducteurs': 'réducteurs',
    'motoreducteur': 'motoréducteur', 'motoreducteurs': 'motoréducteurs',
    'trapezoidale': 'trapézoïdale', 'trapezoidales': 'trapézoïdales',
    'trapezoidal': 'trapézoïdal', 'trapezoidaux': 'trapézoïdaux',
    'crantee': 'crantée', 'crantees': 'crantées',
    'arret': 'arrêt', 'arrets': 'arrêts',
    'reglage': 'réglage', 'reglages': 'réglages',
    'debit': 'débit', 'debits': 'débits',
    'temperature': 'température', 'temperatures': 'températures',
    'securite': 'sécurité', 'securites': 'sécurités',
    'presence': 'présence',
    'defaut': 'défaut', 'defauts': 'défauts',
    'cable': 'câble', 'cables': 'câbles',
    'chaine': 'chaîne', 'chaines': 'chaînes',
    'piece': 'pièce', 'pieces': 'pièces',
    'echauffement': 'échauffement', 'echauffements': 'échauffements',
    'deterioree': 'détériorée', 'deteriorees': 'détériorées',
    'abimee': 'abîmée', 'abimees': 'abîmées',
    'cassee': 'cassée', 'cassees': 'cassées',
    'controle': 'contrôle', 'controles': 'contrôles',
    'reparation': 'réparation', 'reparations': 'réparations',
    'operation': 'opération', 'operations': 'opérations',
    'verification': 'vérification', 'verifications': 'vérifications',
    'precision': 'précision', 'precisions': 'précisions',
    'evenement': 'évènement', 'evenements': 'évènements',
    'deja': 'déjà', 'apres': 'après', 'tres': 'très',
    'fleche': 'flèche', 'fleches': 'flèches',
    'prevoir': 'prévoir', 'previsibles': 'prévisibles',
    'prevu': 'prévu', 'prevue': 'prévue', 'prevus': 'prévus', 'prevues': 'prévues',
    'ete': 'été'
  };

  /* Unités : un nombre suivi d'une unité est mis à l'abri tel quel. */
  const UNITES = 'mm|cm|m|km|g|kg|t|l|ml|bar|bars|°c|k|hz|khz|v|a|w|kw|nm|n|tr\\/min|rpm|h|min|s|ms|%';

  /* Abréviations après lesquelles un point ne termine pas une phrase. */
  const ABREVIATIONS = new Set([
    'env', 'réf', 'ref', 'cf', 'ex', 'tél', 'tel', 'max', 'min', 'maxi', 'mini', 'etc', 'nb', 'no', 'vol',
    'art', 'fig', 'chap', 'pp', 'mme', 'mlle', 'dr', 'st', 'ste', 'approx', 'qté', 'qte', 'sup', 'inf',
    'temp', 'pos', 'long', 'larg', 'haut', 'diam', 'ép', 'ep', 'rép', 'rep', 'obs', 'nota', 'ind', 'rev', 'vers'
  ]);

  /* Élision devant une voyelle : pour « l », « d », « j » et « qu », tout mot qui
     suit convient. Pour « c », « n », « s », « m », « t », seulement les suites
     courantes : une lettre isolée peut aussi être un repère (borne N, axe S). */
  const SUITES_ELISION = new Set([
    'est', 'était', 'etait', 'étaient', 'etaient', 'a', 'ont', 'avait', 'avaient', 'en', 'y',
    'agit', 'avère', 'avere', 'arrête', 'arrete', 'ouvre', 'allume', 'affiche', 'enclenche',
    'active', 'use', 'écoule', 'ecoule', 'effectue', 'explique', 'applique', 'appuie', 'agissait'
  ]);

  function echapper(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  const CorrecteurFR = {
    /* -----------------------------------------------------------------------
       Texte corrigé selon les règles sûres. Le texte d'origine n'est pas modifié.
       opts.estPhrase === false : libellé court (désignation de pièce), sans
       majuscule imposée.
       ----------------------------------------------------------------------- */
    corrigerTexte: function (texte, entites, opts) {
      opts = opts || {};
      if (!texte || typeof texte !== 'string') return '';
      if (texte.indexOf('\n') !== -1) {
        return texte.split(/\r?\n/).map(function (ligne) {
          return CorrecteurFR.corrigerTexte(ligne, entites, opts);
        }).join('\n');
      }
      const estPhrase = opts.estPhrase !== false;
      let res = texte.trim();
      if (!res) return '';

      // 0. Mise à l'abri de ce qui ne doit jamais changer.
      const tags = [];
      const abriter = function (m) {
        tags.push(m);
        return '\uE000' + (tags.length - 1) + '\uE001';
      };
      (entites || []).filter(function (e) {
        return e && typeof e === 'string' && e.trim().length >= 2;
      }).sort(function (a, b) { return b.length - a.length; }).forEach(function (nom) {
        res = res.replace(new RegExp(AVANT + echapper(nom.trim()) + APRES, 'gi'), abriter);
      });
      // Références techniques : PH1204D-2011-0387, 6205-2RS, CW3-1…
      res = res.replace(new RegExp(AVANT + '[A-Za-z0-9]*[0-9][A-Za-z0-9]*(?:[-_/][A-Za-z0-9]+)+' + APRES, 'g'), abriter);
      res = res.replace(new RegExp(AVANT + '[A-Z]{2,}[0-9][A-Za-z0-9]*' + APRES, 'g'), abriter);
      // Nombres avec unité : 12 mm, 0,18 mm, 81 °C, 1 450 tr/min, 15 h 00, 45 Nm
      res = res.replace(new RegExp(AVANT + '\\d[\\d\\s,.]*\\s*(?:' + UNITES + ')' + APRES, 'gi'), abriter);

      // 1. Apostrophes oubliées.
      res = res.replace(new RegExp(AVANT + '([ldjLDJ]|qu|Qu)\\s+([aeiouyéèêëàâîïôûùhAEIOUYÉÈÊ]' + MOT + ')' + APRES, 'g'),
        function (m, p1, p2, pos) {
          // Une majuscule isolée n'est une élision qu'en tête de phrase (« L etancheite… »).
          if (p1 !== p1.toLowerCase() && !/(^|[.!?]\s*)$/.test(res.slice(0, pos))) return m;
          if (/^h/i.test(p2) && !/^(?:huile|heure|heures|habitude|humidité|humidite|hydraulique|horloge|hélice|helice|homme|hommes|horaire|horaires)$/i.test(p2)) return m;
          return p1 + "'" + p2;
        });
      res = res.replace(new RegExp(AVANT + '([cnsmt])\\s+(' + MOT + ')' + APRES, 'g'), function (m, p1, p2) {
        return SUITES_ELISION.has(p2.toLowerCase()) ? p1 + "'" + p2 : m;
      });

      // 2. Accents des termes techniques.
      res = res.replace(new RegExp(MOT, 'g'), function (mot) {
        const acc = ACCENTS_TECH[mot.toLowerCase()];
        if (!acc) return mot;
        if (mot === mot.toUpperCase() && mot.length > 1) return acc.toUpperCase();
        if (mot[0] !== mot[0].toLowerCase()) return acc.charAt(0).toUpperCase() + acc.slice(1);
        return acc;
      });

      // 3. Majuscules : début du texte et début de phrase.
      if (estPhrase) {
        res = res.replace(new RegExp('(' + MOT + ')?([.?!])(\\s+)([a-zà-öø-ÿ])(' + MOT + ')?', 'g'), function (m, avant, ponct, esp, lettre, suite) {
          // « env. dix », « réf. standard » : un mot très court ou une abréviation ne finit pas la phrase.
          if (ponct === '.' && avant && (avant.length <= 3 || ABREVIATIONS.has(avant.toLowerCase()))) return m;
          if (ponct === '.' && !avant) return m;
          // « pH », « mA » : une minuscule suivie d'une majuscule est un symbole, pas un mot.
          if (suite && suite !== suite.toLowerCase()) return m;
          return (avant || '') + ponct + esp + lettre.toUpperCase() + (suite || '');
        });
        // Début du texte : « fuite… » et « c'est… » prennent la majuscule ; « pH », « mA » ou une lettre seule, non.
        const debut = new RegExp('^(' + MOT + ")(['’]" + MOT + ')?').exec(res);
        if (debut && debut[1] === debut[1].toLowerCase() && (debut[1].length >= 2 || debut[2])) {
          res = res.charAt(0).toUpperCase() + res.slice(1);
        }
      }

      // 4. Remise en place de ce qui était à l'abri.
      res = res.replace(/\uE000(\d+)\uE001/g, function (m, i) { return tags[+i]; });

      return res.replace(/[ \t]{2,}/g, ' ').trim();
    },

    /* Noms à ne jamais toucher dans un rapport : client, machines, personnes. */
    entitesDe: function (rapport) {
      const entites = [];
      if (!rapport || typeof rapport !== 'object') return entites;
      const ajouter = function (v) { if (v && typeof v === 'string') entites.push(v); };
      if (rapport.client) { ajouter(rapport.client.nom); ajouter(rapport.client.contact); ajouter(rapport.client.lieu); }
      [rapport.machine].concat(rapport.machines || []).forEach(function (m) {
        if (m) { ajouter(m.designation); ajouter(m.modele); ajouter(m.serie); }
      });
      [rapport.technicien].concat(rapport.techniciens || []).forEach(function (t) {
        if (t && typeof t === 'object') { ajouter(t.prenom); ajouter(t.nom); }
      });
      return entites;
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CorrecteurFR;
  }
  global.CorrecteurFR = CorrecteurFR;
})(typeof window !== 'undefined' ? window : global);
