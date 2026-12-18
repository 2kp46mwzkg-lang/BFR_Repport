/* =========================================================================
   traduction.js — Traduction du rapport dans la langue du client
   -------------------------------------------------------------------------
   • Les libellés du rapport (titres, tableaux, mentions, pied de page) sont
     traduits par les packs de langue embarqués (langues.js) : toujours
     disponibles, hors connexion.

   • Les textes SAISIS par le technicien (objet, actions, observations,
     synthèse) sont traduits, selon l'appareil :
       - par le traducteur intégré de Chrome (API « Translator ») quand
         l'appareil l'a : la langue se télécharge une fois, puis tout se fait
         dans l'appareil, même hors connexion ;
       - sinon par un service en ligne (MyMemory), SEULEMENT si le réglage
         « Traduction en ligne » est activé : les textes saisis lui sont alors
         envoyés (client, contact, lieu, machine et n° de série masqués) ;
       - sinon ils restent en français, et l'application le dit.
     Le moteur embarqué (bergamot-engine.js) ne sert que si son modèle est déjà
     dans l'appareil : l'application ne le télécharge pas.

     Le résultat dit toujours combien de textes ont RÉELLEMENT été traduits
     (avant : « version bilingue prête » même quand le service n'avait rien rendu).
   ========================================================================= */
(function (global) {
  'use strict';

  const SRC = 'fr';

  function api() {
    if (typeof global.Translator !== 'undefined' && global.Translator && global.Translator.create) {
      return { type: 'moderne', obj: global.Translator };
    }
    if (global.ai && global.ai.translator && global.ai.translator.create) {
      return { type: 'moderne', obj: global.ai.translator };
    }
    if (global.translation && global.translation.createTranslator) {
      return { type: 'ancienne', obj: global.translation };
    }
    return null;
  }

  function bergamot() {
    if (typeof global.BergamotEngine !== 'undefined' && global.BergamotEngine && global.BergamotEngine.isSupported()) {
      return global.BergamotEngine;
    }
    return null;
  }

  /* ---------- Service en ligne (MyMemory) ----------
     Une requête par morceau de 450 caractères au plus (le service refuse au-delà de
     500 octets). Renvoie { texte, ok, motif } : ok seulement si CHAQUE morceau a reçu une
     vraie traduction (réponse 200, pas un message d'erreur ou de quota du service). */
  const LIMITE_MORCEAU = 450;
  function morceaux(ligne) {
    if (ligne.length <= LIMITE_MORCEAU) return [ligne];
    const out = [];
    let reste = ligne;
    while (reste.length > LIMITE_MORCEAU) {
      const zone = reste.slice(0, LIMITE_MORCEAU);
      let k = Math.max(zone.lastIndexOf('. '), zone.lastIndexOf('; '), zone.lastIndexOf(' : '));
      if (k < 120) k = zone.lastIndexOf(', ');
      if (k < 120) k = zone.lastIndexOf(' ');
      if (k < 1) k = LIMITE_MORCEAU - 1;
      out.push(reste.slice(0, k + 1));
      reste = reste.slice(k + 1);
    }
    if (reste) out.push(reste);
    return out;
  }
  async function demanderEnLigne(texte, codeCible) {
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(texte) + '&langpair=' + SRC + '|' + encodeURIComponent(codeCible);
    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    try {
      const rep = await fetch(url, { mode: 'cors', signal: controller ? controller.signal : undefined });
      if (rep.status === 429) return { ok: false, motif: 'quota' };
      if (!rep.ok) return { ok: false, motif: 'service' };
      const json = await rep.json();
      const t = json && json.responseData && json.responseData.translatedText;
      const statut = json ? String(json.responseStatus) : '';
      if (statut === '429' || /^MYMEMORY WARNING|USED ALL AVAILABLE FREE TRANSLATIONS/i.test(String(t || ''))) return { ok: false, motif: 'quota' };
      if (statut !== '200' || !t || /^(QUERY LENGTH LIMIT|INVALID |PLEASE SELECT|NO QUERY SPECIFIED)/i.test(String(t))) return { ok: false, motif: 'service' };
      return { ok: true, texte: String(t) };
    } catch (e) {
      return { ok: false, motif: 'reseau' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  async function traduireTexteEnLigne(texte, codeCible, entites) {
    if (!texte || typeof texte !== 'string' || !texte.trim()) return { texte: texte, ok: true };
    const brut = texte.trim();
    const G = typeof global.GlossaireBFR !== 'undefined' ? global.GlossaireBFR : null;

    let proteges = { texte: brut, tags: [] };
    if (G && G.proteger) {
      proteges = G.proteger(brut, entites || []);
    }

    const lignes = proteges.texte.split('\n');
    const tradLignes = [];
    for (let i = 0; i < lignes.length; i++) {
      const ligne = lignes[i];
      if (!ligne.trim()) { tradLignes.push(ligne); continue; }
      const parts = morceaux(ligne), sorties = [];
      for (let k = 0; k < parts.length; k++) {
        const r = await demanderEnLigne(parts[k], codeCible);
        if (!r.ok) return { texte: texte, ok: false, motif: r.motif };     // texte laissé en français, en entier
        sorties.push(r.texte);
      }
      tradLignes.push(sorties.join(' ').replace(/ {2,}/g, ' '));
    }

    let resultat = tradLignes.join('\n');
    if (G && G.restaurer) {
      resultat = G.restaurer(resultat, proteges.tags);
    }
    if (G && G.affiner) {
      resultat = G.affiner(resultat, codeCible);
    }
    return { texte: resultat, ok: true };
  }
  /* Noms à ne pas envoyer au service en ligne : ils sont masqués avant l'envoi. */
  function entitesDe(i) {
    const entites = [];
    if (i.client) ['nom', 'contact', 'lieu'].forEach(function (k) { if (i.client[k]) entites.push(i.client[k]); });
    if (i.machine) ['designation', 'serie'].forEach(function (k) { if (i.machine[k]) entites.push(i.machine[k]); });
    (i.machines || []).forEach(function (m) {
      if (m.designation) entites.push(m.designation);
      if (m.serie) entites.push(m.serie);
    });
    return entites;
  }

  const Traduction = {
    /* Réglage « Traduction en ligne » (désactivé par défaut) : posé par l'application. */
    enLigne: false,
    configurer: function (o) { this.enLigne = !!(o && o.enLigne); return this; },

    /* ---------- Type de moteur actif ----------------------------------- */
    /* 'chrome' : traducteur intégré de l'appareil ; 'enligne' : service extérieur
       (réglage activé) ; null : les commentaires ne peuvent pas être traduits. */
    moteur: function () {
      if (api()) return 'chrome';
      if (this.enLigne) return 'enligne';
      return null;
    },
    /* L'appareil a-t-il son propre traducteur (aucun texte n'en sort) ? */
    integre: function () { return !!api(); },

    /* ---------- Disponibilité ------------------------------------------- */
    utilisable: function () {
      return !!this.moteur();
    },

    explication: function () {
      if (!this.utilisable()) {
        return "Sur cet appareil, les commentaires ne sont pas traduits automatiquement : les libellés du rapport seront traduits, les commentaires resteront en français.";
      }
      return '';
    },

    /* État du modèle de langue : 'available', 'downloadable', 'downloading',
       'unavailable' ou 'inconnu' */
    etatModele: function (code) {
      const a = api();
      if (a) {
        const p = a.type === 'moderne'
          ? a.obj.availability({ sourceLanguage: SRC, targetLanguage: code })
          : a.obj.canTranslate({ sourceLanguage: SRC, targetLanguage: code });
        return Promise.resolve(p).then(function (r) {
          return r === 'readily' ? 'available' : (r === 'after-download' ? 'downloadable' : (r === 'no' ? 'unavailable' : r));
        }).catch(function () { return 'unavailable'; });
      }

      return Promise.resolve('inconnu');
    },

    /* ---------- Préparation du traducteur ------------------------------- */
    /* Télécharge le modèle et l'enregistre de manière persistante
       (une seule fois par langue sur le téléphone). */
    pret: async function (code, surEtat) {
      const a = api();
      if (a) {
        if (this._code === code && this._moteur) return { ok: true };
        this.fermer();

        const suivi = function (m) {
          if (!m || !m.addEventListener || !surEtat) return;
          m.addEventListener('downloadprogress', function (e) {
            const pct = e.total ? Math.round(e.loaded / e.total * 100) : Math.round((e.loaded || 0) * 100);
            surEtat({ etape: 'telechargement', pct: Math.max(0, Math.min(100, pct)) });
          });
        };
        try {
          const moteur = a.type === 'moderne'
            ? await a.obj.create({ sourceLanguage: SRC, targetLanguage: code, monitor: suivi })
            : await a.obj.createTranslator({ sourceLanguage: SRC, targetLanguage: code, monitor: suivi });
          this._moteur = moteur;
          this._code = code;
          this._cache = this._cache || {};
          return { ok: true };
        } catch (e) {
          const msg = (e && e.message) ? e.message : String(e);
          return { ok: false, motif: /download|fetch|network|réseau/i.test(msg) ? 'modele' : 'refus', detail: msg };
        }
      }

      /* Pas de traducteur dans l'appareil : rien à télécharger. Avant, cette fonction
         répondait « prêt » sans rien préparer, et l'écran annonçait une traduction
         « même sans réseau ». */
      if (this.enLigne) return { ok: true, source: 'en_ligne' };
      return { ok: false, motif: 'enligne_desactive' };
    },

    fermer: function () {
      if (this._moteur && this._moteur.destroy) {
        try { this._moteur.destroy(); } catch (e) {}
      }
      this._moteur = null;
      this._code = null;
    },

    /* ---------- Traduction d'un texte unique ---------------------------- */
    texte: async function (txt, code, surEtat, entites) {
      const brut = String(txt == null ? '' : txt);
      if (!brut.trim()) return brut;

      const a = api();
      if (a) {
        const res = await this.pret(code, surEtat);
        if (!res.ok) throw new Error(res.motif);
        this._cache = this._cache || {};
        const cleTexte = code + '\u0000' + brut;
        if (this._cache[cleTexte]) return this._cache[cleTexte];

        const lignes = brut.split('\n');
        const sorties = [];
        for (let i = 0; i < lignes.length; i++) {
          const l = lignes[i];
          if (!l.trim()) { sorties.push(l); continue; }
          const cleLigne = code + '\u0000' + l;
          if (this._cache[cleLigne]) { sorties.push(this._cache[cleLigne]); continue; }
          let t;
          try {
            t = await this._moteur.translate(l);
          } catch (e) {
            // une ligne refusée par le traducteur : le texte entier est compté « non traduit »
            throw new Error('modele');
          }
          this._cache[cleLigne] = t;
          sorties.push(t);
        }
        const resultat = sorties.join('\n');
        this._cache[cleTexte] = resultat;
        return resultat;
      }

      if (this.enLigne) {
        this._cache = this._cache || {};
        const cleTexte = code + '\u0000' + brut;
        if (this._cache[cleTexte]) return this._cache[cleTexte];
        const r = await traduireTexteEnLigne(brut, code, entites);
        if (!r.ok) throw new Error(r.motif || 'service');
        this._cache[cleTexte] = r.texte;
        return r.texte;
      }

      throw new Error('indisponible');
    },

    /* ---------- Champs du rapport à traduire ---------------------------- */
    /* Objet, travaux, synthèse, annotations des évènements et légendes.
       Ne sont JAMAIS traduits : nom du client, adresses, contacts, machine,
       n° de série, dates, heures et données de signature (données du terrain). */
    champs: function (i) {
      const taches = [];
      const ajouter = function (obj, champ, etiquette) {
        if (obj && typeof obj[champ] === 'string' && obj[champ].trim()) {
          taches.push({ obj: obj, champ: champ, etiquette: etiquette, texte: obj[champ] });
        }
      };
      ajouter(i, 'objet', "Objet / demande");
      ajouter(i, 'actions', 'Travaux réalisés');
      ajouter(i, 'aPrevoir', 'Travaux à prévoir');
      ajouter(i, 'resumeTechnicien', 'Synthèse');
      (i.evenements || []).forEach(function (ev, k) {
        ajouter(ev, 'texte', 'Évènement ' + (k + 1));
        (ev.photos || []).forEach(function (ph) { ajouter(ph, 'legende', 'Légende de photo'); });
        /* Formation : intitulé, points et documents écrits à la main. Les libellés
           proposés par l'appli sont traduits par le pack de langue (langues.js). */
        const f = ev.nature === 'formation' && ev.formation;
        if (f) {
          const R = global.Report || {};
          // sujet écrit à la main (les sujets choisis dans la liste sont traduits par le pack de langue)
          if ((R.INTITULES_FORMATION || []).indexOf(f.intitule) < 0) ajouter(f, 'intitule', 'Sujet de formation');
          (f.points || []).forEach(function (pt) {
            if (pt && !(R.POINTS_FORMATION || []).some(function (x) { return x.id === pt.id; })) ajouter(pt, 'libelle', 'Point de formation');
          });
          ajouter(f, 'autresDocuments', 'Documents remis');
        }
        /* Demande du client : la désignation des pièces demandées (le demandeur et les
           références ne se traduisent pas). */
        if (ev.nature === 'demande' && ev.demande) {
          (ev.demande.pieces || []).forEach(function (p, n) { if (p && p.denomination) ajouter(p, 'denomination', 'Pièce demandée ' + (n + 1)); });
        }
      });
      (i.photosLibres || []).forEach(function (ph) { ajouter(ph, 'legende', 'Légende de photo'); });
      (i.pieces || []).forEach(function (p, k) {
        if (p.denomination) ajouter(p, 'denomination', 'Pièce ' + (k + 1));
      });
      (i.jours || []).forEach(function (j, k) {
        if (j.description) ajouter(j, 'description', 'Journée ' + (k + 1));
        else if (j.activite) ajouter(j, 'activite', 'Journée ' + (k + 1));
      });
      return taches;
    },

    /* ---------- Traduction complète d'un rapport ------------------------ */
    /* Renvoie une COPIE du rapport : le rapport français n'est jamais modifié.
       { ok, rapport, nb, erreurs } ou { ok:false, motif }. */
    rapport: async function (i, code, surEtat) {
      const taches = this.champs(i);
      if (!this.utilisable()) {
        return { ok: false, motif: 'indisponible', taches: taches.length };
      }

      const copie = Object.assign({}, i, {
        evenements: (i.evenements || []).map(function (ev) {
          const copieEv = Object.assign({}, ev, { photos: (ev.photos || []).map(function (ph) { return Object.assign({}, ph); }) });
          if (ev.formation) {
            copieEv.formation = Object.assign({}, ev.formation, {
              points: (ev.formation.points || []).map(function (pt) { return Object.assign({}, pt); })
            });
          }
          if (ev.demande) {
            copieEv.demande = Object.assign({}, ev.demande, {
              pieces: (ev.demande.pieces || []).map(function (p) { return Object.assign({}, p); })
            });
          }
          return copieEv;
        }),
        photosLibres: (i.photosLibres || []).map(function (ph) { return Object.assign({}, ph); }),
        pieces: (i.pieces || []).map(function (p) { return Object.assign({}, p); }),
        machines: (i.machines || []).map(function (m) { return Object.assign({}, m); }),
        techniciens: (i.techniciens || []).map(function (t) { return Object.assign({}, t); }),
        jours: (i.jours || []).map(function (j) { return Object.assign({}, j); })
      });

      const copieTaches = this.champs(copie);
      const total = copieTaches.length;

      // Cas 1 : pas de traducteur dans l'appareil
      if (!api()) {
        if (surEtat) surEtat({ etape: 'traduction', fait: 0, total: total, pct: 0 });
        /* Modèle embarqué déjà présent dans l'appareil (l'application ne le télécharge
           pas) : traduction locale, rien ne sort. */
        const b = bergamot();
        let local = false;
        try { local = !!(b && await b.hasModel(code)); } catch (_) { local = false; }
        if (local) {
          try {
            const textes = copieTaches.map(function (t) { return t.texte; });
            const traduits = await b.traduireTextes(textes, code, surEtat);
            let nbLocal = 0;
            for (let k = 0; k < copieTaches.length; k++) {
              if (traduits[k]) { copieTaches[k].obj[copieTaches[k].champ] = traduits[k]; nbLocal++; }
            }
            if (surEtat) surEtat({ etape: 'traduction', fait: total, total: total, pct: 100 });
            return { ok: true, rapport: copie, nb: nbLocal, total: total, erreurs: total - nbLocal, moteur: 'embarque' };
          } catch (err) {
            console.warn('Traduction embarquée impossible :', err);
          }
        }
        // service en ligne : seulement si le réglage l'autorise
        if (!this.enLigne) return { ok: false, motif: 'enligne_desactive', taches: total };

        const entites = entitesDe(i);
        this._cache = this._cache || {};
        const cache = this._cache;
        let fait = 0, nb = 0, motif = '', arret = false;
        const limite = Date.now() + 45000;            // au-delà, le reste est laissé en français et compté
        /* Quatre textes à la fois : chacun est traduit en entier ou laissé en français. */
        let suivant = 0;
        const ouvrier = async function () {
          while (suivant < copieTaches.length) {
            const tache = copieTaches[suivant++];
            if (arret || Date.now() > limite) { if (!motif) motif = 'delai'; fait++; continue; }
            const cle = code + '\u0000' + tache.texte;
            let r = cache[cle] ? { ok: true, texte: cache[cle] } : await traduireTexteEnLigne(tache.texte, code, entites);
            if (r.ok) { tache.obj[tache.champ] = r.texte; cache[cle] = r.texte; nb++; }
            else { motif = motif === 'quota' ? motif : (r.motif || 'service'); if (r.motif === 'quota') arret = true; }
            fait++;
            if (surEtat) surEtat({ etape: 'traduction', etiquette: tache.etiquette, fait: fait, total: total, pct: total ? Math.round(fait / total * 100) : 100 });
          }
        };
        await Promise.all([ouvrier(), ouvrier(), ouvrier(), ouvrier()]);
        if (surEtat) surEtat({ etape: 'traduction', fait: total, total: total, pct: 100 });
        return { ok: true, rapport: copie, nb: nb, total: total, erreurs: total - nb, moteur: 'enligne', motifErreur: nb < total ? (motif || 'service') : '' };
      }

      // Cas 2 : traducteur intégré de l'appareil (Chrome)
      let fait = 0, erreurs = 0, motifErreur = '';
      if (surEtat) surEtat({ etape: 'traduction', fait: 0, total: total, pct: 0 });
      for (let k = 0; k < copieTaches.length; k++) {
        const t = copieTaches[k];
        if (surEtat) surEtat({ etape: 'traduction', etiquette: t.etiquette, fait: fait, total: total, pct: total ? Math.round(fait / total * 100) : 0 });
        try {
          t.obj[t.champ] = await this.texte(t.texte, code, surEtat);
        } catch (e) {
          erreurs++;
          motifErreur = (e && e.message) || 'modele';
        }
        fait++;
      }
      if (surEtat) surEtat({ etape: 'traduction', fait: total, total: total, pct: 100 });
      return { ok: true, rapport: copie, nb: total - erreurs, total: total, erreurs: erreurs, moteur: 'chrome', motifErreur: erreurs ? motifErreur : '' };
    }
  };

  global.Traduction = Traduction;
})(typeof window !== 'undefined' ? window : global);
