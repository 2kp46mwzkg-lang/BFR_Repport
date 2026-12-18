/* =========================================================================
   app.js — Application terrain « Rapport d'intervention »
   Écran unique, pensé pour aller vite :
     • un chrono à démarrer / mettre en pause / terminer (heures sur site)
     • un gros bouton « Ajouter un évènement » (l'assistant gère tout)
     • la signature du client après le point de fin d'intervention
     • « Soumettre le rapport » : PDF + Word envoyés au client et au SAV
   ========================================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = (p) => (p || 'i') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // date locale AAAA-MM-JJ (aujourd'hui, ou la date donnée)
  const todayISO = (quand) => { const d = quand || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };

  function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o); }
  function setPath(o, p, v) {
    const parts = p.split('.'); let c = o;
    for (let i = 0; i < parts.length - 1; i++) { if (c[parts[i]] == null) c[parts[i]] = {}; c = c[parts[i]]; }
    c[parts[parts.length - 1]] = v;
    if (typeof R !== 'undefined' && o === R) {
      if (p === 'machine.designation' && R.machines && R.machines[0]) R.machines[0].designation = v;
      if (p === 'machine.modele' && R.machines && R.machines[0]) R.machines[0].modele = v;
      if (p === 'machine.serie' && R.machines && R.machines[0]) R.machines[0].serie = v;
      if (p === 'technicien' && R.techniciens && R.techniciens[0]) R.techniciens[0].nom = v;
    }
  }

  const Store = (function () {
    let ok = true;
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); } catch (e) {
      /* Mémoire locale pleine au dernier octet : la lecture marche encore, seules les
         écritures échouent (elles le signalent une à une). Avant, l'appli se croyait sans
         mémoire locale et s'ouvrait vide, réglages et rapport en cours ignorés. */
      const plein = /quota/i.test(String((e && e.name) || '') + ' ' + String((e && e.message) || '')) || (e && e.code === 22);
      // (mémoire refusée d'emblée, vide : navigation privée de vieux navigateurs — on reste en mode aperçu)
      try { localStorage.getItem('sav3.settings'); ok = !!plein && localStorage.length > 0; } catch (e2) { ok = false; }
    }
    const mem = {};
    return {
      ok: ok,
      get(k, def) { try { const v = ok ? localStorage.getItem(k) : mem[k]; return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
      set(k, v) {
        try {
          const s = JSON.stringify(v);
          if (ok) localStorage.setItem(k, s); else mem[k] = s;
          if (k === 'sav3.settings') marquerReglages(v);
          return true;
        } catch (e) { return false; }
      }
    };
  })();

  let toastTimer;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2600);
  }
  /* Boîtes de dialogue intégrées à la page. confirm(), alert() et prompt() du
     navigateur sont bloqués dans certains cadres (artefact Claude : confirm()
     y répond toujours « non ») ; elles sont donc remplacées partout par ces
     versions asynchrones : confirmer() -> Promise<bool>, saisir() -> Promise<texte|null>,
     informer() -> Promise. */
  const Dialogue = (function () {
    function ouvrir(message, o) {
      return new Promise(function (resolve) {
        const fond = document.createElement('div');
        fond.className = 'dlg-fond';
        fond.innerHTML = '<div class="dlg" role="dialog" aria-modal="true"><p class="dlg-msg"></p>' +
          (o.saisie ? '<input type="text" class="dlg-input" id="dlgSaisie" autocomplete="off">' : '') +
          '<div class="dlg-btns">' +
          (o.annuler ? '<button type="button" class="btn grey" data-r="non"></button>' : '') +
          '<button type="button" class="btn' + (o.danger ? ' danger' : '') + '" data-r="oui"></button></div></div>';
        fond.querySelector('.dlg-msg').textContent = message;
        fond.querySelector('[data-r="oui"]').textContent = o.ok;
        if (o.annuler) fond.querySelector('[data-r="non"]').textContent = o.annuler;
        const champ = fond.querySelector('#dlgSaisie');
        function fin(oui) {
          document.removeEventListener('keydown', clavier, true);
          fond.remove();
          resolve(o.saisie ? (oui ? champ.value : null) : oui);
        }
        function clavier(e) {
          if (e.key === 'Escape') { e.preventDefault(); fin(false); }
          else if (e.key === 'Enter' && champ) { e.preventDefault(); fin(true); }
        }
        fond.addEventListener('click', function (e) {
          const b = e.target.closest('[data-r]');
          if (b) fin(b.dataset.r === 'oui');
          else if (e.target === fond && o.annuler) fin(false);
        });
        document.addEventListener('keydown', clavier, true);
        document.body.appendChild(fond);
        setTimeout(function () { (champ || fond.querySelector('[data-r="oui"]')).focus(); }, 30);
      });
    }
    /* Plusieurs réponses possibles : choisir(message, [{ v, t, secondaire }]) -> Promise<v | null>
       (null : fenêtre fermée sans répondre). */
    function choisir(message, choix) {
      return new Promise(function (resolve) {
        const fond = document.createElement('div');
        fond.className = 'dlg-fond';
        fond.innerHTML = '<div class="dlg" role="dialog" aria-modal="true"><p class="dlg-msg"></p><div class="dlg-btns dlg-choix"></div></div>';
        fond.querySelector('.dlg-msg').textContent = message;
        const zone = fond.querySelector('.dlg-btns');
        choix.forEach(function (c, k) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn' + (c.secondaire ? ' grey' : ''); b.dataset.c = String(k); b.textContent = c.t;
          if (!k) b.dataset.r = 'oui';
          zone.appendChild(b);
        });
        function fin(v) { document.removeEventListener('keydown', clavier, true); fond.remove(); resolve(v); }
        function clavier(e) { if (e.key === 'Escape') { e.preventDefault(); fin(null); } }
        fond.addEventListener('click', function (e) {
          const b = e.target.closest('[data-c]');
          if (b) fin(choix[+b.dataset.c].v); else if (e.target === fond) fin(null);
        });
        document.addEventListener('keydown', clavier, true);
        document.body.appendChild(fond);
      });
    }
    return {
      choisir: choisir,
      confirmer: function (message, opts) {
        opts = opts || {};
        return ouvrir(message, { ok: opts.ok || 'Confirmer', annuler: opts.annuler || 'Annuler', danger: !!opts.danger });
      },
      saisir: function (message, opts) {
        opts = opts || {};
        return ouvrir(message, { ok: opts.ok || 'Valider', annuler: 'Annuler', saisie: true });
      },
      informer: function (message) { return ouvrir(message, { ok: 'OK' }); }
    };
  })();
  if (typeof window !== 'undefined') window.Dialogue = Dialogue;

  function vibrate(ms) { if (navigator.vibrate) try { navigator.vibrate(ms || 12); } catch (e) {} }
  const pad2 = (n) => ('0' + n).slice(-2);
  const ICO = (typeof window !== 'undefined' && window.ICO) || (typeof global !== 'undefined' && global.ICO) || {};

  /* ===================== Réglages ===================================== */
  /* Rôle de l'appareil (Réglages) :
     - technicien : il réalise les interventions et envoie les rapports ;
     - responsable SAV : il prépare les fiches d'intervention et les envoie aux
       techniciens par un lien. Ses fiches sont rangées à part (« sav3.fiche » et
       « sav3.fiches »), jamais mêlées aux rapports ; changer de rôle recharge l'appli. */
  const RSAV = (function () { const s = Store.get('sav3.settings', {}); return !!(s && s.role === 'rsav'); })();
  const K = { settings: 'sav3.settings',
    rapport: RSAV ? 'sav3.fiche' : 'sav3.rapport', rapports: RSAV ? 'sav3.fiches' : 'sav3.rapports' };

  /* Participants des formations d'un rapport (émargement). */
  function participantsDe(r) {
    const out = [];
    ((r && r.evenements) || []).forEach(function (ev) {
      if (ev && ev.nature === 'formation' && ev.formation && Array.isArray(ev.formation.participants)) {
        ev.formation.participants.forEach(function (pa) { if (pa) out.push(pa); });
      }
    });
    return out;
  }
  /* Copie d'un évènement sans les signatures de ses participants (celles pour
     lesquelles retirer(pa) répond oui) : elles restent dans la base photos. */
  function sansSignaturesParticipants(ev, retirer) {
    if (!ev || ev.nature !== 'formation' || !ev.formation || !Array.isArray(ev.formation.participants)) return ev;
    return Object.assign({}, ev, { formation: Object.assign({}, ev.formation, {
      participants: ev.formation.participants.map(pa => (pa && pa.signature && (!retirer || retirer(pa)))
        ? Object.assign({}, pa, { signature: '' }) : pa)
    }) });
  }

  /* ===================== Base de données locale (IndexedDB) ===================== */
  /* IndexedDB permet de stocker l'intégralité des rapports et de toutes leurs photos
     sans la limite de 5 Mo du localStorage (pratiquement illimité sur Android).
     En cas d'absence d'IndexedDB (ex. tests unitaires Node.js ou navigation privée),
     un repli automatique en mémoire et localStorage est assuré. */
  const RapportDB = (function () {
    const DB_NAME = 'bfr_sav_v3';
    const DB_VERSION = 1;
    const STORE_RAPPORTS = 'rapports';
    const STORE_PHOTOS = 'photos';

    const memRapports = new Map();
    const memPhotos = new Map();

    function estDispo() {
      return typeof window !== 'undefined' && !!window.indexedDB;
    }

    let dbPromise = null;
    let ouverte = false;   // base réellement ouverte (et non simplement présente)
    let panne = false;     // l'ouverture a échoué : le localStorage reste la seule mémoire
    function ouvrirDB() {
      if (!estDispo()) return Promise.resolve(null);
      if (dbPromise) return dbPromise;
      dbPromise = new Promise(function (resolve) {
        try {
          const req = window.indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = function (e) {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_RAPPORTS)) {
              db.createObjectStore(STORE_RAPPORTS, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
              db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
            }
          };
          req.onsuccess = function (e) {
            ouverte = true;
            resolve(e.target.result);
          };
          req.onerror = function () {
            panne = true;
            resolve(null);
          };
          req.onblocked = function () { panne = true; resolve(null); };
        } catch (err) {
          panne = true;
          resolve(null);
        }
      });
      return dbPromise;
    }

    /* sansCache (synchronisation) : l'image n'est pas gardée en mémoire quand la base
       fonctionne ; sinon une première synchro de plusieurs centaines de photos les
       laissait toutes en mémoire vive. */
    async function sauverPhoto(id, dataUrl, contexte, rapportId, sansCache) {
      if (!id || !dataUrl) return false;
      const fiche = { id: id, dataUrl: dataUrl, contexte: contexte || '', rapportId: rapportId || '', maj: Date.now() };
      if (!sansCache || memPhotos.has(id)) memPhotos.set(id, fiche);
      const db = await ouvrirDB();
      if (!db) { memPhotos.set(id, fiche); return true; }
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_PHOTOS], 'readwrite');
          tx.objectStore(STORE_PHOTOS).put({
            id: id,
            dataUrl: dataUrl,
            contexte: contexte || '',
            rapportId: rapportId || '',
            maj: Date.now()
          });
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };      // mémoire de l'appareil pleine
        } catch (e) { resolve(false); }
      });
    }

    /* Retire une image de la base photos : sans cela, une signature effacée ou une photo
       de pièce supprimée revenait au lancement suivant. */
    async function supprimerPhoto(id) {
      if (!id) return false;
      memPhotos.delete(id);
      const db = await ouvrirDB();
      if (!db) return true;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_PHOTOS], 'readwrite');
          tx.objectStore(STORE_PHOTOS).delete(id);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }

    async function getPhoto(id) {
      if (!id) return null;
      if (memPhotos.has(id)) {
        const item = memPhotos.get(id);
        return typeof item === 'string' ? item : (item && item.dataUrl ? item.dataUrl : null);
      }
      const db = await ouvrirDB();
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_PHOTOS], 'readonly');
          const req = tx.objectStore(STORE_PHOTOS).get(id);
          req.onsuccess = function () {
            const res = req.result;
            if (res && res.dataUrl) {
              memPhotos.set(id, res);
              resolve(res.dataUrl);
            } else {
              resolve(null);
            }
          };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }

    /* Enregistre toutes les images du rapport dans la base photos et renvoie
       l'ensemble des identifiants réellement enregistrés. */
    async function sauverPhotosDeRapport(rapport, sansCache) {
      if (!rapport) return new Set();
      const taches = [];
      const garder = (id, dataUrl, ctx) => taches.push(sauverPhoto(id, dataUrl, ctx, rapport.id, sansCache).then(ok => ok ? id : null, () => null));
      (rapport.evenements || []).forEach(function (ev) {
        (ev.photos || []).forEach(function (ph, idx) {
          if (ph && !ph.id) ph.id = 'p_' + (rapport.id || 'r') + '_' + (ev.id || 'e') + '_' + idx;
          if (ph && ph.id && ph.dataUrl) garder(ph.id, ph.dataUrl, 'evenement');
        });
      });
      (rapport.photosLibres || []).forEach(function (ph, idx) {
        if (ph && !ph.id) ph.id = 'phl_' + (rapport.id || 'r') + '_' + idx;
        if (ph && ph.id && ph.dataUrl) garder(ph.id, ph.dataUrl, 'photosLibres');
      });
      (rapport.pieces || []).forEach(function (pc) {
        if (pc && pc.id && pc.photo) garder('pc_' + pc.id, pc.photo, 'piece');
      });
      participantsDe(rapport).forEach(function (pa) {
        if (pa.id && pa.signature) garder('sigp_' + pa.id, pa.signature, 'signatureParticipant');
      });
      if (rapport.signatureClient && rapport.signatureClient.dataUrl) {
        sauverPhoto('sig_client_' + rapport.id, rapport.signatureClient.dataUrl, 'signatureClient', rapport.id, sansCache);
      }
      if (rapport.signatureTech && rapport.signatureTech.dataUrl) {
        sauverPhoto('sig_tech_' + rapport.id, rapport.signatureTech.dataUrl, 'signatureTech', rapport.id, sansCache);
      }
      const ids = await Promise.all(taches);
      return new Set(ids.filter(Boolean));
    }

    /* Copie du rapport sans les images déjà en sécurité dans la base photos :
       l'enregistrement du rapport reste léger (liste rapide, moins de mémoire). */
    function alleger(r, enregistrees) {
      const sans = (ph) => (ph && ph.id && ph.dataUrl && enregistrees.has(ph.id)) ? Object.assign({}, ph, { dataUrl: '' }) : ph;
      const o = Object.assign({}, r);
      o.evenements = (r.evenements || []).map(ev => sansSignaturesParticipants(
        Object.assign({}, ev, { photos: (ev.photos || []).map(sans) }), (pa) => pa.signeA && enregistrees.has('sigp_' + pa.id)));
      o.photosLibres = (r.photosLibres || []).map(sans);
      o.pieces = (r.pieces || []).map(pc => (pc && pc.id && pc.photo && enregistrees.has('pc_' + pc.id)) ? Object.assign({}, pc, { photo: '' }) : pc);
      return o;
    }

    /* Liste « à plat » des emplacements d'images d'un rapport : [{ id, lire(), ecrire(v) }].
       Sert à ne JAMAIS remplacer une image enregistrée par une version vide. */
    function emplacementsImages(r) {
      const out = [];
      (r.evenements || []).forEach(function (ev) {
        (ev.photos || []).forEach(function (ph) {
          if (ph) out.push({ id: ph.id, lire: () => ph.dataUrl, ecrire: (v) => { ph.dataUrl = v; } });
        });
      });
      (r.photosLibres || []).forEach(function (ph) {
        if (ph) out.push({ id: ph.id, lire: () => ph.dataUrl, ecrire: (v) => { ph.dataUrl = v; } });
      });
      (r.pieces || []).forEach(function (pc) {
        // une pièce sans photo est normale : on ne la compte comme « manquante » que si
        // elle en avait une (champ présent)
        // (photo: '' = image rangée dans la base ; photo: null = pas de photo, ou photo retirée)
        if (pc && pc.id && (pc.photo || pc.photo === '')) out.push({ id: 'pc_' + pc.id, lire: () => pc.photo, ecrire: (v) => { pc.photo = v; } });
      });
      // signatures des participants à une formation (émargement) : celles recueillies
      participantsDe(r).forEach(function (pa) {
        if (pa.id && pa.signeA) out.push({ id: 'sigp_' + pa.id, lire: () => pa.signature, ecrire: (v) => { pa.signature = v; } });
      });
      // signatures : seulement si elles ont été recueillies (date renseignée)
      if (r.signatureClient && r.signatureClient.date) out.push({ id: 'sig_client_' + r.id, lire: () => r.signatureClient.dataUrl, ecrire: (v) => { r.signatureClient.dataUrl = v; } });
      if (r.signatureTech && r.signatureTech.date) out.push({ id: 'sig_tech_' + r.id, lire: () => r.signatureTech.dataUrl, ecrire: (v) => { r.signatureTech.dataUrl = v; } });
      return out;
    }

    function lireRapportBrut(db, id) {
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_RAPPORTS], 'readonly');
          const req = tx.objectStore(STORE_RAPPORTS).get(id);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }

    /* opts.leger (synchronisation) : seules les images présentes dans `rapport` sont
       écrites ; celles déjà rangées dans la base photos n'y sont ni relues ni réécrites. */
    async function sauverRapport(rapport, opts) {
      if (!rapport || !rapport.id) return false;
      const modeLeger = !!(opts && opts.leger);
      // Identifiants des photos attribués AVANT la copie : la copie enregistrée et la
      // base photos partagent ainsi les mêmes clés (avant, la copie partait sans id).
      attribuerIds(rapport);
      const copie = JSON.parse(JSON.stringify(rapport));
      if (!modeLeger) memRapports.set(rapport.id, copie);
      const db = await ouvrirDB();
      if (!db) { memRapports.set(rapport.id, copie); await sauverPhotosDeRapport(copie); return true; }
      if (modeLeger) memRapports.delete(rapport.id);
      // Garde-fou : une image absente de la copie (version « allégée » du localStorage,
      // sauvegarde incomplète…) est reprise de la base photos ou de l'enregistrement
      // existant, au lieu d'écraser l'image déjà conservée.
      const manquants = emplacementsImages(copie).filter(e => !e.lire());
      if (manquants.length) {
        const ancien = await lireRapportBrut(db, copie.id);
        const parId = {};
        if (ancien) emplacementsImages(ancien).forEach(e => { if (e.id && e.lire()) parId[e.id] = e.lire(); });
        for (const e of manquants) {
          let v = e.id ? parId[e.id] : null;
          if (!v && e.id && !modeLeger) v = await getPhoto(e.id);
          if (v) e.ecrire(v);
        }
      }
      const enregistrees = await sauverPhotosDeRapport(copie, modeLeger);
      const leger = alleger(copie, enregistrees);
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_RAPPORTS], 'readwrite');
          tx.objectStore(STORE_RAPPORTS).put(leger);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }

    function attribuerIds(rapport) {
      (rapport.evenements || []).forEach(function (ev) {
        (ev.photos || []).forEach(function (ph, idx) {
          if (ph && !ph.id) ph.id = 'p_' + (rapport.id || 'r') + '_' + (ev.id || 'e') + '_' + idx;
        });
      });
      (rapport.photosLibres || []).forEach(function (ph, idx) {
        if (ph && !ph.id) ph.id = 'phl_' + (rapport.id || 'r') + '_' + idx;
      });
    }

    /* Nombre d'images annoncées par le rapport mais introuvables sur ce téléphone
       (rapports enregistrés par une ancienne version, qui ne gardait pas les photos
       dans l'historique). */
    function imagesManquantes(r) {
      let n = 0;
      (r.evenements || []).forEach(ev => (ev.photos || []).forEach(ph => { if (ph && !ph.dataUrl) n++; }));
      (r.photosLibres || []).forEach(ph => { if (ph && !ph.dataUrl) n++; });
      return n;
    }

    async function getRapport(id) {
      if (!id) return null;
      let r = null;
      const db = await ouvrirDB();
      if (db) {
        r = await new Promise(function (resolve) {
          try {
            const tx = db.transaction([STORE_RAPPORTS], 'readonly');
            const req = tx.objectStore(STORE_RAPPORTS).get(id);
            req.onsuccess = function () { resolve(req.result || null); };
            req.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        });
      }
      if (!r && memRapports.has(id)) {
        r = JSON.parse(JSON.stringify(memRapports.get(id)));
      }
      if (r) {
        await restaurerPhotos(r);
      }
      return r;
    }

    async function tousLesRapports() {
      let liste = [];
      const db = await ouvrirDB();
      if (db) {
        liste = await new Promise(function (resolve) {
          try {
            const tx = db.transaction([STORE_RAPPORTS], 'readonly');
            const req = tx.objectStore(STORE_RAPPORTS).getAll();
            req.onsuccess = function () { resolve(req.result || []); };
            req.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        });
      }
      if (!liste || !liste.length) {
        liste = Array.from(memRapports.values()).map(r => JSON.parse(JSON.stringify(r)));
      }
      for (const r of liste) {
        await restaurerPhotos(r);
      }
      return liste;
    }

    /* Enregistrements tels qu'ils sont rangés : légers, les images restent dans la base
       photos. La synchronisation ne charge ainsi que les images à transmettre. */
    async function rapportsLegers() {
      let liste = [];
      const db = await ouvrirDB();
      if (db) {
        liste = await new Promise(function (resolve) {
          try {
            const req = db.transaction([STORE_RAPPORTS], 'readonly').objectStore(STORE_RAPPORTS).getAll();
            req.onsuccess = function () { resolve(req.result || []); };
            req.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        });
      }
      if (!liste || !liste.length) liste = Array.from(memRapports.values()).map(r => JSON.parse(JSON.stringify(r)));
      return liste;
    }

    /* Identifiants des images présentes dans la base photos (sans les charger). */
    async function clesPhotos() {
      const cles = new Set(memPhotos.keys());
      const db = await ouvrirDB();
      if (!db) return cles;
      const liste = await new Promise(function (resolve) {
        try {
          const req = db.transaction([STORE_PHOTOS], 'readonly').objectStore(STORE_PHOTOS).getAllKeys();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { resolve([]); };
        } catch (e) { resolve([]); }
      });
      liste.forEach(function (k) { cles.add(k); });
      return cles;
    }

    /* Lit une image sans la garder en mémoire (getPhoto, lui, la met en cache). */
    async function lirePhoto(id) {
      if (!id) return null;
      const db = await ouvrirDB();
      if (db) {
        const v = await new Promise(function (resolve) {
          try {
            const req = db.transaction([STORE_PHOTOS], 'readonly').objectStore(STORE_PHOTOS).get(id);
            req.onsuccess = function () { resolve(req.result && req.result.dataUrl ? req.result.dataUrl : null); };
            req.onerror = function () { resolve(null); };
          } catch (e) { resolve(null); }
        });
        if (v) return v;
      }
      const m = memPhotos.get(id);
      return m ? (typeof m === 'string' ? m : (m.dataUrl || null)) : null;
    }

    /* Supprime le rapport ET ses photos (sinon la base photos grossit indéfiniment). */
    async function supprimerRapport(id) {
      if (!id) return false;
      memRapports.delete(id);
      memPhotos.forEach(function (v, k) { if (v && v.rapportId === id) memPhotos.delete(k); });
      const db = await ouvrirDB();
      if (!db) return true;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([STORE_RAPPORTS, STORE_PHOTOS], 'readwrite');
          tx.objectStore(STORE_RAPPORTS).delete(id);
          const cur = tx.objectStore(STORE_PHOTOS).openCursor();
          cur.onsuccess = function () {
            const c = cur.result;
            if (!c) return;
            if (c.value && c.value.rapportId === id) c.delete();
            c.continue();
          };
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }

    /* Identifiants des rapports présents en base (sans rien charger d'autre). */
    async function idsRapports() {
      const db = await ouvrirDB();
      if (!db) return new Set(memRapports.keys());
      return new Promise(function (resolve) {
        try {
          const rq = db.transaction([STORE_RAPPORTS], 'readonly').objectStore(STORE_RAPPORTS).getAllKeys();
          rq.onsuccess = function () { resolve(new Set(rq.result || [])); };
          rq.onerror = function () { resolve(new Set()); };
        } catch (e) { resolve(new Set()); }
      });
    }

    /* Résumé d'un rapport pour la liste « Rapports enregistrés » (aucune image). */
    function resume(r, clesPhotos) {
      let nbPhotos = 0, perdues = 0;
      const voir = function (ph) {
        if (!ph) return;
        nbPhotos++;
        if (!ph.dataUrl && !(ph.id && clesPhotos && clesPhotos.has(ph.id))) perdues++;
      };
      (r.evenements || []).forEach(function (ev) { (ev.photos || []).forEach(voir); });
      (r.photosLibres || []).forEach(voir);
      (r.pieces || []).forEach(function (pc) { if (pc && (pc.photo || (clesPhotos && clesPhotos.has('pc_' + pc.id)))) nbPhotos++; });
      return {
        id: r.id, numero: r.numero || '', statut: r.statut || 'brouillon', date: r.date || '',
        cree: r.cree || '', maj: r.maj || '',
        client: { nom: (r.client && r.client.nom) || '' },
        machine: { designation: (r.machine && r.machine.designation) || '' },
        nbEvenements: (r.evenements || []).length, nbPhotos: nbPhotos, perdues: perdues,
        // même règle que partout ailleurs : un rapport sans client mais avec du contenu n'est pas « vierge »
        vierge: rapportVierge(r)
      };
    }

    /* Liste légère : parcourt les rapports un par un et n'en garde que le résumé.
       Avant, la liste chargeait toutes les photos de tous les rapports. */
    async function resumes() {
      const db = await ouvrirDB();
      if (!db) return null;
      const clesPhotos = await new Promise(function (resolve) {
        try {
          const rq = db.transaction([STORE_PHOTOS], 'readonly').objectStore(STORE_PHOTOS).getAllKeys();
          rq.onsuccess = function () { resolve(new Set(rq.result || [])); };
          rq.onerror = function () { resolve(new Set()); };
        } catch (e) { resolve(new Set()); }
      });
      return new Promise(function (resolve) {
        const out = [];
        try {
          const cur = db.transaction([STORE_RAPPORTS], 'readonly').objectStore(STORE_RAPPORTS).openCursor();
          cur.onsuccess = function () {
            const c = cur.result;
            if (!c) { resolve(out); return; }
            if (c.value && c.value.id) out.push(resume(c.value, clesPhotos));
            c.continue();
          };
          cur.onerror = function () { resolve(out); };
        } catch (e) { resolve(out); }
      });
    }

    async function restaurerPhotos(rapport) {
      if (!rapport) return rapport;
      // 1. Photos des évènements
      for (const ev of (rapport.evenements || [])) {
        for (let idx = 0; idx < (ev.photos || []).length; idx++) {
          const ph = ev.photos[idx];
          if (ph) {
            if (!ph.id) ph.id = 'p_' + (rapport.id || 'r') + '_' + (ev.id || 'e') + '_' + idx;
            if (!ph.dataUrl || ph.dataUrl === '') {
              const u = await getPhoto(ph.id);
              if (u) ph.dataUrl = u;
            }
          }
        }
      }
      // 2. Photos libres
      for (let idx = 0; idx < (rapport.photosLibres || []).length; idx++) {
        const ph = rapport.photosLibres[idx];
        if (ph) {
          // même préfixe que l'enregistrement (« phl_ ») ; « phlib_ » conservé pour les
          // rapports enregistrés avec l'ancienne clé
          const pid = ph.id || ('phl_' + (rapport.id || 'r') + '_' + idx);
          ph.id = pid;
          if (!ph.dataUrl || ph.dataUrl === '') {
            const u = (await getPhoto(pid)) || (await getPhoto('phlib_' + (rapport.id || 'r') + '_' + idx));
            if (u) ph.dataUrl = u;
          }
        }
      }
      // 3. Photos des pièces
      for (const pc of (rapport.pieces || [])) {
        // seulement une photo rangée dans la base (''), jamais une photo retirée (null)
        if (pc && pc.id && pc.photo === '') {
          const u = await getPhoto('pc_' + pc.id);
          if (u) pc.photo = u;
        }
      }
      // 4. Signatures (émargement des formations, puis client et technicien)
      for (const pa of participantsDe(rapport)) {
        if (pa.id && pa.signeA && !pa.signature) {
          const u = await getPhoto('sigp_' + pa.id);
          if (u) pa.signature = u;
        }
      }
      // une signature n'est reprise que si elle a été recueillie (date) : effacée, elle le reste
      if (rapport.signatureClient && rapport.signatureClient.date && !rapport.signatureClient.dataUrl) {
        const u = await getPhoto('sig_client_' + rapport.id);
        if (u) rapport.signatureClient.dataUrl = u;
      }
      if (rapport.signatureTech && rapport.signatureTech.date && !rapport.signatureTech.dataUrl) {
        const u = await getPhoto('sig_tech_' + rapport.id);
        if (u) rapport.signatureTech.dataUrl = u;
      }
      return rapport;
    }

    return {
      disponible: estDispo,
      estOuverte: function () { return ouverte; },
      horsService: function () { return !estDispo() || panne; },
      supprimerPhoto,
      sauverRapport,
      getRapport,
      tousLesRapports,
      rapportsLegers, clesPhotos, lirePhoto,
      supprimerRapport,
      sauverPhoto,
      getPhoto,
      sauverPhotosDeRapport,
      restaurerPhotos,
      imagesManquantes,
      emplacementsImages,
      idsRapports,
      resume,
      resumes
    };
  })();

  if (typeof window !== 'undefined') window.RapportDB = RapportDB;
  if (typeof global !== 'undefined') global.RapportDB = RapportDB;

  const DOMAINES_DEFAUT = [
    { id: 'MECANIQUE', libelle: 'Mécanique', icone: '🔧' },
    { id: 'ELECTRIQUE', libelle: 'Électrique', icone: '⚡' },
    { id: 'AUTOMATISME', libelle: 'Automatisme', icone: '🤖' }
  ];
  const CATEGORIES_DEFAUT = [
    { id: 'SECURITE', libelle: 'Problème de sécurité', icone: '🛑', couleur: '#b91c1c', fond: '#fee2e2' },
    { id: 'URGENT', libelle: 'Urgent', icone: '⚠️', couleur: '#c2410c', fond: '#ffedd5' },
    { id: 'HAUTE', libelle: 'Priorité haute', icone: '🔺', couleur: '#b45309', fond: '#fef3c7' },
    { id: 'BASSE', libelle: 'Priorité basse', icone: '🔽', couleur: '#1d4ed8', fond: '#dbeafe' },
    { id: 'INFO', libelle: 'Informatif', icone: 'ℹ️', couleur: '#475569', fond: '#e2e8f0' }
  ];

  const settingsDefaut = {
    societe: {
      nom: 'BFR SYSTEMS', sigle: 'BFR', sigleSuffixe: 'SYSTEMS', adresse: '', cpVille: '01150 BLYES',
      tel: '', email: '', siteWeb: '', siret: '', tva: '',
      /* Logo du modèle « Compte rendu d'intervention » utilisé tant qu'aucun
         logo n'a été choisi dans les réglages. */
      logo: (typeof window !== 'undefined' && window.LOGO_BFR) || '',
      lieuLettre: 'Blyes',                 // « À Blyes, le … »
      // adresse(s) du pied de page, une par ligne ; vide = site de Blyes
      piedPage: '',
      siege1: '', siege2: ''               // anciens réglages (repris s'ils avaient été saisis)
    },
    technicien: { prenom: '', nom: '', fonction: 'Technicien SAV', tel: '', email: '', signature: '' },
    mail: {
      /* Aucune adresse dans le code (dépôt public) : elle arrive par le fichier
         « réglages d'équipe » importé une fois sur chaque téléphone, ou se saisit dans Réglages. */
      destinataireSAV: '', assistantSAV: '', destinatairesCopie: '',
      objet: 'Rapport d\'intervention N° {{numero}} — {{client}} — {{date}}',
      corps: '', envoyerClient: true, envoyerSAV: true,
      messagePartage: 'Bonjour, veuillez trouver ci-joint le rapport d\'intervention N° {{numero}} du {{date}}. Cordialement.'
    },
    impression: {
      mentionClient: "Le client reconnaît avoir pris connaissance du présent rapport, avoir reçu les explications du technicien et accepte les constats et travaux décrits.",
      /* 'compacte' : évènements à la suite, mise en page selon le nombre de photos ;
         'unParPage' : une page par évènement (ancienne mise en page). */
      miseEnPageEvenements: 'compacte'
    },
    domaines: DOMAINES_DEFAUT,
    categories: CATEGORIES_DEFAUT,
    canevas: null,                 // null = canevas par défaut (Report.canevasDefaut())
    numeroPrefixe: '',
    iconeApp: 'opt1',
    role: 'technicien',            // 'technicien' ou 'rsav' (responsable SAV)
    correcteur: { enLigne: false },  // correcteur complet LanguageTool (texte envoyé en ligne) : à activer
    /* Traduction des commentaires par un service en ligne (MyMemory) quand l'appareil n'a pas
       de traducteur intégré : désactivée tant que l'utilisateur ne l'a pas choisie. */
    traduction: { enLigne: false },
    lienApp: ''                    // adresse de l'application pour les liens des fiches (vide = celle-ci)
  };

  function fusion(base, modif) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!modif || typeof modif !== 'object') return out;
    Object.keys(modif).forEach(k => {
      if (modif[k] && typeof modif[k] === 'object' && !Array.isArray(modif[k]) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = fusion(base[k], modif[k]);
      else if (modif[k] !== undefined) out[k] = modif[k];
    });
    return out;
  }

  /* Une copie neuve des réglages par défaut : S n'en partage jamais un objet ni une liste. Avant,
     sur un appareil neuf (ou pour un réglage apporté par une nouvelle version), modifier un
     réglage modifiait aussi sa valeur « par défaut » jusqu'à la réouverture de l'application :
     la synchro prenait alors un réglage saisi pour un réglage jamais renseigné. */
  const defautsNeufs = () => JSON.parse(JSON.stringify(settingsDefaut));
  let S = fusion(defautsNeufs(), Store.get(K.settings, {}));
  /* Migrations ponctuelles des réglages : chacune ne s'exécute qu'UNE fois par téléphone
     (drapeau S.migrations). Avant, elles tournaient à chaque ouverture : un corps de mail
     personnalisé contenant « Cordialement » était effacé, et un e-mail SAV vidé exprès
     était remis d'office. */
  S.migrations = S.migrations || {};
  if (!S.migrations.corpsMailV2) {
    // ancien modèle de corps de mail (champs d'évènements retirés) : on revient au corps par défaut
    if (S.mail && S.mail.corps && /\{\{\s*(pointsCles|actions|nbEvenements|technicien)\s*\}\}|Points clés|Synthèse :/.test(S.mail.corps)) {
      S.mail.corps = '';
    }
    S.migrations.corpsMailV2 = true;
    Store.set(K.settings, S);
  }
  if (!S.migrations.mailSAVv2) {
    // ancienne adresse générique remplacée par celle du responsable SAV
    S.migrations.mailSAVv2 = true;
    Store.set(K.settings, S);
  }
  if (!S.canevas) S.canevas = Report.canevasDefaut();

  /* Capture de l'événement d'installation PWA Android */
  let deferredInstallPrompt = null;
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btns = document.querySelectorAll('[data-a="installer-pwa"]');
      btns.forEach(b => { b.style.display = 'block'; });
    });
  }

  // Détection du paramètre URL ?icone= pour synchroniser l'icône lors du lancement depuis un raccourci
  if (typeof window !== 'undefined' && window.location && window.location.search) {
    try {
      const uParams = new URLSearchParams(window.location.search);
      const urlIcone = uParams.get('icone');
      if (urlIcone) {
        const options = window.BFR_ICONES_OPTIONS || [];
        const optMatch = options.find(o => o.id === urlIcone || o.version === urlIcone || o.alias === urlIcone);
        if (optMatch) {
          S.iconeApp = optMatch.id;
          Store.set(K.settings, S);
        }
      }
    } catch (_) {}
  }

  // Assainissement : strictement les 3 icônes officielles BFR
  if (!['opt1', 'opt2', 'opt3'].includes(S.iconeApp)) {
    S.iconeApp = 'opt1';
    Store.set(K.settings, S);
  }

  /* ---------- Gestion de l'icône de l'application (Écran d'accueil) ---------- */
  function appliquerIconeApp(id) {
    if (typeof document === 'undefined') return;
    const options = (typeof window !== 'undefined' && window.BFR_ICONES_OPTIONS) || [];
    const opt = options.find(o => o.id === id || o.version === id || o.alias === id) || options[0];
    if (!opt) return;

    try {
      // 1. Mise à jour de la favicon et de l'icône tactile Apple
      const iconeUrl = opt.src192 || opt.dataUri;
      ['link[rel="icon"]', 'link[rel="shortcut icon"]'].forEach(sel => {
        let el = document.querySelector(sel);
        if (!el) {
          el = document.createElement('link');
          el.rel = 'icon';
          document.head.appendChild(el);
        }
        el.href = iconeUrl;
      });
      const apple = document.querySelector('link[rel="apple-touch-icon"]');
      if (apple) apple.href = iconeUrl;

      // 2. Remplacement dynamique et forcé du manifest PWA (URL physique versionnée, sans blob: non supporté sur Android)
      const manifestFichier = opt.manifest || ('manifest-' + opt.id + '.json');
      const manifestUrl = manifestFichier + '?v=' + Date.now();
      const ancienLien = document.querySelector('link[rel="manifest"]');
      const nouveauLien = document.createElement('link');
      nouveauLien.rel = 'manifest';
      nouveauLien.href = manifestUrl;
      if (ancienLien && ancienLien.parentNode) {
        ancienLien.parentNode.replaceChild(nouveauLien, ancienLien);
      } else {
        document.head.appendChild(nouveauLien);
      }

      // 3. Notification au Service Worker pour actualiser le cache
      if (typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          action: 'changerIcone',
          iconeId: opt.id,
          manifest: manifestFichier
        });
      }
    } catch (_) {}
  }

  // Application de l'icône choisie au démarrage
  appliquerIconeApp(S.iconeApp || 'opt1');

  /* ===================== Intervention ================================= */
  /* Code du technicien dans le n° de rapport : celui saisi dans « Mes informations »,
     sinon ses initiales (René TEST -> RT). Deux techniciens ne produisent ainsi
     jamais le même numéro le même jour. */
  function codeTechnicien() {
    const t = (S && S.technicien) || {};
    const saisi = String(t.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (saisi) return saisi;
    const initiale = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
    return initiale(t.prenom) + initiale(t.nom);
  }
  /* jour : date du rapport (AAAA-MM-JJ) ; sans elle, aujourd'hui. */
  function debutNumero(jour) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(jour || '')) ? new Date(jour + 'T12:00:00') : new Date();
    const base = d.getFullYear().toString().slice(2) + pad2(d.getMonth() + 1) + pad2(d.getDate());
    const code = codeTechnicien();
    return (S.numeroPrefixe ? S.numeroPrefixe.replace(/[-\s]+$/, '') + '-' : '') + (code ? code + '-' : '') + base + '-';
  }
  function numeroSuggere(exclureId, jour) {
    const debut = debutNumero(jour);
    /* Numéro suivant = plus grand numéro déjà utilisé aujourd'hui avec ce début, + 1. */
    let max = 0;
    Store.get(K.rapports, []).forEach(r => {
      if (!r || (exclureId && r.id === exclureId)) return;
      const n = String((r && r.numero) || '');
      if (n.indexOf(debut) === 0) { const k = parseInt(n.slice(debut.length), 10); if (k > max) max = k; }
    });
    return debut + pad2(max + 1);
  }

  function nouvelleIntervention() {
    return {
      id: uid('r'), cree: new Date().toISOString(), maj: new Date().toISOString(), statut: 'brouillon',
      numero: numeroSuggere(), date: todayISO(),
      client: { nom: '', reference: '', numeroClient: '', contact: '', fonction: '', tel: '', email: '',
                lieu: '', adresse: '', logo: '', noteContacts: '', langue: '' },
      /* Rapport bilingue : désactivé = un seul rapport en français ;
         activé = deux rapports (français + langue choisie). */
      langue: { active: false, code: '' },
      machine: { designation: '', marque: '', modele: '', serie: '', compteur: '', parc: '' },
      machines: [
        { id: uid('m'), designation: '', modele: '', serie: '' }
      ],
      objet: '', technicien: Report.nomComplet(S.technicien),
      techniciens: [
        { id: uid('t'), nom: Report.nomComplet(S.technicien), fonction: (S.technicien && S.technicien.fonction) || 'Technicien SAV', principal: true }
      ],
      chrono: { debut: null, fin: null, pauses: [], enPause: false, debutPause: null },
      multiJours: false,
      jours: [],
      evenements: [], photosLibres: [], pieces: [],
      trajet: {
        actif: false,
        allerDateDepart: '', allerHeureDepart: '', allerDateArrivee: '', allerHeureArrivee: '', allerDureeMinutes: 0,
        retourDateDepart: '', retourHeureDepart: '', retourDateArrivee: '', retourHeureArrivee: '', retourDureeMinutes: 0, retourEstime: true,
        retourReelDateDepart: '', retourReelHeureDepart: '', retourReelDateArrivee: '', retourReelHeureArrivee: '', retourReelDureeMinutes: 0,
        retourCloture: false, note: ''
      },
      actions: '', aPrevoir: '', resumeTechnicien: '', noteInterne: '',
      travauxTermines: '', faitLe: todayISO(),
      signatureClient: { nom: '', fonction: '', dataUrl: '', date: '', heure: '' },
      // responsable SAV : technicien destinataire de la fiche, collègues prévus, consignes
      envoi: { nom: '', fonction: '', tel: '', email: '', equipe: [], consignes: '', envoyeeLe: '' }
    };
  }

  const rapportStocke = Store.get(K.rapport, null) || {};
  let R = fusion(nouvelleIntervention(), rapportStocke);
  /* numeroAuto : numéro généré par l'appli, recalculé si le code technicien change
     (jamais pour un rapport existant ou dont le numéro a été saisi à la main). */
  if (!rapportStocke.id) { R.numeroAuto = true; R.typeIntervention = 'sav'; }
  if (!R.evenements) R.evenements = [];
  if (!Array.isArray(R.pieces)) R.pieces = [];
  if (!R.trajet || typeof R.trajet !== 'object') {
    R.trajet = {
      actif: false,
      allerDateDepart: '', allerHeureDepart: '', allerDateArrivee: '', allerHeureArrivee: '', allerDureeMinutes: 0,
      retourDateDepart: '', retourHeureDepart: '', retourDateArrivee: '', retourHeureArrivee: '', retourDureeMinutes: 0, retourEstime: true,
      retourReelDateDepart: '', retourReelHeureDepart: '', retourReelDateArrivee: '', retourReelHeureArrivee: '', retourReelDureeMinutes: 0,
      retourCloture: false, note: ''
    };
  }
  /* Rapports enregistrés avant l'option de traduction : valeurs par défaut. */
  if (!R.langue || typeof R.langue !== 'object') R.langue = { active: false, code: '' };
  if (R.client && R.client.langue == null) R.client.langue = '';

  if (!Array.isArray(R.machines) || R.machines.length === 0) {
    R.machines = [{
      id: uid('m'),
      designation: (R.machine && R.machine.designation) || '',
      modele: (R.machine && R.machine.modele) || '',
      serie: (R.machine && R.machine.serie) || ''
    }];
  }
  if (!Array.isArray(R.techniciens) || R.techniciens.length === 0) {
    R.techniciens = [{
      id: uid('t'),
      nom: R.technicien || Report.nomComplet(S.technicien) || '',
      fonction: (S.technicien && S.technicien.fonction) || 'Technicien SAV',
      principal: true
    }];
  }
  if (!Array.isArray(R.jours)) R.jours = [];
  if (typeof R.multiJours !== 'boolean') R.multiJours = (R.jours.length > 0);

  function synchroniserEntites() {
    if (!Array.isArray(R.machines) || R.machines.length === 0) {
      R.machines = [{ id: uid('m'), designation: '', modele: '', serie: '' }];
    }
    if (R.machine) {
      if (R.machine.designation && !R.machines[0].designation) R.machines[0].designation = R.machine.designation;
      if (R.machine.modele && !R.machines[0].modele) R.machines[0].modele = R.machine.modele;
      if (R.machine.serie && !R.machines[0].serie) R.machines[0].serie = R.machine.serie;

      R.machine.designation = R.machines[0].designation || '';
      R.machine.modele = R.machines[0].modele || '';
      R.machine.serie = R.machines[0].serie || '';
    }
    if (!Array.isArray(R.techniciens) || R.techniciens.length === 0) {
      R.techniciens = [{ id: uid('t'), nom: R.technicien || Report.nomComplet(S.technicien) || '', fonction: (S.technicien && S.technicien.fonction) || 'Technicien SAV', principal: true }];
    } else {
      if (R.technicien && !R.techniciens[0].nom) R.techniciens[0].nom = R.technicien;
      R.technicien = R.techniciens[0].nom || '';
    }
  }

  // Initialisation asynchrone du stockage IndexedDB et auto-guérison des photos
  // (pas pour les fiches du responsable SAV : elles n'ont pas de photos)
  if (!RSAV && typeof RapportDB !== 'undefined') {
    (async function initialiserStockage() {
      try {
        if (R && R.id) {
          /* La base fait foi quand elle est plus récente que la copie du localStorage (cas
             d'une écriture locale refusée, mémoire pleine). Avant, la copie locale, même
             ancienne, était réécrite par-dessus l'enregistrement complet de la base. */
          const enBase = await RapportDB.getRapport(R.id);
          if (enBase && !dirty && String(enBase.maj || '') > String(R.maj || '')) {
            R = fusion(nouvelleIntervention(), enBase);
            Store.set(K.rapport, baseImages() ? copieCourante(R) : R);
            if (typeof rendreTout === 'function') rendreTout();
          } else {
            const compter = () => RapportDB.emplacementsImages(R).filter(e => e.lire()).length;
            const avant = compter();
            await RapportDB.restaurerPhotos(R);
            if (compter() > avant && typeof rendreTout === 'function') rendreTout();
            // Un rapport vierge (jamais modifié) n'est pas enregistré : évite les rapports
            // fantômes vides avec un numéro en double au premier lancement.
            if (!rapportVierge(R)) await RapportDB.sauverRapport(R);
          }
        }
        const liste = Store.get(K.rapports, []);
        const presents = await RapportDB.idsRapports();
        let toutEnBase = RapportDB.estOuverte();
        for (const rep of liste) {
          if (rep && rep.id && !presents.has(rep.id)) {
            if (!(await RapportDB.sauverRapport(rep))) toutEnBase = false;
          }
        }
        /* Tout l'historique est dans la base : la copie du localStorage est allégée
           (photos retirées), ce qui libère la place prise par les anciennes versions. */
        if (toutEnBase) ecrireHistoriqueLocal(liste);
      } catch (e) {
        console.warn('Initialisation stockage:', e);
      }
    })();
  }

  function rapportVierge(r) {
    return !!r && !(r.evenements || []).length && !(r.photosLibres || []).length && !(r.pieces || []).length
      && !(r.client && r.client.nom) && !(r.chrono && r.chrono.debut) && !(r.jours || []).length && !r.objet && !r.actions && !r.aPrevoir
      && !String(r.resumeTechnicien || '').trim() && !String(r.noteInterne || '').trim() && !(r.trajet && r.trajet.actif)
      && !(r.signatureClient && r.signatureClient.dataUrl)
      && !(r.envoi && (r.envoi.nom || r.envoi.email || r.envoi.consignes || r.envoi.copies || (r.envoi.equipe || []).length))
      && !String(r.numeroIntervention || '').trim();
  }

  /* Stockage permanent : sans cette demande, Android peut effacer les données de
     l'application (rapports + photos) quand la mémoire du téléphone est pleine. */
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(deja => { if (!deja) return navigator.storage.persist(); }).catch(() => {});
  }

  /* Rappel de sauvegarde : tout est dans le téléphone ; s'il est perdu ou cassé, seuls
     les rapports exportés (ou déjà envoyés) sont récupérables. */
  const RAPPEL_SAUVEGARDE_JOURS = 7;
  function joursDepuisSauvegarde() {
    const d = Store.get('sav3.derniereSauvegarde', null);
    return d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null;
  }
  function sauvegardeEnRetard() {
    if (RSAV) return false;
    const nbRapports = Store.get(K.rapports, []).filter(r => r && !rapportVierge(r)).length;
    if (!nbRapports) return false;
    const j = joursDepuisSauvegarde();
    return j === null || j >= RAPPEL_SAUVEGARDE_JOURS;
  }
  setTimeout(() => {
    if (sauvegardeEnRetard()) {
      const j = joursDepuisSauvegarde();
      toast(j === null ? 'Aucune sauvegarde exportée : Menu → Exporter la sauvegarde'
                       : 'Dernière sauvegarde il y a ' + j + ' jours : Menu → Exporter la sauvegarde', 6000);
    }
  }, 2500);

  let dirty = false, saveTimer;
  /* Copie de secours de l'historique dans le localStorage. Quand la base IndexedDB
     est ouverte (elle garde les rapports ET leurs photos), cette copie est faite
     SANS les photos : avec elles, elle remplissait les 5 Mo du localStorage et plus
     rien d'autre ne pouvait y être enregistré (réglages, fiches clients…). */
  function sansPhotos(r) {
    const c = JSON.parse(JSON.stringify(r));
    // signatures d'émargement recueillies : elles sont dans la base photos, comme les photos
    c.evenements = (c.evenements || []).map(e => Object.assign({}, sansSignaturesParticipants(e, (pa) => !!pa.signeA), {
      photos: (e.photos || []).map(p => ({ id: p.id, legende: p.legende || '', annotations: p.annotations || [], dataUrl: '' }))
    }));
    c.photosLibres = (c.photosLibres || []).map(p => ({
      id: p.id, legende: p.legende || '', annotations: p.annotations || [], dataUrl: ''
    }));
    return c;
  }
  /* Copie du rapport EN COURS pour le localStorage : plus aucune photo (évènements, photos
     complémentaires, pièces, émargement). Logo et signatures du rapport restent, ils sont
     petits et servent dès l'ouverture. Les images sont dans la base IndexedDB.
     Avant, les photos de pièces restaient dans cette copie et dans celle de l'historique :
     une vingtaine suffisait à remplir les 5 Mo du localStorage, le rapport en cours n'y
     était plus écrit et le lancement suivant repartait d'une version ancienne. */
  function copieCourante(r) {
    const c = sansPhotos(r);
    c.pieces = (c.pieces || []).map(pc => (pc && pc.photo) ? Object.assign({}, pc, { photo: '' }) : pc);
    return c;
  }
  /* Copie pour la liste de l'historique : en plus, sans logo ni image de signature
     (la date de signature reste, l'image est reprise de la base à la réouverture). */
  function copieHistorique(r) {
    const c = copieCourante(r);
    if (c.client && c.client.logo) c.client = Object.assign({}, c.client, { logo: '' });
    if (c.signatureClient && c.signatureClient.dataUrl && c.signatureClient.date) c.signatureClient = Object.assign({}, c.signatureClient, { dataUrl: '' });
    if (c.signatureTech && c.signatureTech.dataUrl && c.signatureTech.date) c.signatureTech = Object.assign({}, c.signatureTech, { dataUrl: '' });
    return c;
  }
  /* La base IndexedDB garde-t-elle les images ? Sinon (navigation privée, base refusée),
     le localStorage reste la seule mémoire et les copies y sont complètes. */
  function baseImages() {
    return typeof RapportDB !== 'undefined' && RapportDB.disponible() && !RapportDB.horsService();
  }
  /* Rapport en cours (ou fiche du responsable SAV) dans le localStorage. */
  function ecrireRapportLocal() {
    if (RSAV || !baseImages()) return Store.set(K.rapport, R) || Store.set(K.rapport, copieCourante(R));
    return Store.set(K.rapport, copieCourante(R));
  }
  function ecrireHistoriqueLocal(liste) {
    if (!baseImages()) return Store.set(K.rapports, liste) || Store.set(K.rapports, liste.map(copieHistorique));
    return Store.set(K.rapports, liste.map(copieHistorique));
  }
  /* Avertissement quand un enregistrement échoue (au plus un par minute). */
  let derniereAlerteMemoire = 0;
  function alerteMemoire(message) {
    if (Date.now() - derniereAlerteMemoire < 60000) return;
    derniereAlerteMemoire = Date.now();
    Dialogue.informer(message + '\n\nFaites maintenant : Menu → « Exporter la sauvegarde », puis le ménage des anciens rapports.');
  }

  /* Fiches préparées gardées sur l'appareil du responsable SAV. Au-delà, les plus anciennes
     quittent la liste : c'est dit (avant : coupure à 80, sans un mot). */
  const MAX_FICHES = 200;
  let limiteFichesDite = false;
  function direLimiteFiches() {
    if (limiteFichesDite) return;
    limiteFichesDite = true;
    Dialogue.informer('Plus de ' + MAX_FICHES + ' fiches préparées : les plus anciennes ne sont plus gardées sur cet appareil.\n\n' +
      'Pour ne rien perdre : Menu → « Exporter la sauvegarde », puis supprimez les fiches des interventions terminées.');
  }
  function sauver(silencieux) {
    synchroniserEntites();
    marquerModification(R);

    if (RSAV) {
      // fiche en préparation + liste des fiches préparées (pas de photos, localStorage suffit)
      const ok = ecrireRapportLocal();
      const liste = Store.get(K.rapports, []).filter(x => x && x.id !== R.id);
      if (!rapportVierge(R)) liste.unshift(JSON.parse(JSON.stringify(R)));
      if (liste.length > MAX_FICHES) { liste.length = MAX_FICHES; direLimiteFiches(); }
      let okListe = Store.set(K.rapports, liste);
      if (!okListe) {
        // mémoire pleine : logos retirés (ils ne voyagent pas dans les fiches), puis les plus anciennes
        liste.forEach(x => { if (x.client) x.client.logo = ''; });
        okListe = Store.set(K.rapports, liste) || Store.set(K.rapports, liste.slice(0, 30));
      }
      dirty = false;
      if (!ok || !okListe) toast('Mémoire de l\'appareil pleine : supprimez des fiches préparées anciennes', 5000);
      else if (!silencieux) toast('Enregistré');
      return ok && okListe;
    }

    // 1. Enregistrement complet dans la base IndexedDB (rapport + toutes les images)
    const base = baseImages();
    const enBase = base ? RapportDB.sauverRapport(R).catch(() => false) : Promise.resolve(false);

    // 2. Rapport en cours dans le localStorage : copie sans photos quand la base les garde
    let ok = Store.set(K.rapport, base ? copieCourante(R) : R);
    if (!ok && !base) ok = Store.set(K.rapport, copieCourante(R));

    // 3. Liste de l'historique (40 rapports au plus), sans aucune image
    const liste = Store.get(K.rapports, []);
    const i = liste.findIndex(x => x.id === R.id);
    if (i >= 0) liste[i] = R; else liste.unshift(R);
    if (liste.length > 40) liste.length = 40;
    let ok2 = ecrireHistoriqueLocal(liste);
    if (!ok2 || !ok) {
      // localStorage plein malgré tout : la liste est réduite au strict nécessaire, puis le
      // rapport en cours est réécrit dans la place libérée
      ok2 = Store.set(K.rapports, liste.map(r => { const c = copieHistorique(r); (c.evenements || []).forEach(e => { e.photos = []; }); c.photosLibres = []; return c; }));
      if (!ok) ok = Store.set(K.rapport, copieCourante(R));
    }

    // 4. Un enregistrement qui échoue se dit, il ne se devine pas
    enBase.then((okBase) => {
      if (base && !okBase && !ok) alerteMemoire('Le rapport n\'a pas pu être enregistré : la mémoire de l\'appareil est pleine. Ce qui est saisi maintenant serait perdu à la fermeture.');
      else if (base && !okBase) alerteMemoire('Les photos n\'ont pas pu être enregistrées : la mémoire de l\'appareil est pleine.');
    });
    if (!ok && !base) {
      if (!silencieux) toast('Mémoire pleine : exportez la sauvegarde (Menu)', 5000);
      alerteMemoire('Le rapport n\'a pas pu être enregistré : la mémoire de l\'appareil est pleine.');
      return false;
    }
    dirty = false;
    if (!silencieux) toast('Enregistré');
    return true;
  }
  function planifier() {
    dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(() => sauver(true), 800);
    if (RSAV) preparerLienFiche();
  }

  /* ===================== Chronomètre ================================== */
  let tic = null;
  function duree() {
    return Report.dureeTotale ? Report.dureeTotale(R) : Report.dureeMs(R.chrono);
  }
  function dureeTexte(ms) {
    if (ms === undefined) ms = tempsAffiche();
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 3600) + ':' + pad2(Math.floor((s % 3600) / 60)) + ':' + pad2(s % 60);
  }
  /* Temps affiché par le chrono : la journée en cours (intervention sur plusieurs
     jours) ou toute l'intervention. */
  function tempsAffiche() {
    return (R.multiJours && R.chrono && R.chrono.jourEnCours) ? Report.dureeMs(R.chrono) : duree();
  }

  /* ---------- Intervention sur plusieurs jours ----------
     Les journées terminées sont dans le relevé (R.jours) ; le chrono ne mesure que
     la journée en cours (R.chrono.jourEnCours). Une nouvelle journée s'ouvre toute
     seule quand on reprend un autre jour (bouton « Reprendre », ou pause du soir
     reprise le lendemain). */
  const dateLocale = (iso) => Report.dateLocale(iso ? new Date(iso) : new Date());
  const heureCourte = (iso) => Report.heureFr(iso);
  function chronoVide() { return { debut: null, fin: null, pauses: [], enPause: false, debutPause: null }; }
  /* La journée du chrono rejoint le relevé (fin : finIso) ; le chrono est remis à zéro. */
  function versReleve(finIso) {
    if (!R.multiJours) R.jours = [];          // un ancien relevé non utilisé ne se mélange pas au nouveau
    const j = Object.assign({ id: uid('j') }, Report.jourDepuisChrono(R.chrono, finIso));
    R.jours.push(j);
    R.multiJours = true;
    R.chrono = chronoVide();
    return j;
  }
  function nouvelleJournee(debutIso) {
    R.chrono = Object.assign(chronoVide(), { debut: debutIso || new Date().toISOString(), jourEnCours: true });
    R.statut = 'en cours';
  }
  const libelleJour = (j) => (Report.frDate(j.date) || j.date) + ' (' + Report.dureeDecimale(j.dureeMs || 0) + ' h)';
  /* Chrono lancé un jour précédent et jamais arrêté (hors pause du soir). */
  function chronoOublie() {
    const c = R.chrono;
    return !!(c && c.debut && !c.fin && !c.enPause && !c.nuit && dateLocale(c.debut) !== dateLocale());
  }

  /* Le rapport est daté du jour passé sur site, pas du jour où il a été préparé (client
     saisi ou fiche reçue quelques jours avant) : au premier démarrage du chrono, la date de
     l'intervention, « Fait le » et le numéro automatique (qui porte la date) passent au jour même. */
  function daterDuJour() {
    const jour = todayISO();
    let change = false;
    if (R.date !== jour) {
      R.date = jour;
      const fige = R.statut === 'transmis' || !!(R.signatureClient && R.signatureClient.dataUrl);
      if (R.numeroAuto && !fige && String(R.numero || '').indexOf(debutNumero()) !== 0) R.numero = numeroSuggere(R.id);
      change = true;
    }
    if (R.faitLeAuto !== false && R.faitLe !== jour) { R.faitLe = jour; change = true; }
    return change;
  }
  /* « Travaux terminés » n'est plus mis à « Oui » d'office à l'arrêt du chrono : la question
     est posée, et la ligne ne s'imprime que si une réponse a été donnée. */
  const CHOIX_TERMINES = [{ v: 'Oui', t: 'Oui' }, { v: 'Partiellement', t: 'Partiellement' }, { v: 'Non', t: 'Non' }];
  function demanderTravauxTermines() {
    if (R.travauxTermines) return Promise.resolve(R.travauxTermines);
    return Dialogue.choisir('Travaux terminés ?', CHOIX_TERMINES.concat([{ v: '', t: 'Plus tard', secondaire: true }])).then(v => {
      if (v) { R.travauxTermines = v; planifier(); const c = document.querySelector('[data-k="travauxTermines"]'); if (c) c.value = v; }
      return v;
    });
  }
  function demarrerChrono() {
    const premier = !(R.jours || []).length;
    R.chrono.debut = new Date().toISOString();
    R.chrono.fin = null; R.chrono.pauses = []; R.chrono.enPause = false; R.chrono.debutPause = null;
    R.statut = 'en cours';
    const redate = premier && daterDuJour();
    planifier(); sauver(true);
    if (redate) rendreTout(); else rendreChrono();      // date et numéro affichés suivent
    toast('Intervention démarrée à ' + Report.heureFr(R.chrono.debut));
  }
  function basculerPause() {
    const c = R.chrono;
    if (!c.enPause) {
      if (chronoOublie()) { feuilleOubliChrono(); return; }
      c.enPause = true; c.debutPause = new Date().toISOString();
      toast('Pause (interruption, repas, fin de journée…) — le temps est déduit');
    } else {
      const maintenant = new Date().toISOString();
      if (dateLocale(c.debutPause) !== dateLocale(maintenant)) {
        // pause du soir reprise le lendemain : la journée d'hier s'arrête au début de la pause
        const finJour = c.debutPause;
        c.enPause = false; c.debutPause = null;
        const j = versReleve(finJour);
        nouvelleJournee(maintenant);
        toast('Jour ' + (R.jours.length + 1) + ' commencé à ' + heureCourte(maintenant) +
          ' — journée du ' + libelleJour(j) + ' enregistrée', 5000);
      } else {
        c.pauses.push({ d: c.debutPause, f: maintenant });
        c.enPause = false; c.debutPause = null;
        toast('Reprise de l\'intervention');
      }
    }
    planifier(); rendreChrono();
  }
  function terminerChrono() {
    const c = R.chrono;
    if (chronoOublie()) { feuilleOubliChrono(); return; }
    const maintenant = new Date().toISOString();
    let fin = maintenant;
    if (c.enPause) {
      // en pause depuis la veille : la journée s'est arrêtée au début de la pause
      if (dateLocale(c.debutPause) !== dateLocale(maintenant)) fin = c.debutPause;
      else c.pauses.push({ d: c.debutPause, f: maintenant });
      c.enPause = false; c.debutPause = null;
    }
    if (R.multiJours && c.jourEnCours) {
      const j = versReleve(fin);
      toast('Journée du ' + libelleJour(j) + ' enregistrée — ' + R.jours.length + ' jour(s), ' + Report.formatDuree(duree()) + ' au total', 4500);
    } else {
      c.fin = fin;
      toast('Intervention terminée — ' + Report.formatDuree(duree()) + ' sur site');
    }
    R.statut = R.signatureClient.dataUrl ? 'signé' : 'terminé';
    if (R.faitLeAuto !== false) R.faitLe = todayISO();
    planifier(); rendreChrono();
    // fin de l'intervention (pas d'une journée parmi d'autres) : la question est posée
    if (c.fin) demanderTravauxTermines();
  }
  /* Pause saisie à la main pour une journée unique (« Ajuster les heures ») : si elle
     diffère de ce que le chrono a noté, elle remplace les pauses notées par une seule,
     placée à midi quand elle y tient, sinon au milieu de la journée. Le temps sur site
     reste exact ; le rapport affiche la pause en minutes. */
  function appliquerPauseUnique(c, minutes) {
    if (!c || !c.debut) return;
    const notee = Report.jourDepuisChrono(c, c.fin || null).pauseMinutes;
    if (minutes === notee) return;
    c.enPause = false; c.debutPause = null;
    if (!minutes) { c.pauses = []; return; }
    const deb = new Date(c.debut).getTime(), fin = c.fin ? new Date(c.fin).getTime() : Date.now();
    const ms = minutes * 60000;
    const midi = new Date(c.debut); midi.setHours(12, 0, 0, 0);
    let d = midi.getTime();
    if (d < deb || d + ms > fin) d = deb + Math.max(0, Math.floor((fin - deb - ms) / 2));
    c.pauses = [{ d: new Date(d).toISOString(), f: new Date(d + ms).toISOString(), manuelle: true }];
  }

  /* « Reprendre » après « Terminer » : le même jour, l'interruption devient une pause ;
     un autre jour, une nouvelle journée commence (la précédente rejoint le relevé). */
  function reprendreIntervention() {
    const c = R.chrono;
    const maintenant = new Date().toISOString();
    if (!R.multiJours && c.debut && c.fin) {
      if (dateLocale(c.fin) === dateLocale(maintenant)) {
        c.pauses = c.pauses || [];
        c.pauses.push({ d: c.fin, f: maintenant });
        toast('Reprise — l\'interruption de ' + heureCourte(c.fin) + ' à ' + heureCourte(maintenant) + ' est déduite', 4000);
        c.fin = null;
        R.statut = 'en cours';
      } else {
        const j = versReleve(c.fin);
        nouvelleJournee(maintenant);
        toast('Jour 2 commencé à ' + heureCourte(maintenant) + ' — journée du ' + libelleJour(j) + ' enregistrée', 5000);
      }
    } else if (R.multiJours && !c.jourEnCours) {
      nouvelleJournee(maintenant);
      toast('Jour ' + (R.jours.length + 1) + ' commencé à ' + heureCourte(maintenant), 3500);
    }
    planifier(); rendreChrono(); sauver(true);
  }
  /* Chrono resté lancé depuis un jour précédent : on demande l'heure de fin de cette
     journée et l'heure de reprise aujourd'hui. */
  function feuilleOubliChrono() {
    const c = R.chrono;
    const jour1 = dateLocale(c.debut);
    const finDefaut = heureCourte(c.debut) < '17:00' ? '17:00' : heureCourte(new Date(new Date(c.debut).getTime() + 3600000).toISOString());
    const maintenantHeure = heureCourte(new Date().toISOString());
    const repriseDefaut = maintenantHeure < '08:00' ? maintenantHeure : '08:00';
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Chrono resté lancé</h3>
      <p class="sub">Le chrono tourne depuis le <strong>${esc(Report.frDate(jour1))} à ${esc(heureCourte(c.debut))}</strong> : il n'a sans doute pas été arrêté en fin de journée.</p>
      <div class="grid2">
        <div class="field"><label>Fin de journée le ${esc(Report.frDate(jour1))}</label><input type="time" id="oubliFin" value="${esc(finDefaut)}"></div>
        <div class="field"><label>Reprise aujourd'hui</label><input type="time" id="oubliReprise" value="${esc(repriseDefaut)}"></div>
      </div>
      <p class="small">La journée du ${esc(Report.frDate(jour1))} rejoint le relevé des journées ; celle d'aujourd'hui continue depuis l'heure de reprise.</p>
      <div class="btnrow"><button class="btn grey" data-a="oubli-nuit">Non : travail continu (de nuit)</button>
        <button class="btn" data-a="oubli-ok">Enregistrer</button></div>
      <button class="btn ghost wide" style="margin-top:8px" data-a="fermer">Annuler</button></div>`, (panneau) => {
      panneau.addEventListener('click', (e) => {
        if (e.target.closest('[data-a="oubli-nuit"]')) {
          R.chrono.nuit = true;             // on ne redemande plus pour ce chrono
          planifier(); rendreChrono();
          panneau.closest('.sheet').remove();
          toast('Compris : le temps continue sans interruption');
          return;
        }
        if (!e.target.closest('[data-a="oubli-ok"]')) return;
        const hFin = $('#oubliFin', panneau).value || finDefaut;
        const hRep = $('#oubliReprise', panneau).value || repriseDefaut;
        let finIso = new Date(jour1 + 'T' + hFin + ':00').toISOString();
        if (new Date(finIso) <= new Date(c.debut)) finIso = new Date(new Date(c.debut).getTime() + 60000).toISOString();
        let repriseIso = new Date(todayISO() + 'T' + hRep + ':00').toISOString();
        if (new Date(repriseIso) > new Date()) repriseIso = new Date().toISOString();
        const j = versReleve(finIso);
        nouvelleJournee(repriseIso);
        planifier(); rendreChrono(); sauver(true);
        panneau.closest('.sheet').remove();
        toast('Journée du ' + libelleJour(j) + ' enregistrée — aujourd\'hui depuis ' + heureCourte(repriseIso), 5000);
      });
    });
  }

  function rendreChrono() {
    const barre = $('#chronoBarre');
    if (!barre) return;
    const c = R.chrono;
    const icoPlay = (ICO.play && ICO.play(14)) || '', icoPen = (ICO.pen && ICO.pen(14)) || '';
    const smsLien = (txt) => (R.client && R.client.nom ? ' • <a href="#" data-a="sms-arrivee" style="color:var(--bleu,#06baf2);text-decoration:underline">' + txt + '</a>' : '');
    const avertissementOubli = chronoOublie()
      ? `<div class="chrono-oubli">Chrono lancé le ${esc(Report.frDate(dateLocale(c.debut)))} à ${esc(heureCourte(c.debut))} et jamais arrêté.
          <button type="button" class="btn sm" data-a="chrono-oubli">Corriger</button></div>` : '';
    const boutonsEnCours = `<div class="chrono-actions">
          <button class="btn sm grey" data-a="chrono-pause">${c.enPause ? (icoPlay + ' Reprendre') : (((ICO.pause && ICO.pause(14)) || '') + ' Pause')}</button>
          <button class="btn sm or" data-a="chrono-terminer">${(ICO.stop && ICO.stop(14)) || ''} Terminer</button>
        </div>`;

    if (R.multiJours && Array.isArray(R.jours) && (R.jours.length > 0 || c.jourEnCours)) {
      const tot = duree();
      const listeJours = R.jours.map(libelleJour).join(' • ');
      if (c.jourEnCours && c.debut) {
        // une journée est en cours
        barre.innerHTML = `<div class="chrono-encours">
          <div class="chrono-temps"><span class="chrono-label">Jour ${R.jours.length + 1} — ${c.enPause ? 'en pause depuis' : 'sur site depuis'} ${esc(heureCourte(c.enPause ? c.debutPause : c.debut))}</span>
            <strong id="chronoTemps">${dureeTexte()}</strong></div>
          ${boutonsEnCours}</div>
          ${avertissementOubli}
          <p class="chrono-note">${listeJours ? 'Jours précédents : ' + esc(listeJours) + ' • ' : ''}cumul ${esc(Report.formatDuree(tot) || '0 min')}${(c.pauses || []).length ? ' • ' + c.pauses.length + ' pause(s) aujourd\'hui' : ''}${smsLien('SMS d\'arrivée')}</p>`;
      } else {
        barre.innerHTML = `<div class="chrono-encours">
          <div class="chrono-temps"><span class="chrono-label">Heures cumulées (${R.jours.length} jour(s))</span>
            <strong id="chronoTemps">${Report.formatDuree(tot) || '0 min'}</strong></div>
          <div class="chrono-actions">
            <button class="btn sm" data-a="chrono-reprendre" title="Commencer une nouvelle journée d'intervention">${icoPlay} Reprendre</button>
            <button class="btn sm grey" data-a="chrono-ajuster">${icoPen} Relevé jours</button></div></div>
          <p class="chrono-note">${esc(listeJours)} • ${Report.dureeDecimale(tot)} h</p>`;
      }
    } else if (!c.debut) {
      barre.innerHTML = `<button class="btn chrono-demarrer" data-a="chrono-demarrer" style="width:100%">
        ${(ICO.play && ICO.play(16)) || ''} Démarrer l'intervention</button>
        <p class="chrono-note">L'heure de début est enregistrée automatiquement.${smsLien('Prévenir le contact par SMS')}</p>`;
    } else if (!c.fin) {
      barre.innerHTML = `<div class="chrono-encours">
        <div class="chrono-temps"><span class="chrono-label">${c.enPause ? 'En pause depuis' : 'Sur site depuis'}</span>
          <strong id="chronoTemps">${dureeTexte()}</strong></div>
        ${boutonsEnCours}</div>
        ${avertissementOubli}
        <p class="chrono-note">Début ${Report.heureFr(c.debut)}${(c.pauses || []).length ? ' — ' + c.pauses.length + ' pause(s) déduite(s)' : ''}${smsLien('SMS d\'arrivée')}</p>`;
    } else {
      const pauseFin = Report.jourDepuisChrono(c, c.fin).pauseMinutes;
      barre.innerHTML = `<div class="chrono-encours">
        <div class="chrono-temps"><span class="chrono-label">Temps sur site</span><strong>${Report.formatDuree(duree()) || '0 min'}</strong></div>
        <div class="chrono-actions">
          <button class="btn sm" data-a="chrono-reprendre" title="Reprendre l'intervention (un autre jour : nouvelle journée)">${icoPlay} Reprendre</button>
          <button class="btn sm grey" data-a="chrono-ajuster">${icoPen} Ajuster</button></div></div>
        <p class="chrono-note">De ${Report.heureFr(c.debut)} à ${Report.heureFr(c.fin)}${pauseFin ? ' — pause ' + esc(Report.formatDuree(pauseFin * 60000)) : ''} • ${Report.dureeDecimale(duree())} h</p>`;
    }
    clearInterval(tic);
    if (c.debut && !c.fin && !c.enPause) {
      tic = setInterval(() => { const el = $('#chronoTemps'); if (el) el.textContent = dureeTexte(); else clearInterval(tic); }, 1000);
    }
  }

  /* ===================== Rendu ======================================= */
  function catDe(id) { return (S.categories || []).find(c => c.id === id) || S.categories[S.categories.length - 1] || { id: 'INFO', libelle: 'Informatif', couleur: '#475569', fond: '#e2e8f0', icone: 'ℹ️' }; }
  function domDe(id) { return (S.domaines || []).find(d => d.id === id) || { id: '', libelle: '—', icone: '' }; }

  function rendreTout() {
    const bm = $('#brandMark'), bn = $('#brandName'), tl = $('#topbarLogo');
    if (tl && window.LOGO_BFR_TOPBAR && tl.getAttribute('src') !== window.LOGO_BFR_TOPBAR) {
      tl.src = window.LOGO_BFR_TOPBAR;
    }
    if (bn) bn.textContent = S.societe.nom || 'Rapport d\'intervention';
    if (bm) {
      if (S.societe.logo) { bm.innerHTML = '<img src="' + S.societe.logo + '" alt="logo">'; }
      else bm.textContent = S.societe.sigle || 'SAV';
    }
    const e = Report.etat(R, S);
    const hn = $('#hdrNum');
    if (hn) {
      // responsable SAV : son N° d'intervention (le numéro automatique du rapport ne le concerne pas)
      hn.textContent = RSAV ? (R.numeroIntervention ? 'N° ' + R.numeroIntervention : 'Fiche') + (R.client.nom ? ' • ' + R.client.nom : '')
        : (R.signatureClient.dataUrl ? '✔ Signé • ' : '') + 'N° ' + (R.numero || '—') + (R.client.nom ? ' • ' + R.client.nom : '');
    }
    if (RSAV) {
      rendreEntete();
      rendreFicheRSAV();
      return;
    }
    rendreChrono();
    rendreEntete();
    rendreEvenements(e);
    rendreCloture(e);
    $$('.compteur-ev').forEach(el => { el.textContent = String(e.evenements.length); });
  }

  function rendreEntete() {
    const zone = $('#zoneEntete');
    if (!zone) return;
    synchroniserEntites();
    const c = R.client, m = R.machine;
    const machinesValides = (R.machines || []).filter(x => x && (x.designation || x.modele || x.serie));
    const renseigne = c.nom || m.designation || machinesValides.length > 0 || (RSAV && R.numeroIntervention);
    const recapMachines = machinesValides.length > 1
      ? `<div><span>Machines</span><strong>${machinesValides.length} machines (${esc(machinesValides.map(x => x.designation || 'Machine').join(', '))})</strong></div>`
      : `<div><span>Machine</span><strong>${esc([m.designation, m.modele].filter(Boolean).join(' — ') || '—')}</strong></div>
         <div><span>N° série</span><strong>${esc(m.serie || '—')}</strong></div>`;

    const techsValides = (R.techniciens || []).filter(t => t && t.nom);
    const recapTechs = techsValides.length > 1
      ? `<div><span>Techniciens</span><strong>${esc(techsValides.map(t => t.nom + (t.fonction ? ' (' + t.fonction + ')' : '')).join(' · '))}</strong></div>`
      : '';

    const fiche = R.fiche || null;
    zone.innerHTML = blocFichesRecues() + `
      <div class="card">
        <h2>${RSAV ? 'Fiche d\'intervention à préparer' : 'Intervention'} <button class="btn sm grey" data-a="editer-client">${(ICO.pen && ICO.pen(14)) || ''} ${renseigne ? 'Modifier' : 'Renseigner'}</button></h2>
        ${!RSAV && fiche ? `<p class="small fiche-origine">${(ICO.mail && ICO.mail(13)) || ''} Préparée par ${esc((fiche.par && fiche.par.nom) || 'le SAV')}${fiche.datePrevue ? ' — prévue le ' + esc(Report.frDate(fiche.datePrevue)) : ''}</p>` : ''}
        ${renseigne
          ? `<div class="recap">
              ${RSAV ? `<div><span>N° d'intervention</span><strong>${esc(R.numeroIntervention || '—')}</strong></div>
                <div><span>Date prévue</span><strong>${esc(Report.frDate(R.date) || '—')}</strong></div>` : ''}
              <div><span>Client</span><strong>${esc(c.nom || '—')}</strong></div>
              <div><span>Lieu</span><strong>${esc(c.lieu || c.adresse || '—')}</strong></div>
              ${recapMachines}
              <div><span>Contact</span><strong>${esc(c.contact || '—')}${c.tel ? ' · ' + esc(c.tel) : ''}</strong></div>
              ${recapTechs}
              <div><span>Type</span><strong>${esc((Report.TYPES_INTERVENTION[R.typeIntervention] || {}).libelle || 'Non précisé')}</strong></div>
              <div><span>Objet</span><strong>${esc(R.objet || '—')}</strong></div>
              <div><span>Langue du rapport</span><strong>${R.langue.active && R.langue.code
                ? 'français + ' + esc(I18N.natif(R.langue.code))
                : 'français'}</strong></div>
            </div>
            ${!RSAV && fiche && fiche.consignes ? `<div class="sticky-note fiche-consignes" style="margin-top:10px"><strong>Consignes du SAV</strong><br>${esc(fiche.consignes).replace(/\n/g, '<br>')}</div>` : ''}
            ${RSAV ? '' : `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--bord,#cbd5e1)">
              <button type="button" class="btn sm" data-a="sms-arrivee" style="width:100%;display:flex;align-items:center;justify-content:center;gap:6px;background:#f0f9ff;border:1.5px solid var(--bleu,#06baf2);color:#0284c7;font-weight:600;padding:7px 10px;font-size:12.5px">
                ${(ICO.sms && ICO.sms(15)) || '💬'} Prévenir le contact par SMS (arrivée sur site)
              </button>
            </div>`}`
          : `<p class="hint">${RSAV ? 'Renseignez le client, la machine, la date prévue et l\'objet : ils partent dans la fiche envoyée au technicien.'
              : 'Renseignez le client et la machine : ces informations se retrouvent dans le rapport.'}</p>
             <button class="btn wide" data-a="editer-client">Client & machine</button>`}
      </div>`;
  }

  /* Couleurs et libellé d'un évènement : vert « Travail réalisé », ou la catégorie
     (priorité) d'un constat. */
  const STYLE_TRAVAIL = { couleur: '#15803d', fond: '#dcfce7' };
  const FONDS_RESULTAT = { termine: '#ccfbf1', resolu: '#dcfce7', partiel: '#ffedd5', surveiller: '#fef3c7' };
  function styleEvenement(ev) {
    if (Report.estDemande(ev)) {
      return { couleur: Report.COULEUR_DEMANDE, fond: '#e0f2fe', libelle: Report.typeDemande(ev).libelle,
        ico: (ICO.demande && ICO.demande(16)) || '💬' };
    }
    if (Report.estFormation(ev)) {
      return { couleur: Report.COULEUR_FORMATION, fond: Report.FOND_FORMATION, libelle: 'Formation',
        ico: (ICO.formation && ICO.formation(16)) || '🎓' };
    }
    if (Report.estTravail(ev)) {
      return { couleur: STYLE_TRAVAIL.couleur, fond: STYLE_TRAVAIL.fond, libelle: 'Travail réalisé',
        ico: (ICO.wrench && ICO.wrench(16)) || '🔧' };
    }
    const cat = catDe(ev.categorie);
    return { couleur: cat.couleur, fond: cat.fond, libelle: cat.libelle,
      ico: (ICO.categorie && ICO.categorie(cat.id || cat.icone, 16)) || '' };
  }
  /* Pastille sous le texte : résultat du travail, ou « corrigé sur place ». */
  function mentionCarte(ev) {
    if (Report.estTravail(ev)) {
      const r = Report.RESULTATS[ev.resultat];
      return r ? `<span class="ev-mention" style="--c:${r.couleur};--f:${FONDS_RESULTAT[ev.resultat]}">Résultat : ${esc(r.libelle)}</span>` : '';
    }
    return ev.corrige ? `<span class="ev-mention">✓ Corrigé pendant l'intervention</span>` : '';
  }

  /* Carte d'une session de formation : intitulé, participants, évaluations,
     émargement, et ce qui manque pour la valider. */
  function carteFormation(ev) {
    const st = styleEvenement(ev);
    const b = Report.bilanFormation(ev), f = b.f;
    const horaires = [f.debut, f.fin].filter(Boolean).join(' - ');
    const photos = (ev.photos || []).filter(p => p && p.dataUrl);
    const evals = Report.EVALUATIONS;
    const pastilles = ['acquis', 'consolider', 'non'].filter(k => b[k])
      .map(k => `<span class="ev-mention" style="--c:${evals[k].couleur};--f:${evals[k].fond}">${esc(evals[k].libelle)} : ${b[k]}</span>`).join(' ');
    return `<div class="ev-carte formation" data-ev="${ev.id}" style="--c:${st.couleur};--f:${st.fond}">
      <div class="ev-tete">
        <span class="ev-dom">${st.ico} ${esc(f.titre || 'Formation')}</span>
        ${ev.machineNom ? `<span class="pill" style="background:var(--bfr-primary-light);color:var(--bfr-secondary);font-weight:600;border:1px solid var(--bfr-primary-border)">${(ICO.gear && ICO.gear(13)) || ''} ${esc(ev.machineNom)}</span>` : ''}
        <span class="ev-heure">${esc(horaires || Report.heureFr(ev.heure))}</span>
      </div>
      <div class="ev-corps">
        ${photos.length ? `<div class="ev-vignettes">${photos.slice(0, 2).map(p => `<img src="${p.dataUrl}" alt="">`).join('')}</div>` : ''}
        <div class="ev-texte-bloc">
          <p class="ev-texte"><strong>${b.n} participant${b.n > 1 ? 's' : ''}</strong>${b.n ? ' : ' + esc(b.participants.slice(0, 4).map(p => p.nom).join(', ')) + (b.n > 4 ? '…' : '') : ''}</p>
          ${pastilles}
          <div class="fm-carte-etat ${b.complet ? 'ok' : 'ko'}">${b.complet
            ? '✓ Formation complète — émargement ' + b.signes + '/' + b.n
            : 'À compléter : ' + esc(b.manques.join(', '))}</div>
        </div>
      </div>
      <div class="ev-pied">
        <span class="pill">${f.points.length} point(s) abordé(s)</span>
        <span class="pill${b.n && b.signes === b.n ? '' : ' surv'}">émargement ${b.signes}/${b.n}</span>
        <div class="ev-actions-pied">
          <button type="button" class="btn-ev-pill modifier" data-a="modifier-ev" data-id="${ev.id}" title="Compléter cette formation">${(ICO.pen && ICO.pen(13)) || ''} Compléter</button>
        </div>
      </div>
    </div>`;
  }

  /* Carte d'une demande du client : type, délai, demandeur, détail, pièces demandées. */
  function carteDemande(ev) {
    const st = styleEvenement(ev), d = Report.demandeDe(ev), dl = Report.delaiDemande(ev);
    const texte = Report.valeur(ev.texte);
    const photos = (ev.photos || []).filter(p => p && p.dataUrl);
    return `<div class="ev-carte demande" data-ev="${ev.id}" style="--c:${st.couleur};--f:${st.fond}">
      <div class="ev-tete">
        <span class="ev-dom">${st.ico} ${esc(d.type ? st.libelle : 'Demande client')}</span>
        ${ev.machineNom ? `<span class="pill" style="background:var(--bfr-primary-light);color:var(--bfr-secondary);font-weight:600;border:1px solid var(--bfr-primary-border)">${(ICO.gear && ICO.gear(13)) || ''} ${esc(ev.machineNom)}</span>` : ''}
        <span class="ev-heure">${esc(Report.heureFr(ev.heure))}</span>
      </div>
      <div class="ev-corps">
        ${photos.length ? `<div class="ev-vignettes">${photos.slice(0, 2).map(p => `<img src="${p.dataUrl}" alt="">`).join('')}</div>` : ''}
        <div class="ev-texte-bloc">
          ${d.demandeur ? `<p class="small" style="margin:0 0 4px">Demandé par <strong>${esc(d.demandeur)}</strong>${d.fonction ? ' (' + esc(d.fonction) + ')' : ''}</p>` : ''}
          <p class="ev-texte">${texte ? esc(texte.length > 180 ? texte.slice(0, 180) + '…' : texte) : (d.pieces.length ? '' : '<em>Détail à compléter…</em>')}</p>
          ${d.pieces.length ? `<ul class="dm-carte-pieces">${d.pieces.slice(0, 4).map(x => `<li>${esc(x.quantite || 1)} × ${esc(x.denomination || x.reference)}${x.reference && x.denomination ? ' <small>réf. ' + esc(x.reference) + '</small>' : ''}</li>`).join('')}${d.pieces.length > 4 ? '<li>…</li>' : ''}</ul>` : ''}
          ${dl ? `<span class="ev-mention" style="--c:${dl.couleur};--f:#f8fafc">Délai : ${esc(dl.libelle)}</span>` : ''}
        </div>
      </div>
      <div class="ev-pied">
        ${d.pieces.length ? `<span class="pill">${d.pieces.length} pièce(s)</span>` : ''}
        ${photos.length ? `<span class="pill">${photos.length} photo(s)</span>` : ''}
        ${!dl ? '<span class="pill surv">délai non précisé</span>' : ''}
        <div class="ev-actions-pied">
          <button type="button" class="btn-ev-pill modifier" data-a="modifier-ev" data-id="${ev.id}" title="Modifier cette demande">${(ICO.pen && ICO.pen(13)) || ''} Modifier</button>
        </div>
      </div>
    </div>`;
  }

  function carteEvenement(ev, i) {
    if (Report.estFormation(ev)) return carteFormation(ev);
    if (Report.estDemande(ev)) return carteDemande(ev);
    const st = styleEvenement(ev), dom = domDe(ev.domaine);
    const travail = Report.estTravail(ev);
    const texte = Report.valeur(ev.texte);
    return `<div class="ev-carte${travail ? ' travail' : ''}" data-ev="${ev.id}" style="--c:${st.couleur};--f:${st.fond}">
      <div class="ev-tete">
        <span class="ev-dom">${(ICO.domaine && ICO.domaine(dom.id || dom.icone, 16)) || ''} ${esc(dom.libelle)}</span>
        ${ev.machineNom ? `<span class="pill" style="background:var(--bfr-primary-light);color:var(--bfr-secondary);font-weight:600;border:1px solid var(--bfr-primary-border)">${(ICO.gear && ICO.gear(13)) || ''} ${esc(ev.machineNom)}</span>` : ''}
        <span class="ev-cat">${st.ico} ${esc(st.libelle)}</span>
        <span class="ev-heure">${esc(Report.heureFr(ev.heure))}</span>
      </div>
      <div class="ev-corps">
        ${(ev.photos || []).filter(p => p && p.dataUrl).length ? `<div class="ev-vignettes">${ev.photos.filter(p => p && p.dataUrl).slice(0, 3).map(p => `<img src="${p.dataUrl}" alt="">`).join('')}</div>` : ''}
        <div class="ev-texte-bloc">
          <p class="ev-texte">${texte ? esc(texte.length > 180 ? texte.slice(0, 180) + '…' : texte) : '<em>Annotation à compléter…</em>'}</p>
          ${mentionCarte(ev)}
        </div>
      </div>
      <div class="ev-pied">
        ${(ev.photos || []).length ? `<span class="pill">${ev.photos.length} photo(s)</span>` : '<span class="pill">sans photo</span>'}
        ${!ev.texte ? '<span class="pill surv">texte manquant</span>' : ''}
        <div class="ev-actions-pied">
          <button type="button" class="btn-ev-pill basculer" data-a="basculer-nature" data-id="${ev.id}"
            title="${travail ? 'Classer cet évènement dans les constats' : 'Classer cet évènement dans les travaux réalisés'}">${travail
              ? ((ICO.eye && ICO.eye(13)) || '') + ' En constat'
              : ((ICO.wrench && ICO.wrench(13)) || '') + ' En travail'}</button>
          <button type="button" class="btn-ev-pill apercu" data-a="apercu-ev" data-id="${ev.id}" title="Aperçu débrief client">${(ICO.eye && ICO.eye(13)) || ''} Aperçu</button>
          <button type="button" class="btn-ev-pill modifier" data-a="modifier-ev" data-id="${ev.id}" title="Modifier cet évènement">${(ICO.pen && ICO.pen(13)) || ''} Modifier</button>
        </div>
      </div>
    </div>`;
  }

  function rendreEvenements(e) {
    const zone = $('#zoneEvenements');
    if (!zone) return;
    const evs = R.evenements.slice().sort((a, b) => new Date(a.heure || 0) - new Date(b.heure || 0));
    const travaux = evs.filter(x => Report.estTravail(x));
    const constats = evs.filter(x => Report.estConstat(x));
    const formations = evs.filter(x => Report.estFormation(x));
    const demandes = evs.filter(x => Report.estDemande(x));
    /* Listes séparées dès qu'il y a un travail réalisé, une formation, une demande ou
       un type d'intervention ; un ancien rapport sans travaux garde sa liste unique. */
    const separer = travaux.length > 0 || formations.length > 0 || demandes.length > 0 || !!R.typeIntervention;
    const groupe = (cls, ico, titre, liste, vide) =>
      `<div class="ev-groupe-titre ${cls}">${ico} ${titre} <span class="compte">${liste.length}</span></div>` +
      (liste.length ? `<div class="ev-liste">${liste.map(carteEvenement).join('')}</div>` : `<p class="hint">${vide}</p>`);
    const blocTravaux = groupe('travaux', (ICO.wrench && ICO.wrench(16)) || '🔧', 'Travaux réalisés', travaux,
      'Aucun travail réalisé pour l\'instant.');
    const blocConstats = groupe('constats', (ICO.eye && ICO.eye(16)) || '🔍', 'Constats', constats,
      'Aucun constat pour l\'instant.');
    // onglet « Formations » : toujours présent, avec son bouton d'ajout
    const blocFormations =
      `<div class="ev-groupe-titre formations">${(ICO.formation && ICO.formation(16)) || '🎓'} Formations <span class="compte">${formations.length}</span>
         <button type="button" class="btn-ev-pill ajout-formation" data-a="ajouter-formation">${(ICO.plus && ICO.plus(13)) || '+'} Nouvelle formation</button></div>` +
      (formations.length ? `<div class="ev-liste">${formations.map(carteEvenement).join('')}</div>`
        : '<p class="hint">Aucune formation pour l\'instant. Une formation réunit le programme, l\'évaluation et la signature de chaque opérateur formé.</p>');
    // onglet « Demandes du client » : devis, audit, modification… à transmettre au SAV
    const blocDemandes =
      `<div class="ev-groupe-titre demandes">${(ICO.demande && ICO.demande(16)) || '💬'} Demandes du client <span class="compte">${demandes.length}</span>
         <button type="button" class="btn-ev-pill ajout-demande" data-a="ajouter-demande">${(ICO.plus && ICO.plus(13)) || '+'} Nouvelle demande</button></div>` +
      (demandes.length ? `<div class="ev-liste">${demandes.map(carteEvenement).join('')}</div>`
        : '<p class="hint">Aucune demande pour l\'instant. Notez ici ce que le client demande : devis de pièces ou d\'intervention, audit, formation, modification…</p>');
    zone.innerHTML = `
      <div class="card">
        <h2>Évènements <span class="pill compteur-ev">0</span></h2>
        <p class="hint">${separer
          ? '<strong>Travaux réalisés</strong> : ce que vous avez fait. <strong>Constats</strong> : ce que vous avez observé, avec une priorité. <strong>Demandes du client</strong> : devis, audit, modification à donner au SAV. <strong>Formations</strong> : les opérateurs formés, avec leur émargement. Appuyez sur un évènement pour le compléter ; « En travail / En constat » le change de liste.'
          : 'Chaque constat, défaut ou information relevée sur la machine. Appuyez sur un évènement pour le compléter ou le corriger à tout moment.'}</p>
        ${e.securite ? `<div class="alerte-securite">${(ICO.shieldAlert && ICO.shieldAlert(18)) || ''} ${e.securite} point(s) de sécurité ou d'urgence — ils apparaîtront en tête des constats.</div>` : ''}
        ${!evs.length
          ? `<div class="ev-vide">
               <span class="ev-vide-ico">${(ICO.fileText && ICO.fileText(36)) || ''}</span>
               <p>Aucun évènement pour l'instant.</p>
               <p class="small">Commencez par le premier : travail ou constat → annotation → photo → résultat ou catégorie.</p>
               <div class="ev-vide-ajouts">
                 <button type="button" class="btn-ev-pill ajout-demande" data-a="ajouter-demande">${(ICO.demande && ICO.demande(13)) || '💬'} Noter une demande du client</button>
                 <button type="button" class="btn-ev-pill ajout-formation" data-a="ajouter-formation">${(ICO.formation && ICO.formation(13)) || '🎓'} Ajouter une formation des opérateurs</button>
               </div>
             </div>`
          : !separer
            ? `<div class="ev-liste">${evs.map(carteEvenement).join('')}</div>`
            : (R.typeIntervention === 'audit' ? blocConstats + blocTravaux : blocTravaux + blocConstats) + blocDemandes + blocFormations}
      </div>`;
  }

  function rendreCloture(e) {
    const zone = $('#zoneCloture');
    if (!zone) return;
    const signe = !!(R.signatureClient && R.signatureClient.dataUrl);
    const tr = Report.calculerTrajet ? Report.calculerTrajet(R.trajet, e.duree) : null;
    zone.innerHTML = `
      <div class="card">
        <h2>Compte rendu</h2>
        <div class="field"><label>Résumé / synthèse de l\'intervention</label>
          <textarea data-k="resumeTechnicien" rows="4" spellcheck="true" lang="fr" placeholder="Ex. Audit complet du groupe hydraulique : courroie détendue, roulement d'arbre principal en fin de vie. Remplacement de la courroie, graissage, essai en charge concluant.">${esc(R.resumeTechnicien)}</textarea>
          <button type="button" class="btn-corriger" data-a="corriger-champ" data-cible="resumeTechnicien">${(ICO.check && ICO.check(13)) || '✓'} Corriger</button></div>
        <div class="field"><label>Travaux réalisés — résumé</label>
          <textarea data-k="actions" rows="3" spellcheck="true" lang="fr" placeholder="Ex. Remplacement courroie XPB 2360, réglage tension, graissage des paliers…">${esc(R.actions)}</textarea>
          <button type="button" class="btn-corriger" data-a="corriger-champ" data-cible="actions">${(ICO.check && ICO.check(13)) || '✓'} Corriger</button>
          <p class="small" style="margin-top:4px">Imprimé en tête de la partie « Travaux réalisés », avant le détail des travaux saisis en évènements.</p></div>
        <div class="field"><label>Travaux à prévoir (base du devis)</label>
          <textarea data-k="aPrevoir" rows="3" spellcheck="true" lang="fr" placeholder="Ex. Remplacer le roulement principal sous 48 h, 4 silentblocs…">${esc(R.aPrevoir)}</textarea>
          <button type="button" class="btn-corriger" data-a="corriger-champ" data-cible="aPrevoir">${(ICO.check && ICO.check(13)) || '✓'} Corriger</button></div>
        <div class="grid2">
          ${champSelect('travauxTermines', 'Travaux terminés', ['', 'Oui', 'Non', 'Partiellement'])}
          <div class="field"><label>Fait le</label><input type="date" data-k="faitLe" value="${esc(R.faitLe || todayISO())}"></div>
        </div>
      </div>

      <div class="card" id="cardPieces">
        <h2>Pièces de rechange
          ${(R.pieces && R.pieces.length) ? `<span class="pill">${R.pieces.length} pièce${R.pieces.length > 1 ? 's' : ''}</span>` : ''}
        </h2>
        <p class="hint">Pièces échangées ou laissées dans le stock du client sur place. La signature du client vaudra pour acceptation du devis final.</p>
        ${(R.pieces || []).some(p => p && p.prevue) ? `<p class="hint" style="color:#9a3412"><strong>Pièces préparées par le SAV :</strong> indiquez pour chacune si elle reste sur site ou revient ; seules les pièces laissées sur site figurent dans le rapport.</p>` : ''}
        ${rendreTableauPieces()}
        <p class="hint" style="margin-top:8px">Ajout d'une pièce : bouton « Ajouter une pièce » en bas de l'écran.</p>
      </div>

      <div class="card" id="cardPhotosLibres">
        <h2>Photos complémentaires
          ${(R.photosLibres || []).length ? `<span class="pill">${R.photosLibres.length} photo${R.photosLibres.length > 1 ? 's' : ''}</span>` : ''}
        </h2>
        <p class="hint">Photos qui ne sont pas rattachées à un évènement (vue d'ensemble, plaque de la machine…). Elles sont imprimées à la fin du rapport.</p>
        <button class="btn ghost wide" data-a="photos-libres">${(ICO.camera && ICO.camera(18)) || ''} ${(R.photosLibres || []).length ? 'Voir ou ajouter des photos' : 'Ajouter des photos'}</button>
      </div>

      <div class="card" id="cardTrajet">
        <h2>Temps de route &amp; Déplacement
          ${(tr && tr.actif) ? `<span class="pill" style="background:#e0f2fe;color:#0369a1">${tr.totalRoute.texte}</span>` : ''}
        </h2>
        <p class="hint">Horaires aller et retour. Le retour est automatiquement estimé sur la base de l'aller avant la signature client.</p>
        ${rendreContenuTrajet(tr)}
      </div>

      <div class="card">
        <h2>Point client & signature</h2>
        ${signe
          ? `<div class="signe-ok">${(ICO.checkCircle && ICO.checkCircle(18)) || ''} Signé par <strong>${esc(R.signatureClient.nom || 'le client')}</strong>
               ${R.signatureClient.heure ? 'à ' + esc(R.signatureClient.heure) : ''}
               <img src="${R.signatureClient.dataUrl}" alt="signature"></div>
             <div class="btnrow" style="margin-top:8px">
               <button class="btn sm grey" id="btnSigner" data-a="signer">Refaire signer</button>
               <button class="btn sm grey" data-a="effacer-signature">Effacer</button>
             </div>`
          : `<p class="hint">En fin d'intervention : présentez le déroulé au client, puis faites-le signer directement sur l'écran.</p>
             <button class="btn wide" id="btnSigner" data-a="signer">${(ICO.signature && ICO.signature(18)) || ''} Faire signer le client</button>`}
      </div>

      <div class="card">
        <h2>Soumettre le rapport</h2>
        <p class="hint">Le rapport est mis en forme selon le canevas « ${esc((S.canevas && S.canevas.nom) || 'standard')} » : ${e.evenements.length} évènement(s), ${e.nbPhotos} photo(s), ${Report.formatDuree(e.duree) || 'durée non mesurée'}.</p>
        ${(R.langue && R.langue.active && R.langue.code)
          ? `<div class="sticky-note" style="margin-bottom:10px;background:#f0fdf4;border-color:#86efac;font-size:12px">
               🌐 <strong>Rapport bilingue actif (${esc((typeof I18N !== 'undefined' && I18N.natif) ? I18N.natif(R.langue.code) : R.langue.code.toUpperCase())})</strong> : à la soumission, l'application génère les 2 PDF (français de référence + traduit) et vous permet d'envoyer le message au Client dans sa langue et au SAV en français, avec les 2 PDF attachés.
             </div>`
          : ''}
        <button class="btn or wide" id="btnSoumettre" data-a="soumettre">${(ICO.send && ICO.send(18)) || ''} Soumettre le rapport</button>
        <div class="btnrow" style="margin-top:8px">
          <button class="btn ghost" data-a="apercu">${(ICO.eye && ICO.eye(18)) || ''} Aperçu PDF</button>
          <button class="btn grey" data-a="word">${(ICO.fileText && ICO.fileText(18)) || ''} Word</button>
        </div>
        ${(() => { const n = photosIntervention(R).filter(ph => ph.dataUrl).length; return n
          ? `<button class="btn ghost wide" style="margin-top:8px" data-a="photos-zip">${(ICO.image && ICO.image(18)) || ''} Toutes les photos (${n}) — dossier .zip</button>`
          : ''; })()}
        <p class="small" style="margin-top:8px">Destinataires : client <strong>${esc(R.client.email || 'non renseigné')}</strong> — SAV <strong>${esc(S.mail.destinataireSAV || 'non renseigné')}</strong>${S.mail.assistantSAV ? ` — Assistant SAV (CC) <strong>${esc(S.mail.assistantSAV)}</strong>` : ''}</p>
      </div>`;
  }

  function champSelect(cle, label, options) {
    let v = getPath(R, cle) || '';
    if (v && options.indexOf(v) < 0) {
      // valeur abîmée par une ancienne version (« Oui. », « oui ») : on retrouve le choix
      const net = String(v).trim().replace(/[.!\s]+$/, '').toLowerCase();
      const trouve = options.find(o => o && o.toLowerCase() === net);
      if (trouve) { v = trouve; setPath(R, cle, trouve); planifier(); }
    }
    return `<div class="field"><label>${esc(label)}</label><select data-k="${cle}">
      ${options.map(o => `<option value="${esc(o)}"${v === o ? ' selected' : ''}>${esc(o || '— choisir —')}</option>`).join('')}</select></div>`;
  }

  /* ===================== Pièces de rechange ============================ */
  /* Choix du technicien pour une pièce préparée par le SAV : laissée sur site ou rapportée. */
  function choixPiecePrevue(p) {
    if (RSAV || !p.prevue) return '';
    const bouton = (statut, libelle) => `<button type="button" class="piece-choix${p.statut === statut ? ' on ' + statut : ''}"
      data-a="piece-statut" data-id="${esc(p.id)}" data-statut="${statut}">${libelle}</button>`;
    return `<div class="piece-prevue">
      <span class="piece-prevue-lib">Préparée par le SAV${p.quantitePrevue && p.quantitePrevue !== p.quantite ? ' (' + esc(p.quantitePrevue) + ' prévue' + (p.quantitePrevue > 1 ? 's' : '') + ')' : ''}${p.statut ? '' : ' — <strong>à indiquer</strong>'}</span>
      <div class="piece-choix-ligne">${bouton('laissee', '✓ Laissée sur site')}${bouton('rapportee', '↩ Rapportée')}</div></div>`;
  }

  /* Pièces en cartes : sur téléphone, toutes les informations et les boutons restent
     visibles (l'ancien tableau débordait et cachait « Modifier » / « Supprimer »). */
  function rendreTableauPieces() {
    const pcs = R.pieces || [];
    if (!pcs.length) {
      return '<p class="small" style="font-style:italic;color:var(--gris);padding:4px 0">' +
        (RSAV ? 'Aucune pièce à emporter pour l\'instant.' : 'Aucune pièce de rechange enregistrée pour cette intervention.') + '</p>';
    }
    return `<div class="pieces-liste">${pcs.map(p => {
      const mInfo = (typeof Report !== 'undefined' && Report.infoMachinePiece)
        ? Report.infoMachinePiece(p, R)
        : { serie: p.machineSerie || '', designation: p.machineNom || '' };
      const machine = [mInfo.serie ? 'N° ' + mInfo.serie : '', mInfo.designation].filter(Boolean).join(' — ');
      const rapportee = p.prevue && p.statut === 'rapportee';
      return `<div class="piece-carte${rapportee ? ' piece-rapportee' : ''}">
        ${!RSAV && p.photo ? `<button type="button" class="piece-photo" data-a="voir-photo-pc" data-id="${esc(p.id)}" title="Agrandir la photo">
            <img src="${esc(p.photo)}" alt="${esc(p.denomination || 'pièce')}"></button>` : ''}
        <div class="piece-info">
          <div class="piece-nom"><strong>${esc(p.denomination || p.reference || '—')}</strong><span class="piece-qte">× ${esc(p.quantite || 1)}</span></div>
          <div class="piece-detail">${p.reference ? 'Réf. <span class="piece-ref">' + esc(p.reference) + '</span>' : ''}${p.reference && machine ? ' · ' : ''}${esc(machine)}</div>
          ${choixPiecePrevue(p)}
        </div>
        <div class="piece-actions">
          <button type="button" class="btn sm grey" data-a="editer-piece" data-id="${esc(p.id)}" title="Modifier" aria-label="Modifier">${(ICO.pen && ICO.pen(14)) || '✎'}</button>
          <button type="button" class="btn sm danger" data-a="supprimer-piece" data-id="${esc(p.id)}" title="Supprimer" aria-label="Supprimer">${(ICO.trash && ICO.trash(14)) || '✕'}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  function rendreContenuTrajet(tr) {
    if (!tr || !tr.actif) {
      return `<div style="border:1.5px dashed #cbd5e1;border-radius:8px;padding:12px;text-align:center;background:#f8fafc">
        <p class="small" style="color:#64748b;margin:0 0 10px 0">Enregistrez les horaires de déplacement aller et retour pour les intégrer au rapport.</p>
        <button type="button" class="btn sm" data-a="editer-trajet">${(ICO.mapPin && ICO.mapPin(14)) || ''} Renseigner le temps de route</button>
      </div>`;
    }
    return `<div style="background:#f8fafc;border:1px solid var(--bord);border-radius:8px;padding:12px;margin:6px 0">
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;font-size:12.5px">
        <div style="background:#fff;padding:8px 10px;border-radius:6px;border:1px solid #e2e8f0">
          <div style="color:#64748b;font-size:11px;font-weight:600">🚗 Trajet Aller</div>
          <div style="font-weight:700;color:#1e293b;font-size:13.5px;margin-top:2px">${tr.aller.texte} <small style="font-weight:normal;color:#64748b">(${tr.aller.decimale} h)</small></div>
          <div style="color:#64748b;font-size:11px">${(tr.aller.heureDepart && tr.aller.heureArrivee) ? tr.aller.heureDepart + ' → ' + tr.aller.heureArrivee : 'Durée directe'}</div>
        </div>
        <div style="background:#fff;padding:8px 10px;border-radius:6px;border:1px solid #e2e8f0">
          <div style="color:#64748b;font-size:11px;font-weight:600">⏱️ Temps sur site</div>
          <div style="font-weight:700;color:#1e293b;font-size:13.5px;margin-top:2px">${tr.surSite.texte} <small style="font-weight:normal;color:#64748b">(${tr.surSite.decimale} h)</small></div>
          <div style="color:#64748b;font-size:11px">Chrono intervention</div>
        </div>
        <div style="background:#fff;padding:8px 10px;border-radius:6px;border:1px solid #e2e8f0">
          <div style="color:#64748b;font-size:11px;font-weight:600;display:flex;justify-content:space-between">
            <span>🔄 Trajet Retour</span>
            <span class="pill" style="font-size:9.5px;padding:1px 5px;${tr.retour.estime ? 'background:#fef3c7;color:#92400e' : 'background:#dcfce7;color:#166534'}">${tr.retour.estime ? 'Estimé' : 'Réel'}</span>
          </div>
          <div style="font-weight:700;color:#1e293b;font-size:13.5px;margin-top:2px">${tr.retour.texte} <small style="font-weight:normal;color:#64748b">(${tr.retour.decimale} h)</small></div>
          <div style="color:#64748b;font-size:11px">${(tr.retour.heureDepart && tr.retour.heureArrivee) ? (tr.retour.estime ? '~' : '') + tr.retour.heureDepart + ' → ' + (tr.retour.estime ? '~' : '') + tr.retour.heureArrivee : 'Durée estimée'}</div>
        </div>
      </div>
      <div style="margin-top:10px;padding-top:8px;border-top:1px dashed #cbd5e1;display:flex;justify-content:space-between;align-items:center;font-size:13px;flex-wrap:wrap;gap:6px">
        <span style="color:#475569">Total déplacement : <strong>${tr.totalRoute.texte}</strong> (${tr.totalRoute.decimale} h)</span>
        <span style="color:var(--bfr-secondary);font-weight:800;font-size:14px">TOTAL : ${tr.totalGeneral.texte} (${tr.totalGeneral.decimale} h)</span>
      </div>
      ${tr.note ? `<div style="margin-top:6px;font-size:12px;color:#64748b;font-style:italic">Note : ${esc(tr.note)}</div>` : ''}
    </div>
    <div class="btnrow" style="margin-top:8px">
      <button type="button" class="btn sm grey" data-a="editer-trajet">${(ICO.pen && ICO.pen(13)) || ''} Modifier le trajet</button>
      ${tr.retour.estime ? `<button type="button" class="btn sm or" data-a="cloturer-retour-reel">${(ICO.checkCircle && ICO.checkCircle(13)) || ''} Confirmer le retour réel</button>` : ''}
    </div>`;
  }

  function feuillePiece(pieceExistante) {
    const edit = !!pieceExistante;
    const p = pieceExistante || { id: uid('p'), denomination: '', reference: '', quantite: 1, photo: null, machineId: '', machineSerie: '', machineNom: '' };
    let photoEnCours = p.photo || null;

    synchroniserEntites();
    const machinesDispos = (R.machines || []).filter(m => m && (m.serie || m.designation || m.modele));
    const listeM = (machinesDispos.length > 0) ? machinesDispos : (R.machines || []);

    let selId = p.machineId || '';
    if (!selId && p.machineSerie) {
      const trouv = listeM.find(m => m && m.serie === p.machineSerie);
      if (trouv) selId = trouv.id;
    }
    if (!selId && !edit && listeM.length === 1 && (listeM[0].serie || listeM[0].designation || listeM[0].modele)) {
      selId = listeM[0].id || '';
    }

    const optionsMachinesHtml = listeM.map((m, idx) => {
      const numMach = idx + 1;
      const serie = (m.serie || '').trim();
      const nom = (m.designation || '').trim();
      const mod = (m.modele || '').trim();
      let lib = '';
      if (serie && nom) {
        lib = 'N° de série : ' + serie + ' — ' + nom + (mod ? ' (' + mod + ')' : '');
      } else if (serie) {
        lib = 'N° de série : ' + serie + (mod ? ' (' + mod + ')' : '');
      } else if (nom) {
        lib = nom + (mod ? ' (' + mod + ')' : '') + ' (Machine ' + numMach + ' - sans N° de série)';
      } else {
        lib = 'Machine ' + numMach;
      }
      const isSel = (selId && (m.id === selId || m.serie === selId));
      return `<option value="${esc(m.id || ('m_' + idx))}"${isSel ? ' selected' : ''}>${esc(lib)}</option>`;
    }).join('');

    function htmlZonePhoto(dataUrl) {
      if (dataUrl) {
        return `<div style="display:flex;align-items:center;gap:12px;background:#f8fafc;padding:10px;border-radius:8px;border:1px solid var(--bord)">
          <img src="${dataUrl}" alt="Photo pièce" style="width:68px;height:68px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;cursor:pointer" data-a="zoom-photo-pc" title="Agrandir">
          <div style="flex:1">
            <div style="font-size:12.5px;color:#1e293b;font-weight:600;margin-bottom:6px">Photo enregistrée</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn sm grey" data-a="changer-photo-pc">${(ICO.camera && ICO.camera(13)) || ''} Remplacer</button>
              <button type="button" class="btn sm danger" data-a="supprimer-photo-pc">${(ICO.trash && ICO.trash(13)) || ''} Supprimer</button>
            </div>
          </div>
        </div>`;
      }
      return `<div style="border:1.5px dashed #cbd5e1;border-radius:8px;padding:12px 10px;text-align:center;background:#f8fafc">
        <p class="small" style="color:#64748b;margin:0 0 10px 0">Prenez en photo la pièce ou son étiquette / référence.</p>
        <div class="btnrow" style="margin:0;justify-content:center;gap:8px">
          <button type="button" class="btn sm" data-a="photo-pc-cam">${(ICO.camera && ICO.camera(14)) || ''} Prendre une photo</button>
          <button type="button" class="btn sm ghost" data-a="photo-pc-gal">${(ICO.image && ICO.image(14)) || ''} Galerie</button>
        </div>
      </div>`;
    }

    const panneau = Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>${edit ? 'Modifier la pièce' : (RSAV ? 'Ajouter une pièce à emporter' : 'Ajouter une pièce de rechange')}</h3>
      <p class="sub">${RSAV ? 'Pièce que le technicien emporte : il indiquera sur place si elle reste chez le client.'
        : 'Pièce neuve de remplacement utilisée ou laissée dans le stock du client.'}</p>

      <div class="field"><label>Machine concernée</label>
        <select id="pcMachine" style="width:100%;padding:9px 11px;border-radius:6px;border:1px solid var(--bord,#cbd5e1);background:#fff;font-size:0.95rem;color:#1e293b">
          <option value="">— Non rattachée / Toute l'installation —</option>
          ${optionsMachinesHtml}
        </select>
        <p class="hint" style="margin-top:4px;font-size:11.5px;color:#64748b">Identification BFR par N° de série en priorité.</p>
      </div>

      <div class="field"><label>Dénomination / désignation</label>
        <input type="text" id="pcDenom" value="${esc(p.denomination || '')}" placeholder="Ex. Roulement SKF 6205, Courroie SPZ 1250, Vérin…"></div>

      <div class="field"><label>Référence BFR / fabricant</label>
        <input type="text" id="pcRef" value="${esc(p.reference || '')}" placeholder="Ex. 734-9021-A, BFR-8820…"></div>

      <div class="field"><label>Quantité</label>
        <input type="number" id="pcQte" min="1" step="1" value="${esc(p.quantite || 1)}"></div>

      ${!RSAV && p.prevue ? `<div class="field"><label>Pièce préparée par le SAV${p.quantitePrevue ? ' — ' + esc(p.quantitePrevue) + ' prévue' + (p.quantitePrevue > 1 ? 's' : '') : ''}</label>
        <div class="piece-choix-ligne">
          <label class="piece-radio"><input type="radio" name="pcStatut" value="laissee"${p.statut === 'laissee' ? ' checked' : ''}> Laissée sur site</label>
          <label class="piece-radio"><input type="radio" name="pcStatut" value="rapportee"${p.statut === 'rapportee' ? ' checked' : ''}> Rapportée</label>
        </div>
        <p class="hint" style="margin-top:4px">Laissée sur site : indiquez la quantité réellement laissée chez le client ; seule elle figure dans le rapport.</p></div>` : ''}

      ${RSAV ? '' : `<div class="field">
        <label>Photo de la pièce / étiquette (facultatif)</label>
        <div id="pcPhotoZone">${htmlZonePhoto(photoEnCours)}</div>
        <input type="file" id="pcPhotoCam" accept="image/*" capture="environment" style="display:none">
        <input type="file" id="pcPhotoGal" accept="image/*" style="display:none">
      </div>`}

      <div class="btnrow"><button class="btn grey" data-a="fermer">Annuler</button>
        <button class="btn" data-a="sauvegarder-piece">${edit ? 'Enregistrer' : 'Ajouter la pièce'}</button></div></div>`, (pEl) => {
      setTimeout(() => { const el = $('#pcDenom', pEl); if (el) el.focus(); }, 80);

      const zonePhoto = $('#pcPhotoZone', pEl);
      const inputCam = $('#pcPhotoCam', pEl);
      const inputGal = $('#pcPhotoGal', pEl);

      function rafraichirPhoto() {
        if (zonePhoto) zonePhoto.innerHTML = htmlZonePhoto(photoEnCours);
      }

      async function traiterFichier(f) {
        if (!f) return;
        try {
          toast('Compression de la photo...', 1200);
          photoEnCours = await compresserImage(f, 1200, 0.82);
          rafraichirPhoto();
        } catch (_) {
          toast('Format d\'image non pris en charge');
        }
      }

      if (inputCam) inputCam.addEventListener('change', (e) => {
        traiterFichier(e.target.files && e.target.files[0]);
        inputCam.value = '';
      });
      if (inputGal) inputGal.addEventListener('change', (e) => {
        traiterFichier(e.target.files && e.target.files[0]);
        inputGal.value = '';
      });

      pEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-a="photo-pc-cam"]')) {
          if (inputCam) inputCam.click();
          return;
        }
        if (e.target.closest('[data-a="photo-pc-gal"]')) {
          if (inputGal) inputGal.click();
          return;
        }
        if (e.target.closest('[data-a="changer-photo-pc"]')) {
          if (inputCam) inputCam.click();
          return;
        }
        if (e.target.closest('[data-a="supprimer-photo-pc"]')) {
          photoEnCours = null;
          rafraichirPhoto();
          return;
        }
        if (e.target.closest('[data-a="zoom-photo-pc"]')) {
          if (photoEnCours) {
            afficherVisionneusePhoto(photoEnCours, ($('#pcDenom', pEl).value || 'Pièce de rechange'), ($('#pcRef', pEl).value ? 'Réf : ' + $('#pcRef', pEl).value : ''));
          }
          return;
        }
        if (!e.target.closest('[data-a="sauvegarder-piece"]')) return;
        const denom = ($('#pcDenom', pEl).value || '').trim();
        const ref = ($('#pcRef', pEl).value || '').trim();
        const qteVal = parseInt($('#pcQte', pEl).value, 10);
        const qte = (!isNaN(qteVal) && qteVal > 0) ? qteVal : 1;
        if (!denom && !ref) {
          toast('Veuillez renseigner au moins la dénomination ou la référence');
          return;
        }

        const machEl = $('#pcMachine', pEl);
        const machIdChoisi = (machEl ? machEl.value : '') || '';
        let machSerieChoisie = '';
        let machNomChoisi = '';
        if (machIdChoisi) {
          const mObj = (R.machines || []).find(m => m && (m.id === machIdChoisi || m.serie === machIdChoisi));
          if (mObj) {
            machSerieChoisie = (mObj.serie || '').trim();
            machNomChoisi = (mObj.designation || mObj.modele || '').trim();
          }
        }

        const choixStatut = pEl.querySelector('input[name="pcStatut"]:checked');
        if (edit) {
          if (p.prevue && choixStatut) p.statut = choixStatut.value;
          p.denomination = denom;
          p.reference = ref;
          p.quantite = qte;
          if (p.photo && !photoEnCours && typeof RapportDB !== 'undefined') RapportDB.supprimerPhoto('pc_' + p.id);
          p.photo = photoEnCours || null;
          p.machineId = machIdChoisi;
          p.machineSerie = machSerieChoisie;
          p.machineNom = machNomChoisi;
        } else {
          if (!Array.isArray(R.pieces)) R.pieces = [];
          R.pieces.push({
            id: p.id,
            denomination: denom,
            reference: ref,
            quantite: qte,
            photo: photoEnCours || null,
            machineId: machIdChoisi,
            machineSerie: machSerieChoisie,
            machineNom: machNomChoisi
          });
        }
        if (photoEnCours && typeof RapportDB !== 'undefined') {
          RapportDB.sauverPhoto('pc_' + p.id, photoEnCours, 'piece', (typeof R !== 'undefined' && R && R.id) || '');
        }
        planifier();
        rendreTout();
        pEl.closest('.sheet').remove();
        toast(edit ? 'Pièce modifiée' : 'Pièce ajoutée');
      });
    });
    return panneau;
  }

  /* ===================== Évènements =================================== */
  /* Nature proposée pour un nouvel évènement : travail en SAV, constat en audit ;
     en « SAV + audit » (ou sans type), la même que le dernier évènement saisi. */
  function natureParDefaut() {
    if (R.typeIntervention === 'sav') return 'travail';
    if (R.typeIntervention === 'audit') return 'constat';
    const dernier = (R.evenements || []).filter(x => x.domaine && !Report.estFormation(x) && !Report.estDemande(x))
      .sort((a, b) => new Date(b.heure || 0) - new Date(a.heure || 0))[0];
    return (dernier && Report.estTravail(dernier)) ? 'travail' : 'constat';
  }

  /* Bouton « En travail / En constat » d'une carte : reclasse l'évènement. */
  function basculerNature(id) {
    const ev = (R.evenements || []).find(x => x.id === id);
    if (!ev || Report.estFormation(ev) || Report.estDemande(ev)) return;
    ev.nature = Report.estTravail(ev) ? 'constat' : 'travail';
    if (!ev.categorie) ev.categorie = 'INFO';
    planifier(); rendreTout();
    toast(ev.nature === 'travail' ? 'Classé dans les travaux réalisés' : 'Classé dans les constats');
  }

  /* Contexte de l'assistant : réglages, machines, et pour les formations le
     formateur proposé, les autres sessions (reprise des participants) et la
     signature d'émargement. */
  function contexteAssistant(ev, machinesValides, surFermer) {
    return {
      reglages: S,
      machines: machinesValides,
      client: R.client || {},
      toast: toast,
      corriger: (texte, appliquer) => feuilleCorrection(texte, appliquer),
      formateur: Report.nomTechnicien(R, S),
      autresFormations: (courant) => (R.evenements || [])
        .filter(x => Report.estFormation(x) && x.id !== (courant && courant.id))
        .map(x => { const f = Report.formationDe(x); return { id: x.id, intitule: f.titre, participants: f.participants }; }),
      signer: signerParticipant,
      onMaj: () => { planifier(); rendreTout(); },
      onSupprimer: (x) => {
        R.evenements = R.evenements.filter(e => e.id !== x.id);
        planifier(); rendreTout();
      },
      onFermer: () => { if (surFermer) surFermer(); planifier(); rendreTout(); }
    };
  }

  /* nature : 'formation' pour ouvrir directement une formation ; sinon la nature
     proposée selon le type d'intervention (l'appel par le bouton passe un clic). */
  function ajouterEvenement(nature) {
    synchroniserEntites();
    const machinesValides = (R.machines || []).filter(m => m && (m.designation || m.modele || m.serie));
    const ev = Assistant.nouvelEvenement({
      nature: typeof nature === 'string' ? nature : natureParDefaut(),
      formateur: Report.nomTechnicien(R, S),
      machineId: (machinesValides.length === 1) ? machinesValides[0].id : '',
      machineNom: (machinesValides.length === 1) ? machinesValides[0].designation : ''
    });
    R.evenements.push(ev);
    planifier();
    Assistant.ouvrir(ev, contexteAssistant(ev, machinesValides, () => {
      // un évènement vide (créé puis abandonné) est supprimé automatiquement
      const vide = !Report.evRenseigne(ev) && !(ev.photos || []).length;
      if (vide) R.evenements = R.evenements.filter(e => e.id !== ev.id);
    }));
  }

  function editerEvenement(id) {
    synchroniserEntites();
    const ev = R.evenements.find(e => e.id === id);
    if (!ev) return;
    const machinesValides = (R.machines || []).filter(m => m && (m.designation || m.modele || m.serie));
    Assistant.ouvrir(ev, contexteAssistant(ev, machinesValides));
  }

  /* ===================== Visionneuse Photo Plein Écran (Lightbox) ==== */
  function afficherVisionneusePhoto(dataUrl, titre, legende) {
    if (!dataUrl) return null;

    let zoom = 1.0;
    let tx = 0, ty = 0;
    let isDragging = false;
    let startX = 0, startY = 0;
    let lastTap = 0;

    const lb = document.createElement('div');
    lb.className = 'debrief-lightbox';
    lb.innerHTML = `
      <div class="debrief-lightbox-bar">
        <div class="debrief-lightbox-titre">${esc(titre || 'Photo')}</div>
        <div class="debrief-lightbox-actions">
          <button type="button" class="btn-lightbox" data-lb="zoom-moins" title="Dézoomer">−</button>
          <button type="button" class="btn-lightbox" data-lb="reset" title="Taille normale"><span id="lbZoomVal">100%</span></button>
          <button type="button" class="btn-lightbox" data-lb="zoom-plus" title="Zoomer">+</button>
          <button type="button" class="btn-lightbox" data-lb="fermer" style="background:#e11d48;border-color:#be123c">✕</button>
        </div>
      </div>
      <div class="debrief-lightbox-viewport" id="lbViewport">
        <img src="${dataUrl}" class="debrief-lightbox-img" id="lbImg" alt="${esc(titre || 'Photo')}">
      </div>
      ${legende ? `<div class="debrief-lightbox-legende">${esc(legende)}</div>` : ''}
    `;

    document.body.appendChild(lb);

    const img = lb.querySelector('#lbImg');
    const vp = lb.querySelector('#lbViewport');
    const lblZoom = lb.querySelector('#lbZoomVal');

    function appliquerTrans() {
      img.style.transform = 'translate(' + tx + 'px, ' + ty + 'px) scale(' + zoom + ')';
      if (lblZoom) lblZoom.textContent = Math.round(zoom * 100) + '%';
    }

    function modifierZoom(delta, reset) {
      if (reset) {
        zoom = 1.0; tx = 0; ty = 0;
      } else {
        zoom = Math.max(1.0, Math.min(4.0, zoom + delta));
        if (zoom === 1.0) { tx = 0; ty = 0; }
      }
      appliquerTrans();
    }

    lb.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lb]');
      if (!btn) return;
      const action = btn.getAttribute('data-lb');
      if (action === 'fermer') {
        lb.remove();
      } else if (action === 'zoom-plus') {
        modifierZoom(0.5);
      } else if (action === 'zoom-moins') {
        modifierZoom(-0.5);
      } else if (action === 'reset') {
        modifierZoom(0, true);
      }
    });

    // Double-tap pour zoomer / dézoomer rapidement
    vp.addEventListener('click', (e) => {
      if (e.target.closest('.debrief-lightbox-bar')) return;
      const now = Date.now();
      if (now - lastTap < 300) {
        if (zoom > 1.2) modifierZoom(0, true);
        else modifierZoom(1.5);
      }
      lastTap = now;
    });

    // Drag / Pan tactile et pointeur
    vp.addEventListener('pointerdown', (e) => {
      if (zoom <= 1.0) return;
      isDragging = true;
      startX = e.clientX - tx;
      startY = e.clientY - ty;
      vp.classList.add('dragging');
      vp.setPointerCapture(e.pointerId);
    });

    vp.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      tx = e.clientX - startX;
      ty = e.clientY - startY;
      appliquerTrans();
    });

    const stopperDrag = (e) => {
      if (isDragging) {
        isDragging = false;
        vp.classList.remove('dragging');
        try { vp.releasePointerCapture(e.pointerId); } catch (_) {}
      }
    };
    vp.addEventListener('pointerup', stopperDrag);
    vp.addEventListener('pointercancel', stopperDrag);

    return lb;
  }

  /* ===================== Aperçu Évènement / Débrief Client ============ */
  function apercuEvenement(id) {
    synchroniserEntites();
    const ev = (R.evenements || []).find(e => e.id === id);
    if (!ev) return;
    const evs = (R.evenements || []).slice().sort((a, b) => new Date(a.heure || 0) - new Date(b.heure || 0));
    const index = evs.findIndex(e => e.id === id) + 1;
    const total = evs.length;
    const cat = styleEvenement(ev), dom = domDe(ev.domaine);
    const texte = Report.valeur(ev.texte) || '';
    const photos = (ev.photos || []).filter(p => p && p.dataUrl);
    const mention = Report.mentionEvenement(ev);

    const overlay = document.createElement('div');
    overlay.className = 'assistant debrief-overlay';
    overlay.innerHTML = `
      <div class="assistant-bar">
        <button type="button" class="btn sm grey" data-a="fermer">${(ICO.close && ICO.close(16)) || ''} Fermer</button>
        <div class="assistant-titre">Aperçu Évènement ${index}/${total}</div>
        <button type="button" class="btn sm or" data-a="modifier-direct">${(ICO.pen && ICO.pen(14)) || ''} Modifier</button>
      </div>

      <div class="assistant-corps debrief-corps">
        <div class="debrief-bandeau-aide">
          <span style="font-weight:600">Mode débrief client (vue PDF)</span>
          <div class="debrief-zoom-text-controls">
            <span class="debrief-zoom-lbl">Zoom texte :</span>
            <button type="button" class="btn-zoom-t" data-zoom="small" title="Texte compact">A-</button>
            <button type="button" class="btn-zoom-t actif" data-zoom="medium" title="Grand texte">A</button>
            <button type="button" class="btn-zoom-t" data-zoom="large" title="Très grand texte">A+</button>
          </div>
        </div>

        <div class="debrief-page-papier">
          <div class="debrief-pdf-entete">
            <div class="debrief-pdf-logo">
              <img src="${window.LOGO_BFR_TOPBAR || 'uploads/logo_bfr.png'}" alt="BFR SYSTEMS">
            </div>
            <div class="debrief-pdf-meta">
              <div class="debrief-pdf-num">Compte rendu N° <strong>${esc(R.numero || '—')}</strong></div>
              <div class="debrief-pdf-client">${esc(R.client.nom || 'Client non renseigné')}${R.client.lieu ? ' (' + esc(R.client.lieu) + ')' : ''}</div>
              <div class="debrief-pdf-machine">${esc(R.machine.designation || 'Machine')}${R.machine.serie ? ' — N° ' + esc(R.machine.serie) : ''}</div>
            </div>
          </div>

          <div class="debrief-ev-bandeau" style="--c:${cat.couleur};--f:${cat.fond}">
            <div class="debrief-ev-dom">${(ICO.domaine && ICO.domaine(dom.id || dom.icone, 16)) || ''} ${esc(dom.libelle)}${ev.machineNom ? ' — [' + esc(ev.machineNom) + ']' : ''}</div>
            <div class="debrief-ev-heure">${esc(Report.heureFr(ev.heure))}</div>
            <div class="debrief-ev-cat">${esc(cat.libelle).toUpperCase()}</div>
          </div>

          <div class="debrief-commentaire-zone font-medium" id="debriefTexteBox">
            <div class="debrief-comm-label">${Report.estTravail(ev) ? 'Travail réalisé :' : 'Constat :'}</div>
            <div class="debrief-comm-contenu">${texte ? esc(texte).replace(/\n/g, '<br>') : '<em style="color:#94a3b8">Aucune annotation rédigée pour cet évènement.</em>'}</div>
            ${mention ? `<div style="margin-top:10px;font-weight:700;color:${mention.couleur}">${Report.estTravail(ev) ? '' : '✓ '}${esc(mention.texte)}</div>` : ''}
          </div>

          <div class="debrief-photos-section">
            <div class="debrief-photos-header">
              <div class="debrief-photos-titre">${(ICO.image && ICO.image(16)) || ''} Photos de l'évènement (${photos.length})</div>
              ${photos.length ? `<span class="debrief-photos-hint">🔍 Toucher pour zoomer en plein écran</span>` : ''}
            </div>

            ${photos.length ? `
              <div class="debrief-photos-grille">
                ${photos.map((ph, idx) => `
                  <div class="debrief-photo-item" data-photo-idx="${idx}">
                    <div class="debrief-photo-cadre">
                      <img src="${ph.dataUrl}" alt="Photo ${idx + 1}" loading="lazy">
                      <div class="debrief-photo-loupe">🔍 Zoomer</div>
                    </div>
                    ${ph.legende ? `<div class="debrief-photo-legende">${esc(ph.legende)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : `
              <div class="debrief-photos-vide">
                <span style="opacity:0.6">${(ICO.camera && ICO.camera(28)) || ''}</span>
                <p>Aucune photo prise pour cet évènement.</p>
              </div>
            `}
          </div>
        </div>

        <div class="btnrow" style="margin-top:16px;padding-bottom:16px">
          <button type="button" class="btn grey" data-a="fermer">Fermer l'aperçu</button>
          <button type="button" class="btn or" data-a="modifier-direct">${(ICO.pen && ICO.pen(14)) || ''} Modifier l'évènement</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    // Zoom interactif du texte des commentaires
    const texteBox = overlay.querySelector('#debriefTexteBox');
    const zoomBtns = overlay.querySelectorAll('.btn-zoom-t');
    zoomBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        zoomBtns.forEach(b => b.classList.remove('actif'));
        btn.classList.add('actif');
        const z = btn.getAttribute('data-zoom');
        texteBox.className = 'debrief-commentaire-zone font-' + z;
      });
    });

    // Clics boutons dans l'aperçu
    overlay.addEventListener('click', (evClick) => {
      const bFermer = evClick.target.closest('[data-a="fermer"]');
      if (bFermer) {
        overlay.remove();
        return;
      }
      const bModifier = evClick.target.closest('[data-a="modifier-direct"]');
      if (bModifier) {
        overlay.remove();
        editerEvenement(id);
        return;
      }
      const itemPhoto = evClick.target.closest('[data-photo-idx]');
      if (itemPhoto) {
        const pIdx = parseInt(itemPhoto.getAttribute('data-photo-idx'), 10);
        ouvrirVisionneusePhoto(pIdx);
      }
    });

    // Visionneuse photo interactive Lightbox avec zoom fluide et pan tactile
    function ouvrirVisionneusePhoto(photoIdx) {
      const ph = photos[photoIdx];
      if (!ph) return;
      afficherVisionneusePhoto(ph.dataUrl, `Photo ${photoIdx + 1} / ${photos.length}`, ph.legende);
    }
  }

  /* ===================== Client & machine ============================= */
  function feuilleClient() {
    synchroniserEntites();
    /* Le client tel qu'il est à l'ouverture (puis juste après un choix dans la liste) : à la
       fermeture, seul ce qui a été saisi entre-temps va dans l'annuaire. */
    let clientAvant = JSON.parse(JSON.stringify(R.client || {}));
    const retenirClient = () => { if (Clients.retenirSaisie(R.client, clientAvant)) clientAvant = JSON.parse(JSON.stringify(R.client || {})); };
    const f = (k, label, opt) => {
      opt = opt || {};
      const val = getPath(R, k) || '';
      return `<div class="field"><label>${esc(label)}</label><input type="${opt.type || 'text'}" data-fk="${k}" value="${esc(val)}" placeholder="${esc(opt.ph || '')}"${opt.list ? ' data-sugg="' + opt.list + '" autocomplete="off"' : ''}></div>`;
    };
    const histo = Store.get(K.rapports, []);
    const nbClients = Clients.liste().length;
    const numSuivant = RSAV ? numeroInterventionSuivant() : '';
    const numPris = RSAV ? alerteNumeroIntervention(R.numeroIntervention) : '';
    const techsBFR = (Clients.listeTechniciens ? Clients.listeTechniciens() : (window.TECHNICIENS_BFR || [])).map(t => t.nom);
    /* Propositions des champs Lieu, Machine et Collègue. Elles remplacent les listes
       <datalist> du navigateur : leur menu natif s'affichait en noir (mode sombre du
       téléphone ou de Windows) et ne pouvait pas prendre les couleurs de l'appli. */
    const uniques = (arr) => [...new Set((arr || []).map(v => String(v || '').trim()).filter(Boolean))];
    const SOURCES_SUGG = {
      dlLieux: uniques(histo.map(r => r.client && r.client.lieu)).reverse(),            // les plus récents d'abord
      dlMachines: uniques(histo.map(r => r.machine && r.machine.designation)).reverse(),
      dlTechsBFR: uniques(techsBFR)
    };

    const ouvrir = (e) => Ouvrir.ouvrir(e, `<div class="panel">
      <div class="grab"></div><h3>Client & machine</h3>
      <p class="sub">${RSAV ? 'Ces informations partent dans la fiche envoyée au technicien.' : 'Ces informations figurent en tête du rapport.'}</p>
      <div class="card"><h2>Client</h2>
        <div class="field"><label>Client</label>
          <input type="text" id="cliRecherche" autocomplete="off" value="${esc(R.client.nom || '')}"
                 placeholder="${nbClients ? 'Tapez 3 lettres (ex. ENT, CFR, LAC…)' : 'Tapez 3 lettres du nom du client'}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
            <p class="small" style="margin:0">${nbClients
              ? 'Liste BFR : ' + nbClients + " client(s) — suggestions dès la 3<sup>e</sup> lettre."
              : 'Aucune liste clients dans cette version : importez-la dans Menu → Réglages.'}</p>
            <button type="button" class="btn ghost sm" data-a="vers-annuaire" style="font-size:11px;padding:2px 8px;flex-shrink:0">${(ICO.users && ICO.users(12)) || ''} Annuaire complet</button>
          </div>
          <div class="suggestions" id="cliSug" hidden></div>
        </div>
        <div class="grid2">${f('client.contact', 'Contact sur site (nom)', { ph: 'Ex. M. Rivière' })}${f('client.fonction', 'Fonction', { ph: 'Ex. Responsable maintenance' })}</div>
        <div class="grid2">${f('client.tel', 'Téléphone du client', { type: 'tel', ph: 'Ex. 04 78 55 44 33' })}${f('client.email', 'E-mail du client', { type: 'email', ph: 'Ex. contact@client.fr' })}</div>
        ${RSAV ? '' : `<div style="display:flex;justify-content:flex-end;margin-top:-6px;margin-bottom:8px">
          <button type="button" class="btn ghost sm" data-a="sms-arrivee" style="font-size:11.5px;padding:2px 8px;display:flex;align-items:center;gap:4px;color:#0284c7">
            ${(ICO.sms && ICO.sms(13)) || '💬'} Prévenir le contact par SMS
          </button>
        </div>`}
        ${f('client.adresse', 'Adresse du client', { ph: 'Rue, code postal, ville' })}
        ${f('client.lieu', "Lieu d'intervention", { list: 'dlLieux', ph: "Ex. Atelier 2 — ligne 4" })}
        ${RSAV ? '<p class="small">Le logo du client ne voyage pas dans la fiche : le technicien a celui de son annuaire.</p>' : `<div class="filebtn" style="margin-top:8px"><input type="file" id="logoClient" accept="image/*">
          <label for="logoClient">${(ICO.image && ICO.image(16)) || ''} ${R.client.logo ? 'Changer le logo du client' : 'Ajouter le logo du client (facultatif)'}</label></div>
        <div id="zoneApercuLogoClient">
          ${R.client.logo ? '<img src="' + R.client.logo + '" style="max-height:52px;margin-top:8px;background:#fff;border:1px solid var(--bord);border-radius:6px">'
                          : '<p class="small">Sans logo, la place reste vide dans le compte rendu.</p>'}
        </div>`}
      </div>
      <div class="card" id="cardMachines">
        <h2>${(R.machines && R.machines.length > 1) ? 'Machines visitées' : 'Machine'}</h2>
        <div id="listeMachinesForm">
          <div class="machine-item" data-mach-idx="0">
            ${(R.machines && R.machines.length > 1) ? '<div style="font-weight:600;font-size:0.9rem;margin-bottom:6px;color:var(--bleu,#0369a1)">Machine 1 (principale)</div>' : ''}
            ${f('machine.designation', 'Machine / équipement', { list: 'dlMachines', ph: 'Ex. Presse hydraulique 120 T' })}
            <div class="grid2">${f('machine.modele', 'Modèle', { ph: 'Ex. PH-120/4D' })}${f('machine.serie', 'N° de série', { ph: 'Ex. PH1204D-2011-0387' })}</div>
          </div>
          <div id="zoneMachinesSub">
            ${(R.machines || []).slice(1).map((m, idx) => `
              <div class="machine-item" data-mach-idx="${idx + 1}" style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--bord,#cbd5e1)">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <span style="font-weight:600;font-size:0.9rem;color:var(--bleu,#0369a1)">Machine ${idx + 2}</span>
                  <button type="button" class="btn sm danger" data-rm-machine="${idx + 1}" style="padding:2px 8px;font-size:0.8rem">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button>
                </div>
                <div class="field"><label>Machine / équipement</label>
                  <input type="text" data-m-k="designation" data-m-i="${idx + 1}" value="${esc(m.designation || '')}" placeholder="Ex. Ensacheuse, Convoyeur..." data-sugg="dlMachines" autocomplete="off"></div>
                <div class="grid2">
                  <div class="field"><label>Modèle</label><input type="text" data-m-k="modele" data-m-i="${idx + 1}" value="${esc(m.modele || '')}" placeholder="Ex. FP-400"></div>
                  <div class="field"><label>N° de série</label><input type="text" data-m-k="serie" data-m-i="${idx + 1}" value="${esc(m.serie || '')}" placeholder="Ex. FP400-2020-001"></div>
                </div>
              </div>`).join('')}
          </div>
        </div>
        <button type="button" class="btn sm grey" id="btnAjouterMachine" style="margin-top:10px">+ Ajouter une autre machine</button>
        <p class="small" style="margin-top:8px">Marque, compteur et n° de parc ne sont plus demandés : nos machines et notre marque sont connues.</p>
      </div>
      <div class="card"><h2>Langue du client</h2>
        <div class="agreement"><input type="checkbox" id="langActive" ${R.langue.active ? 'checked' : ''}>
          <label for="langActive">Traduire le rapport dans la langue du client</label></div>
        <div class="field" id="langChoix" ${R.langue.active ? '' : 'hidden'}>
          <label>Langue du rapport envoyé au client</label>
          <select id="langCode">
            ${I18N.langues.map(l => `<option value="${l.code}" ${R.langue.code === l.code ? 'selected' : ''}>${l.nom} — ${l.natif}</option>`).join('')}
          </select>
        </div>
        <div class="btnrow" id="langPretBloc" ${R.langue.active && !RSAV && Traduction.integre() ? '' : 'hidden'}>
          <button class="btn grey" type="button" id="langPret">Préparer la langue sur cet appareil</button>
        </div>
        <p class="small" id="langResume">${texteLangue(R)}</p>
        ${RSAV ? '' : `<p class="small" id="langEtat">${texteEtatTraduction()}</p>`}
      </div>
      <div class="card"><h2>Intervention</h2>
        ${RSAV ? `<div class="grid2">
            <div class="field"><label>N° d'intervention</label>
              <input type="text" data-fk="numeroIntervention" value="${esc(R.numeroIntervention || '')}" placeholder="Ex. INT-2026-0042" autocomplete="off">
              ${numSuivant ? `<button type="button" class="btn sm ghost num-suivant" data-a="num-suivant" data-num="${esc(numSuivant)}"${R.numeroIntervention ? ' hidden' : ''}>Proposer ${esc(numSuivant)}</button>` : ''}
              <p class="small num-alerte" id="numInterAlerte"${numPris ? '' : ' hidden'}>${numPris}</p></div>
            <div class="field"><label>Date prévue</label><input type="date" data-fk="date" value="${esc(R.date)}"></div></div>
            <p class="small" style="margin-top:-4px">Facultatif. Le N° d'intervention devient le numéro du rapport du technicien
              (sinon son application le numérote elle-même).</p>`
          : `<div class="grid2">${f('numero', 'N° de rapport')}<div class="field"><label>Date</label><input type="date" data-fk="date" value="${esc(R.date)}"></div></div>
            ${f('copies', 'Copie du rapport à (facultatif)', { type: 'text', ph: 'Ex. commercial@societe.fr, atelier@client.fr' })}
            <p class="small" style="margin-top:-4px">En copie de l'e-mail du rapport pour cette intervention, sans figurer dans le compte rendu.</p>
            ${R.fiche && R.fiche.numero && R.numero === R.fiche.numero ? `<p class="small" style="margin-top:-4px">N° d'intervention donné par ${esc((R.fiche.par && R.fiche.par.nom) || 'le responsable SAV')}.</p>` : ''}`}
        ${RSAV ? '' : `${f('technicien', 'Technicien principal (signataire)', { ph: Report.nomComplet(S.technicien) })}
        ${Report.contactTech(S.technicien) ? '<p class="small">Vos coordonnées (' + esc(Report.contactTech(S.technicien)) + ') apparaissent dans les blocs de signature — modifiables dans Menu → Mes informations.</p>' : ''}
        <div id="listeColleguesForm" style="margin-top:12px">
          <label style="font-size:0.85rem;font-weight:600;color:var(--texte-doux,#475569);display:block;margin-bottom:6px">Collègue(s) / Technicien(s) sur site</label>
          <div id="zoneColleguesSub">
            ${(R.techniciens || []).slice(1).map((t, idx) => `
              <div class="collegue-item" data-col-idx="${idx + 1}" style="padding:10px;background:var(--fond,#f8fafc);border:1px solid var(--bord,#e2e8f0);border-radius:6px;margin-bottom:8px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                  <span style="font-size:0.85rem;font-weight:600">Collègue ${idx + 1}</span>
                  <button type="button" class="btn sm danger" data-rm-technicien="${idx + 1}" style="padding:2px 8px;font-size:0.8rem">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button>
                </div>
                <div class="field" style="margin-bottom:6px"><label>Nom du collègue</label>
                  <input type="text" data-t-k="nom" data-t-i="${idx + 1}" value="${esc(t.nom || '')}" placeholder="Ex. Thomas BERNARD" data-sugg="dlTechsBFR" autocomplete="off"></div>
                <div class="field"><label>Fonction / Spécialité</label>
                  <input type="text" data-t-k="fonction" data-t-i="${idx + 1}" value="${esc(t.fonction || 'Technicien SAV')}" placeholder="Ex. Automaticien, Mécanicien..."></div>
              </div>`).join('')}
          </div>
          <button type="button" class="btn sm grey" id="btnAjouterTechnicien">+ Ajouter un collègue sur site</button>
        </div>`}
        <div class="field"><label>Type d'intervention</label>
          <select data-fk="typeIntervention">
            ${R.typeIntervention ? '' : '<option value="" selected>Non précisé (plan standard)</option>'}
            ${Object.keys(Report.TYPES_INTERVENTION).map(k => `<option value="${k}"${R.typeIntervention === k ? ' selected' : ''}>${esc(Report.TYPES_INTERVENTION[k].libelle)}</option>`).join('')}
          </select></div>
        <p class="small">Il donne le titre du rapport et l'ordre des parties : <strong>SAV</strong> → travaux réalisés d'abord ;
          <strong>Audit</strong> → constats par priorité d'abord ; <strong>SAV + audit</strong> → une partie travaux puis une partie constats.</p>
        ${f('objet', 'Objet / demande du client', { ph: 'Ex. Audit mécanique suite à des bruits anormaux' })}
      </div>
      <div class="btnrow"><button class="btn grey" data-a="fermer">Fermer</button>
        <button class="btn" data-a="ok">Valider</button></div>
    </div>`, (panneau) => {
      /* ---------- Propositions sous les champs Lieu / Machine / Collègue ---------- */
      const sansAccent = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const boiteSugg = (champ) => {
        let b = champ.nextElementSibling;
        if (!b || !b.classList.contains('sugg-champ')) {
          b = document.createElement('div');
          b.className = 'suggestions sugg-champ';
          b.hidden = true;
          champ.insertAdjacentElement('afterend', b);
        }
        return b;
      };
      const fermerSugg = (champ) => { const b = boiteSugg(champ); b.hidden = true; b.innerHTML = ''; };
      const majSugg = (champ) => {
        const q = sansAccent(champ.value.trim());
        const liste = (SOURCES_SUGG[champ.dataset.sugg] || [])
          .filter(v => (!q || sansAccent(v).indexOf(q) >= 0) && v !== champ.value.trim())
          .slice(0, 8);
        const b = boiteSugg(champ);
        if (!liste.length) { fermerSugg(champ); return; }
        b.hidden = false;
        b.innerHTML = liste.map(v => `<button type="button" class="suggestion" data-sugg-val="${esc(v)}"><span class="sug-nom">${esc(v)}</span></button>`).join('');
      };
      panneau.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('input[data-sugg]')) majSugg(e.target); });
      panneau.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('input[data-sugg]') && e.isTrusted) majSugg(e.target); });
      panneau.addEventListener('focusout', (e) => {
        if (!(e.target.matches && e.target.matches('input[data-sugg]'))) return;
        const champ = e.target;
        setTimeout(() => { if (document.activeElement !== champ) fermerSugg(champ); }, 250);
      });
      // le champ garde le focus (et le clavier reste ouvert) pendant qu'on touche une proposition
      panneau.addEventListener('mousedown', (e) => { if (e.target.closest('[data-sugg-val]')) e.preventDefault(); });
      panneau.addEventListener('click', (e) => {
        const s = e.target.closest('[data-sugg-val]');
        if (!s) return;
        const b = s.closest('.sugg-champ'), champ = b && b.previousElementSibling;
        if (!champ) return;
        champ.value = s.dataset.suggVal;
        fermerSugg(champ);
        champ.dispatchEvent(new Event('input', { bubbles: true }));   // enregistrement comme une saisie
      });

      $$('[data-fk]', panneau).forEach(el => {
        el.addEventListener('input', () => {
          setPath(R, el.dataset.fk, el.value);
          if (el.dataset.fk === 'numero') R.numeroAuto = false;   // numéro choisi à la main : on n'y touche plus
          if (el.dataset.fk === 'numeroIntervention') {
            // numéro déjà donné à une autre fiche : signalé sous le champ
            const al = $('#numInterAlerte', panneau), txt = alerteNumeroIntervention(el.value);
            if (al) { al.textContent = txt; al.hidden = !txt; }
            const prop = $('[data-a="num-suivant"]', panneau);
            if (prop) prop.hidden = !!el.value.trim();
          }
          planifier(); rendreEntete(); rendreTout();
        });
      });
      // « Proposer INT-2026-0043 » : numéro suivant celui de la dernière fiche numérotée
      const bSuivant = $('[data-a="num-suivant"]', panneau);
      if (bSuivant) bSuivant.addEventListener('click', () => {
        const champ = $('[data-fk="numeroIntervention"]', panneau);
        champ.value = bSuivant.dataset.num;
        champ.dispatchEvent(new Event('input', { bubbles: true }));
      });

      function rafraichirMachinesSub() {
        const zone = $('#zoneMachinesSub', panneau);
        if (!zone) return;
        zone.innerHTML = (R.machines || []).slice(1).map((m, idx) => `
          <div class="machine-item" data-mach-idx="${idx + 1}" style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--bord,#cbd5e1)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <span style="font-weight:600;font-size:0.9rem;color:var(--bleu,#0369a1)">Machine ${idx + 2}</span>
              <button type="button" class="btn sm danger" data-rm-machine="${idx + 1}" style="padding:2px 8px;font-size:0.8rem">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button>
            </div>
            <div class="field"><label>Machine / équipement</label>
              <input type="text" data-m-k="designation" data-m-i="${idx + 1}" value="${esc(m.designation || '')}" placeholder="Ex. Ensacheuse, Convoyeur..." data-sugg="dlMachines" autocomplete="off"></div>
            <div class="grid2">
              <div class="field"><label>Modèle</label><input type="text" data-m-k="modele" data-m-i="${idx + 1}" value="${esc(m.modele || '')}" placeholder="Ex. FP-400"></div>
              <div class="field"><label>N° de série</label><input type="text" data-m-k="serie" data-m-i="${idx + 1}" value="${esc(m.serie || '')}" placeholder="Ex. FP400-2020-001"></div>
            </div>
          </div>`).join('');
      }

      function rafraichirColleguesSub() {
        const zone = $('#zoneColleguesSub', panneau);
        if (!zone) return;
        zone.innerHTML = (R.techniciens || []).slice(1).map((t, idx) => `
          <div class="collegue-item" data-col-idx="${idx + 1}" style="padding:10px;background:var(--fond,#f8fafc);border:1px solid var(--bord,#e2e8f0);border-radius:6px;margin-bottom:8px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <span style="font-size:0.85rem;font-weight:600">Collègue ${idx + 1}</span>
              <button type="button" class="btn sm danger" data-rm-technicien="${idx + 1}" style="padding:2px 8px;font-size:0.8rem">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button>
            </div>
            <div class="field" style="margin-bottom:6px"><label>Nom du collègue</label>
              <input type="text" data-t-k="nom" data-t-i="${idx + 1}" value="${esc(t.nom || '')}" placeholder="Ex. Thomas BERNARD" data-sugg="dlTechsBFR" autocomplete="off"></div>
            <div class="field"><label>Fonction / Spécialité</label>
              <input type="text" data-t-k="fonction" data-t-i="${idx + 1}" value="${esc(t.fonction || 'Technicien SAV')}" placeholder="Ex. Automaticien, Mécanicien..."></div>
          </div>`).join('');
      }

      panneau.addEventListener('input', (ev) => {
        const mk = ev.target.dataset.mK, mi = ev.target.dataset.mI;
        if (mk && mi !== undefined) {
          const idx = parseInt(mi, 10);
          if (R.machines && R.machines[idx]) {
            R.machines[idx][mk] = ev.target.value;
            planifier(); rendreEntete();
          }
        }
        const tk = ev.target.dataset.tK, ti = ev.target.dataset.tI;
        if (tk && ti !== undefined) {
          const idx = parseInt(ti, 10);
          if (R.techniciens && R.techniciens[idx]) {
            R.techniciens[idx][tk] = ev.target.value;
            planifier(); rendreEntete();
          }
        }
      });

      panneau.addEventListener('click', (ev) => {
        const btnM = ev.target.closest('#btnAjouterMachine');
        if (btnM) {
          if (!Array.isArray(R.machines)) R.machines = [];
          R.machines.push({ id: uid('m'), designation: '', modele: '', serie: '' });
          planifier(); rendreEntete();
          rafraichirMachinesSub();
          return;
        }
        const rmM = ev.target.closest('[data-rm-machine]');
        if (rmM) {
          const idx = parseInt(rmM.dataset.rmMachine, 10);
          if (R.machines && R.machines.length > idx) {
            R.machines.splice(idx, 1);
            planifier(); rendreEntete();
            rafraichirMachinesSub();
          }
          return;
        }
        const btnT = ev.target.closest('#btnAjouterTechnicien');
        if (btnT) {
          if (!Array.isArray(R.techniciens)) R.techniciens = [];
          R.techniciens.push({ id: uid('t'), nom: '', fonction: 'Technicien SAV', principal: false });
          planifier(); rendreEntete();
          rafraichirColleguesSub();
          return;
        }
        const rmT = ev.target.closest('[data-rm-technicien]');
        if (rmT) {
          const idx = parseInt(rmT.dataset.rmTechnicien, 10);
          if (R.techniciens && R.techniciens.length > idx) {
            R.techniciens.splice(idx, 1);
            planifier(); rendreEntete();
            rafraichirColleguesSub();
          }
          return;
        }
        if (ev.target.closest('[data-a="ok"], [data-a="fermer"]')) retenirClient();
      });

      /* ---------- Rapport bilingue (langue du client) ------------------- */
      const caseLangue = $('#langActive', panneau);
      const selLangue = $('#langCode', panneau);

      function majLangue() {
        R.langue.active = !!(caseLangue && caseLangue.checked);
        if (R.langue.active && !R.langue.code) {
          R.langue.code = R.client.langue || (I18N.langues[0] && I18N.langues[0].code) || 'en';
        }
        if (!R.langue.active) R.langue.code = R.langue.code || R.client.langue || 'en';
        if (selLangue) selLangue.value = R.langue.code;
        const choix = $('#langChoix', panneau);
        if (choix) choix.hidden = !R.langue.active;
        const blocPret = $('#langPretBloc', panneau);
        if (blocPret) blocPret.hidden = !R.langue.active || RSAV || !Traduction.integre();   // rien à préparer sans traducteur intégré
        const zoneEtat = $('#langEtat', panneau);
        const btn = $('#langPret', panneau);
        if (zoneEtat && (!btn || !btn.disabled)) zoneEtat.textContent = texteEtatTraduction();
        const resume = $('#langResume', panneau);
        if (resume) resume.textContent = texteLangue(R);
        if (R.langue.active) {
          R.client.langue = R.langue.code;      // retenu pour ce client
          if (R.client.nom) {
            // (seule la langue : le reste de la fiche d'annuaire n'est pas réécrit par le rapport)
            if (Clients.connu(R.client.nom)) Clients.retenir({ nom: R.client.nom, langue: R.client.langue });
            else Clients.retenir(R.client);
            clientAvant.langue = R.client.langue;
          }
        }
        Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = '';
        planifier(); rendreEntete(); rendreTout();
      }
      if (caseLangue) caseLangue.addEventListener('change', majLangue);
      if (selLangue) selLangue.addEventListener('change', () => { R.langue.code = selLangue.value; majLangue(); });

      /* Téléchargement de la langue, à faire une fois (au bureau ou en Wi-Fi)
         pour que la traduction fonctionne ensuite même sans réseau. */
      const btnPret = $('#langPret', panneau);
      if (btnPret) btnPret.addEventListener('click', async () => {
        const zone = $('#langEtat', panneau);
        const dire = (t) => { if (zone) zone.textContent = t; };
        const l = I18N.langue(R.langue.code);
        const nom = l ? l.natif : R.langue.code;
        // rien à préparer sans traducteur intégré : le texte dit ce qui se passera vraiment
        if (!Traduction.integre()) { dire(texteEtatTraduction()); return; }
        btnPret.disabled = true;
        dire('Préparation de la langue ' + nom + '…');
        let res;
        try {
          res = await Traduction.pret(R.langue.code, (e) => {
            if (e && e.etape === 'telechargement') {
              dire('Téléchargement de la langue ' + nom + ' : ' + e.pct + ' % (une seule fois, avec du réseau).');
            }
          });
        } catch (e) { res = { ok: false, motif: 'refus' }; }
        btnPret.disabled = false;
        if (res.ok) {
          dire('Langue ' + nom + ' prête sur cet appareil : la traduction fonctionnera même sans réseau.');
        } else if (res.motif === 'modele') {
          dire('Téléchargement impossible : ce téléphone n\'a pas de réseau pour le moment. À refaire une fois connecté (bureau, Wi-Fi de l\'atelier) — le rapport reste envoyable en attendant.');
        } else if (res.motif === 'refus') {
          dire("La langue " + nom + " n'est pas disponible sur ce téléphone : les libellés du rapport seront traduits, les commentaires resteront en français.");
        } else {
          dire(texteEtatTraduction());
        }
      });
      /* Toute correction saisie ici (téléphone, e-mail, contact, logo) est
         mémorisée pour les prochaines interventions chez ce client. */
      panneau.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-a="vers-annuaire"]')) {
          panneau.closest('.sheet').remove();
          feuilleAnnuaireClients();
          return;
        }
        if (ev.target.closest('[data-a="sms-arrivee"]')) {
          feuilleSMSArrivee();
          return;
        }
        if (ev.target.closest('[data-a="ok"], [data-a="fermer"]')) retenirClient();
      });

      /* ---------- Autocomplétion de la liste clients ---------- */
      const champ = $('#cliRecherche', panneau);
      const boite = $('#cliSug', panneau);
      let dernier = '', propositions = [];

      function fermerSuggestions() { boite.hidden = true; boite.innerHTML = ''; propositions = []; }

      function afficherSuggestions() {
        const q = champ.value.trim();
        if (q.length < 3) { fermerSuggestions(); return; }
        propositions = Clients.chercher(q, 12);   // plusieurs contacts par client possibles
        if (!propositions.length) { fermerSuggestions(); return; }
        boite.hidden = false;
        boite.innerHTML = propositions.map((c, i) => `<button type="button" class="suggestion" data-i="${i}">
            <span class="sug-nom">${esc(c.nom)}</span>
            <span class="sug-detail">${esc([c.ville, c.contact ? c.contact + (c.fonction ? ' (' + c.fonction + ')' : '') : '', c.tel].filter(Boolean).join(' · ')) || '—'}</span>
          </button>`).join('');
      }

      /* Choix d'un client : réinitialisation propre et complète avec les données
         du client sélectionné (évite de conserver les coordonnées de l'ancien client). */
      function choisirClient(c) {
        R.client.nom = c.nom;
        R.client.reference = c.reference || '';
        R.client.adresse = c.adresse || '';
        R.client.lieu = c.ville || '';
        R.client.contact = c.contact || '';
        R.client.fonction = c.fonction || '';
        R.client.tel = c.tel || '';
        R.client.email = c.email || '';
        R.client.logo = RSAV ? '' : (c.logo || '');     // le logo ne voyage pas dans la fiche
        R.client.numeroClient = c.numeroClient || '';
        R.client.noteContacts = c.autresContacts || '';
        R.client.langue = c.langue || '';
        clientAvant = JSON.parse(JSON.stringify(R.client));   // ce que l'annuaire sait déjà : rien à y réécrire
        /* Langue déjà utilisée chez ce client : proposée d'office (l'option
           reste à cocher par le technicien, elle n'est jamais activée seule). */
        if (c.langue) {
          R.langue.code = c.langue;
          const sel = $('#langCode', panneau);
          if (sel) sel.value = c.langue;
          const resume = $('#langResume', panneau);
          if (resume) resume.textContent = texteLangue(R);
        }
        planifier();
        champ.value = c.nom;
        $$('[data-fk]', panneau).forEach(el => { el.value = getPath(R, el.dataset.fk) || ''; });
        const zoneLogo = $('#zoneApercuLogoClient', panneau);
        if (zoneLogo) {
          zoneLogo.innerHTML = c.logo
            ? `<img src="${c.logo}" style="max-height:52px;margin-top:8px;background:#fff;border:1px solid var(--bord);border-radius:6px">`
            : '<p class="small">Sans logo, la place reste vide dans le compte rendu.</p>';
        }
        const lblLogo = $('label[for="logoClient"]', panneau);
        if (lblLogo) {
          lblLogo.innerHTML = ((ICO.image && ICO.image(16)) || '') + ' ' + (c.logo ? 'Changer le logo du client' : 'Ajouter le logo du client (facultatif)');
        }
        fermerSuggestions();
        rendreEntete(); rendreTout();
        const manque = [];
        if (!c.tel) manque.push('téléphone');
        if (!c.contact) manque.push('contact');
        if (!c.email) manque.push('e-mail');
        toast(manque.length ? 'Client ' + c.nom + ' — à compléter : ' + manque.join(', ')
                            : 'Client ' + c.nom, 3200);
      }

      champ.addEventListener('input', afficherSuggestions);
      champ.addEventListener('focus', afficherSuggestions);
      champ.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') fermerSuggestions();
        if (ev.key === 'Enter' && propositions.length) { ev.preventDefault(); choisirClient(propositions[0]); }
      });
      boite.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-i]');
        if (b) choisirClient(propositions[+b.dataset.i]);
      });
      /* Un nom tapé à la main doit aussi être pris en compte tout de suite. */
      champ.addEventListener('change', () => { setPath(R, 'client.nom', champ.value.trim()); planifier(); rendreEntete(); });

      const champLogo = $('#logoClient', panneau);
      if (champLogo) champLogo.addEventListener('change', async (ev) => {
        if (!ev.target.files[0]) return;
        try {
          R.client.logo = await compresserImage(ev.target.files[0], 520, 0.92);
          const zoneLogo = $('#zoneApercuLogoClient', panneau);
          if (zoneLogo) {
            zoneLogo.innerHTML = '<img src="' + R.client.logo + '" style="max-height:52px;margin-top:8px;background:#fff;border:1px solid var(--bord);border-radius:6px">';
          }
          const lblLogo = $('label[for="logoClient"]', panneau);
          if (lblLogo) {
            lblLogo.innerHTML = ((ICO.image && ICO.image(16)) || '') + ' Changer le logo du client';
          }
          planifier(); toast('Logo du client enregistré');
        } catch (err) { toast('Image illisible'); }
      });
    });
    ouvrir();
  }

  const Ouvrir = {
    ouvrir: function (e, html, branche) {
      /* Une seule feuille à l'écran : un double appui ne doit pas superposer
         deux panneaux (le second resterait inerte). */
      document.querySelectorAll('.sheet').forEach((x) => x.remove());
      const overlay = document.createElement('div');
      overlay.className = 'sheet open';
      overlay.innerHTML = html;
      document.body.appendChild(overlay);
      const panneau = $('.panel', overlay);
      if (branche) branche(panneau);
      overlay.addEventListener('click', ev => {
        const b = ev.target.closest('[data-a]');
        if (ev.target === overlay || (b && (b.dataset.a === 'fermer' || b.dataset.a === 'ok'))) {
          overlay.remove();
          rendreTout();
        }
      });
      return panneau;
    }
  };

  /* ===================== Signature ==================================== */
  function signerClient() {
    const overlay = document.createElement('div');
    overlay.className = 'assistant';
    overlay.innerHTML = `
      <div class="assistant-bar">
        <button type="button" class="iconbtn" data-a="fermer">${(ICO.close && ICO.close(20)) || '✕'}</button>
        <div class="assistant-titre">Signature du client</div>
        <button type="button" class="btn sm" data-a="valider">Valider</button>
      </div>
      <div class="sig-client-corps">
        <div class="grid2">
          <div class="field"><label>Nom du signataire</label><input type="text" id="sigNom" autocomplete="off" value="${esc(R.signatureClient.nom || R.client.contact || '')}"></div>
          <div class="field"><label>Fonction</label><input type="text" id="sigFonction" autocomplete="off" value="${esc(R.signatureClient.fonction || R.client.fonction || '')}"></div>
        </div>
        <div class="agreement" id="sigAccordBloc"><input type="checkbox" id="sigAccord">
          <label for="sigAccord">${esc(Report.mentionClient(S))}</label></div>
        <div class="sigwrap" style="background:#ffffff !important; background-color:#ffffff !important; color-scheme:light !important;">
          <canvas id="sigCanvas" style="background:#ffffff !important; background-color:#ffffff !important; color-scheme:light !important; touch-action:none;"></canvas>
          <div class="ph" id="sigPh" style="color:#64748b; font-weight:600;">${(ICO.signature && ICO.signature(18)) || ''} Le client signe ici, du doigt</div>
        </div>
        <div class="btnrow" style="margin-top:8px">
          <button class="btn grey" data-a="effacer">Effacer</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const canvas = $('#sigCanvas', overlay);
    const pad = new Pad(canvas, (aEncre) => {
      overlay.querySelector('#sigPh').style.display = aEncre ? 'none' : 'grid';
      overlay.querySelector('.sigwrap').classList.toggle('signed', aEncre);
    });
    if (R.signatureClient.dataUrl) pad.load(R.signatureClient.dataUrl);
    if (R.signatureClient.dataUrl) $('#sigAccord', overlay).checked = R.signatureClient.accord !== false;
    $('#sigAccord', overlay).addEventListener('change', () => $('#sigAccordBloc', overlay).classList.remove('a-cocher'));

    overlay.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'fermer') { pad.detacher(); overlay.remove(); }
      else if (b.dataset.a === 'effacer') pad.clear();
      else if (b.dataset.a === 'valider') {
        if (!pad.hasInk) { toast('La signature est vide'); return; }
        /* La phrase d'accord est imprimée au-dessus de la signature : elle doit avoir été
           acceptée. Avant, on validait sans cocher la case et la phrase s'imprimait quand même. */
        if (!$('#sigAccord', overlay).checked) {
          const bloc = $('#sigAccordBloc', overlay);
          bloc.classList.add('a-cocher');
          bloc.scrollIntoView({ block: 'center', behavior: 'smooth' });
          toast('Le client doit cocher la case d\'accord avant de signer', 3800);
          return;
        }
        R.signatureClient.dataUrl = pad.dataUrl();
        R.signatureClient.nom = $('#sigNom', overlay).value;
        R.signatureClient.fonction = $('#sigFonction', overlay).value;
        R.signatureClient.date = todayISO();
        R.signatureClient.heure = new Date().toTimeString().slice(0, 5);
        R.signatureClient.accord = $('#sigAccord', overlay).checked;
        R.statut = 'signé';
        if (!R.chrono.fin) { /* la signature peut précéder la fin du chrono */ }
        pad.detacher(); overlay.remove(); planifier(); rendreTout();
        toast('Signature enregistrée');
      }
    });
  }

  /* Émargement d'un participant à une formation : il signe du doigt sous la
     mention « J'atteste avoir suivi la formation … ». Renvoie la signature
     (JPEG léger) ou null si on annule. */
  function signerParticipant(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      const overlay = document.createElement('div');
      overlay.className = 'assistant sig-participant';
      overlay.innerHTML = `
        <div class="assistant-bar">
          <button type="button" class="iconbtn" data-a="fermer">${(ICO.close && ICO.close(20)) || '✕'}</button>
          <div class="assistant-titre">${esc(opts.titre || 'Émargement')}</div>
          <button type="button" class="btn sm" data-a="valider">Valider</button>
        </div>
        <div class="sig-client-corps">
          <div class="sig-participant-nom">${esc(opts.nom || '')}${opts.fonction ? `<small>${esc(opts.fonction)}</small>` : ''}</div>
          <p class="sig-participant-mention">${esc(opts.mention || '')}</p>
          <div class="sigwrap" style="background:#ffffff !important; background-color:#ffffff !important; color-scheme:light !important;">
            <canvas id="sigPartCanvas" style="background:#ffffff !important; background-color:#ffffff !important; color-scheme:light !important; touch-action:none;"></canvas>
            <div class="ph" id="sigPartPh" style="color:#64748b; font-weight:600;">${(ICO.signature && ICO.signature(18)) || ''} Le participant signe ici, du doigt</div>
          </div>
          <div class="btnrow" style="margin-top:8px">
            <button class="btn grey" data-a="effacer">Effacer</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      const canvas = $('#sigPartCanvas', overlay);
      const pad = new Pad(canvas, (aEncre) => {
        overlay.querySelector('#sigPartPh').style.display = aEncre ? 'none' : 'grid';
        overlay.querySelector('.sigwrap').classList.toggle('signed', aEncre);
      });
      const finir = (resultat) => { pad.detacher(); overlay.remove(); resolve(resultat); };
      overlay.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        if (b.dataset.a === 'fermer') finir(null);
        else if (b.dataset.a === 'effacer') pad.clear();
        else if (b.dataset.a === 'valider') {
          if (!pad.hasInk) { toast('La signature est vide'); return; }
          // signature réduite (600 px de large, JPEG) : une feuille d'émargement de
          // vingt personnes reste légère dans le rapport et dans la sauvegarde
          const src = canvas, w = Math.min(600, src.width), h = Math.max(1, Math.round(src.height * w / src.width));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(src, 0, 0, w, h);
          finir(c.toDataURL('image/jpeg', 0.85));
          toast('Signature enregistrée' + (opts.nom ? ' : ' + opts.nom : ''));
        }
      });
    });
  }

  class Pad {
    constructor(canvas, onChange) {
      this.canvas = canvas;
      this.onChange = onChange;
      this.drawing = false;
      this.hasInk = false;
      this.points = [];
      this.couleurEncre = '#0f172a'; // Bleu-nuit / noir d'encre stylo très foncé et net
      this.ctx = canvas.getContext('2d');
      this.resize();
      // retiré à la fermeture (sinon chaque signature laissait un écouteur actif)
      this.surResize = () => this.resize(true);
      window.addEventListener('resize', this.surResize);

      canvas.addEventListener('pointerdown', (e) => this.down(e));
      canvas.addEventListener('pointermove', (e) => this.move(e));
      canvas.addEventListener('pointerup', (e) => this.up(e));
      canvas.addEventListener('pointercancel', (e) => this.up(e));
      canvas.addEventListener('pointerleave', (e) => this.up(e));

      // Empêche le défilement tactile ou le geste de recul pendant la signature
      canvas.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
      canvas.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
    }

    detacher() { window.removeEventListener('resize', this.surResize); }

    remplirFondBlanc() {
      if (!this.ctx) return;
      this.ctx.save();
      this.ctx.fillStyle = '#ffffff';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
    }

    appliquerStyle() {
      if (!this.ctx) return;
      const dpr = this.dpr || 1;
      this.lineWidth = 2.4 * dpr;
      this.ctx.lineWidth = this.lineWidth;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';
      this.ctx.strokeStyle = this.couleurEncre;
      this.ctx.fillStyle = this.couleurEncre;
    }

    resize(redessiner) {
      const data = redessiner && this.hasInk ? this.canvas.toDataURL('image/png') : null;
      const r = this.canvas.getBoundingClientRect();
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      this.dpr = dpr;
      this.canvas.width = Math.max(300, Math.round((r.width || 300) * dpr));
      this.canvas.height = Math.max(150, Math.round((r.height || 210) * dpr));
      this.ctx = this.canvas.getContext('2d');
      this.remplirFondBlanc();
      this.appliquerStyle();
      if (data) {
        const self = this;
        const img = new Image();
        img.onload = () => {
          self.ctx.drawImage(img, 0, 0, self.canvas.width, self.canvas.height);
        };
        img.src = data;
      }
    }

    pt(e) {
      const r = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / (r.width || 1);
      const scaleY = this.canvas.height / (r.height || 1);
      return {
        x: (e.clientX - r.left) * scaleX,
        y: (e.clientY - r.top) * scaleY
      };
    }

    down(e) {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      if (this.canvas.setPointerCapture && e.pointerId != null) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
      this.drawing = true;
      const p = this.pt(e);
      this.points = [p];
      this.appliquerStyle();

      // Dessine un point rond au premier contact (ex. point sur un i ou accent)
      this.ctx.beginPath();
      if (typeof this.ctx.arc === 'function') {
        this.ctx.arc(p.x, p.y, this.lineWidth / 2, 0, Math.PI * 2);
        this.ctx.fill();
      } else {
        this.ctx.moveTo(p.x, p.y);
        this.ctx.lineTo(p.x + 0.1, p.y + 0.1);
        this.ctx.stroke();
      }
      this.marquer();
    }

    move(e) {
      if (!this.drawing) return;
      e.preventDefault();

      // Prise en charge des micro-points interpolés par l'écran tactile (120 Hz / 240 Hz)
      const evs = (typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents().length)
        ? e.getCoalescedEvents()
        : [e];

      for (let i = 0; i < evs.length; i++) {
        const p = this.pt(evs[i]);
        const prev = this.points[this.points.length - 1];
        if (prev) {
          const dx = p.x - prev.x, dy = p.y - prev.y;
          // Filtre les micro-tremblements imperceptibles (< 0.8px) pour lisser le tracé
          if (dx * dx + dy * dy < 0.64) continue;
        }

        this.points.push(p);
        const len = this.points.length;

        if (len === 2) {
          // Début de trait : ligne continue entre le point initial et le premier milieu
          const p0 = this.points[0], p1 = this.points[1];
          const midX = (p0.x + p1.x) / 2, midY = (p0.y + p1.y) / 2;
          this.ctx.beginPath();
          this.ctx.moveTo(p0.x, p0.y);
          this.ctx.lineTo(midX, midY);
          this.ctx.stroke();
        } else if (len > 2) {
          // Courbe de Bézier quadratique continue C1 :
          // démarre EXACTEMENT au milieu précédent et s'arrête au milieu courant
          // en utilisant le point précédent comme point de contrôle.
          // Aucune discontinuité, aucun espace vide entre les segments.
          const pPrev2 = this.points[len - 3];
          const pPrev1 = this.points[len - 2];
          const pCurr  = this.points[len - 1];

          const startX = (pPrev2.x + pPrev1.x) / 2;
          const startY = (pPrev2.y + pPrev1.y) / 2;
          const endX   = (pPrev1.x + pCurr.x) / 2;
          const endY   = (pPrev1.y + pCurr.y) / 2;

          this.ctx.beginPath();
          this.ctx.moveTo(startX, startY);
          this.ctx.quadraticCurveTo(pPrev1.x, pPrev1.y, endX, endY);
          this.ctx.stroke();
        }
      }
      this.marquer();
    }

    up(e) {
      if (!this.drawing) return;
      this.drawing = false;
      if (e && e.pointerId != null && this.canvas.releasePointerCapture) {
        try { this.canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      }

      const len = this.points.length;
      if (len > 2) {
        // Raccorde le dernier milieu au point final pour terminer la courbe proprement
        const pPrev = this.points[len - 2];
        const pLast = this.points[len - 1];
        const startX = (pPrev.x + pLast.x) / 2;
        const startY = (pPrev.y + pLast.y) / 2;

        this.ctx.beginPath();
        this.ctx.moveTo(startX, startY);
        this.ctx.lineTo(pLast.x, pLast.y);
        this.ctx.stroke();
      } else if (len === 2) {
        const p0 = this.points[0], p1 = this.points[1];
        this.ctx.beginPath();
        this.ctx.moveTo(p0.x, p0.y);
        this.ctx.lineTo(p1.x, p1.y);
        this.ctx.stroke();
      }
      this.points = [];
    }

    marquer() {
      if (!this.hasInk) {
        this.hasInk = true;
        if (this.onChange) this.onChange(true);
      }
    }

    dataUrl() {
      return this.canvas.toDataURL('image/png');
    }

    load(d) {
      if (!d) return;
      const self = this;
      const img = new Image();
      img.onload = function () {
        self.remplirFondBlanc();
        self.ctx.drawImage(img, 0, 0, self.canvas.width, self.canvas.height);
        self.hasInk = true;
        if (self.onChange) self.onChange(true);
      };
      img.src = d;
    }

    clear() {
      this.remplirFondBlanc();
      this.appliquerStyle();
      this.hasInk = false;
      this.points = [];
      if (this.onChange) this.onChange(false);
    }
  }

  /* ===================== Génération & envoi =========================== */
  const Cache = { pdf: null, docx: null, clePdf: '', cleDocx: '', cleTrad: '' };
  function cleCache(rapport, langue) {
    rapport = rapport || R;
    /* Le fichier déjà produit n'est repris que si rien de ce qui s'imprime n'a changé : le
       rapport, les réglages (« Mes informations », société, modèle…) et, pour une version
       traduite, les textes traduits. Avant, un PDF fait avant une correction de « Mes
       informations » ou avant une traduction réussie était resservi tel quel. */
    const reglages = (Store.get('sav3.reglagesMaj', null) || {}).empreinte || '';
    const textes = (langue && langue !== 'fr' && typeof Traduction !== 'undefined')
      ? empreinteTexte(JSON.stringify(Traduction.champs(rapport).map(t => t.texte))) : '';
    return JSON.stringify([rapport.id, rapport.maj, (S.canevas && S.canevas.nom) || '', langue || 'fr',
      (S.impression && S.impression.miseEnPageEvenements) || 'compacte', reglages, textes]);
  }
  /* Génère le PDF : français par défaut, ou dans la langue demandée
     (suffixe : nom de fichier « …_EN.pdf » quand les deux langues cohabitent). */
  async function pdf(rapport, langue, suffixe) {
    rapport = rapport || R; langue = langue || 'fr';
    const cle = cleCache(rapport, langue);
    if (Cache.pdf && Cache.clePdf === cle) return Cache.pdf;
    toast(langue === 'fr' ? 'Mise en forme du rapport…' : 'Mise en forme de la version ' + I18N.natif(langue) + '…', 1800);
    const res = await Report.genererPDF(rapport, S, { langue: langue, suffixe: !!suffixe });
    Cache.pdf = res; Cache.clePdf = cle;
    return res;
  }
  async function docx(rapport, langue, suffixe) {
    rapport = rapport || R; langue = langue || 'fr';
    const cle = cleCache(rapport, langue);
    if (Cache.docx && Cache.cleDocx === cle) return Cache.docx;
    const res = await Report.genererDOCX(rapport, S, { langue: langue, suffixe: !!suffixe });
    Cache.docx = res; Cache.cleDocx = cle;
    return res;
  }
  function urlObjet(blob) {
    try { return URL.createObjectURL(blob); } catch (e) { return null; }
  }
  /* Dans un artefact Claude, la page ne peut pas déclencher de téléchargement elle-même :
     on passe par la capacité « downloads » (le visiteur confirme l'enregistrement).
     Ailleurs (GitHub Pages, fichier ouvert dans Chrome) : lien de téléchargement classique. */
  let capaciteTelechargement;
  function obtenirCapaciteTelechargement() {
    if (capaciteTelechargement !== undefined) return capaciteTelechargement;
    const c = (typeof window !== 'undefined') ? window.claude : null;
    capaciteTelechargement = (c && typeof c.use === 'function')
      ? c.use('downloads').catch(() => null)
      : Promise.resolve(null);
    return capaciteTelechargement;
  }
  // Les enregistrements passent l'un après l'autre (une seule confirmation ouverte à la fois)
  let fileEnregistrements = Promise.resolve();
  function telecharger(blob, nom) {
    const resultat = fileEnregistrements.then(() => obtenirCapaciteTelechargement()).then((dl) => {
      if (!dl) return telechargerLien(blob, nom);
      return dl.save({ filename: nom, data: blob }).then(() => true, (err) => {
        const code = err && err.code;
        if (code === 'declined') toast('Enregistrement de ' + nom + ' annulé');
        else toast('Enregistrement impossible ici' + (code ? ' (' + code + ')' : ''), 4000);
        return false;
      });
    }).catch(() => false);
    fileEnregistrements = resultat;
    return resultat;   // Promise<bool> : true si le fichier a été remis au visiteur
  }
  function dansUnCadre() {
    try { return window.self !== window.top; } catch (_) { return true; }
  }
  /* Ouvre la messagerie du téléphone. Dans un cadre (artefact Claude), les liens mailto:
     ne sont pas fiables : l'adresse est déjà copiée, on le rappelle simplement. */
  function ouvrirMessagerie(url) {
    if (dansUnCadre()) {
      toast('Adresse copiée : collez-la dans votre messagerie et joignez le PDF enregistré', 5000);
      return;
    }
    window.location.href = url;
  }
  function telechargerLien(blob, nom) {
    const url = urlObjet(blob);
    if (!url) { toast('Téléchargement indisponible sur ce navigateur'); return false; }
    const a = document.createElement('a');
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
    return true;
  }
  /* Aperçu du rapport : on dessine les pages du PDF dans l'application
     (Chrome bloque l'affichage d'un PDF dans un cadre, surtout hors connexion
     ou dans un onglet « sandbox »). Le rendu est identique au PDF final. */
  async function apercuPDF() {
    const bilingue = !!(R.langue && R.langue.active && R.langue.code);
    const panneau = Ouvrir.ouvrir(null, `<div class="panel" style="max-height:92vh">
      <div class="grab"></div><h3>Aperçu du rapport</h3>
      ${bilingue ? `<div class="btnrow" style="margin:2px 0 8px">
        <button class="btn" data-ap="fr">Français</button>
        <button class="btn ghost" data-ap="trad">${esc(I18N.natif(R.langue.code))}</button></div>` : ''}
      <p class="sub" id="apInfo">Préparation de l'aperçu…</p>
      <div id="apPages" class="apercu-zone"><p class="hint">Mise en page en cours…</p></div>
      <div class="btnrow" style="margin-top:10px">
        <button class="btn grey" data-a="fermer">Fermer</button>
        <button class="btn ghost" id="apOuvrir" hidden>Ouvrir dans un onglet</button>
        <button class="btn" id="apTel" disabled>Télécharger</button></div></div>`);

    let langueAffichee = 'fr';

    function erreurApercu(e) {
      $('#apInfo', panneau).textContent = 'Aperçu impossible : ' + (e && e.message ? e.message : e);
      $('#apPages', panneau).innerHTML = '<p class="hint">Le rapport reste téléchargeable ci-dessous.</p>';
    }

    async function dessiner() {
      const zone = $('#apPages', panneau);
      zone.innerHTML = '<p class="hint">Mise en page en cours…</p>';
      $('#apInfo', panneau).textContent = "Préparation de l'aperçu…";

      /* Les textes sont mis en page tels que le technicien les a écrits : aucune correction
         n'est appliquée d'office (le bouton « Corriger » propose, le technicien décide). */

      let rapport = R, langue = langueAffichee;
      /* Version traduite : traduction (ou repli annoncé) avant la mise en page. */
      if (langue !== 'fr') {
        const trad = await traduireRapport(surEtatTraduction);
        if (trad.actif && trad.ok) rapport = trad.rapport;
        else { langue = 'fr'; langueAffichee = 'fr'; }
      }
      const res = (langue === 'fr') ? await pdf() : await pdf(rapport, langue, true);
      const rendu = await Report.apercu(rapport, S, { echelle: 1.5, langue: langue, suffixe: langue !== 'fr' });
      const pages = rendu.pages;
      $('#apInfo', panneau).textContent = rendu.filename + ' — ' + pages.length + ' page(s) — ' +
        (res.blob.size / 1024).toFixed(0) + ' Ko';
      zone.innerHTML = '';
      pages.forEach((c, n) => {
        const bloc = document.createElement('div');
        bloc.className = 'apercu-feuille';
        bloc.appendChild(c);
        const num = document.createElement('div');
        num.className = 'apercu-num';
        num.textContent = 'Page ' + (n + 1) + ' / ' + pages.length;
        bloc.appendChild(num);
        zone.appendChild(bloc);
      });
      $('#apTel', panneau).disabled = false;
      $('#apTel', panneau).onclick = () => { telecharger(res.blob, res.filename); toast('Rapport enregistré'); };
      const url = urlObjet(res.blob);
      if (url) {
        const ouvrir = $('#apOuvrir', panneau);
        ouvrir.hidden = false;
        ouvrir.onclick = () => {
          const fenetre = window.open(url, '_blank');
          if (!fenetre) toast('Onglet bloqué : utilisez « Télécharger » puis ouvrez le fichier', 4000);
        };
        setTimeout(() => { if (url.indexOf('blob:') === 0) URL.revokeObjectURL(url); }, 120000);
      }
      panneau.querySelectorAll('[data-ap]').forEach(function (b) {
        const actif = (b.dataset.ap === 'fr') === (langue === 'fr');
        b.className = actif ? 'btn' : 'btn ghost';
      });
    }

    panneau.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ap]');
      if (!b) return;
      langueAffichee = b.dataset.ap === 'fr' ? 'fr' : R.langue.code;
      dessiner().catch(erreurApercu);
    });

    dessiner().catch(erreurApercu);
  }

  /* ---------- Langue du client (rapport bilingue) ---------------------- */
  function texteLangue(r) {
    if (!r.langue || !r.langue.active) {
      return "Un seul rapport est créé, en français. Cochez la case si le client a besoin du rapport dans sa langue.";
    }
    const l = I18N.langue(r.langue.code);
    return 'Deux rapports sont créés : un en français et un en ' + (l ? l.natif : '?') +
      ". Numéro, dates et heures sont identiques sur les deux, et le français reste la version de référence. Les libellés sont toujours traduits ; pour les commentaires saisis, voir ci-dessous.";
  }
  function texteEtatTraduction() {
    Traduction.configurer(S.traduction);
    if (Traduction.integre()) {
      return "Commentaires traduits par cet appareil (traducteur intégré de Chrome) : rien n'est envoyé à l'extérieur, et cela marche hors connexion une fois la langue téléchargée (une seule fois). La version traduite peut être relue dans l'aperçu avant l'envoi.";
    }
    if (Traduction.enLigne) {
      return "Commentaires traduits par le service en ligne MyMemory (réglage activé) : il faut du réseau au moment de l'aperçu ou de la soumission, et les textes saisis lui sont envoyés. L'application indique combien de textes ont été traduits ; les autres restent en français.";
    }
    return "Sur cet appareil, seuls les libellés du rapport sont traduits : les commentaires saisis restent en français. Pour les traduire, cochez « Traduire les commentaires par un service en ligne » dans les Réglages, carte « Traduction du rapport » (les textes sont alors envoyés à un service extérieur).";
  }

  /* Traduit le rapport si l'option est active. Renvoie :
     { actif:false }                          → rien à traduire
     { actif:true, ok:true, rapport, partiel} → version traduite à mettre en page
     { actif:true, ok:false, annule:true }    → le technicien a renoncé        */
  async function traduireRapport(surEtat) {
    if (!R.langue || !R.langue.active || !R.langue.code) return { actif: false };
    const code = R.langue.code;
    const nom = I18N.natif(code);
    Traduction.configurer(S.traduction);
    /* (Un texte déjà traduit n'est pas redemandé : le module de traduction le garde en
       mémoire. Un texte resté en français est retenté à l'appel suivant.) */
    const garder = (r) => r;
    if (surEtat) surEtat({ etape: 'debut', langue: nom });
    let res;
    try { res = await Traduction.rapport(R, code, surEtat); } catch (e) { res = { ok: false, motif: 'refus' }; }
    const POURQUOI = {
      quota: 'le service de traduction a atteint sa limite gratuite du jour',
      reseau: 'le service de traduction ne répond pas (pas de réseau ?)',
      delai: 'le service de traduction a été trop lent',
      service: 'le service de traduction a refusé la demande',
      modele: 'la langue n\'a pas pu être chargée dans le traducteur de l\'appareil',
      refus: 'le traducteur de l\'appareil a refusé cette langue'
    };
    if (res.ok && !res.erreurs) {
      return garder({ actif: true, ok: true, rapport: res.rapport, code: code, nb: res.nb, total: res.total, erreurs: 0, moteur: res.moteur });
    }
    /* Traduction impossible ou incomplète : on le dit, avec les chiffres, et on demande
       quoi faire — sans jamais bloquer l'envoi du rapport français. */
    let explication;
    if (res.ok && res.nb > 0) {
      explication = res.nb + ' texte(s) sur ' + res.total + ' ont été traduits ; ' + res.erreurs + ' sont restés en français : ' +
        (POURQUOI[res.motifErreur] || POURQUOI.service) + '.';
    } else if (res.ok) {
      explication = 'Aucun des ' + res.total + ' textes saisis n\'a pu être traduit : ' + (POURQUOI[res.motifErreur] || POURQUOI.service) + '.';
    } else if (res.motif === 'enligne_desactive' || res.motif === 'indisponible') {
      if (!res.taches) {        // rien de saisi à traduire : la version aux libellés traduits est complète
        return garder({ actif: true, ok: true, rapport: R, code: code, nb: 0, total: 0, erreurs: 0, moteur: null });
      }
      explication = 'Cet appareil n\'a pas de traducteur intégré, et la traduction en ligne n\'est pas activée (Réglages → Traduction du rapport) : les ' +
        res.taches + ' textes saisis resteraient en français.';
    } else {
      explication = 'Les commentaires ne peuvent pas être traduits : ' + (POURQUOI[res.motif] || POURQUOI.modele) + '.';
    }
    masquerChargement();
    const poursuivre = await Dialogue.confirmer(explication + '\n\nCréer quand même le rapport en ' + nom +
      ' (libellés traduits' + (res.ok && res.nb > 0 ? ', textes non traduits laissés en français' : ', commentaires laissés en français') + ') ?',
      { ok: 'Créer en ' + nom, annuler: 'Français seulement' });
    if (!poursuivre) return garder({ actif: true, ok: false, annule: true, motif: res.motif || res.motifErreur });
    afficherChargement('Mise en page des documents…', 'Création de la version ' + nom + '…');
    return garder({ actif: true, ok: true, rapport: res.ok ? res.rapport : R, code: code, partiel: true,
      nb: res.ok ? res.nb : 0, total: res.ok ? res.total : (res.taches || 0), erreurs: res.ok ? res.erreurs : (res.taches || 0),
      moteur: res.moteur || null, motif: res.motif || res.motifErreur });
  }

  function destinatairesMail() {
    const to = [];
    const cc = [];

    // Ligne "À :" (Destinataires principaux : client et responsable SAV)
    if (S.mail.envoyerClient !== false && R.client && R.client.email) {
      const cl = R.client.email.trim();
      if (cl && to.indexOf(cl) === -1) to.push(cl);
    }
    const savAdr = (S.mail && S.mail.destinataireSAV && S.mail.destinataireSAV.trim()) || '';
    const envoiSAV = S.mail.envoyerSAV !== false && Boolean(savAdr);
    if (envoiSAV && to.indexOf(savAdr) === -1) {
      to.push(savAdr);
    }

    // Ligne "Cc :" (Copies conformes : technicien systématiquement + assistant SAV dès qu'un mail est envoyé au responsable SAV + adresses configurées)
    if (S.technicien && S.technicien.email) {
      const tech = S.technicien.email.trim();
      if (tech && cc.indexOf(tech) === -1 && to.indexOf(tech) === -1) cc.push(tech);
    }
    // Assistant SAV systématiquement en copie à chaque fois qu'un mail est envoyé au responsable SAV
    if (envoiSAV && S.mail && S.mail.assistantSAV) {
      const ast = S.mail.assistantSAV.trim();
      if (ast && cc.indexOf(ast) === -1 && to.indexOf(ast) === -1) cc.push(ast);
    }
    if (S.mail.destinatairesCopie) {
      S.mail.destinatairesCopie.split(/[;,]/).forEach(x => {
        const adr = x.trim();
        if (adr && cc.indexOf(adr) === -1 && to.indexOf(adr) === -1) cc.push(adr);
      });
    }
    ajouterCopiesIntervention(to, cc);

    return {
      to: to,
      cc: cc,
      toStr: to.join(', '),
      ccStr: cc.join(', ')
    };
  }

  function destinatairesClient() {
    const to = [];
    if (R.client && R.client.email) {
      const cl = R.client.email.trim();
      if (cl) to.push(cl);
    }
    return {
      to: to,
      cc: [],
      toStr: to.join(', '),
      ccStr: ''
    };
  }

  function destinatairesSAV() {
    const to = [];
    const cc = [];
    // champ vidé dans les réglages = pas d'envoi au responsable SAV (plus d'adresse imposée)
    const adrSAV = (S.mail && S.mail.destinataireSAV && S.mail.destinataireSAV.trim()) || '';
    if (adrSAV) to.push(adrSAV);
    if (S.technicien && S.technicien.email) {
      const tech = S.technicien.email.trim();
      if (tech && cc.indexOf(tech) === -1 && to.indexOf(tech) === -1) cc.push(tech);
    }
    if (S.mail && S.mail.assistantSAV) {
      const ast = S.mail.assistantSAV.trim();
      if (ast && cc.indexOf(ast) === -1 && to.indexOf(ast) === -1) cc.push(ast);
    }
    if (S.mail && S.mail.destinatairesCopie) {
      S.mail.destinatairesCopie.split(/[;,]/).forEach(x => {
        const adr = x.trim();
        if (adr && cc.indexOf(adr) === -1 && to.indexOf(adr) === -1) cc.push(adr);
      });
    }
    ajouterCopiesIntervention(to, cc);
    return {
      to: to,
      cc: cc,
      toStr: to.join(', '),
      ccStr: cc.join(', ')
    };
  }

  /* Adresses e-mail d'une saisie libre (« a@x.fr, b@y.fr ; c@z.fr ») : les adresses complètes seulement. */
  function emailsDe(txt) {
    return String(txt || '').split(/[\s;,]+/).map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  }
  /* Copies propres à cette intervention (« Copie du rapport à ») : en Cc, jamais dans le rapport. */
  function ajouterCopiesIntervention(to, cc) {
    emailsDe(R.copies).forEach(adr => { if (cc.indexOf(adr) === -1 && to.indexOf(adr) === -1) cc.push(adr); });
  }

  function urlMailto(dests, objet, corps) {
    let u = 'mailto:' + encodeURIComponent((dests && dests.to ? dests.to : []).join(','));
    const params = [];
    if (dests && dests.cc && dests.cc.length) params.push('cc=' + encodeURIComponent(dests.cc.join(',')));
    if (objet) params.push('subject=' + encodeURIComponent(objet));
    if (corps) params.push('body=' + encodeURIComponent(corps));
    if (params.length) u += '?' + params.join('&');
    return u;
  }

  function destinataires() {
    const d = destinatairesMail();
    return d.to.concat(d.cc);
  }

  /* ---------- Écran de chargement / attente traduction ---------- */
  let overlayChargementEl = null;

  function afficherChargement(titre, message) {
    if (typeof document === 'undefined') return;
    masquerChargement();
    overlayChargementEl = document.createElement('div');
    overlayChargementEl.className = 'chargement-overlay';
    overlayChargementEl.id = 'chargementOverlay';
    overlayChargementEl.innerHTML = `
      <div class="chargement-boite">
        <div class="chargement-spinner"></div>
        <div class="chargement-titre" id="chargementTitre">${esc(titre || 'Opération en cours…')}</div>
        <div class="chargement-texte" id="chargementTexte">${esc(message || 'Veuillez patienter quelques instants…')}</div>
        <div class="chargement-notice">⏳ Ne quittez pas la page et évitez de cliquer sur d'autres boutons pendant le traitement.</div>
      </div>
    `;
    document.body.appendChild(overlayChargementEl);
  }

  function majChargement(titre, message) {
    if (!overlayChargementEl) return;
    const tEl = overlayChargementEl.querySelector('#chargementTitre');
    const mEl = overlayChargementEl.querySelector('#chargementTexte');
    if (tEl && titre) tEl.textContent = titre;
    if (mEl && message) mEl.textContent = message;
  }

  function masquerChargement() {
    if (overlayChargementEl && overlayChargementEl.parentNode) {
      overlayChargementEl.parentNode.removeChild(overlayChargementEl);
    }
    overlayChargementEl = null;
    const ancien = (typeof document !== 'undefined') ? document.getElementById('chargementOverlay') : null;
    if (ancien && ancien.parentNode) ancien.parentNode.removeChild(ancien);
  }

  /* Suivi de la traduction à l'écran (téléchargement du modèle, avancement). */
  function surEtatTraduction(e) {
    if (!e) return;
    if (e.etape === 'debut') {
      majChargement('Traduction en cours…', 'Préparation de la version en ' + (e.langue || 'langue client') + '…');
      toast('Préparation de la traduction (' + (e.langue || '') + ')…', 1800);
    } else if (e.etape === 'telechargement') {
      majChargement('Téléchargement de la langue…', 'Récupération du modèle hors connexion : ' + (e.pct || 0) + ' %…');
      toast('Téléchargement de la langue : ' + (e.pct || 0) + ' %', 1400);
    } else if (e.etape === 'traduction') {
      majChargement('Traduction des commentaires…', 'Traduction automatique des annotations et pièces…');
      if (e.total && (e.fait === e.total || e.fait === 0)) {
        toast(e.fait === 0 ? 'Traduction des commentaires…' : 'Traduction terminée', 1600);
      }
    }
  }

  let enSoumission = false;

  async function soumettre() {
    if (enSoumission) return;
    enSoumission = true;

    const btnSoum = (typeof document !== 'undefined') ? document.getElementById('btnSoumettre') : null;
    const texteOrig = btnSoum ? btnSoum.innerHTML : '';
    if (btnSoum) {
      btnSoum.innerHTML = '⏳ Préparation en cours…';
      btnSoum.disabled = true;
    }

    try {
      if (!Report.nomComplet(S.technicien)) { toast('Indiquez d\'abord votre nom : il figure sur le rapport', 3200); feuilleIdentite(true); return; }
      if (!R.client.nom) { toast('Renseignez d\'abord le client'); feuilleClient(); return; }
      if (!R.signatureClient.dataUrl && !(await Dialogue.confirmer('Le client n\'a pas signé. Soumettre quand même le rapport ?', { ok: 'Soumettre' }))) return;
      // pièces préparées par le SAV sans choix : elles ne seraient pas sur le rapport
      const sansChoix = (R.pieces || []).filter(p => p && p.prevue && !p.statut);
      if (sansChoix.length && !(await Dialogue.confirmer(sansChoix.length + ' pièce(s) préparée(s) par le SAV sans choix « laissée sur site » ou « rapportée » ('
        + sansChoix.map(p => p.denomination || p.reference).join(', ') + ') : elles ne figureront pas dans le rapport.\nSoumettre quand même ?', { ok: 'Soumettre' }))) return;
      // formation incomplète : la preuve de formation serait partielle
      const incompletes = Report.formationsDe(R).map(ev => Report.bilanFormation(ev)).filter(b => !b.complet);
      if (incompletes.length && !(await Dialogue.confirmer(incompletes.map(b =>
        'La formation « ' + (b.f.titre || 'Formation') + ' » est à compléter : ' + b.manques.join(', ') + '.').join('\n') +
        '\nSoumettre quand même le rapport ?', { ok: 'Soumettre' }))) return;
      if (!R.chrono.fin && R.chrono.debut && !(await Dialogue.confirmer('Le chrono n\'est pas terminé. Continuer ?', { ok: 'Continuer' }))) return;
      // « Travaux terminés » sans réponse : la ligne ne serait pas sur le rapport
      if (!R.travauxTermines && (R.chrono.debut || (R.jours || []).length)) {
        const v = await Dialogue.choisir('« Travaux terminés » n\'est pas renseigné : la ligne ne figurera pas sur le rapport.',
          CHOIX_TERMINES.concat([{ v: '-', t: 'Ne pas l\'indiquer', secondaire: true }]));
        if (v === null) return;
        if (v !== '-') { R.travauxTermines = v; planifier(); rendreTout(); }
      }

      const avecTrad = !!(R.langue && R.langue.active && R.langue.code);
      const nomLangue = avecTrad && (typeof I18N !== 'undefined') ? I18N.natif(R.langue.code) : '';

      afficherChargement(
        avecTrad ? 'Traduction en cours…' : 'Génération du compte rendu…',
        avecTrad
          ? 'Veuillez patienter quelques instants, création des versions française et ' + nomLangue + '…'
          : 'Mise en page du document officiel…'
      );

      /* 1. Rapport français : toujours créé, c'est la version de référence. */
      const res = await pdf();
      let resWord = null;
      try { resWord = await docx(); } catch (e) { resWord = null; }

      /* 2. Version dans la langue du client, si l'option est activée. */
      let trad = { actif: false }, resTrad = null, resWordTrad = null;
      if (avecTrad) {
        trad = await traduireRapport(surEtatTraduction);
        if (trad.actif && trad.ok) {
          majChargement('Mise en page des documents…', 'Génération de la version ' + nomLangue + '…');
          resTrad = await pdf(trad.rapport, trad.code, true);
          try { resWordTrad = await docx(trad.rapport, trad.code, true); } catch (e) { resWordTrad = null; }
        }
      }

      const lots = { fr: { pdf: res, word: resWord }, trad: (resTrad ? { code: trad.code, pdf: resTrad, word: resWordTrad } : null), partiel: !!(trad.partiel),
        bilanTrad: resTrad ? { nb: trad.nb || 0, total: trad.total || 0, erreurs: trad.erreurs || 0, moteur: trad.moteur || null } : null };

      masquerChargement();
      feuilleEnvoi(lots);
    } catch (err) {
      masquerChargement();
      console.error('Erreur lors de la génération du rapport :', err);
      Dialogue.informer('Erreur lors de la préparation du rapport : ' + (err && err.message ? err.message : err));
    } finally {
      enSoumission = false;
      if (btnSoum) {
        btnSoum.innerHTML = texteOrig;
        btnSoum.disabled = false;
      }
    }
  }

  /* Fichiers joints au partage natif : uniquement les rapports PDF (le format Word n'est pas autorisé par Web Share) */
  function fichiersEnvoi(lots) {
    const PDF = 'application/pdf';
    const fichiers = [];
    if (lots && lots.fr && lots.fr.pdf && lots.fr.pdf.blob) {
      fichiers.push(new File([lots.fr.pdf.blob], lots.fr.pdf.filename, { type: PDF, lastModified: Date.now() }));
    }
    if (lots && lots.trad && lots.trad.pdf && lots.trad.pdf.blob) {
      fichiers.push(new File([lots.trad.pdf.blob], lots.trad.pdf.filename, { type: PDF, lastModified: Date.now() }));
    }
    return fichiers;
  }

  function feuilleEnvoi(lots) {
    const dests = destinatairesMail();
    const res = lots.fr.pdf, resWord = lots.fr.word;
    const t = lots.trad;
    const langueMail = t ? t.code : null;
    const nomLangue = (t && typeof I18N !== 'undefined' && I18N.natif) ? I18N.natif(t.code) : (t ? t.code.toUpperCase() : '');
    /* Ce qui a réellement été traduit dans la version du client (avant : « version bilingue
       prête » même quand aucun commentaire n'avait été traduit). */
    const bt = lots.bilanTrad || { nb: 0, total: 0, erreurs: 0 };
    const incomplet = !!(t && bt.erreurs > 0);
    const texteBilanTrad = !t ? '' : (!bt.total ? 'Libellés du rapport traduits (aucun commentaire à traduire).'
      : (bt.erreurs ? bt.nb + ' texte(s) saisi(s) traduit(s) sur ' + bt.total + ' : ' + bt.erreurs + ' resté(s) en français dans la version ' + nomLangue + '.'
        : 'Libellés et ' + bt.total + ' texte(s) saisi(s) traduits' + (bt.moteur === 'enligne' ? ' (service en ligne)' : (bt.moteur === 'chrome' ? ' (par cet appareil)' : '')) + '.'));

    // Objet et corps final (unifié : bilingue si traduit, 100% français sinon)
    const objetFinal = t ? Report.objetMail(R, S, t.code) : Report.objetMail(R, S);
    const corpsFinal = t ? Report.corpsMailBilingue(R, S, t.code) : Report.corpsMail(R, S, null);
    const mailtoUrl = urlMailto(dests, objetFinal, corpsFinal);

    const html = `<div class="panel">
      <div class="grab"></div><h3>Envoyer le compte rendu ${t ? 'bilingue' : ''}</h3>
      <p class="sub">${t ? 'Les 2 rapports PDF (FR + ' + esc(nomLangue) + ') sont prêts pour transmission :' : 'Le rapport PDF est prêt pour transmission :'}</p>

      ${t ? `<div class="sticky-note" id="envoiTrad" style="margin-bottom:12px;background:${incomplet ? '#fffbeb' : '#f0fdf4'};border:1.5px solid ${incomplet ? '#fcd34d' : '#86efac'};border-left:4px solid ${incomplet ? '#d97706' : '#16a34a'}">
        <strong style="color:${incomplet ? '#92400e' : '#166534'}">${incomplet ? 'Version ' + esc(nomLangue) + ' incomplète' : '✨ Version bilingue prête : ' + esc(nomLangue) + ' + Français'}</strong><br>
        <small style="color:#334155" id="envoiTradBilan">${esc(texteBilanTrad)}</small><br>
        <small style="color:#334155">Un seul e-mail regroupe la version ${esc(nomLangue)} pour le client et la version française pour le SAV. <strong>Les 2 fichiers PDF sont joints</strong>.</small>
      </div>` : ''}

      <div style="background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:12.5px;line-height:1.5">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div><strong style="color:var(--bfr-secondary)">À (Destinataires) :</strong> <span style="font-family:ui-monospace,monospace;color:#1e293b">${esc(dests.toStr || 'aucun')}</span></div>
          ${dests.toStr ? `<button type="button" class="btn sm ghost" data-copier-dest="${esc(dests.toStr)}" style="padding:2px 8px;font-size:11px;min-height:26px" title="Copier les destinataires principaux">Copier</button>` : ''}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:6px;padding-top:6px;border-top:1px dashed #cbd5e1">
          <div><strong style="color:var(--bfr-secondary)">Cc (Copies conformes) :</strong> <span style="font-family:ui-monospace,monospace;color:#1e293b">${esc(dests.ccStr || 'aucune')}</span></div>
          ${dests.ccStr ? `<button type="button" class="btn sm ghost" data-copier-dest="${esc(dests.ccStr)}" style="padding:2px 8px;font-size:11px;min-height:26px" title="Copier les adresses en copie">Copier</button>` : ''}
        </div>
      </div>

      <button class="menu-item" data-a="partager" style="background:#e0f2fe;border:2px solid var(--bfr-primary)">
        <span class="ico">${(ICO.send && ICO.send(20)) || ''}</span>
        <span><strong style="font-size:14.5px;color:var(--bfr-secondary)">Envoyer le rapport par e-mail (${t ? '2 PDF joints' : 'PDF joint'})</strong>
        <small>Outlook / Gmail — ${t ? 'Version ' + esc(nomLangue) + ' + FR' : 'PDF attaché'} &amp; adresse client copiée</small></span>
      </button>

      <div style="text-align:center;margin:6px 0 10px 0">
        <a href="${esc(mailtoUrl)}" data-a="mailto" class="small" style="color:var(--bfr-primary);text-decoration:underline;font-size:11.5px">Repli direct : ouvrir l'application e-mail avec À et Cc pré-remplis (sans pièce jointe)</a>
      </div>

      <button class="menu-item" data-a="dl"><span class="ico">${(ICO.download && ICO.download(18)) || ''}</span><span>Télécharger le PDF (${t ? 'Français de référence' : 'PDF'})</span></button>
      ${t ? `<button class="menu-item" data-a="dlt"><span class="ico">${(ICO.download && ICO.download(18)) || ''}</span><span>Télécharger le PDF (${esc(nomLangue)})</span></button>` : ''}
      <button class="menu-item" data-a="dlw"><span class="ico">${(ICO.fileText && ICO.fileText(18)) || ''}</span><span>Télécharger la version Word (Français)</span></button>
      ${(t && t.word) ? `<button class="menu-item" data-a="dlwt"><span class="ico">${(ICO.fileText && ICO.fileText(18)) || ''}</span><span>Télécharger la version Word (${esc(nomLangue)})</span></button>` : ''}
      ${photosIntervention(R).some(ph => ph.dataUrl) ? `<button class="menu-item" data-a="photos-zip"><span class="ico">${(ICO.image && ICO.image(18)) || ''}</span><span>Télécharger toutes les photos (dossier .zip)</span></button>` : ''}
      <button class="menu-item" data-a="copier"><span class="ico">${(ICO.copy && ICO.copy(18)) || ''}</span><span>Copier le texte du message</span></button>
      <button class="btn grey wide" style="margin-top:10px" data-a="fermer">Fermer</button></div>`;

    Ouvrir.ouvrir(null, html, (panneau) => {
      panneau.addEventListener('click', async (e) => {
        const btnCopierDest = e.target.closest('[data-copier-dest]');
        if (btnCopierDest) {
          const val = btnCopierDest.getAttribute('data-copier-dest');
          copier(val);
          toast('Adresse copiée : ' + val);
          return;
        }

        const b = e.target.closest('[data-a]:not([data-a="fermer"])');
        if (!b) return;
        // le lien « repli direct » est traité ici : sans cela, il ouvrait aussi la messagerie par son href
        if (b.tagName === 'A') e.preventDefault();
        const a = b.dataset.a;
        const fichiers = fichiersEnvoi(lots);

        if (a === 'partager' || a === 'envoyer-mail' || a === 'partager-groupe' || a === 'partager-client' || a === 'partager-sav') {
          if (dests.toStr) copier(dests.toStr);
          let peutPartager = false;
          if (navigator.canShare && fichiers.length && !dansUnCadre()) {
            try { peutPartager = navigator.canShare({ files: fichiers }); } catch (_) { peutPartager = false; }
          }
          if (peutPartager) {
            try {
              toast((t ? '2 PDF attachés' : 'PDF attaché') + ' — Adresse client copiée', 3000);
              await navigator.share({
                files: fichiers,
                title: objetFinal,
                text: corpsFinal
              });
              R.statut = 'transmis'; if (langueMail) R.langueEnvoyee = langueMail;
              planifier(); rendreTout();
              toast('Rapport transmis avec succès');
            } catch (err) {
              if (err && err.name !== 'AbortError') {
                console.warn('Erreur lors du partage :', err);
                toast('Ouverture de votre messagerie…');
                ouvrirMessagerie(mailtoUrl);
              }
            }
          } else {
            telecharger(lots.fr.pdf.blob, lots.fr.pdf.filename);
            if (lots.trad && lots.trad.pdf) telecharger(lots.trad.pdf.blob, lots.trad.pdf.filename);
            toast((t ? '2 PDF téléchargés' : 'PDF téléchargé') + ' — ouverture messagerie…', 3200);
            setTimeout(() => { ouvrirMessagerie(mailtoUrl); }, 300);
          }
        } else if (a === 'copier') {
          copier(corpsFinal);
          toast('Texte du message copié');
        } else if (a === 'copier-client') {
          copier(t ? Report.corpsMailClient(R, S, t.code) : corpsFinal);
          toast('Texte client copié');
        } else if (a === 'copier-sav') {
          copier(t ? Report.corpsMailSAV(R, S, t.code) : corpsFinal);
          toast('Texte SAV copié');
        } else if (a === 'mailto' || a === 'mailto-client' || a === 'mailto-sav') {
          telecharger(lots.fr.pdf.blob, lots.fr.pdf.filename);
          if (lots.trad && lots.trad.pdf) telecharger(lots.trad.pdf.blob, lots.trad.pdf.filename);
          toast((t ? '2 PDF téléchargés' : 'PDF téléchargé') + " : pensez à l'attacher dans votre messagerie", 3400);
          setTimeout(() => { ouvrirMessagerie(mailtoUrl); }, 300);
        } else if (a === 'dl') {
          telecharger(res.blob, res.filename);
        } else if (a === 'dlt') {
          if (t && t.pdf) telecharger(t.pdf.blob, t.pdf.filename);
        } else if (a === 'photos-zip') {
          dossierPhotos();
        } else if (a === 'dlw') {
          if (resWord) telecharger(resWord.blob, resWord.filename);
        } else if (a === 'dlwt') {
          if (t && t.word) telecharger(t.word.blob, t.word.filename);
        }
      });
    });
  }

  function copier(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => toast('Copié'), () => toast('Copie impossible'));
    } else toast('Copie indisponible');
  }

  /* Réduit et convertit une image choisie par le technicien (logo, signature). */
  function compresserImage(fichier, max, q) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const img = new Image();
        img.onload = () => {
          const s = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', q));
        };
        img.onerror = reject; img.src = r.result;
      };
      r.onerror = reject; r.readAsDataURL(fichier);
    });
  }

  /* ===================== Mes informations ============================= */
  /* Fiche « technicien » : elle est enregistrée dans les réglages du téléphone et
     reservie automatiquement à chaque nouvelle intervention. */
  function feuilleIdentite(premiereFois, apresEnregistrement) {
    const t = S.technicien;
    const champ = (cle, label, type, ph) => `<div class="field"><label>${esc(label)}</label>
      <input type="${type || 'text'}" data-sk="${cle}" value="${esc(t[cle.split('.')[1]] || '')}" placeholder="${esc(ph || '')}"></div>`;
    const panneau = Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>${premiereFois ? 'Bienvenue' : 'Mes informations'}</h3>
      <p class="sub">${RSAV
        ? 'Vos coordonnées figurent dans les fiches envoyées : le technicien sait qui l\'a préparée et comment vous joindre.'
        : premiereFois
        ? 'Renseignez vos coordonnées une seule fois : elles sont conservées sur ce téléphone et reprises automatiquement dans tous vos rapports.'
        : 'Ces informations sont mémorisées sur ce téléphone et reprises automatiquement à chaque intervention.'}</p>

      <div class="card"><h2>Qui suis-je ?</h2>
        <div class="grid2">${champ('technicien.prenom', 'Prénom', 'text', 'Ex. Julien')}${champ('technicien.nom', 'Nom', 'text', 'Ex. DURAND')}</div>
        ${champ('technicien.fonction', 'Fonction', 'text', 'Ex. Technicien SAV')}
        <div class="field"><label>Code dans le n° de rapport</label>
          <input type="text" data-sk="technicien.code" maxlength="4" autocapitalize="characters" value="${esc(t.code || '')}" placeholder="Vide = vos initiales (${esc(codeTechnicien() || 'ex. JD')})"></div>
        <p class="hint">Exemple de numéro : <strong id="exempleNumero">${esc(numeroSuggere())}</strong>. Si un collègue a les mêmes initiales, choisissez un code différent (2 à 4 lettres ou chiffres).</p>
      </div>

      <div class="card"><h2>Comment me joindre ?</h2>
        <p class="hint">Le client et le responsable SAV retrouvent ces coordonnées en bas du rapport.</p>
        ${champ('technicien.tel', 'Téléphone', 'tel', 'Ex. 06 12 34 56 78')}
        ${champ('technicien.email', 'E-mail', 'email', 'Ex. prenom.nom@societe.fr')}
      </div>

      <div class="card"><h2>Ma signature</h2>
        <p class="hint">Facultatif : une photo de votre signature (sur papier blanc) sera apposée à côté de celle du client.</p>
        <div class="filebtn"><input type="file" id="sigIdentite" accept="image/*">
          <label for="sigIdentite">${(ICO.signature && ICO.signature(16)) || ''} ${t.signature ? 'Changer ma signature' : 'Ajouter ma signature'}</label></div>
        ${t.signature ? '<img id="apercuSig" src="' + t.signature + '" style="max-height:64px;background:#fff;border:1px solid var(--bord);border-radius:6px;margin-top:8px">' : ''}
      </div>

      <div class="sticky-note">Ces informations ne partent nulle part ailleurs : elles restent dans votre téléphone (et dans les rapports que vous envoyez).</div>
      <div class="btnrow"><button class="btn grey" data-a="fermer">${premiereFois ? 'Plus tard' : 'Annuler'}</button>
        <button class="btn" data-a="ok">Enregistrer</button></div></div>`, (pan) => {
      const inp = $('#sigIdentite', pan);
      inp.addEventListener('change', async (e) => {
        if (!e.target.files[0]) return;
        try {
          t.signature = await compresserImage(e.target.files[0], 700, 0.9);
          Store.set(K.settings, S);
          toast('Signature enregistrée');
        } catch (err) { toast('Image illisible'); }
      });
      pan.addEventListener('click', (e) => {
        if (!e.target.closest('[data-a="ok"]')) return;
        const nomAvant = Report.nomComplet(t);
        ['technicien.prenom', 'technicien.nom', 'technicien.fonction', 'technicien.tel', 'technicien.email', 'technicien.code']
          .forEach(k => { const el = $('[data-sk="' + k + '"]', pan); if (el) setPath(S, k, el.value.trim()); });
        t.code = String(t.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        if (!t.prenom && !t.nom) { toast('Indiquez au moins votre nom'); return; }
        Store.set(K.settings, S);
        /* Numéro automatique du rapport en cours (ni transmis ni signé) : il prend le code, en
           gardant la date du rapport (avant, enregistrer « Mes informations » un autre jour lui
           donnait un numéro à la date du jour). */
        if (R.numeroAuto && R.statut !== 'transmis' && !(R.signatureClient && R.signatureClient.dataUrl)
          && String(R.numero || '').indexOf(debutNumero(R.date)) !== 0) {
          R.numero = numeroSuggere(R.id, R.date);
        }
        /* Le rapport en cours suit le changement d'identité. */
        const nomApres = Report.nomComplet(t);
        if (!R.technicien || R.technicien === nomAvant) R.technicien = nomApres;
        /* Le technicien principal du rapport, c'est moi ; et je ne peux pas être aussi
           mon propre collègue (fiche ouverte avant d'avoir rempli mes informations). */
        if (Array.isArray(R.techniciens)) {
          const p0 = R.techniciens.find(x => x && x.principal);
          if (p0 && (!p0.nom || p0.nom === nomAvant)) { p0.nom = nomApres; if (t.fonction) p0.fonction = t.fonction; }
          const moi = { nom: nomApres, email: t.email, tel: t.tel };
          R.techniciens = R.techniciens.filter(x => !x || x.principal || !Report.memePersonne(x, moi));
        }
        e.target.closest('.sheet').remove();
        planifier(); rendreEntete(); rendreTout();
        toast('Bonjour ' + nomApres + ' — informations conservées', 3200);
        if (typeof apresEnregistrement === 'function') apresEnregistrement();
      });
    });
    setTimeout(() => { const p = $('#technicien\.prenom', panneau) || panneau.querySelector('[data-sk="technicien.prenom"]'); if (p && !p.value) p.focus(); }, 80);
    return panneau;
  }

  /* ===================== Dossier photos (.zip) ======================== */
  /* Toutes les photos de l'intervention, dans l'ordre du rapport :
     évènements, pièces de rechange, photos complémentaires. */
  function photosIntervention(r) {
    r = r || R;
    const out = [];
    const etat = { dom: {}, cat: {} };
    (S.domaines || []).forEach(d => { etat.dom[d.id] = d.libelle; });
    (S.categories || []).forEach(c => { etat.cat[c.id] = c.libelle; });
    (r.evenements || []).forEach((ev, k) => {
      (ev.photos || []).forEach((ph, j) => {
        if (!ph) return;
        out.push({ type: 'evenement', dataUrl: ph.dataUrl || '', numEv: k + 1, numPhoto: j + 1,
          heure: ev.heure,
          domaine: Report.estFormation(ev) ? Report.formationDe(ev).titre : Report.estDemande(ev) ? 'Demande client' : (etat.dom[ev.domaine] || ev.domaine || ''),
          categorie: Report.estFormation(ev) ? 'Formation' : Report.estDemande(ev) ? Report.typeDemande(ev).libelle : Report.estTravail(ev) ? 'Travail réalisé' : (etat.cat[ev.categorie] || ev.categorie || ''),
          machine: ev.machineNom || '', texte: ev.texte || '', legende: ph.legende || '' });
      });
    });
    (r.pieces || []).forEach((pc, k) => {
      if (!pc || !pc.photo) return;
      const m = (typeof Report !== 'undefined' && Report.infoMachinePiece) ? Report.infoMachinePiece(pc, r) : { libelle: '' };
      out.push({ type: 'piece', dataUrl: pc.photo, numPiece: k + 1, texte: pc.denomination || pc.designation || '',
        reference: pc.reference || '', quantite: pc.quantite || 1, machine: (m && m.libelle && m.libelle !== '—') ? m.libelle : '' });
    });
    (r.photosLibres || []).forEach((ph, k) => {
      if (!ph) return;
      out.push({ type: 'libre', dataUrl: ph.dataUrl || '', numPhoto: k + 1, legende: ph.legende || '' });
    });
    return out;
  }

  /* Nom de fichier lisible partout (Windows, Mac, téléphone) : sans accents ni signes. */
  function nomFichierSur(texte, max) {
    const s = String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s.slice(0, max || 40).replace(/-+$/, '');
  }

  async function dossierPhotos() {
    sauver(true);
    if (typeof RapportDB !== 'undefined') { try { await RapportDB.restaurerPhotos(R); } catch (_) {} }
    const photos = photosIntervention(R);
    const dispo = photos.filter(ph => ph.dataUrl);
    if (!dispo.length) { toast('Aucune photo dans cette intervention'); return false; }
    if (typeof Docx === 'undefined' || !Docx.zip) { toast('Création du dossier impossible sur ce navigateur'); return false; }
    afficherChargement('Préparation du dossier photos…', dispo.length + ' photo(s)');
    try {
      const fichiers = [];
      const dejaPris = new Set();
      const unique = (chemin) => {
        let c = chemin, k = 2;
        const point = chemin.lastIndexOf('.');
        while (dejaPris.has(c.toLowerCase())) { c = chemin.slice(0, point) + '-' + (k++) + chemin.slice(point); }
        dejaPris.add(c.toLowerCase());
        return c;
      };
      const pad = (n) => ('0' + n).slice(-2);
      const lignes = [['Fichier', 'Type', 'N°', 'Heure', 'Domaine', 'Catégorie', 'Machine', 'Description', 'Référence', 'Quantité', 'Légende']];
      for (const ph of photos) {
        let chemin = '', type = '', num = '';
        const ext = /^data:image\/png/i.test(ph.dataUrl) ? '.png' : '.jpg';
        if (ph.type === 'evenement') {
          type = 'Évènement'; num = ph.numEv + (ph.numPhoto > 1 ? '.' + ph.numPhoto : '');
          chemin = '1-Evenements/E' + pad(ph.numEv) + '-' + ph.numPhoto + '_' + nomFichierSur(ph.categorie, 20) +
            (ph.texte ? '_' + nomFichierSur(ph.texte, 40) : '') + ext;
        } else if (ph.type === 'piece') {
          type = 'Pièce de rechange'; num = ph.numPiece;
          chemin = '2-Pieces/P' + pad(ph.numPiece) + '_' + nomFichierSur(ph.texte, 40) +
            (ph.reference ? '_' + nomFichierSur(ph.reference, 30) : '') + ext;
        } else {
          type = 'Photo complémentaire'; num = ph.numPhoto;
          chemin = '3-Photos-complementaires/PC' + pad(ph.numPhoto) + (ph.legende ? '_' + nomFichierSur(ph.legende, 40) : '') + ext;
        }
        chemin = unique(chemin);
        if (ph.dataUrl) fichiers.push({ nom: chemin, donnees: Docx.dataUrlToBytes(ph.dataUrl) });
        lignes.push([ph.dataUrl ? chemin : '(photo introuvable sur ce téléphone)', type, num,
          ph.heure ? Report.heureFr(ph.heure) : '', ph.domaine || '', ph.categorie || '', ph.machine || '',
          ph.texte || '', ph.reference || '', ph.quantite || '', ph.legende || '']);
      }
      /* Index ouvrable dans Excel : point-virgule et BOM UTF-8 pour les accents. */
      const csv = '\ufeff' + lignes.map(l => l.map(v => {
        const s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
        return /[;"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(';')).join('\r\n');
      fichiers.unshift({ nom: 'Liste-des-photos.csv', donnees: Docx.utf8(csv) });
      const octets = Docx.zip(fichiers);
      const nom = 'Photos_' + nomFichierSur(R.numero, 30) + '_' + nomFichierSur(R.client && R.client.nom, 30) + '_' + (R.date || todayISO()) + '.zip';
      masquerChargement();
      const ok = await telecharger(new Blob([octets], { type: 'application/zip' }), nom);
      if (ok) toast('Dossier photos enregistré : ' + dispo.length + ' photo(s)', 3200);
      return ok;
    } catch (err) {
      masquerChargement();
      console.error('Dossier photos :', err);
      toast('Création du dossier photos impossible', 4000);
      return false;
    }
  }

  /* Sauvegarde complète (tous les rapports avec leurs photos + réglages) en JSON.
     Renvoie true si le fichier a bien été remis (téléchargé / enregistré). */
  async function exporterSauvegarde() {
    sauver(true);
    let listeExport = [];
    if (typeof RapportDB !== 'undefined' && RapportDB.disponible()) {
      try { listeExport = await RapportDB.tousLesRapports(); } catch (e) { listeExport = []; }
    }
    if (!listeExport || !listeExport.length) listeExport = Store.get('sav3.rapports', []);
    // rapport ouvert : celui du technicien (en rôle responsable SAV, R est une fiche, rangée à part)
    const ouvert = RSAV ? Store.get('sav3.rapport', null) : R;
    if (ouvert && ouvert.id && !rapportVierge(ouvert)) {
      const idx = listeExport.findIndex(x => x.id === ouvert.id);
      if (idx >= 0) { if (!RSAV) listeExport[idx] = ouvert; } else listeExport.unshift(ouvert);
    }
    if (typeof RapportDB !== 'undefined') {
      for (const rep of listeExport) await RapportDB.restaurerPhotos(rep);
    }
    const totalPhotos = listeExport.reduce((acc, rep) => {
      const evPh = (rep.evenements || []).reduce((a, e) => a + ((e.photos || []).filter(p => p && p.dataUrl).length), 0);
      const libPh = (rep.photosLibres || []).filter(p => p && p.dataUrl).length;
      const pcPh = (rep.pieces || []).filter(p => p && p.photo).length;
      return acc + evPh + libPh + pcPh;
    }, 0);
    /* L'annuaire fait partie de la sauvegarde : fiches complétées sur le terrain
       (téléphones, e-mails, contacts ajoutés, logos) et liste clients importée. */
    const annuaire = {
      fiches: Clients.memo(),
      liste: Clients.utiliseListeImportee() ? Clients.base() : null,
      techniciens: Clients.listeTechniciens().map(t => ({ nom: t.nom }))
    };
    // fiches du responsable SAV (la fiche ouverte comprise) et sa liste de techniciens
    const fiches = Store.get('sav3.fiches', []).filter(x => x && x.id);
    const ficheOuverte = RSAV ? R : Store.get('sav3.fiche', null);
    if (ficheOuverte && ficheOuverte.id && !rapportVierge(ficheOuverte)) {
      const k = fiches.findIndex(x => x.id === ficheOuverte.id);
      if (k >= 0) fiches[k] = ficheOuverte; else fiches.unshift(ficheOuverte);
    }
    const contenu = { version: 4, exporte: new Date().toISOString(), role: RSAV ? 'rsav' : 'technicien', reglages: S,
      rapport: (ouvert && ouvert.id && !rapportVierge(ouvert)) ? ouvert : null, rapports: listeExport,
      fiches: fiches, techniciensFiches: Store.get(CLE_TECHS, []), fichesRecues: Store.get('sav3.fichesRecues', []), annuaire: annuaire };
    const ok = await telecharger(
      new Blob([JSON.stringify(contenu, null, 1)], { type: 'application/json' }),
      'sauvegarde_rapports_' + todayISO() + '.json'
    );
    if (ok) {
      Store.set('sav3.derniereSauvegarde', new Date().toISOString());
      toast(`Sauvegarde exportée (${listeExport.length} rapport(s), ${totalPhotos} photo(s) incluses` + (fiches.length ? `, ${fiches.length} fiche(s) SAV` : '') + ')', 3500);
    }
    return ok;
  }

  /* Import d'une sauvegarde. Ce qui est sur l'appareil n'est jamais remplacé sans le dire :
     - un rapport déjà présent dans une version plus récente est conservé ;
     - l'intervention ouverte reste ouverte (les rapports importés vont dans « Rapports
       enregistrés ») ; elle n'est remplacée que si rien n'y a été saisi ;
     - les réglages et « Mes informations » ne sont repris qu'après accord, sauf sur un
       appareil neuf ;
     - un rapport supprimé puis rétabli ici revient pour de bon : sa suppression et son
       retrait par le ménage sont oubliés (avant, la synchro suivante le resupprimait).
     Renvoie le bilan { rapports, conserves, photos, fiches, clients, annuaire, reglages, ouvert }. */
  async function importerSauvegarde(d) {
    const bilan = { rapports: 0, conserves: 0, photos: 0, fiches: 0, clients: 0, annuaire: 0, reglages: false, ouvert: false };
    const compterPhotos = (rep) => (rep.evenements || []).reduce((acc, e) => acc + ((e.photos || []).filter(p => p && p.dataUrl).length), 0)
      + (rep.photosLibres || []).filter(p => p && p.dataUrl).length + (rep.pieces || []).filter(p => p && p.photo).length;
    const estRapport = (x) => x && typeof x === 'object' && (x.id || x.numero) && !x.t;
    let liste = Array.isArray(d.rapports) ? d.rapports.slice() : (Array.isArray(d) ? d.slice() : []);
    const actif = (d.rapport && estRapport(d.rapport)) ? d.rapport : ((!Array.isArray(d.rapports) && !Array.isArray(d) && (d.id || d.numero || d.evenements)) ? d : null);
    if (actif && !liste.some(x => x && x.id === actif.id)) liste.unshift(actif);
    // anciennes sauvegardes d'un responsable SAV : la fiche ouverte était rangée avec les rapports
    const fichesFichier = Array.isArray(d.fiches) ? d.fiches.filter(x => x && x.id) : [];
    if (d.role !== 'rsav' && d.reglages && d.reglages.role === 'rsav' && !Array.isArray(d.fiches)) {
      liste = liste.filter(x => !(d.rapport && x && x.id === d.rapport.id));
      if (d.rapport && d.rapport.id) fichesFichier.push(d.rapport);
    }
    liste = liste.filter(estRapport);

    // 1. réglages : seulement après accord dès que l'appareil a déjà les siens
    if (d.reglages && typeof d.reglages === 'object') {
      const moi = Report.nomComplet(S.technicien), autre = Report.nomComplet(d.reglages.technicien || {});
      const neuf = !moi && memeValeur(reglagesPartages(S), reglagesPartages(settingsDefaut));
      const pareils = memeValeur(reglagesPartages(S), reglagesPartages(fusion(defautsNeufs(), d.reglages))) && (S.role || '') === (d.reglages.role || '');
      let reprendre = neuf;
      if (!neuf && !pareils) {
        reprendre = await Dialogue.confirmer('Cette sauvegarde contient aussi des réglages' + (autre ? ' et « Mes informations » de ' + autre : '') +
          '.\nLes reprendre sur cet appareil ?' + (moi ? '\nVos réglages actuels' + (moi !== autre ? ' (' + moi + ')' : '') + ' seraient remplacés.' : '') +
          '\n\nLes rapports sont importés dans les deux cas.', { ok: 'Reprendre ces réglages', annuler: 'Garder les miens' });
      }
      if (reprendre && !pareils) {
        S = fusion(defautsNeufs(), d.reglages);
        Store.set(K.settings, S);
        marquerReglages(S);
        bilan.reglages = true;
      }
    }

    // 2. rapports : la version la plus récente reste ; suppression et ménage oubliés pour ceux rétablis
    const sup = supprimesLocaux(), archives = Store.get(CLE_ARCHIVES, {}) || {}, restaures = Store.get(CLE_RESTAURES, {}) || {};
    const maintenant = new Date().toISOString();
    const existants = Store.get('sav3.rapports', []).filter(x => x && x.id);
    const base = typeof RapportDB !== 'undefined';
    for (const rep of liste) {
      if (!rep.id) rep.id = uid('r');
      let local = existants.find(x => x.id === rep.id) || null;
      if (!RSAV && R && R.id === rep.id && !rapportVierge(R)) local = R;
      if (base && !local) { try { local = await RapportDB.getRapport(rep.id); } catch (e) { local = null; } }
      if (local && String(local.maj || '') > String(rep.maj || '')) { bilan.conserves++; continue; }
      if (base) await RapportDB.sauverRapport(rep);
      bilan.rapports++;
      bilan.photos += compterPhotos(rep);
      if (sup.r[rep.id] || archives[rep.id]) restaures[rep.id] = maintenant;
      delete archives[rep.id];
      const k = existants.findIndex(x => x.id === rep.id);
      if (k >= 0) existants[k] = rep; else existants.unshift(rep);
    }
    Store.set(CLE_ARCHIVES, archives);
    Store.set(CLE_RESTAURES, restaures);
    if (liste.length) {
      const tri = (a, b) => String(b.maj || b.cree || '') > String(a.maj || a.cree || '') ? 1 : -1;
      const complet = existants.slice().sort(tri);
      // (sans base d'images, l'historique garde les photos tant qu'il y a la place)
      (!baseImages() && Store.set('sav3.rapports', complet)) || Store.set('sav3.rapports', complet.map(copieHistorique)) || Store.set('sav3.rapports', complet.slice(0, 40).map(copieHistorique));
    }

    // 3. intervention ouverte : conservée si quelque chose y est saisi
    if (!RSAV) {
      const importe = (id) => liste.find(x => x.id === id && existants.some(e => e === x));
      const meme = R && R.id ? importe(R.id) : null;
      if (meme) {                       // le rapport ouvert vient d'être remplacé par une version plus récente
        R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(meme)));
        bilan.ouvert = true;
      } else if (rapportVierge(R)) {
        const cible = (actif && importe(actif.id)) || liste.find(x => existants.some(e => e === x)) || null;
        if (cible) { R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(cible))); bilan.ouvert = true; }
      }
      if (bilan.ouvert) {
        if (base) { try { await RapportDB.restaurerPhotos(R); } catch (e) { /* images absentes */ } }
        ecrireRapportLocal();
      }
    }

    // 4. fiches du responsable SAV, techniciens, fiches reçues : la version la plus récente reste
    if (fichesFichier.length) {
      const fiches = Store.get('sav3.fiches', []).filter(x => x && x.id);
      const supF = sup.f || {};
      fichesFichier.forEach(fi => {
        const k = fiches.findIndex(x => x.id === fi.id);
        const ouverte = RSAV && R && R.id === fi.id ? R : null;
        const local = ouverte || (k >= 0 ? fiches[k] : null);
        if (local && String(local.maj || '') >= String(fi.maj || '')) return;
        if (k >= 0) fiches[k] = fi; else fiches.unshift(fi);
        if (supF[fi.id]) { delete supF[fi.id]; fi.maj = maintenant; }
        if (ouverte) { R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(fi))); Store.set('sav3.fiche', R); }
        bilan.fiches++;
      });
      const tri = (a, b) => String(b.maj || b.cree || '') > String(a.maj || a.cree || '') ? 1 : -1;
      Store.set('sav3.fiches', fiches.sort(tri).slice(0, MAX_FICHES));
      Store.set(CLE_SUPPRIMES, { r: sup.r, f: supF, t: sup.t, c: sup.c });
      if (RSAV && rapportVierge(R) && fiches.length) { R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(fiches[0]))); Store.set('sav3.fiche', R); }
    }
    if (Array.isArray(d.techniciensFiches) && d.techniciensFiches.length) {
      const techs = Store.get(CLE_TECHS, []).filter(t => t && t.nom);
      d.techniciensFiches.forEach(t => {
        if (!t || !String(t.nom || '').trim()) return;
        const k = techs.findIndex(x => cleNom(x.nom) === cleNom(t.nom));
        if (k < 0) techs.push(t); else if (String(t.maj || '') > String(techs[k].maj || '')) techs[k] = t;
      });
      Store.set(CLE_TECHS, techs);
    }
    if (Array.isArray(d.fichesRecues) && d.fichesRecues.length) {
      const recues = Store.get('sav3.fichesRecues', []).filter(Boolean);
      d.fichesRecues.forEach(fr => { if (fr && fr.id && !recues.some(x => x && x.id === fr.id)) recues.push(fr); });
      Store.set('sav3.fichesRecues', recues);
    }

    /* 5. Annuaire : fiches complétées sur le terrain (les plus récentes gagnent) et,
       si cet appareil n'en a pas encore, la liste clients de la sauvegarde. */
    if (d.annuaire && typeof d.annuaire === 'object') {
      /* Fiche réinitialisée ici, puis rétablie par cette sauvegarde : elle prend la date du jour
         et sa suppression est oubliée (sinon la synchro suivante la retirait de nouveau). */
      const fichesAnnuaire = Object.assign({}, d.annuaire.fiches || {}), marques = supprimesLocaux();
      let retablies = 0;
      Object.keys(fichesAnnuaire).forEach(k => {
        if (!marques.c[k] || !fichesAnnuaire[k] || !fichesAnnuaire[k].nom) return;
        fichesAnnuaire[k] = Object.assign({}, fichesAnnuaire[k], { maj: maintenant });
        delete marques.c[k]; retablies++;
      });
      if (retablies) Store.set(CLE_SUPPRIMES, marques);
      bilan.annuaire = Clients.fusionnerFiches(fichesAnnuaire);
      if (Array.isArray(d.annuaire.liste) && d.annuaire.liste.length && !Clients.utiliseListeImportee()) {
        const lc = d.annuaire.liste.slice();
        if (Array.isArray(d.annuaire.techniciens)) lc.techniciens = d.annuaire.techniciens;
        bilan.clients = await Clients.importer(lc);
        if (bilan.clients) Store.set('sav3.listeMaj', maintenant);
      }
    }
    Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
    rendreTout();
    return bilan;
  }

  /* ===================== Synchronisation PC ⇄ téléphone ====================
     Un seul fichier commun (synchro-bfr.json), rangé dans un dossier que tous les
     appareils de l'utilisateur voient (OneDrive, iCloud Drive, Google Drive…).
     « Synchroniser » sur un appareil :
       1. lire le fichier commun ;
       2. fusionner SANS DOUBLON avec ce que l'appareil contient : pour chaque
          rapport, fiche SAV, fiche d'annuaire ou technicien, la version la plus
          récente gagne ; ce qui a été supprimé sur un appareil disparaît des autres ;
          les photos manquantes d'un côté sont reprises de l'autre ;
       3. mettre l'appareil à jour ;
       4. réécrire le fichier commun avec le résultat.
     Une fois le PC et le téléphone synchronisés, les deux et le fichier contiennent
     exactement la même chose. Rien ne passe par l'e-mail ni par un serveur.
     Le rôle (technicien / responsable SAV) et l'icône restent propres à chaque appareil. */
  const NOM_SYNCHRO = 'synchro-bfr.json';
  const CLE_SUPPRIMES = 'sav3.supprimes';        // { r: {id: date}, f: {id: date}, t: {nom: date}, c: {client: date} }
  const CLE_ARCHIVES = 'sav3.archivesLocales';   // rapports retirés de CET appareil par le ménage
  const CLE_SYNCHRO = 'sav3.synchro';            // dernière synchro de cet appareil
  const CLES_REGLAGES_APPAREIL = ['role', 'iconeApp'];
  const FEUILLES_APPAREIL = ['technicien.fonction'];   // suit le rôle de l'appareil : jamais synchronisée
  const REGLAGES_ENTIERS = ['canevas'];          // comparés en bloc (null = modèle par défaut)
  const CLE_RESTAURES = 'sav3.restaures';        // rapports rétablis depuis une sauvegarde { id: date }
  const CLE_APPAREILS = 'sav3.synchroAppareils'; // ce que les autres appareils détiennent déjà (dernier fichier lu)
  const JOURS_APPAREIL_ACTIF = 30;               // appareil vu depuis moins de 30 jours : ses photos manquantes voyagent
  const JOURS_APPAREIL_ATTENDU = 180;            // aucun appareil actif : le dernier vu est encore attendu 6 mois
  const JOURS_PHOTOS_SEUL = 90;                  // un seul appareil : photos des rapports des 3 derniers mois seulement

  /* Empreinte d'un texte (FNV-1a) : savoir si un contenu a changé. */
  function empreinteTexte(t) {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36) + '.' + t.length.toString(36);
  }
  function empreinteRapport(r) {
    const c = Object.assign({}, r);
    delete c.maj; delete c.empreinte;
    return empreinteTexte(JSON.stringify(c));
  }
  /* Empreinte de ce que l'utilisateur a pu saisir dans une intervention. Elle est prise à
     la création depuis une fiche du SAV (fiche.empreinte0) : tant qu'elle n'a pas changé,
     l'intervention est restée telle que reçue. Les champs remplis par l'appli (numéro,
     date, identité du technicien, logo, dates de modification) n'en font pas partie. */
  function empreinteSaisie(r) {
    const c = JSON.parse(JSON.stringify(r, function (k, v) {
      if (k === 'dataUrl' || k === 'signature') return v ? 1 : 0;
      if (k === 'photo') return (v || v === '') ? 1 : 0;
      if (k === 'logo') return undefined;
      return v;
    }));
    ['maj', 'empreinte', 'statut', 'numero', 'numeroAuto', 'date', 'faitLe', 'technicien', 'fiche', 'cree'].forEach(k => { delete c[k]; });
    c.techniciens = (c.techniciens || []).filter(t => t && !t.principal);
    const canon = (v) => {
      if (Array.isArray(v)) return v.map(canon);
      if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach(k => { o[k] = canon(v[k]); }); return o; }
      return v;
    };
    return empreinteTexte(JSON.stringify(canon(c)));
  }
  /* Date de modification d'un rapport ou d'une fiche : avancée seulement si son
     contenu a changé (un simple enregistrement ne le rend pas « plus récent »). */
  function marquerModification(r) {
    if (!r) return;
    const emp = empreinteRapport(r);
    if (!r.maj || (r.empreinte && r.empreinte !== emp)) r.maj = new Date().toISOString();
    r.empreinte = emp;
  }
  /* Réglages : même principe (le rôle et l'icône de l'appareil ne comptent pas). */
  function reglagesPartages(v) {
    const c = JSON.parse(JSON.stringify(v || {}));
    CLES_REGLAGES_APPAREIL.forEach(k => { delete c[k]; });
    return c;
  }
  /* Réglages « à plat » : { 'mail.destinataireSAV': …, 'technicien.nom': … }. Un tableau est
     une seule valeur. Sert à fusionner les réglages un par un entre deux appareils. */
  function aplatir(o, prefixe, out) {
    out = out || {};
    Object.keys(o || {}).forEach(k => {
      const v = o[k], ch = prefixe ? prefixe + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v) && REGLAGES_ENTIERS.indexOf(ch) < 0) aplatir(v, ch, out); else out[ch] = v;
    });
    return out;
  }
  function poserReglage(o, chemin, v) {
    const p = chemin.split('.');
    let c = o;
    for (let i = 0; i < p.length - 1; i++) {
      if (!c[p[i]] || typeof c[p[i]] !== 'object' || Array.isArray(c[p[i]])) c[p[i]] = {};
      c = c[p[i]];
    }
    c[p[p.length - 1]] = v;
  }
  const memeValeur = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  const valeurVide = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  /* Date de dernière modification de chaque réglage sur cet appareil. La première fois,
     les dates sont inconnues ('') : un réglage ancien ne passe pas pour « modifié à l'instant ». */
  function marquerReglages(v) {
    try {
      const plat = aplatir(reglagesPartages(v));
      const ancien = JSON.parse(localStorage.getItem('sav3.reglagesMaj') || 'null');
      const premiere = !ancien || !ancien.cles;
      const maintenant = new Date().toISOString();
      const cles = {};
      let change = false;
      Object.keys(plat).forEach(ch => {
        const e = empreinteTexte(JSON.stringify(plat[ch] === undefined ? null : plat[ch]));
        const a = ancien && ancien.cles && ancien.cles[ch];
        if (a && a.e === e) cles[ch] = a;
        else { cles[ch] = { e: e, m: premiere ? '' : maintenant }; change = true; }
      });
      if (!premiere && Object.keys(ancien.cles).some(ch => !(ch in cles))) change = true;
      const emp = empreinteTexte(JSON.stringify(reglagesPartages(v)));
      const maj = (ancien && ancien.empreinte !== emp) ? maintenant : ((ancien && ancien.maj) || '');
      if (change || !ancien || ancien.empreinte !== emp) {
        localStorage.setItem('sav3.reglagesMaj', JSON.stringify({ maj: maj, empreinte: emp, cles: cles }));
      }
    } catch (e) { /* stockage indisponible : la synchro garde les réglages de cet appareil */ }
  }
  function datesReglages() {
    const m = Store.get('sav3.reglagesMaj', null) || {};
    const out = {};
    Object.keys(m.cles || {}).forEach(ch => { if (m.cles[ch] && m.cles[ch].m) out[ch] = m.cles[ch].m; });
    return out;
  }
  /* Fusion des réglages de deux appareils, valeur par valeur (fonction pure).
     - une valeur renseignée n'est jamais remplacée par une valeur vide ou par défaut,
       sauf si l'autre appareil l'a remise à vide exprès et plus récemment ;
     - « Mes informations » de cet appareil ne sont jamais écrasées : seules ses cases
       vides sont complétées ;
     - deux valeurs renseignées différentes : la plus récemment modifiée l'emporte.
     Avant, les réglages voyageaient en bloc : ceux d'un appareil neuf, presque vides,
     remplaçaient ceux de l'appareil déjà configuré. */
  function fusionReglages(rl, rd) {
    rl = rl || {}; rd = rd || {};
    if (!rd.valeurs) return { reglages: { valeurs: rl.valeurs || {}, maj: rl.maj || '', cles: rl.cles || {} }, recus: 0 };
    const defauts = aplatir(reglagesPartages(settingsDefaut));
    const a = aplatir(rl.valeurs || {}), b = aplatir(rd.valeurs || {});
    const da = rl.cles || {}, db = rd.cles || {};
    const renseigne = (ch, v) => !valeurVide(v) && !memeValeur(v, defauts[ch]);
    // « Mes informations » : complétées seulement si c'est la même personne (ou si rien n'est saisi ici)
    const nomDe = (v) => String(Report.nomComplet((v && v.technicien) || {}) || '').trim().toLowerCase();
    const moi = nomDe(rl.valeurs), memePersonne = !moi || moi === nomDe(rd.valeurs);
    const valeurs = JSON.parse(JSON.stringify(rl.valeurs || {}));
    const cles = Object.assign({}, da);
    let recus = 0;
    Object.keys(b).forEach(ch => {
      if (FEUILLES_APPAREIL.indexOf(ch) >= 0) return;
      const va = a[ch], vb = b[ch];
      const dateA = String(da[ch] || ''), dateB = String(db[ch] || '');
      if (memeValeur(va, vb)) { if (dateB > dateA) cles[ch] = dateB; return; }
      const ra = renseigne(ch, va), rb = renseigne(ch, vb);
      let prendre;
      if (ch.indexOf('technicien.') === 0) prendre = rb && !ra && memePersonne;
      else if (rb && !ra) prendre = !(dateA && dateA > dateB);
      else if (ra && !rb) prendre = !!dateB && dateB > dateA;
      else if (!ra && !rb) prendre = false;
      else if (dateA || dateB) prendre = dateB > dateA;
      else prendre = String(rd.maj || '') > String(rl.maj || '');
      if (prendre) {
        poserReglage(valeurs, ch, JSON.parse(JSON.stringify(vb === undefined ? null : vb)));
        if (dateB) cles[ch] = dateB; else delete cles[ch];
        recus++;
      }
    });
    const maj = [String(rl.maj || ''), String(rd.maj || '')].sort().pop();
    return { reglages: { valeurs: valeurs, maj: maj, cles: cles }, recus: recus };
  }

  function supprimesLocaux() {
    const s = Store.get(CLE_SUPPRIMES, {}) || {};
    return { r: s.r || {}, f: s.f || {}, t: s.t || {}, c: s.c || {} };   // c : fiches d'annuaire réinitialisées
  }
  function noterSuppression(famille, cle) {
    if (!cle) return;
    const s = supprimesLocaux();
    s[famille][cle] = new Date().toISOString();
    Store.set(CLE_SUPPRIMES, s);
  }
  function appareilCourant() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    const nom = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'téléphone Android'
      : /Windows/.test(ua) ? 'PC' : /Macintosh/.test(ua) ? 'Mac' : 'appareil';
    let id = Store.get('sav3.appareilId', '');
    if (!id) { id = uid('a'); Store.set('sav3.appareilId', id); }
    return { id: id, nom: nom };
  }
  const vide = (r) => !r || rapportVierge(r);

  /* ---------- 1. Ce que contient cet appareil ---------- */
  async function etatLocalSynchro(opts) {
    opts = opts || {};
    sauver(true);
    const base = baseImages();
    const tech = new Map();
    if (base) {
      // le rapport ouvert doit être rangé avant la lecture : ses images seront lues dans la base
      if (!RSAV && !rapportVierge(R)) { try { await RapportDB.sauverRapport(R); } catch (e) { /* repris de la mémoire plus bas */ } }
      try { (await RapportDB.rapportsLegers()).forEach(r => { if (r && r.id) tech.set(r.id, r); }); } catch (e) { /* base indisponible */ }
    }
    for (const r of Store.get('sav3.rapports', [])) {
      if (!r || !r.id || tech.has(r.id)) continue;
      // absent de la base (écriture refusée) : la copie de l'historique, dont le logo est repris de l'annuaire
      const c = JSON.parse(JSON.stringify(r));
      if (c.client && c.client.nom && !c.client.logo && Clients.parNom) { const fc = Clients.parNom(c.client.nom, c.client.contact); if (fc && fc.logo) c.client.logo = fc.logo; }
      tech.set(c.id, c);
    }
    /* Rapport ouvert : la base fait foi si elle a la même version (copie légère). Sinon,
       la copie en mémoire, avec ses images. Rôle responsable SAV : la copie locale du
       rapport du technicien ne sert que si elle est plus récente que la base. */
    const courantTech = RSAV ? Store.get('sav3.rapport', null) : R;
    if (courantTech && courantTech.id) {
      const enBase = tech.get(courantTech.id);
      const prendre = !enBase || (RSAV ? String(courantTech.maj || '') > String(enBase.maj || '') : String(courantTech.maj || '') !== String(enBase.maj || ''));
      if (prendre) tech.set(courantTech.id, JSON.parse(JSON.stringify(courantTech)));
    }
    const fiches = new Map();
    Store.get('sav3.fiches', []).forEach(f => { if (f && f.id) fiches.set(f.id, f); });
    const courantFiche = RSAV ? R : Store.get('sav3.fiche', null);
    if (courantFiche && courantFiche.id) fiches.set(courantFiche.id, JSON.parse(JSON.stringify(courantFiche)));
    const regMaj = Store.get('sav3.reglagesMaj', null) || {};
    let images = new Set();
    if (base) { try { images = await RapportDB.clesPhotos(); } catch (e) { images = new Set(); } }
    return {
      rapports: [...tech.values()].filter(r => !vide(r)),
      fiches: [...fiches.values()].filter(f => !vide(f)),
      techniciens: Store.get(CLE_TECHS, []).filter(t => t && String(t.nom || '').trim()),
      annuaire: {
        fiches: Clients.memo(),
        liste: (opts.liste !== false && Clients.utiliseListeImportee() && (Clients.base() || []).length) ? Clients.base() : null,
        listeMaj: Store.get('sav3.listeMaj', ''),
        techniciensListe: Clients.listeTechniciens().map(t => ({ nom: t.nom }))
      },
      reglages: { valeurs: reglagesPartages(S), maj: regMaj.maj || '', cles: datesReglages() },
      supprimes: supprimesLocaux(),
      // ouverts sur cet appareil : jamais supprimés par une synchro (le travail en cours prime)
      ouverts: [courantTech && courantTech.id, courantFiche && courantFiche.id].filter(Boolean),
      // images rangées dans la base photos de cet appareil (les rapports ci-dessus sont légers)
      images: images,
      // rapports rétablis depuis une sauvegarde, et ce que les autres appareils détiennent déjà
      restaures: Store.get(CLE_RESTAURES, {}) || {},
      archives: Store.get(CLE_ARCHIVES, {}) || {},
      appareils: Store.get(CLE_APPAREILS, {}) || {}
    };
  }

  /* ---------- 2. Fusion sans doublon (fonction pure) ---------- */
  /* Reprend dans `gagnant` les images que seul `autre` porte. `sauf(id)` : image déjà
     rangée sur cet appareil, à ne pas remplacer. Renvoie le nombre d'images reprises. */
  function completerImages(gagnant, autre, sauf) {
    if (!gagnant || !autre || typeof RapportDB === 'undefined' || !RapportDB.emplacementsImages) return 0;
    const parId = {};
    let n = 0;
    RapportDB.emplacementsImages(autre).forEach(e => { if (e.id && e.lire()) parId[e.id] = e.lire(); });
    RapportDB.emplacementsImages(gagnant).forEach(e => {
      if (!e.lire() && e.id && parId[e.id] && !(sauf && sauf(e.id))) { e.ecrire(parId[e.id]); n++; }
    });
    return n;
  }
  function fusionSynchro(loc, dist, opts) {
    opts = opts || {};
    dist = dist || {};
    const recent = (a, b) => String((b && b.maj) || '') > String((a && a.maj) || '') ? b : a;
    // suppressions : les deux listes réunies (date la plus récente)
    const sup = { r: {}, f: {}, t: {}, c: {} };
    [loc.supprimes || {}, dist.supprimes || {}].forEach(src => ['r', 'f', 't', 'c'].forEach(k => {
      Object.keys(src[k] || {}).forEach(id => { if (String(src[k][id]) > String(sup[k][id] || '')) sup[k][id] = src[k][id]; });
    }));
    const stats = {};
    const ouverts = new Set(loc.ouverts || []);
    const tenu = (id) => !!(loc.images && typeof loc.images.has === 'function' && loc.images.has(id));
    const archives = loc.archives || {};
    const aSauver = new Set();      // rapports de cet appareil à réenregistrer (image reçue, numéro changé…)
    const famille = (nom, a, b, cle, tomb, avecImages, restaures) => {
      const m = new Map();
      (a || []).forEach(x => { if (x && cle(x)) m.set(cle(x), { loc: x }); });
      (b || []).forEach(x => { if (!x || !cle(x)) return; const e = m.get(cle(x)) || {}; e.dist = x; m.set(cle(x), e); });
      const st = { ajoutes: 0, modifies: 0, supprimes: 0, envoyes: 0, restaures: 0 };
      const out = [];
      m.forEach((e, k) => {
        let g = (e.loc && e.dist) ? recent(e.loc, e.dist) : (e.loc || e.dist);
        const local = g === e.loc;
        // images : jamais une image rangée ici remplacée par celle d'une autre version
        if (avecImages && e.loc && e.dist && completerImages(g, local ? e.dist : e.loc, local ? tenu : null) && local) aSauver.add(k);
        let t = tomb[k];
        /* Rétabli depuis une sauvegarde après sa suppression : il revient sur tous les
           appareils (sa date passe après la suppression, qui est oubliée). */
        const rest = restaures && e.loc ? restaures[k] : '';
        if (t && rest && String(rest) > String(t)) {
          delete tomb[k]; t = null;
          if (String(g.maj || '') < String(rest)) { g = Object.assign({}, g, { maj: rest }); aSauver.add(k); }
          st.restaures++;
        }
        if (t && String(t) >= String(g.maj || '') && !ouverts.has(k)) { if (e.loc) st.supprimes++; return; }
        if (t) delete tomb[k];                   // modifié après sa suppression ailleurs : on le garde
        out.push(g);
        // (un rapport retiré d'ici par le ménage reste dans le fichier : il n'est pas « nouveau »)
        if (!e.loc) { if (!(restaures && archives[k] && String(archives[k]) >= String(g.maj || ''))) st.ajoutes++; }
        else if (e.dist && !local && String(e.dist.maj || '') !== String(e.loc.maj || '')) st.modifies++;
        if (!e.dist || (local && String((e.dist && e.dist.maj) || '') !== String(g.maj || ''))) st.envoyes++;
      });
      stats[nom] = st;
      return out;
    };
    let rapports = famille('rapports', loc.rapports, dist.rapports, x => x.id, sup.r, true, loc.restaures || {});
    /* Doublon d'une même fiche du SAV, ouverte sur les deux appareils : une intervention
       restée telle que reçue disparaît au profit de celle qui a été remplie (ou, si aucune
       ne l'a été, de la première créée). Ne sont jamais des doublons : une intervention où
       quelque chose a été saisi, et une intervention créée exprès en plus d'une autre
       (« Créer une autre intervention »). Avant, toute intervention sans évènement ni
       chrono était retirée, même préparée (texte « à prévoir », pièces, trajet…). */
    const parFiche = {};
    rapports.forEach(r => { const k = r.fiche && r.fiche.id; if (k) (parFiche[k] = parFiche[k] || []).push(r); });
    const retires = new Set();
    const remplaces = {};           // intervention retirée → celle qui reste (pour l'appareil qui l'avait ouverte)
    const travaillee = (r) => !!((r.evenements || []).length || (r.chrono && r.chrono.debut) || (r.jours || []).length
      || (r.signatureClient && (r.signatureClient.dataUrl || r.signatureClient.date))
      || String(r.actions || '').trim() || String(r.aPrevoir || '').trim() || String(r.resumeTechnicien || '').trim() || String(r.noteInterne || '').trim()
      || (r.photosLibres || []).length || (r.trajet && r.trajet.actif)
      || (r.pieces || []).some(p => p && (!p.prevue || p.statut || p.photo)));
    // (interventions d'avant cette version, sans empreinte : jamais retirées si elles sont ouvertes ici)
    const intacte = (r) => (r.fiche && r.fiche.empreinte0) ? r.fiche.empreinte0 === empreinteSaisie(r) : (!travaillee(r) && !ouverts.has(r.id));
    const ordre = (x, y) => String(x.cree || '') < String(y.cree || '') ? -1 : String(x.cree || '') > String(y.cree || '') ? 1 : (String(x.id) < String(y.id) ? -1 : 1);
    Object.keys(parFiche).forEach(k => {
      const g = parFiche[k].filter(r => !(r.fiche && r.fiche.suite));
      if (g.length < 2) return;
      const intactes = g.filter(intacte);
      if (!intactes.length) return;
      const remplies = g.filter(r => intactes.indexOf(r) < 0);
      const reste = remplies.length ? remplies.slice().sort((x, y) => String(y.maj || '') > String(x.maj || '') ? 1 : -1)[0] : intactes.slice().sort(ordre)[0];
      intactes.forEach(r => { if (r !== reste) { retires.add(r.id); remplaces[r.id] = reste.id; sup.r[r.id] = new Date().toISOString(); } });
    });
    if (retires.size) { rapports = rapports.filter(r => !retires.has(r.id)); stats.rapports.doublons = retires.size; }
    /* Même numéro sur deux rapports (créés le même jour sur deux appareils) : le premier
       créé, ou celui déjà signé ou transmis, garde le sien ; l'autre prend le numéro libre
       suivant. Un numéro saisi à la main n'est jamais changé : il est signalé. */
    const parNumero = {};
    rapports.forEach(r => { const n = String(r.numero || '').trim().toLowerCase(); if (n) (parNumero[n] = parNumero[n] || []).push(r); });
    const numerosPris = new Set(Object.keys(parNumero));
    const fige = (r) => r.statut === 'transmis' || r.statut === 'signé';
    const nouveauxNumeros = {};
    stats.rapports.renumerotes = [];
    stats.rapports.memeNumero = [];
    Object.keys(parNumero).forEach(n => {
      const g = parNumero[n].slice().sort(ordre);
      if (g.length < 2) return;
      const gardien = g.find(fige) || g[0];
      g.forEach(r => {
        if (r === gardien) return;
        const m = /^(.*?)(\d+)$/.exec(String(r.numero));
        if (!r.numeroAuto || fige(r) || !m) { stats.rapports.memeNumero.push(String(r.numero)); return; }
        let k = parseInt(m[2], 10), nv;
        do { k++; nv = m[1] + String(k).padStart(m[2].length, '0'); } while (numerosPris.has(nv.toLowerCase()));
        numerosPris.add(nv.toLowerCase());
        stats.rapports.renumerotes.push(r.numero + ' → ' + nv);
        nouveauxNumeros[r.id] = nv;
      });
    });
    if (Object.keys(nouveauxNumeros).length) {
      const maintenant = new Date().toISOString();
      rapports = rapports.map(r => {
        if (!nouveauxNumeros[r.id]) return r;
        aSauver.add(r.id);
        return Object.assign({}, r, { numero: nouveauxNumeros[r.id], maj: maintenant });
      });
    }
    const fiches = famille('fiches', loc.fiches, dist.fiches, x => x.id, sup.f, false);
    const techniciens = famille('techniciens', loc.techniciens, dist.techniciens, x => cleNom(x.nom), sup.t, false);
    // annuaire : fiche par fiche, la plus récente
    const annLoc = (loc.annuaire && loc.annuaire.fiches) || {}, annDist = (dist.annuaire && dist.annuaire.fiches) || {};
    const ficheClients = Object.assign({}, annLoc);
    const clientsRecus = new Set();
    Object.keys(annDist).forEach(k => {
      const f = annDist[k];
      if (!f || !f.nom) return;
      if (!ficheClients[k] || String(f.maj || '') > String(ficheClients[k].maj || '')) { ficheClients[k] = f; clientsRecus.add(k); }
    });
    /* Fiche réinitialisée sur un appareil : elle ne revient pas de l'autre, sauf si elle y a été
       modifiée depuis (la suppression est alors oubliée). */
    const annuaireRetirees = [];
    Object.keys(ficheClients).forEach(k => {
      const t = sup.c[k];
      if (!t) return;
      if (String(t) >= String((ficheClients[k] && ficheClients[k].maj) || '')) {
        if (annLoc[k]) annuaireRetirees.push(k);
        clientsRecus.delete(k);
        delete ficheClients[k];
      } else delete sup.c[k];
    });
    stats.annuaire = { recues: clientsRecus.size, retirees: annuaireRetirees.length };
    // liste clients importée : la plus récente (si elle fait partie de la synchro)
    // (une liste vide compte pour « pas de liste » : sinon l'appareil sans liste ne la recevait jamais)
    const la = loc.annuaire || {}, ld = dist.annuaire || {};
    const listeLoc = (Array.isArray(la.liste) && la.liste.length) ? la.liste : null;
    const listeDist = (Array.isArray(ld.liste) && ld.liste.length) ? ld.liste : null;
    let liste = listeDist, listeMaj = ld.listeMaj || '', listeTechs = ld.techniciensListe || null, listeRecue = false;
    if (opts.liste !== false && listeLoc && (!listeDist || String(la.listeMaj || '') > String(ld.listeMaj || ''))) {
      liste = listeLoc; listeMaj = la.listeMaj || ''; listeTechs = la.techniciensListe || null;
    } else if (opts.liste !== false && listeDist && (!listeLoc || String(ld.listeMaj || '') > String(la.listeMaj || ''))) {
      listeRecue = true;
    }
    // réglages : fusion valeur par valeur
    const fr = fusionReglages(loc.reglages, dist.reglages);
    const reglages = fr.reglages, reglagesRecus = fr.recus > 0;
    return {
      fichier: {
        type: 'synchro-bfr', version: 1, ecrit: new Date().toISOString(),
        appareils: appareilsConnus(loc.appareils, dist.appareils),
        rapports: rapports, fiches: fiches, techniciens: techniciens,
        annuaire: { fiches: ficheClients, liste: liste, listeMaj: listeMaj, techniciensListe: listeTechs },
        reglages: reglages, supprimes: sup
      },
      listeRecue: listeRecue, reglagesRecus: reglagesRecus, stats: stats,
      aSauver: [...aSauver], remplaces: remplaces, annuaireRetirees: annuaireRetirees
    };
  }
  /* Appareils vus dans le fichier commun et retenus de la dernière lecture : pour chacun,
     l'inscription la plus récente (elle dit quels rapports il détient déjà au complet). */
  function appareilsConnus(retenus, lus) {
    const out = {};
    [retenus || {}, lus || {}].forEach(src => Object.keys(src).forEach(id => {
      const a = src[id];
      if (a && (!out[id] || String(a.derniere || '') >= String(out[id].derniere || ''))) out[id] = a;
    }));
    return out;
  }

  /* ---------- 3. Mise à jour de cet appareil ---------- */
  async function appliquerSynchro(res, loc) {
    const f = res.fichier;
    const archives = Store.get(CLE_ARCHIVES, {}) || {};
    const garder = (r) => !(archives[r.id] && String(archives[r.id]) >= String(r.maj || ''));
    const pourAppareil = f.rapports.filter(garder);
    const avant = new Map(loc.rapports.map(r => [r.id, r]));
    const garde = new Set(pourAppareil.map(r => r.id));
    const aSauver = new Set(res.aSauver || []);
    if (typeof RapportDB !== 'undefined') {
      for (const r of pourAppareil) {
        const a = avant.get(r.id);
        // nouveau, modifié ailleurs, ou complété d'images reçues : seules les images reçues sont écrites
        if (!a || String(a.maj || '') !== String(r.maj || '') || aSauver.has(r.id)) await RapportDB.sauverRapport(r, { leger: true });
      }
      for (const r of loc.rapports) if (!garde.has(r.id)) await RapportDB.supprimerRapport(r.id);
    }
    const tri = (a, b) => String(b.maj || b.cree || '') > String(a.maj || a.cree || '') ? 1 : -1;
    const base = baseImages();
    const listeTech = pourAppareil.slice().sort(tri);
    if (!Store.set('sav3.rapports', base ? listeTech.map(copieHistorique) : listeTech)) Store.set('sav3.rapports', listeTech.map(copieHistorique));
    // rapport en cours du technicien
    const courantId = RSAV ? (Store.get('sav3.rapport', null) || {}).id : R.id;
    const nvTech = pourAppareil.find(r => r.id === courantId);
    if (!RSAV) {
      // retiré comme doublon : l'intervention qui reste prend sa place à l'écran
      const suite = (!nvTech && res.remplaces && res.remplaces[courantId]) ? pourAppareil.find(r => r.id === res.remplaces[courantId]) : null;
      const nouveau = (nvTech && String(nvTech.maj || '') !== String(R.maj || '')) ? nvTech : suite;
      if (nouveau) R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(nouveau)));
      else if (!nvTech && !vide(R)) R = nouvelleIntervention();          // supprimé sur l'autre appareil
      // la version reçue est légère : ses images sont relues dans la base de cet appareil
      if ((nouveau || aSauver.has(courantId)) && typeof RapportDB !== 'undefined') { try { await RapportDB.restaurerPhotos(R); } catch (e) { /* images absentes */ } }
      Store.set('sav3.rapport', base ? copieCourante(R) : R) || Store.set('sav3.rapport', copieCourante(R));
    } else if (courantId && nvTech) {
      Store.set('sav3.rapport', copieCourante(nvTech));
    }
    // fiches du responsable SAV
    const courantFicheId = RSAV ? R.id : (Store.get('sav3.fiche', null) || {}).id;
    const fiches = f.fiches.slice().sort(tri).slice(0, MAX_FICHES);
    // la fiche ouverte reste dans la liste, même ancienne (avant : remplacée par une fiche vierge)
    if (courantFicheId && !fiches.some(x => x.id === courantFicheId)) { const o = f.fiches.find(x => x.id === courantFicheId); if (o) fiches.push(o); }
    if (RSAV && f.fiches.length > fiches.length) direLimiteFiches();
    Store.set('sav3.fiches', fiches);
    const nvFiche = fiches.find(x => x.id === courantFicheId);
    if (RSAV) {
      if (nvFiche && String(nvFiche.maj || '') !== String(R.maj || '')) R = fusion(nouvelleIntervention(), JSON.parse(JSON.stringify(nvFiche)));
      else if (!nvFiche && !vide(R)) R = nouvelleIntervention();
      Store.set('sav3.fiche', R);
    } else if (nvFiche) Store.set('sav3.fiche', nvFiche);
    // techniciens du responsable SAV
    Store.set(CLE_TECHS, f.techniciens);
    // annuaire (les fiches réinitialisées ailleurs sont retirées d'ici)
    Clients.retirerFiches(res.annuaireRetirees);
    Clients.fusionnerFiches(f.annuaire.fiches);
    if (res.listeRecue && Array.isArray(f.annuaire.liste) && f.annuaire.liste.length) {
      const liste = f.annuaire.liste.slice();
      if (Array.isArray(f.annuaire.techniciensListe)) liste.techniciens = f.annuaire.techniciensListe;
      if (await Clients.importer(liste)) Store.set('sav3.listeMaj', f.annuaire.listeMaj || '');
    }
    // réglages partagés (rôle et icône de cet appareil conservés)
    if (res.reglagesRecus && f.reglages && f.reglages.valeurs) {
      const propres = {};
      CLES_REGLAGES_APPAREIL.forEach(k => { propres[k] = S[k]; });
      const fonction = S.technicien && S.technicien.fonction;
      S = Object.assign(fusion(defautsNeufs(), f.reglages.valeurs), propres);
      if (S.technicien && fonction) S.technicien.fonction = fonction;
      Store.set(K.settings, S);
      try {
        // chaque réglage reçu garde la date de l'appareil qui l'a modifié (pas « à l'instant »)
        const plat = aplatir(reglagesPartages(S)), cles = {};
        Object.keys(plat).forEach(ch => { cles[ch] = { e: empreinteTexte(JSON.stringify(plat[ch] === undefined ? null : plat[ch])), m: (f.reglages.cles || {})[ch] || '' }; });
        localStorage.setItem('sav3.reglagesMaj', JSON.stringify({ maj: f.reglages.maj || '', empreinte: empreinteTexte(JSON.stringify(reglagesPartages(S))), cles: cles }));
      } catch (e) { /* sans conséquence */ }
    }
    Store.set(CLE_SUPPRIMES, f.supprimes);
    Store.set(CLE_RESTAURES, {});
    Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
    rendreTout();
  }

  /* ---------- 4. Une synchronisation complète ----------
     texte : contenu actuel du fichier commun ('' : il n'existe pas encore).
     Renvoie { blob, resume } : le nouveau contenu du fichier et ce qui a changé. */
  async function synchroniserAvec(texte, opts) {
    let dist = {};
    if (String(texte || '').trim()) {
      try { dist = JSON.parse(texte); } catch (e) {
        throw new Error('Ce fichier n\'est pas un fichier de synchronisation lisible (' + texte.length + ' caractères, début : « ' + texte.slice(0, 30).replace(/\s+/g, ' ') + ' »). Choisissez « ' + NOM_SYNCHRO + ' ».');
      }
      if (!dist || (dist.type !== 'synchro-bfr' && !Array.isArray(dist.rapports))) throw new Error('Ce fichier n\'est pas un fichier de synchronisation BFR.');
    }
    const loc = await etatLocalSynchro(opts);
    const res = fusionSynchro(loc, dist, opts);
    await appliquerSynchro(res, loc);
    const moi = appareilCourant(), quand = new Date().toISOString();
    const autres = Object.keys(res.fichier.appareils || {}).filter(id => id !== moi.id).map(id => res.fichier.appareils[id]);
    Store.set(CLE_SYNCHRO, { derniere: quand, avec: autres.map(a => a.nom).join(', ') });
    const blob = await ecrireFichierCommun(res, loc, quand);
    return { blob: blob, resume: resumeSynchro(res), stats: res.stats };
  }
  /* Écrit le fichier commun. Il ne transporte les images d'un rapport que si un autre
     appareil ne les a pas encore : chaque appareil inscrit dans le fichier la version de
     chaque rapport qu'il a reçue et les images qui lui manquent. Avant, toutes les
     photos de tous les rapports voyageaient à chaque synchro (0,5 Mo par photo) : le
     fichier grossissait sans limite, jusqu'à ne plus pouvoir être construit.
     Les images à transmettre sont lues une à une dans la base, rapport par rapport. */
  async function ecrireFichierCommun(res, loc, quand) {
    const f = res.fichier;
    const moi = appareilCourant();
    quand = quand || new Date().toISOString();
    const ilYA = (jours) => new Date(Date.now() - jours * 86400000).toISOString();
    const autres = Object.keys(f.appareils || {}).filter(id => id !== moi.id).map(id => f.appareils[id]).filter(Boolean);
    /* Appareils dont on attend qu'ils reçoivent les images : ceux vus depuis moins de 30 jours ;
       à défaut, le dernier vu (moins de 6 mois). Une inscription abandonnée (téléphone remplacé,
       données du site effacées) cesse ainsi de retenir les photos dans le fichier ; un appareil
       qui revient plus tard les redemande (il inscrit ce qui lui manque). */
    let actifs = autres.filter(a => String(a.derniere || '') >= ilYA(JOURS_APPAREIL_ACTIF));
    if (!actifs.length) {
      const dernier = autres.filter(a => String(a.derniere || '') >= ilYA(JOURS_APPAREIL_ATTENDU))
        .sort((x, y) => String(y.derniere || '') > String(x.derniere || '') ? 1 : -1)[0];
      if (dernier) actifs = [dernier];
    }
    const limiteSeul = ilYA(JOURS_PHOTOS_SEUL);
    const archives = Store.get(CLE_ARCHIVES, {}) || {};
    const avecBase = typeof RapportDB !== 'undefined' && !!RapportDB.emplacementsImages;
    let images = (loc && loc.images) || new Set();
    if (avecBase && baseImages()) { try { images = await RapportDB.clesPhotos(); } catch (e) { /* liste d'avant la mise à jour */ } }
    /* Ce que cet appareil inscrit dans le fichier : pour chaque rapport, la version qu'il
       a reçue (complets) et, s'il lui en manque, les images qu'il n'a pas (manquants). */
    const complets = {}, manquants = {};
    const st = { photos: 0, incomplets: 0, sansPhotos: 0 };
    const parties = [];
    for (const r of (f.rapports || [])) {
      const places = avecBase ? RapportDB.emplacementsImages(r) : [];
      const archive = !!(archives[r.id] && String(archives[r.id]) >= String(r.maj || ''));
      /* Ce que les autres attendent de ce rapport : tout (l'un d'eux n'a pas cette version),
         sinon seulement les images qu'un appareil dit ne pas avoir. Aucun autre appareil
         connu : les photos des rapports des trois derniers mois (le prochain appareil les aura
         tout de suite, et redemandera les plus anciennes). */
      let tout = !autres.length && String(r.maj || r.cree || '') >= limiteSeul;
      const besoin = new Set();
      if (!tout) {
        for (const a of actifs) {
          if (!(a.complets && a.complets[r.id] === r.maj)) { tout = true; break; }
          ((a.manquants && a.manquants[r.id]) || []).forEach(id => besoin.add(id));
        }
      }
      const remis = [], manque = [];
      let portees = 0;
      for (const e of places) {
        const v = e.lire();
        const ici = !!v || (!!e.id && images.has(e.id));
        if (!ici && e.id) manque.push(e.id);
        if (tout || (e.id && besoin.has(e.id))) {
          if (!v && ici) { const d = await RapportDB.lirePhoto(e.id); if (d) { e.ecrire(d); remis.push([e, v]); } }
          if (e.lire()) portees++;
        } else if (v) { e.ecrire(''); remis.push([e, v]); }
      }
      complets[r.id] = r.maj;
      if (manque.length && !archive) {            // (archivé ici par le ménage : rien à recevoir)
        manquants[r.id] = manque;
        // un autre appareil les détient : elles arriveront au prochain aller-retour
        const detenues = (a) => a.complets && a.complets[r.id] === r.maj && manque.some(id => ((a.manquants && a.manquants[r.id]) || []).indexOf(id) < 0);
        if (actifs.some(detenues)) st.incomplets++;
      }
      st.photos += portees;
      if (places.length && !portees) st.sansPhotos++;
      parties.push((parties.length ? ',' : '') + JSON.stringify(r));
      remis.forEach(x => x[0].ecrire(x[1]));
    }
    f.appareils[moi.id] = { nom: moi.nom, derniere: quand, complets: complets, manquants: manquants };
    Store.set(CLE_APPAREILS, f.appareils);
    res.stats.fichier = st;
    const tete = '{"type":"synchro-bfr","version":2,"ecrit":' + JSON.stringify(quand) + ',"appareils":' + JSON.stringify(f.appareils) + ',"rapports":[';
    const fin = '],"fiches":' + JSON.stringify(f.fiches || []) + ',"techniciens":' + JSON.stringify(f.techniciens || []) +
      ',"annuaire":' + JSON.stringify(f.annuaire || {}) + ',"reglages":' + JSON.stringify(f.reglages || {}) + ',"supprimes":' + JSON.stringify(f.supprimes || {}) + '}';
    return new Blob([tete].concat(parties, [fin]), { type: 'application/json' });
  }
  function resumeSynchro(res) {
    const st = res.stats, l = [];
    const p = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);
    const r = st.rapports || {}, fi = st.fiches || {}, te = st.techniciens || {};
    const recus = [];
    if (r.ajoutes) recus.push(p(r.ajoutes, 'nouveau rapport', 'nouveaux rapports'));
    if (r.modifies) recus.push(p(r.modifies, 'rapport mis à jour', 'rapports mis à jour'));
    if (fi.ajoutes + fi.modifies) recus.push(p(fi.ajoutes + fi.modifies, 'fiche SAV', 'fiches SAV'));
    if (te.ajoutes + te.modifies) recus.push(p(te.ajoutes + te.modifies, 'technicien', 'techniciens'));
    if (st.annuaire && st.annuaire.recues) recus.push(p(st.annuaire.recues, 'fiche d\'annuaire', 'fiches d\'annuaire'));
    if (res.listeRecue) recus.push('la liste clients');
    if (res.reglagesRecus) recus.push('les réglages');
    l.push(recus.length ? 'Reçu sur cet appareil : ' + recus.join(', ') + '.' : 'Rien de nouveau à recevoir.');
    const supp = (r.supprimes || 0) + (fi.supprimes || 0) + (te.supprimes || 0);
    if (supp) l.push(p(supp, 'élément supprimé', 'éléments supprimés') + ' ici (supprimé(s) sur l\'autre appareil).');
    if (st.annuaire && st.annuaire.retirees) l.push(p(st.annuaire.retirees, 'fiche d\'annuaire réinitialisée', 'fiches d\'annuaire réinitialisées') + ' ici (réinitialisée(s) sur l\'autre appareil).');
    if (r.doublons) l.push(p(r.doublons, 'intervention en double retirée', 'interventions en double retirées') + ' (même fiche du SAV, restée telle que reçue).');
    if ((r.renumerotes || []).length) l.push(p(r.renumerotes.length, 'rapport renuméroté', 'rapports renumérotés') + ' (même numéro sur deux appareils) : ' + r.renumerotes.join(', ') + '.');
    if ((r.memeNumero || []).length) l.push('Attention : deux rapports portent le numéro ' + r.memeNumero.filter((x, i, t) => t.indexOf(x) === i).join(', ') + ' ; à renuméroter à la main.');
    if (r.restaures) l.push(p(r.restaures, 'rapport rétabli depuis une sauvegarde', 'rapports rétablis depuis une sauvegarde') + ' : remis dans le fichier commun.');
    const fc = st.fichier || {};
    if (fc.incomplets) l.push(p(fc.incomplets, 'rapport est arrivé', 'rapports sont arrivés') + ' sans toutes ses photos : synchronisez l\'autre appareil, puis de nouveau celui-ci.');
    if (fc.photos) l.push('Le fichier commun transporte ' + p(fc.photos, 'image', 'images') + ' que l\'autre appareil n\'a pas encore.');
    const envoyes = (r.envoyes || 0) + (fi.envoyes || 0) + (te.envoyes || 0);
    l.push(envoyes ? p(envoyes, 'élément de cet appareil ajouté', 'éléments de cet appareil ajoutés') + ' au fichier commun.' : 'Le fichier commun avait déjà tout ce que contient cet appareil.');
    return l;
  }

  /* ---------- Fichier commun : accès direct (PC : Chrome, Edge) ----------
     Le fichier choisi une fois est retrouvé aux synchros suivantes. */
  const FichierSynchro = {
    memoire: null,
    /* Accès direct au fichier : seulement sur ordinateur (Chrome, Edge). Sur téléphone, le
       navigateur peut proposer l'accès puis le refuser (fichier dans OneDrive, Drive…) :
       on y passe toujours par « Ouvrir » puis « Enregistrer », qui marche partout. */
    direct: function () {
      const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
      return typeof window.showOpenFilePicker === 'function' && !dansUnCadre() && !mobile;
    },
    base: function () {
      return new Promise(res => {
        try {
          const rq = indexedDB.open('bfr-synchro', 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore('h');
          rq.onsuccess = () => res(rq.result);
          rq.onerror = () => res(null);
        } catch (e) { res(null); }
      });
    },
    lire: async function () {
      if (this.memoire) return this.memoire;
      const db = await this.base();
      if (!db) return null;
      return new Promise(res => {
        try { const rq = db.transaction('h').objectStore('h').get('fichier'); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch (e) { res(null); }
      });
    },
    retenir: async function (h) {
      this.memoire = h;
      const db = await this.base();
      if (!db) return;
      try { db.transaction('h', 'readwrite').objectStore('h').put(h, 'fichier'); } catch (e) { /* gardé en mémoire */ }
    },
    oublier: async function () {
      this.memoire = null;
      const db = await this.base();
      if (db) { try { db.transaction('h', 'readwrite').objectStore('h').delete('fichier'); } catch (e) { /* rien */ } }
    },
    autoriser: async function (h) {
      const o = { mode: 'readwrite' };
      if (h.queryPermission && (await h.queryPermission(o)) === 'granted') return true;
      return !h.requestPermission || (await h.requestPermission(o)) === 'granted';
    }
  };
  const TYPES_FICHIER_SYNCHRO = [{ description: 'Synchronisation BFR', accept: { 'application/json': ['.json'] } }];

  /* Enregistrement du fichier commun sur téléphone : menu Partager (« Enregistrer dans
     Fichiers » sur iPhone, Drive / OneDrive sur Android), sinon téléchargement. */
  /* Lecture du fichier choisi : certains fournisseurs (OneDrive, Drive sur Android)
     refusent une des deux méthodes ; marque d'ordre des octets retirée. */
  async function lireFichierSynchro(fic) {
    let texte;
    try { texte = await fic.text(); } catch (e1) {
      try {
        texte = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result || '')); r.onerror = () => ko(r.error || new Error('lecture')); r.readAsText(fic); });
      } catch (e2) {
        throw new Error('Le téléphone n\'a pas pu lire « ' + (fic.name || 'le fichier') + ' » (' + ((e2 && e2.name) || 'erreur') +
          '). S\'il est dans OneDrive ou Drive, ouvrez d\'abord ce dossier dans l\'application OneDrive / Drive pour qu\'il soit téléchargé, puis réessayez.');
      }
    }
    return String(texte || '').replace(/^\uFEFF/, '');
  }

  async function enregistrerFichierSynchro(blob) {
    /* Android (Chrome) et ordinateurs : fenêtre « Enregistrer sous » du système, qui laisse
       choisir le dossier partagé (OneDrive, Drive…) et remplacer le fichier existant. */
    if (typeof window.showSaveFilePicker === 'function' && !dansUnCadre()) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: NOM_SYNCHRO, types: TYPES_FICHIER_SYNCHRO });
        const w = await h.createWritable();
        await w.write(blob); await w.close();
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false;
        console.warn('Enregistrer sous :', e);          // refusé : partage ou téléchargement ci-dessous
      }
    }
    const fichier = new File([blob], NOM_SYNCHRO, { type: 'application/json' });
    if (navigator.canShare && !dansUnCadre()) {
      let peut = false;
      try { peut = navigator.canShare({ files: [fichier] }); } catch (e) { peut = false; }
      if (peut) {
        try { await navigator.share({ files: [fichier], title: NOM_SYNCHRO }); return true; } catch (e) {
          if (e && e.name === 'AbortError') return false;
        }
      }
    }
    return telecharger(blob, NOM_SYNCHRO);
  }

  /* Android : une application web peut LIRE un fichier de OneDrive mais pas y écrire.
     Le téléphone ENVOIE donc son fichier à l'application OneDrive (ou Drive, Partage à
     proximité…) par le menu Partager ; Android ne partage pas les .json : fichier .txt.
     Le PC réunit ensuite tous les fichiers du dossier en un seul (synchroDossier). */
  const NOM_SYNCHRO_ENVOI = 'synchro-bfr-telephone.txt';
  const FICHIERS_SYNCHRO = /^synchro-bfr.*\.(json|txt)$/i;
  const estAndroid = () => /Android/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
  async function envoyerFichierSynchro(blob) {
    const fichier = new File([blob], NOM_SYNCHRO_ENVOI, { type: 'text/plain' });
    let peut = false;
    try { peut = !!(navigator.canShare && navigator.canShare({ files: [fichier] })); } catch (e) { peut = false; }
    if (peut) {
      try { await navigator.share({ files: [fichier], title: 'Synchronisation BFR' }); return 'partage'; } catch (e) {
        if (e && e.name === 'AbortError') return '';
      }
    }
    return (await telecharger(blob, NOM_SYNCHRO_ENVOI)) ? 'telecharge' : '';
  }

  /* Contenu de cet appareil au format du fichier commun, sans rien modifier ici. */
  async function fichierLocalSynchro(opts) {
    const loc = await etatLocalSynchro(opts);
    return ecrireFichierCommun(fusionSynchro(loc, {}, opts), loc);
  }

  /* ---------- Écran « Synchroniser » ---------- */
  function texteDerniereSynchro() {
    const i = Store.get(CLE_SYNCHRO, null);
    return i && i.derniere ? 'Dernière : ' + Report.frDate(i.derniere.slice(0, 10)) + ' à ' + Report.heureFr(i.derniere) : 'Même contenu partout, sans doublon ni e-mail';
  }
  function feuilleSynchro() {
    const info = Store.get(CLE_SYNCHRO, null);
    let direct = FichierSynchro.direct();
    const avecListe = Clients.utiliseListeImportee();
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Synchroniser PC ⇄ téléphone</h3>
      <p class="sub">Un <strong>fichier commun</strong>, rangé dans un dossier que vos appareils voient tous
        (OneDrive, iCloud Drive, Google Drive…), met la même chose sur chacun : rapports et photos, fiches SAV,
        annuaire, techniciens, réglages. Pas d'e-mail, pas de serveur.</p>
      <div class="sync-etat" id="syncEtat">${info && info.derniere
        ? 'Dernière synchro de cet appareil : ' + esc(Report.frDate(info.derniere.slice(0, 10))) + ' à ' + esc(Report.heureFr(info.derniere)) + (info.avec ? ' (fichier partagé avec : ' + esc(info.avec) + ')' : '')
        : 'Cet appareil n\'a jamais été synchronisé.'}</div>
      <div id="syncActions"></div>
      ${avecListe ? `<label class="agreement" style="margin-top:12px"><input type="checkbox" id="syncListe" checked>
        <span>Inclure la liste clients importée (à ne ranger que dans un dossier de confiance, ex. votre OneDrive professionnel)</span></label>` : ''}
      <div id="syncResultat" class="sync-resultat" hidden></div>
      <details class="sync-aide"><summary>Comment faire ?</summary>
        <ol class="liste" style="font-size:13.5px">
          <li><strong>Sur le PC</strong> (Chrome ou Edge) : « Choisir le dossier partagé (OneDrive…) et synchroniser », une fois ; ensuite « Synchroniser maintenant ».
            La première fois, le fichier commun « ${NOM_SYNCHRO} » est créé dans ce dossier. L'application réunit tous les fichiers de synchro du dossier en un seul.</li>
          <li><strong>Sur un téléphone Android</strong> : « Choisir le fichier et mettre à jour » (le fichier commun, dans OneDrive) : le téléphone reçoit ce qui a été fait ailleurs.
            Puis « Envoyer vers OneDrive… » et rangez le fichier dans le dossier partagé (Android ne laisse pas une application web écrire elle-même dans OneDrive) ;
            ou « Enregistrer sur le téléphone », puis déplacez le fichier.</li>
          <li><strong>Sur un iPhone</strong> : « Choisir le fichier et mettre à jour » (Fichiers → OneDrive…), puis « Enregistrer le fichier commun »
            au <em>même endroit</em>, à la place de l'ancien (Enregistrer dans Fichiers → même dossier → Remplacer).</li>
          <li>Synchronisez l'appareil où vous avez travaillé, puis l'autre : ils ont alors la même chose, sans doublon.</li>
        </ol>
        <p class="small"><strong>Ce que fait la fusion.</strong> Pour chaque rapport, fiche ou contact, la version la plus récente est gardée ; ce qui est supprimé d'un côté l'est de l'autre.
          Les réglages sont réunis un par un : une case remplie n'est jamais vidée par l'autre appareil, et « Mes informations » ne sont complétées que s'il s'agit de la même personne.
          Deux rapports portant le même numéro : le plus récent est renuméroté, et c'est annoncé.</p>
        <p class="small"><strong>Les photos</strong> ne voyagent dans le fichier que tant que l'autre appareil ne les a pas reçues : le fichier reste léger.
          Ce n'est donc pas une sauvegarde : pour cela, Menu → « Exporter la sauvegarde ». Un nouvel appareil reçoit d'abord les rapports, puis leurs photos au tour suivant
          (synchronisez l'ancien appareil, puis de nouveau le nouveau).</p>
        <p class="small">Mettez l'application à jour sur les deux appareils (Menu → Actualiser) avant de synchroniser. Bluetooth : une application web ne peut pas l'utiliser sur iPhone,
          et Windows n'envoie pas de fichier à un iPhone par Bluetooth ; le dossier partagé fait le même travail. Sur Android, le menu Partager propose aussi « Partage à proximité ».</p>
      </details>
      <button class="btn grey wide" style="margin-top:12px" data-a="fermer">Fermer</button></div>`, async (panneau) => {
      const zone = $('#syncActions', panneau), resultat = $('#syncResultat', panneau);
      let fichierPret = null, recu = false;
      const opts = () => ({ liste: !$('#syncListe', panneau) || $('#syncListe', panneau).checked });
      /* Fichier à envoyer : après une réception, le résultat de la fusion ; sinon le contenu
         de cet appareil, préparé dès l'ouverture (le partage doit suivre le toucher). */
      let fichierLocal = null;
      const preparerLocal = () => { fichierLocal = null; if (!direct) fichierLocalSynchro(opts()).then(b => { fichierLocal = b; }).catch(() => {}); };
      const aEnvoyer = async () => fichierPret || fichierLocal || await fichierLocalSynchro(opts());
      preparerLocal();
      panneau.addEventListener('change', (ev) => { if (ev.target.id === 'syncListe') { fichierPret = null; preparerLocal(); } });
      const afficher = (lignes, erreur) => {
        resultat.hidden = false;
        resultat.classList.toggle('erreur', !!erreur);
        resultat.innerHTML = lignes.map(l => '<p>' + esc(l) + '</p>').join('');
        const i2 = Store.get(CLE_SYNCHRO, null);
        if (i2 && i2.derniere) $('#syncEtat', panneau).textContent = 'Dernière synchro de cet appareil : ' + Report.frDate(i2.derniere.slice(0, 10)) + ' à ' + Report.heureFr(i2.derniere) + (i2.avec ? ' (fichier partagé avec : ' + i2.avec + ')' : '');
      };
      const occupe = async (txt, travail) => {
        afficherChargement(txt);
        try { return await travail(); } catch (e) {
          console.error('Synchro :', e);
          afficher([(e && e.message ? e.message : 'Synchronisation impossible.'), 'Détail technique : ' + ((e && e.name) || 'Erreur') + ' — version ' + (self.SAV_VERSION || '?')], true);
          resultat.scrollIntoView({ block: 'center', behavior: 'smooth' });
          return null;
        } finally { masquerChargement(); }
      };
      /* Première fois : le dossier partagé est encore vide, il n'y a rien à ouvrir. On
         commence donc par CRÉER le fichier commun (ici, ou sur le PC), puis l'autre
         appareil l'ouvre. */
      const choixPremiereFois = (creer, ouvrir) => `<div class="sync-premiere">
          <div class="sync-choix">
            <strong>Le fichier commun n'existe pas encore</strong>
            <small>Le dossier OneDrive / iCloud Drive est vide : créez le fichier ici, puis rangez-le dans ce dossier.</small>
            ${creer}
          </div>
          <div class="sync-choix">
            <strong>Il a déjà été créé (sur le PC par exemple)</strong>
            <small>Ouvrez « ${NOM_SYNCHRO} » dans le dossier partagé.</small>
            ${ouvrir}
          </div></div>`;
      const champFichier = '<input type="file" id="syncFichier" hidden>';   // sans filtre : l'iPhone grise parfois les .json filtrés
      const rendreActions = async () => {
        if (direct) {
          const h = await FichierSynchro.lire();
          const dossierPossible = typeof window.showDirectoryPicker === 'function';
          const boutonDossier = dossierPossible ? `<button class="btn ${h ? 'ghost' : 'or'} wide" data-sync="dossier">${h ? 'Choisir un autre dossier partagé' : 'Choisir le dossier partagé (OneDrive…) et synchroniser'}</button>` : '';
          zone.innerHTML = h ? `<div class="sync-fichier">${(ICO.fileText && ICO.fileText(16)) || ''} ${h.kind === 'directory' ? 'Dossier partagé' : 'Fichier commun'} : <strong>${esc(h.name || NOM_SYNCHRO)}</strong></div>
              <button class="btn or wide" data-sync="maintenant">${(ICO.sync && ICO.sync(16)) || ''} Synchroniser maintenant</button>
              ${h.kind === 'directory' ? '<p class="small" style="margin:6px 0 0">Tous les fichiers de synchro du dossier (dont ceux envoyés par le téléphone) sont réunis en un seul.</p>' : ''}
              <div style="margin-top:8px">${boutonDossier}</div>
              <div class="btnrow" style="margin-top:8px"><button class="btn ghost" data-sync="choisir">Choisir un seul fichier</button></div>`
            : (dossierPossible ? `${boutonDossier}<p class="small" style="margin:6px 0 10px">Conseillé : l'application réunit tous les fichiers de synchro du dossier
                (celui du PC et ceux envoyés par le téléphone) en un seul, sans doublon. Ou bien, avec un fichier précis :</p>` : '') +
              choixPremiereFois(`<button class="btn ${dossierPossible ? 'ghost' : 'or'} wide" data-sync="creer">Créer le fichier commun</button>`,
                '<button class="btn ghost wide" data-sync="choisir">Choisir le fichier et synchroniser</button>');
        } else {
          /* Téléphone (et tout appareil sans accès direct) : deux gestes séparés, toujours
             visibles. Recevoir : choisir le fichier commun, l'appareil se met à jour.
             Envoyer : le contenu de l'appareil part vers le dossier partagé. */
          const android = estAndroid();
          zone.innerHTML = `${recu ? `<div class="sync-pret">${(ICO.check && ICO.check(18)) || '✓'} <span><strong>Cet appareil est à jour.</strong>
              Pour que l'autre le soit aussi, envoyez maintenant vos données (bouton du bas).</span></div>` : ''}
            <div class="sync-premiere">
              <div class="sync-choix">
                <strong>⬇ Mettre à jour cet appareil</strong>
                <small>Choisissez « ${NOM_SYNCHRO} » dans le dossier partagé : ce qui a été fait sur l'autre appareil arrive ici, sans doublon.</small>
                <button class="btn or wide" data-sync="ouvrir">Choisir le fichier et mettre à jour</button>
              </div>
              <div class="sync-choix">
                <strong>⬆ Envoyer vers l'autre appareil</strong>
                <small>${android ? 'Le fichier de ce téléphone part vers OneDrive (ou Drive) : rangez-le dans le dossier partagé. Sur le PC, « Synchroniser maintenant » le réunit avec le sien.'
                  : 'Enregistrez le fichier commun dans le dossier partagé, à la place de l\'ancien (iPhone : Enregistrer dans Fichiers → même dossier → Remplacer).'}</small>
                ${android ? `<button class="btn or wide sync-envoyer" data-sync="envoyer">${(ICO.share && ICO.share(16)) || ''} Envoyer vers OneDrive…</button>
                  <button class="btn ghost wide sync-enregistrer" data-sync="enregistrer">Enregistrer sur le téléphone</button>`
                  : `<button class="btn or wide sync-enregistrer" data-sync="enregistrer">Enregistrer le fichier commun</button>`}
              </div>
            </div>${champFichier}`;
        }
      };
      await rendreActions();
      /* Accès direct refusé (droits du navigateur, fichier dans un dossier en ligne…) :
         on passe à « Ouvrir » puis « Enregistrer », qui ne demande aucun droit. */
      const passerEnManuel = async (lignes) => {
        direct = false;
        await FichierSynchro.oublier();
        await rendreActions();
        afficher(lignes);
      };
      const synchroDirecte = async (h, nouveau) => {
        let refus = '';
        const fait = await occupe('Synchronisation…', async () => {
          let permis = false;
          try { permis = await FichierSynchro.autoriser(h); } catch (e) { permis = false; }
          if (!permis) { refus = 'acces'; return null; }
          let texte = '';
          if (!nouveau) {
            try { texte = await (await h.getFile()).text(); } catch (e) { refus = 'lecture'; return null; }
          }
          const r = await synchroniserAvec(texte, opts());
          try {
            const w = await h.createWritable();
            await w.write(r.blob); await w.close();
          } catch (e) {
            // fusion faite sur cet appareil ; seul l'enregistrement du fichier reste à faire
            fichierPret = r.blob; refus = 'ecriture';
            return r;
          }
          return r;
        });
        if (refus === 'acces' || refus === 'lecture') {
          await passerEnManuel(['Ce navigateur refuse l\'accès direct au fichier commun. Utilisez « Ouvrir le fichier commun » : ' +
            'le résultat s\'enregistre ensuite avec « Enregistrer le fichier commun ».']);
        } else if (refus === 'ecriture' && fait) {
          await passerEnManuel(fait.resume.concat(['Cet appareil est à jour, mais le navigateur n\'a pas pu réécrire le fichier : ' +
            'touchez « Enregistrer le fichier commun » et remplacez l\'ancien.']));
        } else if (fait) { afficher(fait.resume.concat(['Fichier commun à jour.'])); toast('Synchronisation terminée', 3000); }
      };
      /* PC, dossier partagé : tous les fichiers de synchro du dossier (celui du PC, ceux
         envoyés par le téléphone, les doublons « (1) » de OneDrive) sont fusionnés, puis il
         ne reste qu'un seul fichier commun. */
      const synchroDossier = async (d) => {
        let refus = false;
        const fait = await occupe('Synchronisation…', async () => {
          let permis = false;
          try { permis = await FichierSynchro.autoriser(d); } catch (e) { permis = false; }
          if (!permis) { refus = true; return null; }
          const noms = [];
          for await (const [nom, e] of d.entries()) { if (e.kind === 'file' && FICHIERS_SYNCHRO.test(nom)) noms.push(nom); }
          let r = null, lus = 0;
          const illisibles = [], resumes = [];
          for (const nom of noms) {
            try {
              const texte = (await (await (await d.getFileHandle(nom)).getFile()).text()).replace(/^\uFEFF/, '');
              if (!texte.trim()) continue;
              r = await synchroniserAvec(texte, opts()); lus++;
              resumes.push({ nom: nom, resume: r.resume });
            } catch (e) { illisibles.push(nom); }
          }
          if (!r) r = await synchroniserAvec('', opts());
          const w = await (await d.getFileHandle(NOM_SYNCHRO, { create: true })).createWritable();
          await w.write(r.blob); await w.close();
          let retires = 0;
          for (const nom of noms) {
            if (nom.toLowerCase() === NOM_SYNCHRO || illisibles.indexOf(nom) >= 0) continue;
            try { await d.removeEntry(nom); retires++; } catch (e) { /* fichier gardé */ }
          }
          /* Plusieurs fichiers lus : ce que chacun a apporté (avant, seul le dernier était résumé). */
          if (lus > 1) {
            const envoi = /^Le fichier commun (avait déjà|transporte)|de cet appareil ajouté/;
            const lignes = resumes.map(x => '« ' + x.nom + ' » — ' + x.resume[0]);
            resumes.forEach(x => x.resume.slice(1).forEach(l => { if (!envoi.test(l) && lignes.indexOf(l) < 0) lignes.push(l); }));
            r.resume = lignes.concat(r.resume.slice(1).filter(l => envoi.test(l)));
          }
          r.resume = (lus > 1 ? [lus + ' fichiers de synchro réunis en un seul.'] : []).concat(r.resume)
            .concat(illisibles.length ? ['Fichier(s) illisible(s), laissé(s) en place : ' + illisibles.join(', ')] : [])
            .concat(['Fichier commun à jour : ' + NOM_SYNCHRO + (retires ? ' (' + retires + ' fichier(s) du téléphone rangé(s))' : '') + '.']);
          return r;
        });
        if (refus) { await FichierSynchro.oublier(); await rendreActions(); afficher(['Accès au dossier refusé : choisissez-le de nouveau et autorisez la modification.'], true); }
        else if (fait) { afficher(fait.resume); toast('Synchronisation terminée', 3000); }
      };
      panneau.addEventListener('change', async (ev) => {
        if (ev.target.id !== 'syncFichier' || !ev.target.files[0]) return;
        const champ = ev.target, fic = champ.files[0];
        const fait = await occupe('Synchronisation…', async () => {
          const texte = await lireFichierSynchro(fic);       // lu AVANT de vider le champ (fichiers OneDrive / Drive)
          if (!texte.trim() && fic.size > 0) throw new Error('Le fichier « ' + fic.name + ' » a été lu vide : il n\'est pas encore téléchargé sur ce téléphone.');
          return synchroniserAvec(texte, opts());
        });
        try { champ.value = ''; } catch (e) { /* champ déjà remplacé */ }
        if (!fait) return;
        fichierPret = fait.blob; recu = true;
        await rendreActions();
        afficher(fait.resume);
        toast(estAndroid() ? 'Téléphone à jour — envoyez maintenant le fichier vers OneDrive' : 'Synchronisation faite — enregistrez maintenant le fichier commun', 4000);
        const be = $('.sync-envoyer', panneau) || $('.sync-enregistrer', panneau);
        if (be) be.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      panneau.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-sync]');
        if (!b) return;
        ev.preventDefault();
        const a = b.dataset.sync;
        if (a === 'ouvrir') { $('#syncFichier', panneau).click(); return; }
        if (a === 'enregistrer') {
          if (await enregistrerFichierSynchro(await aEnvoyer())) {
            toast('Fichier commun enregistré', 3000);
            afficher(['Fichier commun enregistré. Sur l\'autre appareil : Menu → Synchroniser PC ⇄ téléphone → ouvrir ce fichier.']);
          }
          return;
        }
        if (a === 'envoyer') {
          const mode = await envoyerFichierSynchro(await aEnvoyer());
          if (mode === 'partage') afficher(['Fichier envoyé. Dans OneDrive, rangez-le dans le dossier partagé ; puis sur le PC : Synchroniser maintenant.']);
          else if (mode === 'telecharge') afficher(['Le menu Partager n\'est pas disponible : le fichier « ' + NOM_SYNCHRO_ENVOI + ' » est dans Téléchargements. ' +
            'Ouvrez l\'application OneDrive → dossier partagé → + → Importer, et choisissez-le.']);
          return;
        }
        if (a === 'dossier') {
          let d;
          try { d = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { return; }
          await FichierSynchro.retenir(d);
          await rendreActions();
          await synchroDossier(d);
          return;
        }
        if (a === 'maintenant') {
          const h = await FichierSynchro.lire();
          if (h && h.kind === 'directory') await synchroDossier(h);
          else if (h) await synchroDirecte(h, false);
          return;
        }
        if (a === 'choisir') {
          let h;
          try { [h] = await window.showOpenFilePicker({ types: TYPES_FICHIER_SYNCHRO, multiple: false }); } catch (e) { return; }
          await FichierSynchro.retenir(h);
          await rendreActions();
          await synchroDirecte(h, false);
          return;
        }
        if (a === 'creer') {
          if (direct) {
            let h;
            try { h = await window.showSaveFilePicker({ suggestedName: NOM_SYNCHRO, types: TYPES_FICHIER_SYNCHRO }); } catch (e) { return; }
            await FichierSynchro.retenir(h);
            await rendreActions();
            await synchroDirecte(h, true);
          }
        }
      });
    });
  }

  /* Réglages d'équipe : tout ce qui est commun aux techniciens (adresses d'envoi,
     société, mise en page…), sans les informations personnelles du technicien. */
  const CLES_EQUIPE = ['societe', 'mail', 'impression', 'domaines', 'categories', 'canevas', 'numeroPrefixe', 'lienApp'];
  function reglagesEquipe() {
    const out = { type: 'reglages-equipe-bfr', version: 1, exporte: new Date().toISOString() };
    CLES_EQUIPE.forEach(k => { if (S[k] !== undefined) out[k] = JSON.parse(JSON.stringify(S[k])); });
    return out;
  }
  function importerReglagesEquipe(texte) {
    let d;
    try { d = JSON.parse(texte); } catch (e) { return 0; }
    if (!d || typeof d !== 'object') return 0;
    // accepte aussi une sauvegarde complète (on n'en prend que la partie équipe)
    const src = d.type === 'reglages-equipe-bfr' ? d : (d.reglages && typeof d.reglages === 'object' ? d.reglages : null);
    if (!src) return 0;
    let n = 0;
    CLES_EQUIPE.forEach(k => {
      if (src[k] === undefined) return;
      S[k] = (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && S[k] && typeof S[k] === 'object')
        ? fusion(S[k], src[k]) : src[k];
      n++;
    });
    if (n) { Store.set(K.settings, S); Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = ''; }
    return n;
  }

  /* ===================== Réglages ===================================== */
  function feuilleReglages() {
    const f = (cle, label, type, ph) => `<div class="field"><label>${esc(label)}</label>
      <input type="${type || 'text'}" data-sk="${cle}" value="${esc(getPath(S, cle) || '')}" ${ph ? `placeholder="${esc(ph)}"` : ''}></div>`;
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Réglages</h3>
      <p class="sub">${RSAV ? 'Réglages de cet appareil : rôle, adresse de l\'application pour les liens des fiches, société.'
        : 'À renseigner une fois par technicien. Ces informations n\'apparaissent que dans vos rapports.'}</p>

      <div class="card" id="cardRole"><h2>Rôle sur cet appareil</h2>
        <label class="role-choix"><input type="radio" name="role" value="technicien"${RSAV ? '' : ' checked'}>
          <span><strong>Technicien</strong><small>Je réalise les interventions et j'envoie les rapports. Je reçois les fiches préparées par le SAV.</small></span></label>
        <label class="role-choix"><input type="radio" name="role" value="rsav"${RSAV ? ' checked' : ''}>
          <span><strong>Responsable SAV</strong><small>Je prépare les fiches d'intervention (client, machine, pièces à emporter, consignes) et je les envoie aux techniciens.</small></span></label>
        ${RSAV ? `${f('lienApp', 'Adresse de l\'application (lien des fiches)', 'url', 'https://…github.io/BFR_Repport/')}
          <p class="small">Adresse ouverte par les techniciens. Vide : ${Fiche.adresseApp() ? 'celle de cette page (' + esc(Fiche.adresseApp()) + ')' : 'à renseigner (cette page est un aperçu)'}.
          Elle peut aussi arriver par le fichier « réglages d'équipe ».</p>` : ''}
        <p class="small">Changer de rôle recharge l'application. Les rapports du technicien et les fiches du responsable SAV sont rangés à part : rien n'est perdu.</p>
      </div>

      <div class="card"><h2>${RSAV ? 'Responsable SAV' : 'Technicien'}</h2>
        <div class="recap">
          <div><span>Nom</span><strong>${esc(Report.nomComplet(S.technicien) || 'non renseigné')}</strong></div>
          <div><span>Fonction</span><strong>${esc(S.technicien.fonction || '—')}</strong></div>
          <div><span>Téléphone</span><strong>${esc(S.technicien.tel || '—')}</strong></div>
          <div><span>E-mail</span><strong>${esc(S.technicien.email || '—')}</strong></div>
          <div><span>Signature</span><strong>${S.technicien.signature ? 'enregistrée' : 'absente'}</strong></div>
        </div>
        <button class="btn wide" data-a="identite">${(ICO.pen && ICO.pen(16)) || ''} Mes informations</button>
        <p class="small">Ces coordonnées restent dans le téléphone et servent à chaque intervention.</p>
      </div>

      <div class="card" id="cardTraduction"><h2>Traduction du rapport</h2>
        <p class="small">Rapport dans la langue du client (case « Traduire le rapport » de <em>Client &amp; machine</em>) : les libellés du rapport sont toujours traduits par l'application.
          Pour les <strong>commentaires saisis</strong> : ${Traduction.integre()
            ? 'cet appareil a son propre traducteur (Chrome), rien n\'est envoyé à l\'extérieur.'
            : 'cet appareil n\'a pas de traducteur intégré ; sans l\'option ci-dessous, ils restent en français.'}</p>
        <label class="agreement"><input type="checkbox" id="chkTraduction" ${S.traduction && S.traduction.enLigne ? 'checked' : ''}>
          <span><strong>Traduire les commentaires par un service en ligne</strong> (MyMemory) quand l'appareil ne sait pas le faire<br>
          <small>Il faut du réseau. Les textes saisis sont envoyés à ce service (Italie) ; le client, le contact, le lieu, la machine et le n° de série sont masqués avant l'envoi,
          pas les autres noms écrits dans le texte. Gratuit jusqu'à environ 5 000 caractères par jour.</small></span></label>
      </div>

      <div class="card" id="cardCorrecteur"><h2>Correcteur d'orthographe</h2>
        <p class="small">Bouton <strong>Corriger</strong> sous les textes : les fautes sont surlignées, chacune avec sa correction à accepter.
          De base, le correcteur de l'application (accents des termes techniques, apostrophes, majuscules) travaille dans le téléphone ; il ne change jamais un texte de lui-même.</p>
        <label class="agreement"><input type="checkbox" id="chkCorrecteur" ${S.correcteur && S.correcteur.enLigne ? 'checked' : ''}>
          <span><strong>Vérifier aussi les accords et toute l'orthographe</strong> (LanguageTool, en ligne)<br>
          <small>Le texte vérifié est envoyé au correcteur LanguageTool (Allemagne), seulement quand vous touchez « Corriger » ; il n'est pas conservé.</small></span></label>
      </div>

      <div class="card"><h2>Icône de l'application (Écran d'accueil Android)</h2>
        <p class="small">Sélectionnez l'icône installée sur votre smartphone. L'icône active est appliquée immédiatement au raccourci et à l'écran d'accueil.</p>
        <div class="icones-selecteur">
          ${((typeof window !== 'undefined' && window.BFR_ICONES_OPTIONS) || []).map(opt => {
            const actif = (S.iconeApp || 'opt1') === opt.id;
            return `
              <div class="icone-card ${actif ? 'actif' : ''}" data-icone-id="${opt.id}">
                <img src="${opt.dataUri || opt.src192}" alt="${esc(opt.titre)}">
                <div class="icone-card-info">
                  <div class="icone-card-titre">
                    <span>${esc(opt.titre)}</span>
                    ${actif ? '<span class="icone-badge-actif">Actif</span>' : ''}
                  </div>
                  <div class="icone-card-desc">${esc(opt.desc)}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card"><h2>Société</h2>
        ${f('societe.nom', 'Raison sociale')}
        <div class="grid2">${f('societe.sigle', 'Sigle (logo texte)')}${f('societe.sigleSuffixe', 'Complément')}</div>
        ${f('societe.adresse', 'Adresse')}
        <div class="grid2">${f('societe.cpVille', 'CP / Ville')}${f('societe.tel', 'Téléphone', 'tel')}</div>
        <div class="grid2">${f('societe.email', 'E-mail société', 'email')}${f('societe.siteWeb', 'Site web')}</div>
        <div class="grid2">${f('societe.siret', 'SIRET')}${f('societe.tva', 'N° TVA')}</div>
        <div class="filebtn" style="margin-top:8px"><input type="file" id="logoInput" accept="image/*">
          <label for="logoInput">${(ICO.image && ICO.image(16)) || ''} ${S.societe.logo ? 'Changer le logo' : 'Ajouter le logo'}</label></div>
        ${S.societe.logo ? '<img src="' + S.societe.logo + '" style="max-height:56px;margin-top:8px">' : ''}
      </div>

      <div class="card"><h2>Compte rendu (modèle BFR)</h2>
        <p class="small">Le rapport suit le modèle « Compte rendu d'intervention » : en-tête au logo BFR,
        bloc client, « Votre contact », page destinataire « À {lieu}, le … » puis le corps du compte rendu.
        Variables du modèle : <code>{{Client_Name}}</code> <code>{{Mail_Client}}</code> <code>{{numero_client}}</code>
        <code>{{Logo_Client}}</code> <code>{{Date}}</code> <code>{{Name_Technicien}}</code> <code>{{Poste_Tech}}</code>
        <code>{{Mail_Tech}}</code> <code>{{Num_Tech}}</code> <code>{{Client_Adress}}</code> <code>{{Client_Contact}}</code>
        — dans l'application : nom du client, e-mail, <strong>téléphone</strong>, logo (vide si absent), date,
        technicien (mes informations), adresse et contact.</p>
        ${f('societe.lieuLettre', 'Ville de la lettre')}
        <div class="field"><label>Adresse(s) du pied de page</label>
          <textarea data-sk="societe.piedPage" rows="2" placeholder="50 allée des érables, 01150 Blyes, France">${esc(
            (S.societe && S.societe.piedPage) || [S.societe && S.societe.siege1, S.societe && S.societe.siege2].filter(Boolean).join('\n'))}</textarea></div>
        <p class="small">Imprimée sous « ${esc((S.societe && S.societe.nom) || 'BFR SYSTEMS')} » en bas de chaque page.
          Une ligne par adresse (deux au plus). Vide = 50 allée des érables, 01150 Blyes, France.</p>
      </div>

      <div class="card"><h2>Liste clients & Annuaire</h2>
        <p class="small">${Clients.base().length
          ? `La liste du classeur « COORDONNÉES CLIENTS » est embarquée dans l'application
        (${Clients.base().length} client(s)) : tapez 3 lettres dans un rapport pour voir les correspondances.`
          : `Aucune liste n'est embarquée dans cette version de l'application : importez le fichier de la liste
        (le classeur « COORDONNÉES CLIENTS » tel quel en .xlsx, un export CSV ou un JSON) — elle sera conservée dans ce téléphone et restera disponible hors connexion.`}
        Les téléphones, e-mails, logos et contacts saisis sur le terrain sont mémorisés sur ce téléphone
        (${Object.keys(Clients.memo()).length} fiche(s) enrichie(s)) et proposés la prochaine fois.</p>
        <div style="margin:10px 0">
          <button class="btn" type="button" data-a="ouvrir-annuaire" style="width:100%">${(ICO.users && ICO.users(16)) || ''} Ouvrir l'annuaire & gérer les fiches clients</button>
        </div>
        <div class="filebtn"><input type="file" id="clientsImport"
            accept=".xlsx,.csv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/comma-separated-values,application/json">
          <label for="clientsImport">${(ICO.download && ICO.download(16)) || ''} Mettre à jour la liste (classeur Excel .xlsx, CSV ou JSON)</label></div>
        <p class="small">Le fichier remplace la liste précédente ; il est conservé dans le téléphone et reste
        disponible hors connexion. Le même bouton sert à transmettre la liste à un collègue (le fichier se
        transmet par mail, messagerie ou Bluetooth).</p>
        <div class="btnrow">
          <button class="btn grey" data-a="clients-export">Exporter la liste actuelle</button>
          <button class="btn ghost" data-a="clients-reset">Revenir à la liste d'origine</button>
        </div>
      </div>

      <div class="card"><h2>Réglages d'équipe</h2>
        <p class="small">Un seul fichier pour configurer un téléphone neuf comme les autres : adresses d'envoi
        (responsable SAV, assistant, copies), société, mise en page, canevas, domaines et catégories.
        Vos informations personnelles (nom, téléphone, signature) n'y figurent pas.</p>
        <div class="filebtn"><input type="file" id="equipeImport" accept=".json,application/json">
          <label for="equipeImport">${(ICO.download && ICO.download(16)) || ''} Importer les réglages d'équipe</label></div>
        <div class="btnrow"><button class="btn grey" type="button" data-a="equipe-export">Exporter les réglages d'équipe</button></div>
      </div>

      <div class="card"><h2>Envoi du rapport</h2>
        ${f('mail.destinataireSAV', 'E-mail du responsable SAV', 'email', 'Ex. prenom.nom@societe.fr')}
        ${f('mail.assistantSAV', 'E-mail de l\'assistant SAV (en copie systématique)', 'email', 'Ex. assistant@societe.fr')}
        <p class="small" style="margin-top:-6px;margin-bottom:10px;color:#64748b">L'assistant SAV recevra systématiquement tous les e-mails adressés au responsable SAV en copie conforme (Cc).</p>
        ${f('mail.destinatairesCopie', 'Autres copies conformes (CC)', 'email', 'Ex. direction@societe.fr, support@societe.fr')}
        <div class="agreement"><input type="checkbox" id="chkClient" ${S.mail.envoyerClient ? 'checked' : ''}><label for="chkClient">Envoyer aussi au client</label></div>
        <div class="agreement"><input type="checkbox" id="chkSAV" ${S.mail.envoyerSAV ? 'checked' : ''}><label for="chkSAV">Envoyer au responsable SAV (avec assistant SAV en copie)</label></div>
        ${f('mail.objet', 'Objet du mail')}
        <label style="font-size:12.5px;font-weight:600">Corps du mail</label>
        <textarea id="setCorps" rows="8" style="width:100%">${esc(S.mail.corps || Report.defaultCorpsMail())}</textarea>
        <p class="small">Variables : {{numero}} {{client}} {{lieu}} {{contact}} {{date}} {{machine}} {{serie}} {{technicien}} {{societe}} {{duree}} {{pause}} {{nbDemandes}} {{demandes}}</p>
      </div>

      <div class="card"><h2>Canevas du rapport (avancé)</h2>
        <p class="small">Le canevas décrit l'ordre des sections du rapport. Types acceptés : <code>synthese</code>, <code>evenements</code> (avec <code>categories</code>), <code>formation</code>, <code>texte</code> (avec <code>champ</code> : actions, aPrevoir, resumeTechnicien, objet), <code>pieces</code>, <code>photos</code>, <code>signature</code>.</p>
        <textarea id="setCanevas" rows="12" style="width:100%;font-family:ui-monospace,monospace;font-size:12px">${esc(JSON.stringify(S.canevas, null, 1))}</textarea>
      </div>

      <div class="card"><h2>Mise en page du rapport</h2>
        <div class="field"><label for="setMiseEnPage">Évènements dans le PDF et le Word</label>
          <select id="setMiseEnPage" style="width:100%">
            <option value="compacte"${(S.impression.miseEnPageEvenements || 'compacte') === 'compacte' ? ' selected' : ''}>Compacte : à la suite, selon le nombre de photos</option>
            <option value="unParPage"${S.impression.miseEnPageEvenements === 'unParPage' ? ' selected' : ''}>Une page par évènement</option>
          </select></div>
        <p class="small">Compacte : sans photo, l'évènement prend juste la place de son texte ; avec 1 photo, texte à gauche et photo à droite ; avec 2 photos ou plus, les photos côte à côte sous le texte. Un évènement n'est jamais coupé entre deux pages.</p>
      </div>

      <div class="card"><h2>Domaines et catégories (avancé)</h2>
        <label style="font-size:12.5px;font-weight:600">Domaines</label>
        <textarea id="setDomaines" rows="4" style="width:100%;font-family:ui-monospace,monospace;font-size:12px">${esc(JSON.stringify(S.domaines, null, 1))}</textarea>
        <label style="font-size:12.5px;font-weight:600">Catégories</label>
        <textarea id="setCategories" rows="8" style="width:100%;font-family:ui-monospace,monospace;font-size:12px">${esc(JSON.stringify(S.categories, null, 1))}</textarea>
        <label style="font-size:12.5px;font-weight:600">Mention de signature client</label>
        <textarea id="setMention" rows="3" style="width:100%">${esc(S.impression.mentionClient)}</textarea>
      </div>

      <div class="btnrow"><button class="btn grey" data-a="fermer">Annuler</button>
        <button class="btn" data-a="enregistrer">Enregistrer</button></div></div>`, (panneau) => {
      const compresser = compresserImage;
      /* Changement de rôle : enregistré tout de suite, puis l'application se recharge
         (écran, menu et rangement des données changent). */
      // correcteur en ligne : enregistré tout de suite
      panneau.addEventListener('change', (ev) => {
        if (ev.target.id === 'chkTraduction') {      // traduction en ligne : enregistrée tout de suite
          S.traduction = Object.assign({}, S.traduction, { enLigne: !!ev.target.checked });
          Store.set(K.settings, S);
          Cache.cleTrad = '';
          toast(ev.target.checked ? 'Traduction en ligne activée : les commentaires seront envoyés au service de traduction' : 'Traduction en ligne désactivée', 3500);
          return;
        }
        if (ev.target.id !== 'chkCorrecteur') return;
        S.correcteur = Object.assign({}, S.correcteur, { enLigne: !!ev.target.checked });
        Store.set(K.settings, S);
        toast(ev.target.checked ? 'Correcteur complet activé (accords, orthographe)' : 'Correcteur de base seulement (dans le téléphone)');
      });
      panneau.addEventListener('change', async (ev) => {
        const radio = ev.target.closest('input[name="role"]');
        if (!radio) return;
        const vers = radio.value === 'rsav' ? 'rsav' : 'technicien';
        if ((vers === 'rsav') === RSAV) return;
        const question = vers === 'rsav'
          ? 'Passer cet appareil en « Responsable SAV » ? Vous préparerez des fiches d\'intervention ; vos rapports de technicien restent conservés et reviennent si vous repassez en « Technicien ».'
          : 'Passer cet appareil en « Technicien » ? Les fiches préparées restent conservées et reviennent si vous repassez en « Responsable SAV ».';
        if (!(await Dialogue.confirmer(question, { ok: 'Changer de rôle' }))) {
          $$('input[name="role"]', panneau).forEach(x => { x.checked = (x.value === 'rsav') === RSAV; });
          return;
        }
        sauver(true);
        S.role = vers;
        // fonction affichée par défaut, si elle n'a pas été personnalisée
        if (vers === 'rsav' && (!S.technicien.fonction || S.technicien.fonction === 'Technicien SAV')) S.technicien.fonction = 'Responsable SAV';
        if (vers === 'technicien' && S.technicien.fonction === 'Responsable SAV') S.technicien.fonction = 'Technicien SAV';
        Store.set(K.settings, S);
        toast(vers === 'rsav' ? 'Mode Responsable SAV…' : 'Mode Technicien…', 1500);
        setTimeout(() => location.reload(), 400);
      });
      $('#logoInput', panneau).addEventListener('change', async (e) => {
        if (!e.target.files[0]) return;
        S.societe.logo = await compresser(e.target.files[0], 520, 0.92);
        Store.set(K.settings, S); toast('Logo enregistré'); rendreTout();
      });
      /* ---------- Liste clients : import / export / remise à zéro ---------- */
      $('#equipeImport', panneau).addEventListener('change', (ev) => {
        const fichier = ev.target.files && ev.target.files[0];
        if (!fichier) return;
        const lecteur = new FileReader();
        lecteur.onload = () => {
          const n = importerReglagesEquipe(lecteur.result);
          if (!n) { toast('Fichier illisible : attendu un fichier de réglages d\'équipe (.json)', 4000); return; }
          toast('Réglages d\'équipe importés', 3000);
          const feuille = ev.target.closest('.sheet');
          if (feuille) feuille.remove();
          feuilleReglages();
        };
        lecteur.onerror = () => toast('Lecture impossible');
        lecteur.readAsText(fichier, 'utf-8');
      });
      /* Classeur .xlsx (Excel ou Google Sheets), CSV ou JSON : le fichier est lu en
         octets puis reconnu par son contenu (et non par son nom ou son type, que
         certains téléphones ne transmettent pas). */
      $('#clientsImport', panneau).addEventListener('change', (ev) => {
        const champ = ev.target;
        const fichier = champ.files && champ.files[0];
        if (!fichier) return;
        const lecteur = new FileReader();
        lecteur.onload = async () => {
          let res;
          try { res = await Clients.importerFichier(lecteur.result); }
          catch (e) { res = { n: 0, erreur: 'Lecture impossible : ' + ((e && e.message) || e) }; }
          champ.value = '';
          if (!res.n) { toast(res.erreur || 'Fichier illisible', 5000); return; }
          Store.set('sav3.listeMaj', new Date().toISOString());
          toast((res.contacts ? res.contacts + ' contact(s) pour ' + res.clients + ' client(s)' : res.n + ' client(s)') + ' chargé(s)' +
            (res.completes ? ', adresse ou logo repris de l\'ancienne liste pour ' + res.completes : '') +
            (res.logos ? ', ' + res.logos + ' logo(s)' : '') +
            (res.techniciens ? ', ' + res.techniciens + ' technicien(s)' : '') + ' — disponible hors connexion', 5000);
          const feuille = champ.closest('.sheet');
          if (feuille) feuille.remove();
          feuilleReglages();
        };
        lecteur.onerror = () => { champ.value = ''; toast('Lecture impossible'); };
        lecteur.readAsArrayBuffer(fichier);
      });
      panneau.addEventListener('click', (e) => {
        const iconeCard = e.target.closest('[data-icone-id]');
        if (iconeCard) {
          const id = iconeCard.dataset.iconeId;
          S.iconeApp = id;
          Store.set(K.settings, S);
          appliquerIconeApp(id);

          $$('.icone-card', panneau).forEach(c => {
            const estActif = c.dataset.iconeId === id;
            c.classList.toggle('actif', estActif);
            const titreEl = $('.icone-card-titre', c);
            if (titreEl) {
              const badge = $('.icone-badge-actif', titreEl);
              if (estActif && !badge) {
                const b = document.createElement('span');
                b.className = 'icone-badge-actif';
                b.textContent = 'Actif';
                titreEl.appendChild(b);
              } else if (!estActif && badge) {
                badge.remove();
              }
            }
          });
          const opt = ((typeof window !== 'undefined' && window.BFR_ICONES_OPTIONS) || []).find(o => o.id === id);
          toast('Icône appliquée : ' + (opt ? opt.titre : id));
          return;
        }
        if (e.target.closest('[data-a="identite"]')) { e.target.closest('.sheet').remove(); feuilleIdentite(); return; }
        if (e.target.closest('[data-a="ouvrir-annuaire"]')) { e.target.closest('.sheet').remove(); feuilleAnnuaireClients(); return; }
        if (e.target.closest('[data-a="equipe-export"]')) {
          const contenu = JSON.stringify(reglagesEquipe(), null, 1);
          telecharger(new Blob([contenu], { type: 'application/json' }), 'reglages-equipe-' + todayISO() + '.json');
          toast('Réglages d\'équipe exportés : transmettez le fichier aux collègues');
          return;
        }
        if (e.target.closest('[data-a="clients-export"]')) {
          const contenu = JSON.stringify({ clients: Clients.liste(),
            techniciens: Clients.listeTechniciens().map(t => ({ nom: t.nom })) }, null, 1);
          telecharger(new Blob([contenu], { type: 'application/json' }), 'clients-bfr-' + todayISO() + '.json');
          toast('Liste exportée'); return;
        }
        if (e.target.closest('[data-a="clients-reset"]')) {
          const message = Clients.embarques().length
            ? "Revenir à la liste clients embarquée dans l'application ?"
            : "Effacer la liste clients importée dans ce téléphone ?\nVous pourrez réimporter le fichier à tout moment.";
          const feuille = e.target.closest('.sheet');
          Dialogue.confirmer(message + "\nLes données enrichies (téléphones, e-mails, logos saisis sur le terrain) sont conservées.", { ok: 'Rétablir' }).then((oui) => {
            if (!oui) return;
            Clients.revenirListeOrigine();
            toast('Liste d\'origine rétablie');
            if (feuille) feuille.remove();
            feuilleReglages();
          });
          return;
        }
        const b = e.target.closest('[data-a="enregistrer"]');
        if (!b) return;
        // l'ancien couple « siège / 2e site » est remplacé par « Adresse(s) du pied de page »
        if ($('[data-sk="societe.piedPage"]', panneau)) { S.societe.siege1 = ''; S.societe.siege2 = ''; }
        ['societe.lieuLettre', 'societe.piedPage',
         'societe.nom', 'societe.sigle', 'societe.sigleSuffixe', 'societe.adresse', 'societe.cpVille', 'societe.tel',
         'societe.email', 'societe.siteWeb', 'societe.siret', 'societe.tva',
         'mail.destinataireSAV', 'mail.assistantSAV', 'mail.destinatairesCopie', 'mail.objet', 'lienApp'
        ].forEach(k => { const el = $('[data-sk="' + k + '"]', panneau); if (el) setPath(S, k, el.value.trim()); });
        const saisieCorps = ($('#setCorps', panneau).value || '').trim();
        S.mail.corps = (saisieCorps === Report.defaultCorpsMail().trim()) ? '' : saisieCorps;
        S.impression.mentionClient = $('#setMention', panneau).value;
        S.impression.miseEnPageEvenements = $('#setMiseEnPage', panneau).value === 'unParPage' ? 'unParPage' : 'compacte';
        S.mail.envoyerClient = $('#chkClient', panneau).checked;
        S.mail.envoyerSAV = $('#chkSAV', panneau).checked;
        try {
          const canevas = JSON.parse($('#setCanevas', panneau).value);
          const domaines = JSON.parse($('#setDomaines', panneau).value);
          const categories = JSON.parse($('#setCategories', panneau).value);
          if (!canevas || !Array.isArray(canevas.sections) || !Array.isArray(domaines) || !Array.isArray(categories)) throw new Error('format');
          S.canevas = canevas; S.domaines = domaines; S.categories = categories;
        } catch (err) { toast('JSON invalide : réglages non enregistrés'); return; }
        Store.set(K.settings, S);
        if (!R.technicien) R.technicien = Report.nomComplet(S.technicien);
        e.target.closest('.sheet').remove();
        rendreTout();
        toast('Réglages enregistrés');
      });
    });
  }

  /* ===================== Sélecteur d'icône d'application ===================== */
  function feuilleIcones() {
    const options = (typeof window !== 'undefined' && window.BFR_ICONES_OPTIONS) || [];
    const canPrompt = !!deferredInstallPrompt;
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Icône de l'application</h3>
      <p class="sub">Choisissez l'icône BFR affichée sur votre smartphone (écran d'accueil et navigateur) :</p>
      <div class="icones-selecteur" style="margin-bottom:14px">
        ${options.map(opt => {
          const actif = (S.iconeApp || 'opt1') === opt.id;
          return `
            <div class="icone-card ${actif ? 'actif' : ''}" data-icone-id="${opt.id}">
              <img src="${opt.dataUri || opt.src192}" alt="${esc(opt.titre)}">
              <div class="icone-card-info">
                <div class="icone-card-titre">
                  <span>${esc(opt.titre)}</span>
                  ${actif ? '<span class="icone-badge-actif">Actif</span>' : ''}
                </div>
                <div class="icone-card-desc">${esc(opt.desc)}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="sticky-note" style="margin-top:8px; border-left:4px solid #06baf2; background:rgba(6,186,242,0.08); padding:10px 12px; border-radius:6px;">
        <strong style="color:#00a5bb; font-size:13px;">✨ Prise en charge immédiate (Zéro désinstallation requise) :</strong>
        <p style="margin:5px 0 0 0; font-size:12px; line-height:1.45; color:#1e293b;">
          Chaque icône dispose de son propre profil d'installation dédié. Vous n'avez <strong>jamais besoin de désinstaller l'application</strong> pour changer d'icône :
        </p>
        <ul style="margin:6px 0 0 16px; padding:0; font-size:12px; line-height:1.45; color:#1e293b;">
          <li>Sélectionnez votre icône ci-dessus.</li>
          <li>Touchez <strong>« Installer avec cette icône »</strong> ci-dessous (ou ouvrez le menu <strong>⋮ de Chrome → "Ajouter à l'écran d'accueil"</strong>).</li>
          <li>Le nouveau raccourci est créé directement avec l'icône choisie.</li>
        </ul>
      </div>

      <button class="btn btn-primary wide" data-a="installer-pwa" style="margin-top:12px; display:${canPrompt ? 'block' : 'none'}; background:#06baf2; color:#fff; font-weight:600;">
        📲 Installer avec cette icône sur l'écran d'accueil
      </button>

      <button class="btn wide" style="margin-top:12px" data-a="fermer">Fermer</button>
    </div>`, (panneau) => {
      panneau.addEventListener('click', (e) => {
        const iconeCard = e.target.closest('[data-icone-id]');
        if (iconeCard) {
          const id = iconeCard.dataset.iconeId;
          S.iconeApp = id;
          Store.set(K.settings, S);
          appliquerIconeApp(id);

          $$('.icone-card', panneau).forEach(c => {
            const estActif = c.dataset.iconeId === id;
            c.classList.toggle('actif', estActif);
            const titreEl = $('.icone-card-titre', c);
            if (titreEl) {
              const badge = $('.icone-badge-actif', titreEl);
              if (estActif && !badge) {
                const b = document.createElement('span');
                b.className = 'icone-badge-actif';
                b.textContent = 'Actif';
                titreEl.appendChild(b);
              } else if (!estActif && badge) {
                badge.remove();
              }
            }
          });
          const opt = options.find(o => o.id === id);
          toast('Icône sélectionnée : ' + (opt ? opt.titre : id));
          return;
        }

        if (e.target.closest('[data-a="installer-pwa"]')) {
          if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            deferredInstallPrompt.userChoice.then((choice) => {
              if (choice && choice.outcome === 'accepted') {
                toast('Icône ajoutée à votre écran d\'accueil !');
              }
              deferredInstallPrompt = null;
              const btn = panneau.querySelector('[data-a="installer-pwa"]');
              if (btn) btn.style.display = 'none';
            });
          } else {
            toast('Dans Chrome : touchez ⋮ puis « Ajouter à l\'écran d\'accueil »');
          }
        }
      });
    });
  }

  /* ===================== Actualisation / Vidage du cache ============= */
  async function actualiserApp() {
    toast('Vidage du cache et recherche de la dernière version...', 2800);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          try {
            if (reg.active) reg.active.postMessage({ action: 'viderCache' });
            await reg.unregister();
          } catch (_) {}
        }
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        for (const key of keys) {
          try { await caches.delete(key); } catch (_) {}
        }
      }
    } catch (_) {}
    setTimeout(() => {
      const u = new URL(window.location.href);
      u.searchParams.set('_v', Date.now().toString());
      window.location.href = u.toString();
    }, 400);
  }

  /* ===================== SMS d'arrivée sur site ======================== */
  function feuilleSMSArrivee() {
    if (!R.client || !R.client.nom) {
      toast('Veuillez d\'abord renseigner le client', 3000);
      feuilleClient();
      return;
    }

    const c = R.client;
    let telClient = c.tel || c.numeroClient || '';
    let texteSMS = Report.texteSMSArrivee(R, S, R.langue && R.langue.active ? R.langue.code : 'fr');

    function genererUrlSMS(numero, corps) {
      const cleanNum = String(numero || '').replace(/[^\d+]/g, '');
      // Format standard URI RFC 5724 supporté par Android et iOS :
      return 'sms:' + encodeURIComponent(cleanNum) + '?body=' + encodeURIComponent(corps);
    }

    const html = `<div class="panel">
      <div class="grab"></div>
      <h3>${(ICO.sms && ICO.sms(20)) || '💬'} Prévenir le contact par SMS</h3>
      <p class="sub">Envoyez un SMS professionnel au contact sur site pour lui annoncer votre arrivée et le début de l'intervention.</p>

      <div class="card" style="margin-bottom:10px">
        <div class="field">
          <label style="font-weight:600">Numéro de téléphone du contact</label>
          <div style="display:flex;gap:6px;align-items:center">
            <input type="tel" id="smsNumeroDest" value="${esc(telClient)}" placeholder="Ex. 06 12 34 56 78" style="flex:1">
          </div>
          <p class="small" style="margin-top:4px;color:#64748b">Contact : <strong>${esc(c.contact || 'Non renseigné')}</strong> (${esc(c.nom || 'Client')})</p>
        </div>

        <div class="field" style="margin-top:8px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <label style="font-weight:600;margin:0">Message pré-rempli</label>
            <button type="button" class="btn ghost sm" id="btnReinitSMS" style="padding:2px 8px;font-size:11px">Réinitialiser</button>
          </div>
          <textarea id="smsTexteMessage" rows="6" style="width:100%;font-size:13px;line-height:1.4;padding:8px">${esc(texteSMS)}</textarea>
          <p class="small" style="color:#64748b;margin-top:4px">Vous pouvez ajuster le message (ex. préciser un point d'accueil ou de garde).</p>
        </div>
      </div>

      <div class="btnrow" style="flex-direction:column;gap:8px">
        <a id="btnLancerSMS" href="${esc(genererUrlSMS(telClient, texteSMS))}" class="btn wide" style="text-align:center;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px;padding:11px;background:var(--bleu,#06baf2);color:#fff">
          ${(ICO.sms && ICO.sms(18)) || '💬'} Ouvrir l'application SMS du téléphone
        </a>
        <div style="display:flex;gap:8px;width:100%">
          <button type="button" class="btn sm grey" id="btnCopierSMS" style="flex:1">Copier le texte</button>
          <button type="button" class="btn sm grey" data-a="fermer" style="flex:1">Fermer</button>
        </div>
      </div>
    </div>`;

    Ouvrir.ouvrir(null, html, (panneau) => {
      const inpNum = $('#smsNumeroDest', panneau);
      const txtMsg = $('#smsTexteMessage', panneau);
      const btnLien = $('#btnLancerSMS', panneau);
      const btnReinit = $('#btnReinitSMS', panneau);
      const btnCopier = $('#btnCopierSMS', panneau);

      function actualiserLien() {
        const num = inpNum.value.trim();
        const msg = txtMsg.value;
        btnLien.href = genererUrlSMS(num, msg);
        if (num && !c.tel) {
          c.tel = num;
          planifier();
        }
      }

      inpNum.addEventListener('input', actualiserLien);
      txtMsg.addEventListener('input', actualiserLien);

      panneau.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-a="fermer"]')) {
          const sh = panneau.closest('.sheet');
          if (sh) sh.remove();
          rendreTout();
        }
      });

      btnLien.addEventListener('click', (e) => {
        const num = inpNum.value.trim();
        if (!num) {
          e.preventDefault();
          toast('Veuillez indiquer un numéro de téléphone');
          inpNum.focus();
          return;
        }
        setTimeout(() => {
          const sh = panneau.closest('.sheet');
          if (sh) sh.remove();
        }, 1200);
        toast('Ouverture de l\'application SMS...');
      });

      if (btnReinit) {
        btnReinit.addEventListener('click', () => {
          txtMsg.value = Report.texteSMSArrivee(R, S, R.langue && R.langue.active ? R.langue.code : 'fr');
          actualiserLien();
          toast('Message réinitialisé');
        });
      }

      if (btnCopier) {
        btnCopier.addEventListener('click', () => {
          copier(txtMsg.value);
          toast('Texte du SMS copié dans le presse-papier');
        });
      }
    });
  }

  /* ===================== Annuaire clients ============================= */
  function feuilleAnnuaireClients(clientNomInitial) {
    function normTxt(t) {
      return String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
    }

    // ouvert depuis l'intervention : la fiche du contact de l'intervention
    const contactInitial = (clientNomInitial && normTxt(clientNomInitial) === normTxt(R.client.nom)) ? R.client.contact : '';
    let clientEdite = clientNomInitial ? (Clients.parNom(clientNomInitial, contactInitial) || { nom: clientNomInitial, isNouveau: true }) : null;
    let modeEdition = !!clientEdite;
    let recherche = '';
    let logoTemp = clientEdite ? (clientEdite.logo || '') : '';
    let visibles = [];          // fiches affichées : une carte = une ligne (un client, ou un contact d'un client)
    let contactOrigine = null;  // contact de la fiche ouverte, tel qu'il était avant modification

    Ouvrir.ouvrir(null, `<div class="panel" style="max-height:90vh;display:flex;flex-direction:column">
      <div id="annuaireCorps" style="display:flex;flex-direction:column;min-height:0;flex:1"></div>
    </div>`, (pan) => {
      const zoneCorps = $('#annuaireCorps', pan);

      /* Liste de l'annuaire. Le cadre (titre, recherche) est dessiné une fois ; seule
         la liste est redessinée pendant la frappe : redessiner aussi le champ de
         recherche fermait le clavier de l'iPhone à chaque lettre. */
      function afficherListe() {
        modeEdition = false;
        clientEdite = null;
        contactOrigine = null;
        zoneCorps.innerHTML = `
          <div class="grab"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <h3 style="margin:0">${(ICO.users && ICO.users(20)) || ''} Annuaire clients</h3>
            <button type="button" class="btn sm" data-a="nouveau-client">${(ICO.plus && ICO.plus(14)) || ''} Nouveau client</button>
          </div>
          <p class="sub" style="margin-bottom:8px">Consultez ou enrichissez les coordonnées clients. Les modifications sont conservées sur ce téléphone <strong>sans modifier votre intervention en cours</strong>.</p>

          <div style="margin-bottom:8px">
            <input type="search" id="inputRechercheAnnuaire" autocomplete="off" placeholder="Rechercher par nom, ville, contact, e-mail..." value="${esc(recherche)}" style="width:100%;font-size:16px;padding:8px 12px;border:1px solid var(--bord,#cbd5e1);border-radius:8px">
          </div>

          <div id="annuaireCompte" style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:#64748b;margin-bottom:8px"></div>

          <div id="listeCartesClients" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px"></div>

          <div class="btnrow" style="margin-top:10px">
            <button type="button" class="btn grey wide" data-a="fermer-annuaire">Fermer</button>
          </div>
        `;
        const inp = $('#inputRechercheAnnuaire', zoneCorps);
        if (inp) inp.addEventListener('input', () => { recherche = inp.value; majListe(); });
        majListe();
      }

      function majListe() {
        const tousClients = Clients.liste();
        const memo = Clients.memo();
        const q = normTxt(recherche);
        let filtres = tousClients;
        if (q.length >= 2) {
          filtres = tousClients.filter(c => {
            return normTxt(c.nom).indexOf(q) !== -1 ||
                   normTxt(c.ville).indexOf(q) !== -1 ||
                   normTxt(c.contact).indexOf(q) !== -1 ||
                   normTxt(c.email).indexOf(q) !== -1;
          });
        }
        // Tri : fiches enrichies d'abord, puis ordre alphabétique (contacts d'un même client groupés)
        filtres = filtres.map((c, i) => ({ c: c, i: i })).sort((a, b) => {
          const aMemo = !!memo[normTxt(a.c.nom)];
          const bMemo = !!memo[normTxt(b.c.nom)];
          if (aMemo && !bMemo) return -1;
          if (!aMemo && bMemo) return 1;
          return String(a.c.nom || '').localeCompare(String(b.c.nom || ''), 'fr') || (a.i - b.i);
        }).map(x => x.c);

        const nbMemo = Object.keys(memo).length;
        const afficherMax = 50;
        visibles = filtres.slice(0, afficherMax);

        const compte = $('#annuaireCompte', zoneCorps);
        if (compte) compte.innerHTML = `<span>${filtres.length} fiche(s) trouvée(s) ${filtres.length > afficherMax ? '(50 premières)' : ''}</span>
            <span>${nbMemo} fiche(s) personnalisée(s)</span>`;
        const zoneListe = $('#listeCartesClients', zoneCorps);
        if (!zoneListe) return;
        zoneListe.innerHTML = visibles.length ? visibles.map((c, idx) => {
              const estEnrichi = !!memo[normTxt(c.nom)];
              return `
                <div class="card" data-client-idx="${idx}" style="margin:0;padding:10px 12px;cursor:pointer;border:1px solid ${estEnrichi ? 'var(--bleu,#06baf2)' : 'var(--bord,#e2e8f0)'};border-radius:8px;background:#fff;transition:background 0.15s">
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
                    <div style="min-width:0;flex:1">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                        <strong style="font-size:13.5px;color:var(--bleu-fonce,#332e72)">${esc(c.nom)}</strong>
                        ${estEnrichi ? `<span style="font-size:10px;font-weight:600;background:#e0f2fe;color:#0284c7;padding:1px 6px;border-radius:4px">Fiche enrichie</span>` : ''}
                      </div>
                      ${c.ville || c.adresse ? `<div style="font-size:12px;color:#64748b;margin-top:2px">${esc([c.ville, c.adresse].filter(Boolean).join(' — '))}</div>` : ''}
                      <div style="display:flex;gap:12px;margin-top:4px;font-size:11.5px;color:#475569;flex-wrap:wrap">
                        ${c.contact ? `<span>${(ICO.user && ICO.user(12)) || ''} ${esc(c.contact)}${c.fonction ? ' (' + esc(c.fonction) + ')' : ''}</span>` : ''}
                        ${c.tel ? `<span>📞 ${esc(c.tel)}</span>` : ''}
                        ${c.email ? `<span>✉ ${esc(c.email)}</span>` : ''}
                      </div>
                    </div>
                    <button type="button" class="btn sm grey" data-client-idx="${idx}" style="padding:4px 10px;font-size:11.5px;flex-shrink:0">Modifier</button>
                  </div>
                </div>`;
            }).join('') : `
              <div style="text-align:center;padding:24px 12px;color:#64748b">
                ${recherche.trim() ? `<p>Aucun client trouvé pour « ${esc(recherche)} »</p>
                <button type="button" class="btn sm" data-a="creer-recherche" style="margin-top:8px">${(ICO.plus && ICO.plus(14)) || ''} Créer la fiche « ${esc(recherche)} »</button>`
                : `<p>L'annuaire est vide pour l'instant.</p>
                <p class="small">Importez la liste clients (Menu → Réglages → Liste clients) ou touchez « Nouveau client ».</p>`}
              </div>`;
      }

      function afficherFormulaire(client, isNouveau, nouveauContact) {
        modeEdition = true;
        client = client || { nom: '', adresse: '', ville: '', contact: '', fonction: '', tel: '', email: '', logo: '', langue: '', numeroClient: '', autresContacts: '' };
        clientEdite = client;
        // le contact ouvert (pour un client à plusieurs contacts, c'est CE contact qui est modifié)
        contactOrigine = (isNouveau || nouveauContact) ? '' : (client.contact || '');
        logoTemp = client.logo || '';
        const memo = Clients.memo();
        const estDansMemo = !!memo[normTxt(client.nom)];
        const estClientActif = normTxt(R.client.nom) && normTxt(R.client.nom) === normTxt(client.nom);

        const fAnnuaire = (id, label, type, val, ph) => `
          <div class="field" style="margin-bottom:8px">
            <label style="font-size:12px;font-weight:600;margin-bottom:3px;display:block">${esc(label)}</label>
            <input type="${type || 'text'}" id="${id}" value="${esc(val || '')}" placeholder="${esc(ph || '')}" style="width:100%">
          </div>`;

        zoneCorps.innerHTML = `
          <div class="grab"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <h3 style="margin:0">${isNouveau ? 'Nouveau client' : (nouveauContact ? 'Nouveau contact' : 'Fiche client')}</h3>
            <button type="button" class="btn ghost sm" data-a="retour-liste">← Annuaire</button>
          </div>

          <div class="sticky-note" style="margin:6px 0 10px 0;background:#f0f9ff;border-left:4px solid var(--bleu,#06baf2);padding:6px 10px;font-size:11.5px;color:#0369a1">
            ${estClientActif
              ? `Ce client correspond à votre <strong>intervention en cours</strong> : l'enregistrement mettra à jour l'annuaire ET votre rapport.`
              : `Modifications enregistrées dans l'annuaire durable du téléphone. Votre intervention en cours (<strong>${esc(R.numero || 'N°')} — ${esc(R.client.nom || 'Sans client')}</strong>) ne sera pas modifiée.`}
          </div>

          <div style="flex:1;overflow-y:auto;padding-right:2px">
            ${fAnnuaire('annNom', 'Nom de la société / client *', 'text', client.nom, 'Ex. CLIENT EXEMPLE 1')}
            <div class="grid2">
              ${fAnnuaire('annContact', 'Contact sur site (nom)', 'text', client.contact, 'Ex. M. Rivière')}
              ${fAnnuaire('annFonction', 'Fonction du contact', 'text', client.fonction, 'Ex. Responsable maintenance')}
            </div>
            <div class="grid2">
              ${fAnnuaire('annTel', 'Téléphone ({numero_client})', 'tel', client.tel || client.numeroClient, 'Ex. 04 78 55 44 33')}
              ${fAnnuaire('annEmail', 'E-mail du client', 'email', client.email, 'Ex. contact@client.fr')}
            </div>
            ${fAnnuaire('annAdresse', 'Adresse du client', 'text', client.adresse, 'Rue, code postal, ville')}
            ${fAnnuaire('annVille', 'Ville / Lieu habituel', 'text', client.ville || client.lieu, 'Ex. Blyes')}

            <div class="field" style="margin-bottom:8px">
              <label style="font-size:12px;font-weight:600;margin-bottom:3px;display:block">Langue habituelle de correspondance</label>
              <select id="annLangue" style="width:100%;padding:8px;border:1px solid var(--bord,#cbd5e1);border-radius:6px">
                <option value="" ${!client.langue ? 'selected' : ''}>Par défaut (Français)</option>
                <option value="en" ${client.langue === 'en' ? 'selected' : ''}>Anglais (English)</option>
                <option value="de" ${client.langue === 'de' ? 'selected' : ''}>Allemand (Deutsch)</option>
                <option value="nl" ${client.langue === 'nl' ? 'selected' : ''}>Néerlandais (Nederlands)</option>
                <option value="es" ${client.langue === 'es' ? 'selected' : ''}>Espagnol (Español)</option>
                <option value="it" ${client.langue === 'it' ? 'selected' : ''}>Italien (Italiano)</option>
                <option value="pt" ${client.langue === 'pt' ? 'selected' : ''}>Portugais (Português)</option>
              </select>
            </div>

            <div class="field" style="margin-bottom:8px">
              <label style="font-size:12px;font-weight:600;margin-bottom:3px;display:block">Logo du client (facultatif)</label>
              <div class="filebtn"><input type="file" id="annLogoInput" accept="image/*">
                <label for="annLogoInput">${(ICO.image && ICO.image(16)) || ''} ${logoTemp ? 'Changer le logo' : 'Ajouter un logo'}</label></div>
              <div id="annApercuLogo" style="margin-top:6px">
                ${logoTemp ? `<img src="${logoTemp}" style="max-height:48px;background:#fff;border:1px solid var(--bord);border-radius:6px">
                  <button type="button" class="btn sm danger" data-a="supprimer-logo-annuaire" style="margin-left:8px;padding:2px 8px;font-size:11px">Retirer</button>`
                           : '<span class="small" style="color:#64748b">Sans logo</span>'}
              </div>
            </div>

            <div class="field" style="margin-bottom:8px">
              <label style="font-size:12px;font-weight:600;margin-bottom:3px;display:block">Autres contacts / Notes internes</label>
              <input type="text" id="annNotes" value="${esc(client.noteContacts || client.autresContacts || '')}" placeholder="Ex. Chef d'équipe poste matin : 06..." style="width:100%">
            </div>
          </div>

          ${(!isNouveau && !nouveauContact) ? `<button type="button" class="btn ghost sm" data-a="ajouter-contact-client" style="width:100%;margin-top:6px">${(ICO.plus && ICO.plus(14)) || ''} Ajouter un autre contact pour ce client</button>` : ''}

          <div class="btnrow" style="margin-top:10px">
            <button type="button" class="btn grey" data-a="retour-liste">Annuler</button>
            <button type="button" class="btn" data-a="enregistrer-client">Enregistrer dans l'annuaire</button>
          </div>

          ${estDansMemo ? `
            <div style="text-align:right;margin-top:8px">
              <button type="button" class="btn ghost danger sm" data-a="reinitialiser-fiche" style="font-size:11px">Réinitialiser les personnalisations locales de ce client</button>
            </div>` : ''}
        `;

        const inpLogo = $('#annLogoInput', zoneCorps);
        if (inpLogo) {
          inpLogo.addEventListener('change', async (ev) => {
            if (!ev.target.files[0]) return;
            try {
              logoTemp = await compresserImage(ev.target.files[0], 520, 0.92);
              const apercu = $('#annApercuLogo', zoneCorps);
              if (apercu) {
                apercu.innerHTML = `<img src="${logoTemp}" style="max-height:48px;background:#fff;border:1px solid var(--bord);border-radius:6px">
                  <button type="button" class="btn sm danger" data-a="supprimer-logo-annuaire" style="margin-left:8px;padding:2px 8px;font-size:11px">Retirer</button>`;
              }
            } catch (err) { toast('Image illisible'); }
          });
        }
      }

      // Gestion des clics dans l'annuaire
      zoneCorps.addEventListener('click', (ev) => {
        const btnFermer = ev.target.closest('[data-a="fermer-annuaire"]');
        if (btnFermer) { pan.closest('.sheet').remove(); return; }

        const btnRetour = ev.target.closest('[data-a="retour-liste"]');
        if (btnRetour) { afficherListe(); return; }

        const btnNouveau = ev.target.closest('[data-a="nouveau-client"]');
        if (btnNouveau) { afficherFormulaire(null, true); return; }

        const btnCreerRech = ev.target.closest('[data-a="creer-recherche"]');
        if (btnCreerRech) { afficherFormulaire({ nom: recherche.trim() }, true); return; }

        const carteClient = ev.target.closest('[data-client-idx]');
        if (carteClient) {
          // la fiche exacte de la carte (et non la première fiche portant ce nom de client)
          const c = visibles[+carteClient.dataset.clientIdx];
          if (c) afficherFormulaire(Object.assign({}, c), false);
          return;
        }

        const btnAjContact = ev.target.closest('[data-a="ajouter-contact-client"]');
        if (btnAjContact) {
          const base = Object.assign({}, clientEdite || {}, { nom: ($('#annNom', zoneCorps).value || '').trim() || (clientEdite && clientEdite.nom) || '' });
          afficherFormulaire(Object.assign(base, { contact: '', fonction: '', tel: '', email: '', numeroClient: '' }), false, true);
          return;
        }

        const btnSupprLogo = ev.target.closest('[data-a="supprimer-logo-annuaire"]');
        if (btnSupprLogo) {
          logoTemp = '';
          const apercu = $('#annApercuLogo', zoneCorps);
          if (apercu) apercu.innerHTML = '<span class="small" style="color:#64748b">Sans logo</span>';
          return;
        }

        const btnResetFiche = ev.target.closest('[data-a="reinitialiser-fiche"]');
        if (btnResetFiche) {
          const nom = ($('#annNom', zoneCorps).value || '').trim();
          Dialogue.confirmer('Supprimer les données enregistrées pour « ' + nom + ' » et revenir aux données d\'origine ?\nÀ la prochaine synchronisation, elles seront retirées aussi de l\'autre appareil.', { ok: 'Réinitialiser', danger: true }).then((oui) => {
            if (!oui) return;
            Clients.oublier(nom);
            noterSuppression('c', Clients.cle(nom));      // sinon elle revenait à la synchro suivante
            toast('Fiche ' + nom + ' réinitialisée');
            afficherListe();
          });
          return;
        }

        const btnSave = ev.target.closest('[data-a="enregistrer-client"]');
        if (btnSave) {
          const nom = ($('#annNom', zoneCorps).value || '').trim();
          if (!nom) { toast('Veuillez saisir un nom de client'); $('#annNom', zoneCorps).focus(); return; }

          const adresse = ($('#annAdresse', zoneCorps).value || '').trim();
          const ville = ($('#annVille', zoneCorps).value || '').trim();
          const contact = ($('#annContact', zoneCorps).value || '').trim();
          const fonction = ($('#annFonction', zoneCorps).value || '').trim();
          const tel = ($('#annTel', zoneCorps).value || '').trim();
          const email = ($('#annEmail', zoneCorps).value || '').trim();
          const langue = ($('#annLangue', zoneCorps).value || '').trim();
          const notes = ($('#annNotes', zoneCorps).value || '').trim();

          const donnees = {
            nom: nom,
            adresse: adresse,
            lieu: ville,
            ville: ville,
            contact: contact,
            fonction: fonction,
            tel: tel,
            email: email,
            logo: logoTemp || '',
            langue: langue,
            numeroClient: tel,
            autresContacts: notes
          };

          if (!Clients.retenir(donnees, contactOrigine)) {
            toast('Enregistrement impossible : mémoire du navigateur pleine', 4000);
            return;
          }

          // Vérifier si le client édité est le client de l'intervention active
          const estActif = normTxt(R.client.nom) && normTxt(R.client.nom) === normTxt(nom);
          // … et si c'est bien le contact de l'intervention (un client peut en avoir plusieurs)
          const memeContact = !normTxt(R.client.contact) || normTxt(R.client.contact) === normTxt(contactOrigine || contact);
          if (estActif) {
            R.client.adresse = adresse;
            R.client.lieu = ville;
            R.client.logo = logoTemp || '';
            R.client.noteContacts = notes;
            if (memeContact) {
              R.client.contact = contact;
              R.client.fonction = fonction;
              R.client.tel = tel;
              R.client.email = email;
              R.client.numeroClient = tel;
            }
            if (langue) R.client.langue = langue;
            planifier(); rendreEntete(); rendreTout();
            toast('Fiche « ' + nom + ' » enregistrée (intervention en cours actualisée)');
          } else {
            toast('Fiche « ' + nom + ' » enregistrée dans l\'annuaire');
          }

          afficherListe();
        }
      });

      // Initialisation
      if (modeEdition && clientEdite) {
        afficherFormulaire(clientEdite, !!clientEdite.isNouveau);
      } else {
        afficherListe();
      }
    });
  }

  /* ===================== Menu ========================================= */
  /* ===================== Fiche d'intervention : responsable SAV → technicien =====================
     Le responsable SAV prépare la fiche (client, machine, type, objet, date prévue,
     pièces à emporter, consignes) et l'envoie par e-mail. La fiche voyage dans le
     lien lui-même, après le « # » : compressée, elle n'est déposée sur aucun
     serveur (le site ne reçoit jamais cette partie de l'adresse). En touchant le
     lien, le technicien ouvre l'application qui crée l'intervention pré-remplie. */
  const Fiche = (function () {
    const CLE_RECUES = 'sav3.fichesRecues';
    function b64url(octets) {
      let bin = '';
      for (let k = 0; k < octets.length; k++) bin += String.fromCharCode(octets[k]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function deB64url(txt) {
      const b = txt.replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b + '==='.slice((b.length + 3) % 4));
      const o = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) o[k] = bin.charCodeAt(k);
      return o;
    }
    /* Champs vides retirés : le lien reste court. */
    function compacter(v) {
      if (Array.isArray(v)) { const a = v.map(compacter).filter(x => x !== undefined); return a.length ? a : undefined; }
      if (v && typeof v === 'object') {
        const o = {};
        Object.keys(v).forEach(k => { const x = compacter(v[k]); if (x !== undefined) o[k] = x; });
        return Object.keys(o).length ? o : undefined;
      }
      if (v === '' || v === null || v === undefined) return undefined;
      return typeof v === 'string' ? v.trim() || undefined : v;
    }
    async function encoder(fiche) {
      const octets = new TextEncoder().encode(JSON.stringify(compacter(fiche)));
      if (typeof CompressionStream === 'function') {
        try {
          const flux = new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate-raw'));
          return 'z' + b64url(new Uint8Array(await new Response(flux).arrayBuffer()));
        } catch (_) {}
      }
      return 'j' + b64url(octets);       // navigateur sans compression : lien plus long, même contenu
    }
    /* Codes de fiche possibles dans un texte collé (lien entier, message, ou code seul) :
       lien encodé par la messagerie (« %23fiche%3D », liens protégés d'Outlook), ou
       coupé en fin de ligne (morceaux suivants recollés, du plus court au plus long). */
    function codesDans(texte) {
      let t = String(texte || '');
      /* Lien encodé par la messagerie : chaque suite de « %xx » est décodée à part. Avant, tout
         le message passait par decodeURIComponent : un simple « 60 % » dans le texte le faisait
         échouer, et la fiche n'était pas trouvée. */
      if (/fiche%3D/i.test(t)) t = t.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => { try { return decodeURIComponent(m); } catch (_) { return m; } });
      const out = [];
      const m = /fiche=([zj][A-Za-z0-9_-]{8,})/.exec(t);
      if (m) {
        out.push(m[1]);
        // lien coupé par la messagerie (Outlook coupe le texte brut tous les 76 caractères) : morceaux recollés
        const suite = t.slice(m.index + 6 + m[1].length).split(/\s+/).slice(1, 80);
        let joint = m[1];
        for (const morceau of suite) {
          const debut = /^[A-Za-z0-9_-]+/.exec(morceau);
          if (!debut) break;
          joint += debut[0];
          out.push(joint);
          if (debut[0].length !== morceau.length) break;
        }
      } else {
        const seul = t.trim();
        if (/^[zj][A-Za-z0-9_-]{8,}$/.test(seul)) out.push(seul);
      }
      return out;
    }
    function codeDans(texte) { return codesDans(texte)[0] || ''; }
    async function decoderCode(code, sansFlux) {
      let octets = deB64url(code.slice(1));
      if (code[0] === 'z') {
        let fait = false;
        // DecompressionStream sans « deflate-raw » (anciens navigateurs) : décompresseur de l'appli
        if (!sansFlux && typeof DecompressionStream === 'function') {
          try {
            const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            octets = new Uint8Array(await new Response(flux).arrayBuffer());
            fait = true;
          } catch (_) {}
        }
        if (!fait) octets = Clients._inflate(octets, octets.length * 6);
      }
      return JSON.parse(new TextDecoder().decode(octets));
    }
    /* Une fiche vient d'un lien : chaque champ est vérifié (texte, liste, objet). */
    function nettoyer(f) {
      const txt = (v) => (typeof v === 'string' || typeof v === 'number') ? String(v) : '';
      const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
      const liste = (v) => (Array.isArray(v) ? v : []);
      const champs = (o, cles) => { const r = {}; cles.forEach(k => { r[k] = txt(obj(o)[k]); }); return r; };
      const TECH = ['nom', 'fonction', 'tel', 'email', 'site'];
      const langue = txt(f.langue);
      return {
        t: 'fiche-bfr', v: f.v, id: txt(f.id), cree: txt(f.cree), _code: txt(f._code),
        numero: txt(f.numero).trim().slice(0, 40),
        copiesRapport: (Array.isArray(f.copiesRapport) ? f.copiesRapport : []).map(txt).filter(m => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)).slice(0, 10),
        par: champs(f.par, TECH), pour: champs(f.pour, TECH),
        techniciens: liste(f.techniciens).map(t => (typeof t === 'string' ? { nom: t } : t))
          .map(t => champs(t, TECH)).filter(t => t.nom.trim()),
        date: /^\d{4}-\d{2}-\d{2}$/.test(txt(f.date)) ? txt(f.date) : '',
        type: txt(f.type), objet: txt(f.objet), consignes: txt(f.consignes),
        langue: (typeof I18N !== 'undefined' && I18N.langue(langue)) ? langue : '',
        client: champs(f.client, ['nom', 'reference', 'numeroClient', 'contact', 'fonction', 'tel', 'email', 'adresse', 'lieu']),
        machines: liste(f.machines).filter(m => m && typeof m === 'object').map(m => champs(m, ['designation', 'modele', 'serie'])),
        pieces: liste(f.pieces).filter(p => p && typeof p === 'object').map(p => Object.assign(
          champs(p, ['denomination', 'reference', 'machineSerie', 'machineNom']), { quantite: Math.max(1, parseInt(p.quantite, 10) || 1) }))
          .filter(p => p.denomination || p.reference)
      };
    }
    async function decoder(texte, sansFlux) {
      const codes = codesDans(texte);
      if (!codes.length) throw new Error('code');
      for (const code of codes) {
        let f = null;
        try { f = await decoderCode(code, sansFlux); } catch (_) { f = null; }
        if (f && f.t === 'fiche-bfr' && f.id) { f._code = code; return nettoyer(f); }
      }
      throw new Error('format');
    }
    /* Fiche à envoyer, tirée de la fiche en préparation. */
    function depuis(r) {
      const c = r.client || {}, e = r.envoi || {};
      return {
        t: 'fiche-bfr', v: 1, id: r.id, cree: new Date().toISOString(), numero: r.numeroIntervention,
        copiesRapport: e.copiesRapport ? emailsDe(e.copies).slice(0, 10) : [],
        par: { nom: Report.nomComplet(S.technicien), fonction: S.technicien.fonction, tel: S.technicien.tel, email: S.technicien.email },
        pour: { nom: e.nom, fonction: e.fonction, tel: e.tel, email: e.email, site: e.site },
        techniciens: equipeFiche(r).filter(t => t && String(t.nom || '').trim())
          .map(t => ({ nom: t.nom, fonction: t.fonction, tel: t.tel, email: t.email, site: t.site })),
        date: r.date, type: r.typeIntervention, objet: r.objet, consignes: e.consignes,
        client: { nom: c.nom, reference: c.reference, numeroClient: c.numeroClient, contact: c.contact, fonction: c.fonction,
          tel: c.tel, email: c.email, adresse: c.adresse, lieu: c.lieu },
        langue: r.langue && r.langue.active ? r.langue.code : '',
        machines: (r.machines || []).filter(m => m && (m.designation || m.modele || m.serie))
          .map(m => ({ designation: m.designation, modele: m.modele, serie: m.serie })),
        pieces: (r.pieces || []).filter(p => p && (p.denomination || p.reference))
          .map(p => ({ denomination: p.denomination, reference: p.reference, quantite: parseInt(p.quantite, 10) || 1,
            machineSerie: p.machineSerie, machineNom: p.machineNom }))
      };
    }
    /* Adresse de l'application dans le lien : celle des réglages (fichier d'équipe),
       sinon celle de cette page (pas dans un aperçu, dont l'adresse n'est pas partageable). */
    function adresseApp() {
      const saisie = String(S.lienApp || '').trim();
      if (saisie) return saisie.split('#')[0];
      if (dansUnCadre() || !/^https?:$/.test(location.protocol)) return '';
      return location.origin + location.pathname;
    }
    function recues() { return Store.get(CLE_RECUES, []).filter(x => x && x.fiche && x.fiche.id); }
    /* vue : déjà représentée après un rechargement (on ne la remontre plus d'office). */
    function garder(f, vue) {
      const avant = recues().find(x => x.fiche.id === f.id);
      const l = recues().filter(x => x.fiche.id !== f.id);
      l.unshift({ fiche: f, recueLe: (vue && avant) ? avant.recueLe : new Date().toISOString(), vue: !!vue });
      Store.set(CLE_RECUES, l.slice(0, 20));
    }
    function oublier(id) { Store.set(CLE_RECUES, recues().filter(x => x.fiche.id !== id)); }
    /* Intervention déjà créée depuis cette fiche (en cours ou dans l'historique). */
    function dejaCreee(id) {
      if (R && R.fiche && R.fiche.id === id) return R;
      return Store.get(K.rapports, []).find(r => r && r.fiche && r.fiche.id === id) || null;
    }
    return { encoder: encoder, decoder: decoder, codeDans: codeDans, codesDans: codesDans, depuis: depuis, adresseApp: adresseApp,
      recues: recues, garder: garder, oublier: oublier, dejaCreee: dejaCreee };
  })();

  /* ---------- Responsable SAV : numéro d'intervention ----------
     Saisi librement (format de l'entreprise, ex. INT-2026-0042). Proposition : le
     numéro qui suit celui de la dernière fiche numérotée (même forme, dernier nombre + 1,
     zéros de tête gardés). */
  const FORME_NUMERO = /^(.*?)(\d+)(\D*)$/;
  function numeroInterventionSuivant() {
    const nums = Store.get(K.rapports, []).filter(r => r && r.id !== R.id)
      .map(r => String(r.numeroIntervention || '').trim()).filter(Boolean);
    const m = nums.length ? FORME_NUMERO.exec(nums[0]) : null;    // la plus récente d'abord
    if (!m) return '';
    const memes = nums.map(n => FORME_NUMERO.exec(n)).filter(x => x && x[1] === m[1] && x[3] === m[3]);
    const max = Math.max.apply(null, memes.map(x => parseInt(x[2], 10)));
    return m[1] + String(max + 1).padStart(m[2].length, '0') + m[3];
  }
  function alerteNumeroIntervention(num) {
    const n = String(num || '').trim().toLowerCase();
    if (!n) return '';
    const autre = Store.get(K.rapports, []).find(r => r && r.id !== R.id && String(r.numeroIntervention || '').trim().toLowerCase() === n);
    if (!autre) return '';
    return 'Déjà donné à la fiche ' + ((autre.client && autre.client.nom) || 'sans client') +
      (autre.date ? ' du ' + Report.frDate(autre.date) : '') + '.';
  }

  /* ---------- Responsable SAV : écran de préparation ---------- */
  function manquesFiche() {
    const m = [];
    if (!(R.client && R.client.nom)) m.push('le client');
    if (!(R.machines || []).some(x => x && (x.designation || x.serie))) m.push('la machine');
    if (!(R.envoi && R.envoi.email)) m.push('l\'e-mail du technicien');
    return m;
  }
  /* Lien de la fiche préparé d'avance, mis à jour après chaque modification : sur iPhone,
     copier ou partager doit se faire dans le toucher même, sans attendre la compression. */
  const LienPret = { cle: '', lien: '', minuterie: null };
  // la clé change avec la fiche, l'adresse de l'appli et la compression disponible
  function cleFiche() { const f = Fiche.depuis(R); delete f.cree; return (typeof CompressionStream === 'function' ? 'z' : 'j') + Fiche.adresseApp() + JSON.stringify(f); }
  async function lienFiche() {
    const base = Fiche.adresseApp();
    if (!base) return '';
    const cle = cleFiche();
    if (LienPret.cle === cle && LienPret.lien) return LienPret.lien;
    const lien = base + '#fiche=' + (await Fiche.encoder(Fiche.depuis(R)));
    LienPret.cle = cle; LienPret.lien = lien;
    return lien;
  }
  function lienFichePret() { return (LienPret.lien && LienPret.cle === cleFiche()) ? LienPret.lien : ''; }
  function preparerLienFiche() {
    if (!RSAV) return;
    clearTimeout(LienPret.minuterie);
    LienPret.minuterie = setTimeout(() => { lienFiche().catch(() => {}); }, 300);
  }
  /* court : sans le détail, quand le message complet serait trop long pour la messagerie. */
  /* Lignes du message de la fiche ; LIEN_FICHE marque la place du lien.
     Texte brut : le lien est écrit entre chevrons <…> (notation standard) : la messagerie
     le garde entier même quand elle coupe les lignes longues (Outlook sur PC coupe le
     texte brut tous les 76 caractères, et le lien n'était alors plus cliquable).
     Version HTML (copier / coller) : un vrai lien cliquable, au texte court. */
  const LIEN_FICHE = {};
  function lignesFiche(f, court) {
    const c = f.client || {};
    const prenom = String((f.pour && f.pour.nom) || '').trim().split(/\s+/)[0];
    const l = ['Bonjour' + (prenom ? ' ' + prenom : '') + ',', '',
      'Voici la fiche de l\'intervention' + (f.numero ? ' N° ' + f.numero : '') + (f.date ? ' prévue le ' + Report.frDate(f.date) : '') + (c.nom ? ' chez ' + c.nom : '') + '.',
      'Touchez ou cliquez ce lien : l\'application crée l\'intervention avec toutes ces informations.', LIEN_FICHE, ''];
    if (court) {
      l.push('Le détail (machine, pièces à emporter, consignes) est dans la fiche.');
    } else {
    l.push('Client : ' + (c.nom || '—') + (c.lieu ? ' — ' + c.lieu : ''));
    if (c.adresse) l.push('Adresse : ' + c.adresse);
    if (c.contact) l.push('Contact : ' + c.contact + (c.fonction ? ' (' + c.fonction + ')' : '') + (c.tel ? ' — ' + c.tel : ''));
    (f.machines || []).forEach(m => l.push('Machine : ' + [m.designation, m.modele].filter(Boolean).join(' ') + (m.serie ? ' (N° ' + m.serie + ')' : '')));
    if (f.type && Report.TYPES_INTERVENTION[f.type]) l.push('Type : ' + Report.TYPES_INTERVENTION[f.type].libelle);
    if (f.objet) l.push('Objet : ' + f.objet);
    if ((f.techniciens || []).length) l.push('Avec : ' + f.techniciens.map(texteTechnicien).join(' ; '));
    if ((f.pieces || []).length) {
      l.push('', 'Pièces à emporter :');
      f.pieces.forEach(p => l.push('- ' + (p.quantite || 1) + ' × ' + (p.denomination || '') + (p.reference ? ' (réf. ' + p.reference + ')' : '')));
    }
    if (f.consignes) l.push('', 'Consignes :', f.consignes);
    }
    l.push('', 'Lien non cliquable, ou application installée sur l\'écran d\'accueil de l\'iPhone : copiez ce message en entier, puis dans l\'application, Menu → Recevoir une fiche.');
    const sig = [f.par && f.par.nom, f.par && f.par.fonction, f.par && f.par.tel].filter(Boolean);
    if (sig.length) l.push('', sig.join(' — '));
    return l;
  }
  function messageFiche(f, lien, court) {
    return lignesFiche(f, court).map(x => x === LIEN_FICHE ? '<' + lien + '>' : x).join('\n');
  }
  function messageFicheHTML(f, lien, court) {
    const a = `<a href="${esc(lien)}">${esc(titreLienFiche(f))}</a>`;
    return '<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">' + lignesFiche(f, court).map(x => x === LIEN_FICHE
      ? '<p style="margin:8px 0"><strong>' + a + '</strong></p>' : (x ? esc(x) : '') + '<br>').join('') + '</div>';
  }
  function titreLienFiche(f) {
    return 'Ouvrir la fiche d\'intervention' + (f.numero ? ' N° ' + f.numero : '') + (f.client && f.client.nom ? ' — ' + f.client.nom : '');
  }
  /* Copie « riche » : texte brut ET HTML. Collé dans Outlook, Gmail ou Teams, le lien
     est cliquable ; collé ailleurs (SMS, bloc-notes), c'est le texte brut. */
  async function ecrirePressePapierRiche(texte, html) {
    try {
      if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([texte], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        })]);
        return true;
      }
    } catch (_) { /* copie riche refusée : texte brut */ }
    return ecrirePressePapier(texte);
  }
  function ecrirePressePapier(txt) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).then(() => true, () => false); } catch (_) {}
    return Promise.resolve(false);
  }
  /* mode : 'mail' (messagerie), 'lien' (copier le lien), 'message' (copier le message),
     'partager' (feuille de partage du téléphone ou de Windows). */
  /* Adresse « mailto: » de la fiche : destinataire, collègues en copie. Au-delà d'environ
     1 900 caractères, certaines messageries (Outlook sous Windows) coupent le message, et
     le lien avec : la version courte (lien en tête, sans le détail) est alors utilisée. */
  function mailFiche(f, lien, objet) {
    const copies = equipeFiche().map(t => String(t.email || '').trim()).filter(m => /@/.test(m));
    // autres destinataires : en copie de l'e-mail, sans être techniciens sur site
    emailsDe(R.envoi && R.envoi.copies).forEach(m => { if (copies.indexOf(m) < 0) copies.push(m); });
    const dests = { to: [String(R.envoi.email || '').trim()], cc: copies };
    const url = urlMailto(dests, objet, messageFiche(f, lien));
    if (url.length <= 1900) return { url: url, court: false };
    return { url: urlMailto(dests, objet, messageFiche(f, lien, true)), court: true };
  }

  async function envoyerFiche(mode) {
    synchroniserEntites();
    const manque = manquesFiche().filter(x => mode === 'mail' || x !== 'l\'e-mail du technicien');
    if (manque.length) { toast('À renseigner avant l\'envoi : ' + manque.join(', '), 3500); return; }
    if (!Report.nomComplet(S.technicien)) { toast('Indiquez d\'abord votre nom : il figure dans la fiche', 3200); feuilleIdentite(true); return; }
    if (!Fiche.adresseApp()) {
      toast('Indiquez l\'adresse de l\'application dans Réglages → Rôle (lien des fiches)', 4500);
      feuilleReglages();
      return;
    }
    /* Lien prêt (cas habituel) : copie et partage se font tout de suite, dans le toucher
       (exigé par l'iPhone). Sinon on le fabrique ; la copie peut alors être refusée et
       le lien reste affiché pour être copié à la main. */
    const lien = lienFichePret() || await lienFiche();
    // fiches complètes des techniciens retenues : proposées dans les prochaines fiches
    retenirTechnicien(R.envoi);
    equipeFiche().forEach(retenirTechnicien);
    const f = Fiche.depuis(R);
    const objet = 'Fiche d\'intervention' + (f.numero ? ' N° ' + f.numero : '') + ' — ' + (f.client.nom || '') + (f.date ? ' — ' + Report.frDate(f.date) : '');
    const message = messageFiche(f, lien);
    const messageHTML = messageFicheHTML(f, lien);
    const champ = $('#ficheLien');
    if (champ) { champ.value = lien; champ.closest('.fiche-lien').hidden = false; }
    if (mode === 'lien' || mode === 'message') {
      const ok = mode === 'lien'
        ? await ecrirePressePapierRiche(lien, `<a href="${esc(lien)}">${esc(titreLienFiche(f))}</a>`)
        : await ecrirePressePapierRiche(message, messageHTML);
      toast(ok ? (mode === 'lien' ? 'Lien de la fiche copié (cliquable une fois collé dans un e-mail)' : 'Message copié avec un lien cliquable : collez-le dans votre e-mail')
               : 'Copie impossible : sélectionnez le lien affiché et copiez-le', 3500);
      return;
    }
    if (mode === 'partager' && navigator.share) {
      try {
        await navigator.share({ title: objet, text: message });
      } catch (e) {
        if (!e || e.name !== 'AbortError') toast('Partage impossible : utilisez « Copier le message »', 3500);
        return;
      }
    } else {
      // le message complet est aussi copié, avec un lien cliquable : à coller si la messagerie le coupe
      const copie = ecrirePressePapierRiche(message, messageHTML);
      if (dansUnCadre()) {
        // aperçu (artefact) : la messagerie ne s'ouvre pas d'ici ; rien n'est envoyé
        copie.then(ok => toast(ok ? 'Message copié : collez-le dans un e-mail à ' + R.envoi.email.trim()
          : 'Copiez le lien affiché et envoyez-le par e-mail à ' + R.envoi.email.trim(), 5000));
        return;
      }
      const mail = mailFiche(f, lien, objet);
      const surPC = !/Android|iPhone|iPad/i.test(navigator.userAgent || '');
      if (mail.court) toast('Message court envoyé à la messagerie ; le message complet (lien cliquable) est copié si vous voulez le coller', 5000);
      else if (surPC) toast('Lien pas cliquable dans votre e-mail ? Effacez le texte et collez (Ctrl+V) : le message copié a un lien cliquable', 6000);
      window.location.href = mail.url;
    }
    R.envoi.envoyeeLe = new Date().toISOString();
    R.statut = 'envoyée';
    sauver(true);
    rendreTout();
    toast('Fiche envoyée à ' + (R.envoi.nom || R.envoi.email), 3000);
  }


  /* Techniciens de la fiche : le destinataire (R.envoi) et les autres techniciens sur
     site (R.envoi.equipe), chacun avec nom, fonction, téléphone et e-mail. Une fiche
     préparée avec l'ancien champ « autres techniciens » (noms séparés par des virgules)
     est reprise en fiches. */
  function equipeFiche(r) {
    r = r || R;
    const e = r.envoi || (r.envoi = {});
    if (!Array.isArray(e.equipe) || (!e.equipe.length && String(e.autres || '').trim())) {
      e.equipe = String(e.autres || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)
        .map(nom => ({ id: uid('t'), nom: nom, fonction: '', tel: '', email: '' }));
      delete e.autres;
    }
    return e.equipe;
  }
  function texteTechnicien(t) {
    const details = [t.fonction, t.site, t.tel].filter(x => x && String(x).trim()).join(' — ');
    return t.nom + (details ? ' (' + details + ')' : '');
  }

  /* ---------- Liste des techniciens du responsable SAV ----------
     « Mes techniciens » : fiche complète de chacun (nom, fonction, site de rattachement,
     téléphone, e-mail), rangée sur cet appareil. Un technicien saisi à la main dans une
     fiche envoyée y entre aussi. Les sites servent à regrouper et filtrer la liste. */
  const CLE_TECHS = 'sav3.techniciensFiches';
  const CHAMPS_TECH = ['fonction', 'site', 'tel', 'email'];
  const cleNom = (n) => String(n || '').trim().toLowerCase();
  function listeTechniciens() {
    const vus = new Set();
    return Store.get(CLE_TECHS, []).filter(x => x && String(x.nom || '').trim()).filter(x => {
      const k = cleNom(x.nom);
      if (vus.has(k)) return false;
      vus.add(k);
      return true;
    }).map(x => ({ nom: String(x.nom).trim(), fonction: x.fonction || '', site: x.site || '', tel: x.tel || '', email: x.email || '', maj: x.maj || '' }));
  }
  /* Sites connus (orthographe de la première saisie ; « blyes » et « Blyes » vont ensemble). */
  function sitesTechniciens(liste) {
    const sites = new Map();
    (liste || listeTechniciens()).forEach(t => {
      const s = String(t.site || '').trim();
      if (s && !sites.has(s.toLowerCase())) sites.set(s.toLowerCase(), s);
    });
    return [...sites.values()].sort((a, b) => a.localeCompare(b, 'fr'));
  }
  /* Techniciens connus : la liste, l'ancienne liste de destinataires (nom + e-mail),
     puis les techniciens BFR de l'import clients (noms seuls). */
  function techniciensConnus() {
    const vus = new Set(), out = [];
    const ajouter = (t) => {
      const k = cleNom(t && t.nom);
      if (!k || vus.has(k)) return;
      vus.add(k);
      out.push({ nom: String(t.nom).trim(), fonction: t.fonction || '', site: t.site || '', tel: t.tel || '', email: t.email || '' });
    };
    listeTechniciens().forEach(ajouter);
    Store.get('sav3.destinatairesFiches', []).forEach(ajouter);     // version précédente : nom + e-mail
    ((Clients.listeTechniciens ? Clients.listeTechniciens() : window.TECHNICIENS_BFR) || []).forEach(ajouter);
    return out;
  }
  /* Technicien d'une fiche envoyée : ajouté à la liste, ou sa fiche complétée (un champ
     vide de la fiche n'efface pas ce que la liste connaît). Le plus récent passe devant. */
  function retenirTechnicien(t) {
    const nom = String((t && t.nom) || '').trim();
    if (!nom) return;
    const l = listeTechniciens();
    const avant = l.find(x => cleNom(x.nom) === cleNom(nom)) || {};
    const fiche = { nom: nom };
    CHAMPS_TECH.forEach(k => { fiche[k] = String(t[k] || '').trim() || avant[k] || ''; });
    const change = !avant.nom || CHAMPS_TECH.some(k => fiche[k] !== (avant[k] || ''));
    fiche.maj = change ? new Date().toISOString() : (avant.maj || '');
    Store.set(CLE_TECHS, [fiche].concat(l.filter(x => cleNom(x.nom) !== cleNom(nom))).slice(0, 300));
  }
  /* Modification depuis « Mes techniciens » : la fiche remplace l'ancienne à sa place
     (ancienNom vide : nouveau technicien, en tête). t null : suppression. */
  function ecrireTechnicien(ancienNom, t) {
    const l = listeTechniciens();
    const i = ancienNom ? l.findIndex(x => cleNom(x.nom) === cleNom(ancienNom)) : -1;
    if (t) t.maj = new Date().toISOString();
    // supprimé ou renommé : l'ancien nom disparaît aussi des autres appareils à la synchro
    if (ancienNom && (!t || cleNom(t.nom) !== cleNom(ancienNom))) noterSuppression('t', cleNom(ancienNom));
    if (!t) { if (i >= 0) l.splice(i, 1); }
    else if (i >= 0) l[i] = t;
    else l.unshift(t);
    return Store.set(CLE_TECHS, l.slice(0, 300));
  }
  /* Choix d'un technicien connu : sa fiche complète remplit le destinataire ou une ligne d'équipe. */
  function remplirTechnicien(cible, t) {
    const dest = cible === 'dest' ? R.envoi : equipeFiche()[+cible];
    if (!dest || !t) return;
    dest.nom = t.nom;
    CHAMPS_TECH.forEach(k => { dest[k] = t[k] || ''; });
    /* Le champ en cours de saisie reçoit d'abord la nouvelle valeur : en redessinant
       l'écran, le navigateur lui envoie un « change » avec ce qu'il contenait. */
    const actif = document.activeElement;
    if (actif && actif.dataset && actif.dataset.k) { actif.value = getPath(R, actif.dataset.k) || ''; actif.blur(); }
    planifier(); rendreTout();
  }
  /* « Mes techniciens » : la liste rangée par site, avec recherche et filtre par site.
     Depuis chaque fiche : « Destinataire » (reçoit la fiche) ou « + Sur site »
     (technicien qui l'accompagne). Le filtre choisi est gardé entre deux ouvertures. */
  const FiltreTechs = { site: '', q: '' };
  function feuilleTechniciens() {
    const SANS = '\u0000sans';
    const sansAccent = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const groupeDe = (t) => String(t.site || '').trim().toLowerCase() || SANS;
    const dansFiche = () => {
      const dest = cleNom(R.envoi && R.envoi.nom);
      const eq = new Set(equipeFiche().map(t => cleNom(t.nom)).filter(Boolean));
      return { dest: dest, eq: eq };
    };
    const aImporter = () => {
      const l = new Set(listeTechniciens().map(t => cleNom(t.nom)));
      return ((Clients.listeTechniciens ? Clients.listeTechniciens() : window.TECHNICIENS_BFR) || [])
        .filter(t => t && String(t.nom || '').trim() && !l.has(cleNom(t.nom)));
    };
    const carte = (t, f) => {
      const k = cleNom(t.nom);
      const estDest = f.dest === k, estEq = f.eq.has(k);
      const details = [t.fonction, t.tel, t.email].filter(Boolean).join(' · ');
      return `<div class="tech-carte${estDest || estEq ? ' choisi' : ''}">
        <div class="tech-info">
          <div class="tech-nom">${esc(t.nom)}</div>
          <div class="tech-detail">${esc(details) || '<em>fonction, téléphone et e-mail à compléter</em>'}</div>
        </div>
        <div class="tech-actions">
          ${estDest ? '<span class="pill tech-etat">destinataire</span>'
            : `<button type="button" class="btn sm or" data-a="tech-dest" data-nom="${esc(t.nom)}">Destinataire</button>`}
          ${estEq ? '<span class="pill tech-etat">sur site</span>'
            : estDest ? '' : `<button type="button" class="btn sm grey" data-a="tech-equipe" data-nom="${esc(t.nom)}">+ Sur site</button>`}
          <button type="button" class="btn sm grey" data-a="tech-modifier" data-nom="${esc(t.nom)}" aria-label="Modifier ${esc(t.nom)}" title="Modifier">${(ICO.pen && ICO.pen(15)) || '✎'}</button>
        </div></div>`;
    };
    const rendreListe = (panneau) => {
      const tous = listeTechniciens();
      const sites = sitesTechniciens(tous);
      const sansSite = tous.filter(t => groupeDe(t) === SANS).length;
      if (FiltreTechs.site && FiltreTechs.site !== SANS && !sites.some(s => s.toLowerCase() === FiltreTechs.site)) FiltreTechs.site = '';
      if (FiltreTechs.site === SANS && !sansSite) FiltreTechs.site = '';
      const q = sansAccent(FiltreTechs.q.trim());
      const visibles = tous.filter(t => (!FiltreTechs.site || groupeDe(t) === FiltreTechs.site) &&
        (!q || sansAccent([t.nom, t.fonction, t.site, t.tel, t.email].join(' ')).indexOf(q) >= 0));
      const f = dansFiche();
      const puce = (val, lib, n) => `<button type="button" class="fm-puce${FiltreTechs.site === val ? ' on' : ''}" data-a="tech-site" data-site="${esc(val)}">${esc(lib)} <small>${n}</small></button>`;
      $('#techSites', panneau).innerHTML = (sites.length || sansSite) && tous.length ? puce('', 'Tous', tous.length) +
        sites.map(s => puce(s.toLowerCase(), s, tous.filter(t => groupeDe(t) === s.toLowerCase()).length)).join('') +
        (sansSite && sites.length ? puce(SANS, 'Sans site', sansSite) : '') : '';
      const groupes = sites.map(s => ({ cle: s.toLowerCase(), titre: s })).concat([{ cle: SANS, titre: sites.length ? 'Sans site' : '' }]);
      const html = groupes.map(g => {
        const ts = visibles.filter(t => groupeDe(t) === g.cle).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
        if (!ts.length) return '';
        return `<div class="tech-groupe">${g.titre ? `<div class="tech-groupe-titre">${esc(g.titre)} <span>${ts.length}</span></div>` : ''}
          ${ts.map(t => carte(t, f)).join('')}</div>`;
      }).join('');
      $('#techListe', panneau).innerHTML = html || (tous.length
        ? '<p class="small">Aucun technicien ne correspond à cette recherche.</p>'
        : `<div class="sticky-note">Votre liste est vide. Ajoutez vos techniciens (nom, fonction, site, téléphone, e-mail) :
            ils vous seront proposés à chaque fiche. Ceux à qui vous envoyez une fiche y entrent aussi.</div>`);
      $('#techCompte', panneau).textContent = tous.length
        ? tous.length + ' technicien' + (tous.length > 1 ? 's' : '') + (sites.length ? ' — ' + sites.length + ' site' + (sites.length > 1 ? 's' : '') : '')
        : 'Aucun technicien pour l\'instant';
      const imp = aImporter();
      const bImp = $('[data-a="tech-importer"]', panneau);
      bImp.hidden = !imp.length;
      bImp.textContent = 'Reprendre les ' + imp.length + ' technicien' + (imp.length > 1 ? 's' : '') + ' du fichier clients';
    };
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Mes techniciens</h3>
      <p class="sub"><span id="techCompte"></span>. Touchez « Destinataire » ou « + Sur site » pour les mettre dans la fiche en cours.</p>
      <div class="field" style="margin-bottom:8px"><input type="search" id="techRech" value="${esc(FiltreTechs.q)}" placeholder="Rechercher un nom, une fonction, un site…" autocomplete="off"></div>
      <div class="fm-puces petites tech-sites" id="techSites"></div>
      <div id="techListe"></div>
      <button type="button" class="btn or wide" style="margin-top:12px" data-a="tech-ajouter">${(ICO.plus && ICO.plus(16)) || '+'} Ajouter un technicien</button>
      <button type="button" class="btn ghost wide" style="margin-top:8px" data-a="tech-importer" hidden></button>
      <button type="button" class="btn grey wide" style="margin-top:8px" data-a="fermer">Fermer</button></div>`, (panneau) => {
      rendreListe(panneau);
      $('#techRech', panneau).addEventListener('input', (e) => { FiltreTechs.q = e.target.value; rendreListe(panneau); });
      panneau.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-a]');
        if (!b) return;
        const a = b.dataset.a;
        const t = b.dataset.nom ? listeTechniciens().find(x => x.nom === b.dataset.nom) : null;
        if (a === 'tech-site') { FiltreTechs.site = b.dataset.site; rendreListe(panneau); }
        else if (a === 'tech-ajouter') feuilleTechnicien(null);
        else if (a === 'tech-modifier' && t) feuilleTechnicien(t);
        else if (a === 'tech-dest' && t) {
          // déjà sur site : il devient le destinataire (et quitte la liste des accompagnants)
          const eq = equipeFiche(), i = eq.findIndex(x => cleNom(x.nom) === cleNom(t.nom));
          if (i >= 0) eq.splice(i, 1);
          remplirTechnicien('dest', t);
          toast(t.nom + ' : destinataire de la fiche');
          rendreListe(panneau);
        } else if (a === 'tech-equipe' && t) {
          const eq = equipeFiche();
          const vide = eq.findIndex(x => !String(x.nom || '').trim());
          const ligne = { id: uid('t'), nom: t.nom, fonction: t.fonction, tel: t.tel, email: t.email, site: t.site };
          if (vide >= 0) eq[vide] = Object.assign(eq[vide], ligne, { id: eq[vide].id || ligne.id }); else eq.push(ligne);
          planifier(); rendreTout();
          toast(t.nom + ' ajouté sur site');
          rendreListe(panneau);
        } else if (a === 'tech-importer') {
          const imp = aImporter();
          const l = listeTechniciens().concat(imp.map(x => ({ nom: String(x.nom).trim(), fonction: x.fonction || '', site: x.site || '', tel: x.tel || '', email: x.email || '' })));
          Store.set(CLE_TECHS, l.slice(0, 300));
          toast(imp.length + ' technicien(s) ajouté(s) : complétez leur fiche (site, téléphone, e-mail)', 4000);
          rendreListe(panneau);
        }
      });
    });
  }

  /* Fiche d'un technicien de la liste : création, modification, suppression. */
  function feuilleTechnicien(t) {
    const nouveau = !t;
    t = t || { nom: '', fonction: '', site: FiltreTechs.site && FiltreTechs.site !== '\u0000sans'
      ? (sitesTechniciens().find(s => s.toLowerCase() === FiltreTechs.site) || '') : '', tel: '', email: '' };
    const sites = sitesTechniciens();
    const champ = (id, label, val, type, ph) => `<div class="field"><label>${esc(label)}</label>
      <input type="${type}" id="${id}" value="${esc(val || '')}" placeholder="${esc(ph)}" autocomplete="off"></div>`;
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>${nouveau ? 'Nouveau technicien' : 'Modifier le technicien'}</h3>
      <p class="sub">Proposé dans chaque fiche ; le site sert à ranger et filtrer votre liste.</p>
      <div class="grid2">${champ('techNom', 'Nom', t.nom, 'text', 'Ex. Thomas BERNARD')}${champ('techFonction', 'Fonction / spécialité', t.fonction, 'text', 'Ex. Automaticien, Mécanicien…')}</div>
      ${champ('techSite', 'Site de rattachement', t.site, 'text', 'Ex. Siège, Site 2, Agence Sud…')}
      ${sites.length ? `<div class="fm-puces petites" style="margin:-4px 0 12px">${sites.map(s =>
        `<button type="button" class="fm-puce${cleNom(s) === cleNom(t.site) ? ' on' : ''}" data-a="tech-choisir-site" data-site="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      <div class="grid2">${champ('techTel', 'Téléphone', t.tel, 'tel', 'Ex. 06 12 34 56 78')}${champ('techEmail', 'E-mail', t.email, 'email', 'prenom.nom@…')}</div>
      <div class="btnrow" style="margin-top:6px">
        <button type="button" class="btn grey" data-a="tech-retour">Annuler</button>
        <button type="button" class="btn or" data-a="tech-enregistrer">Enregistrer</button></div>
      ${nouveau ? '' : `<button type="button" class="btn danger wide" style="margin-top:10px" data-a="tech-supprimer">${(ICO.trash && ICO.trash(14)) || ''} Retirer de ma liste</button>`}
    </div>`, (panneau) => {
      // focus tout de suite (un focus différé volerait la saisie d'un autre champ)
      if (nouveau) { const n = $('#techNom', panneau); if (n) n.focus(); }
      panneau.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-a]');
        if (!b) return;
        const a = b.dataset.a;
        if (a === 'tech-choisir-site') {
          $('#techSite', panneau).value = b.dataset.site;
          $$('[data-a="tech-choisir-site"]', panneau).forEach(x => x.classList.toggle('on', x === b));
        } else if (a === 'tech-retour') feuilleTechniciens();
        else if (a === 'tech-enregistrer') {
          const val = (id) => String($('#' + id, panneau).value || '').trim();
          const fiche = { nom: val('techNom'), fonction: val('techFonction'), site: val('techSite'), tel: val('techTel'), email: val('techEmail') };
          if (!fiche.nom) { toast('Indiquez le nom du technicien'); $('#techNom', panneau).focus(); return; }
          if (fiche.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fiche.email)) { toast('Adresse e-mail incomplète'); $('#techEmail', panneau).focus(); return; }
          // site écrit autrement (« blyes ») : l'orthographe déjà utilisée est reprise
          const meme = sitesTechniciens().find(s => cleNom(s) === cleNom(fiche.site));
          if (meme) fiche.site = meme;
          const doublon = listeTechniciens().find(x => cleNom(x.nom) === cleNom(fiche.nom));
          if (doublon && (nouveau || cleNom(doublon.nom) !== cleNom(t.nom))) { toast(fiche.nom + ' est déjà dans votre liste', 3000); return; }
          if (!ecrireTechnicien(nouveau ? '' : t.nom, fiche)) { toast('Mémoire de l\'appareil pleine : technicien non enregistré', 4000); return; }
          // le technicien est déjà dans la fiche en cours : sa fiche y est mise à jour
          if (!nouveau) {
            [R.envoi].concat(equipeFiche()).forEach(x => {
              if (x && cleNom(x.nom) === cleNom(t.nom)) { x.nom = fiche.nom; CHAMPS_TECH.forEach(k => { x[k] = fiche[k]; }); }
            });
            planifier(); rendreTout();
          }
          toast(nouveau ? fiche.nom + ' ajouté à votre liste' : 'Fiche de ' + fiche.nom + ' enregistrée');
          feuilleTechniciens();
        } else if (a === 'tech-supprimer') {
          if (!(await Dialogue.confirmer('Retirer ' + t.nom + ' de votre liste ? Les fiches déjà préparées ne changent pas.', { ok: 'Retirer', danger: true }))) return;
          ecrireTechnicien(t.nom, null);
          toast(t.nom + ' retiré de votre liste');
          feuilleTechniciens();
        }
      });
    });
  }

  /* Propositions sous les champs « Nom » des techniciens (écran du responsable SAV). */
  function brancherSuggestionsTechniciens() {
    const sansAccent = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const boite = (champ) => {
      let b = champ.nextElementSibling;
      if (!b || !b.classList.contains('sugg-champ')) {
        b = document.createElement('div');
        b.className = 'suggestions sugg-champ';
        b.hidden = true;
        champ.insertAdjacentElement('afterend', b);
      }
      return b;
    };
    const fermer = (champ) => { const b = boite(champ); b.hidden = true; b.innerHTML = ''; };
    const majSugg = (champ) => {
      const q = sansAccent(champ.value.trim());
      // les techniciens déjà dans la fiche (destinataire, autres lignes) ne sont pas reproposés
      const cible = champ.dataset.techSugg;
      const pris = new Set([cible === 'dest' ? '' : String(R.envoi.nom || '')].concat(
        equipeFiche().filter((t, k) => String(k) !== cible).map(t => String(t.nom || ''))).map(n => n.trim().toLowerCase()).filter(Boolean));
      // les premières lettres du nom, ou du site (« bly » : les techniciens de Blyes)
      const liste = techniciensConnus().filter(t => !pris.has(t.nom.toLowerCase()) &&
        (!q || sansAccent(t.nom).indexOf(q) >= 0 || sansAccent(t.site).indexOf(q) === 0) && t.nom !== champ.value.trim()).slice(0, 8);
      const b = boite(champ);
      if (!liste.length) { fermer(champ); return; }
      b.hidden = false;
      b.innerHTML = liste.map(t => `<button type="button" class="suggestion" data-tech-nom="${esc(t.nom)}">
        <span class="sug-nom">${esc(t.nom)}${t.site ? ` <span class="tech-site-pill">${esc(t.site)}</span>` : ''}</span>
        <span class="sug-detail">${esc([t.fonction, t.tel, t.email].filter(Boolean).join(' · ')) || 'Technicien BFR'}</span></button>`).join('');
    };
    const estChamp = (el) => !!(el && el.matches && el.matches('#zoneEvenements input[data-tech-sugg]'));
    document.addEventListener('focusin', (e) => { if (estChamp(e.target)) majSugg(e.target); });
    document.addEventListener('input', (e) => { if (estChamp(e.target)) majSugg(e.target); });
    document.addEventListener('focusout', (e) => {
      if (!estChamp(e.target)) return;
      const c = e.target;
      setTimeout(() => { if (document.activeElement !== c && c.isConnected) fermer(c); }, 250);
    });
    // le champ garde le focus pendant qu'on touche une proposition
    document.addEventListener('mousedown', (e) => { if (e.target.closest('[data-tech-nom]')) e.preventDefault(); });
    document.addEventListener('click', (e) => {
      const sug = e.target.closest('[data-tech-nom]');
      if (!sug) return;
      const champ = sug.closest('.sugg-champ') && sug.closest('.sugg-champ').previousElementSibling;
      if (champ) remplirTechnicien(champ.dataset.techSugg, techniciensConnus().find(x => x.nom === sug.dataset.techNom));
    });
  }

  /* Ce qui manque à la fiche, mis à jour pendant la saisie (sans redessiner l'écran). */
  function majManqueFiche() {
    const el = $('#ficheManque');
    if (!el) return;
    const m = manquesFiche();
    el.hidden = !m.length;
    el.innerHTML = 'À renseigner : <strong>' + esc(m.join(', ')) + '</strong>';
  }

  function rendreFicheRSAV() {
    preparerLienFiche();
    const zone = $('#zoneEvenements');
    const zc = $('#zoneCloture');
    if (zc) zc.innerHTML = '';
    if (!zone) return;
    const e = R.envoi || (R.envoi = { nom: '', fonction: '', tel: '', email: '', equipe: [], consignes: '', envoyeeLe: '' });
    const equipe = equipeFiche();
    const pcs = R.pieces || [];
    const connus = techniciensConnus().filter(t => t.email).slice(0, 8);
    const nbListe = listeTechniciens().length;
    const sites = sitesTechniciens();
    /* Fiche complète d'un technicien : nom (avec propositions), fonction, téléphone, e-mail. */
    const champsTech = (base, t, cible) => `
        <div class="grid2">
          <div class="field"><label>Nom</label>
            <input type="text" data-k="${base}.nom" data-tech-sugg="${cible}" value="${esc(t.nom || '')}" placeholder="Ex. Thomas BERNARD" autocomplete="off"></div>
          <div class="field"><label>Fonction / spécialité</label>
            <input type="text" data-k="${base}.fonction" value="${esc(t.fonction || '')}" placeholder="Ex. Automaticien, Mécanicien…" autocomplete="off"></div>
        </div>
        <div class="grid2">
          <div class="field"><label>Téléphone</label>
            <input type="tel" data-k="${base}.tel" value="${esc(t.tel || '')}" placeholder="Ex. 06 12 34 56 78" autocomplete="off"></div>
          <div class="field"><label>E-mail</label>
            <input type="email" data-k="${base}.email" value="${esc(t.email || '')}" placeholder="prenom.nom@…" autocomplete="off"></div>
        </div>
        <div class="grid2">
          <div class="field"><label>Site de rattachement</label>
            <input type="text" data-k="${base}.site" value="${esc(t.site || '')}" placeholder="${esc(sites.length ? 'Ex. ' + sites.slice(0, 2).join(', ') : 'Ex. Siège, Site 2, Agence Sud…')}" autocomplete="off"></div>
        </div>`;
    const manque = manquesFiche();
    const adresse = Fiche.adresseApp();
    zone.innerHTML = `
      <div class="card" id="cardPieces">
        <h2>Pièces à emporter ${pcs.length ? `<span class="pill">${pcs.length} pièce${pcs.length > 1 ? 's' : ''}</span>` : ''}</h2>
        <p class="hint">Le technicien les retrouve dans son intervention et indique sur place si chacune reste chez le client
          ou revient : seules les pièces laissées sur site figurent dans son rapport.</p>
        ${rendreTableauPieces()}
        <button type="button" class="btn sm grey" data-a="ajouter-piece" style="margin-top:8px">${(ICO.plus && ICO.plus(14)) || '+'} Ajouter une pièce à emporter</button>
      </div>

      <div class="card">
        <h2>Techniciens <button type="button" class="btn sm grey" data-a="fiche-liste-tech">${(ICO.users && ICO.users(14)) || ''} Ma liste${nbListe ? ' (' + nbListe + ')' : ''}</button></h2>
        <div class="fiche-tech principal">
          <div class="fiche-tech-titre">Technicien destinataire <small>reçoit la fiche par e-mail</small></div>
          ${connus.length ? `<div class="fm-puces petites" style="margin-bottom:10px">${connus.map(d =>
            `<button type="button" class="fm-puce${d.nom === e.nom ? ' on' : ''}" data-a="fiche-destinataire" data-nom="${esc(d.nom)}">${esc(d.nom)}</button>`).join('')}</div>` : ''}
          ${champsTech('envoi', e, 'dest')}
        </div>
        ${equipe.map((t, i) => `<div class="fiche-tech">
          <div class="fiche-tech-titre">Technicien ${i + 2} sur site
            <button type="button" class="btn sm danger" data-a="fiche-retirer-tech" data-i="${i}">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button></div>
          ${champsTech('envoi.equipe.' + i, t, i)}
        </div>`).join('')}
        <button type="button" class="btn sm grey" data-a="fiche-ajouter-tech">${(ICO.plus && ICO.plus(14)) || '+'} Ajouter un technicien sur site</button>
        <p class="small" style="margin-top:6px">Les techniciens qui ont un e-mail reçoivent la fiche en copie : chacun peut l'ouvrir dans son application.
          Votre liste (<strong>Ma liste</strong>, rangée par site) est proposée dès les premières lettres du nom ou du site ;
          un technicien saisi ici y entre à l'envoi de la fiche.</p>
        <div class="field fiche-copies" style="margin-top:12px"><label>Autres destinataires en copie (facultatif)</label>
          <input type="text" data-k="envoi.copies" value="${esc(e.copies || '')}" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="Ex. commercial@societe.fr, atelier@client.fr">
          <label class="agreement" style="margin-top:8px"><input type="checkbox" data-kb="envoi.copiesRapport"${e.copiesRapport ? ' checked' : ''}>
            <span>Les mettre aussi en copie du rapport du technicien</span></label>
          <p class="small">Ils reçoivent l'e-mail de la fiche, sans être techniciens sur site ni figurer dans le compte rendu.</p></div>
        <div class="field" style="margin-top:12px"><label>Consignes pour le technicien</label>
          <textarea data-k="envoi.consignes" rows="4" spellcheck="true" lang="fr" placeholder="Ex. Accès par le quai 3, badge à l'accueil. EPI : chaussures de sécurité, charlotte. Appeler M. Rivière en arrivant.">${esc(e.consignes)}</textarea>
          <button type="button" class="btn-corriger" data-a="corriger-champ" data-cible="envoi.consignes">${(ICO.check && ICO.check(13)) || '✓'} Corriger</button></div>
      </div>

      <div class="card">
        <h2>Envoyer la fiche ${e.envoyeeLe ? '<span class="pill" style="background:#dcfce7;color:#166534">envoyée</span>' : ''}</h2>
        <p class="hint">Le technicien reçoit un e-mail avec un lien : en le touchant, son application crée l'intervention
          avec toutes ces informations. La fiche voyage dans le lien lui-même : elle n'est déposée sur aucun serveur.</p>
        <div class="sticky-note" id="ficheManque" style="margin-bottom:10px"${manque.length ? '' : ' hidden'}>À renseigner : <strong>${esc(manque.join(', '))}</strong></div>
        ${adresse ? '' : `<div class="sticky-note" style="margin-bottom:10px;border-color:#f59e0b;background:#fffbeb">
            Adresse de l'application à indiquer dans <strong>Réglages → Rôle</strong> (par exemple l'adresse GitHub Pages de l'appli) :
            sans elle, le lien ne peut pas être fabriqué.</div>`}
        <button class="btn or wide" data-a="fiche-envoyer">${(ICO.mail && ICO.mail(18)) || ''} Envoyer par e-mail</button>
        <div class="btnrow" style="margin-top:8px">
          <button class="btn ghost" data-a="fiche-copier-lien">${(ICO.copy && ICO.copy(16)) || ''} Copier le lien</button>
          <button class="btn ghost" data-a="fiche-copier-message">${(ICO.copy && ICO.copy(16)) || ''} Copier le message</button>
          ${navigator.share ? `<button class="btn ghost" data-a="fiche-partager">${(ICO.send && ICO.send(16)) || ''} Partager</button>` : ''}
        </div>
        <div class="field fiche-lien" hidden style="margin-top:10px"><label>Lien de la fiche</label>
          <input type="text" id="ficheLien" readonly></div>
        ${e.envoyeeLe ? `<p class="small" style="margin-top:8px">Envoyée le ${esc(Report.frDate(e.envoyeeLe.slice(0, 10)))} à ${esc(Report.heureFr(e.envoyeeLe))}
          à <strong>${esc(e.nom || e.email)}</strong>. Une modification ? Renvoyez simplement la fiche.</p>` : ''}
        <button class="btn grey wide" style="margin-top:10px" data-a="fiche-nouvelle">${(ICO.plus && ICO.plus(16)) || ''} Préparer une nouvelle fiche</button>
      </div>`;
  }

  function nouvelleFiche(sansQuestion) {
    const faire = () => {
      sauver(true);
      R = nouvelleIntervention();
      R.typeIntervention = 'sav';
      ecrireRapportLocal();
      rendreTout();
      window.scrollTo(0, 0);
      toast('Nouvelle fiche d\'intervention');
    };
    if (sansQuestion || rapportVierge(R)) { faire(); return; }
    Dialogue.confirmer('Préparer une nouvelle fiche ? La fiche en cours reste dans « Fiches préparées ».', { ok: 'Nouvelle fiche' })
      .then(oui => { if (oui) faire(); });
  }

  function feuilleFichesPreparees() {
    const liste = Store.get(K.rapports, []).filter(r => r && r.id);
    const carte = (r) => {
      const ms = (r.machines || []).filter(m => m && (m.designation || m.serie));
      const env = r.envoi || {};
      return `<div class="menu-item" style="flex-direction:column;align-items:stretch;gap:6px">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <strong>${r.numeroIntervention ? 'N° ' + esc(r.numeroIntervention) + ' — ' : ''}${esc((r.client && r.client.nom) || 'client ?')}</strong>
          <span class="pill">${env.envoyeeLe ? 'envoyée' : 'brouillon'}</span></div>
        <div class="small">${r.date ? 'Prévue le ' + esc(Report.frDate(r.date)) : 'Date non fixée'}${ms.length ? ' • ' + esc(ms.map(m => m.designation || m.serie).join(', ')) : ''}
          ${env.nom ? ' • pour ' + esc(env.nom) : ''}${(r.pieces || []).length ? ' • ' + r.pieces.length + ' pièce(s)' : ''}${r.id === R.id ? ' • <strong>en cours</strong>' : ''}</div>
        <div class="btnrow"><button class="btn sm grey" data-ouvrir="${esc(r.id)}">Rouvrir</button>
          <button class="btn sm danger" data-suppr="${esc(r.id)}">Supprimer</button></div></div>`;
    };
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Fiches préparées</h3>
      <p class="sub">${liste.length} fiche(s) sur cet appareil. Rouvrir une fiche permet de la modifier et de la renvoyer.</p>
      <div id="fichesListe">${liste.map(carte).join('') || '<p class="small">Aucune fiche préparée.</p>'}</div>
      <button class="btn grey wide" data-a="fermer">Fermer</button></div>`, (panneau) => {
      panneau.addEventListener('click', async (ev) => {
        const ouv = ev.target.closest('[data-ouvrir]'), sup = ev.target.closest('[data-suppr]');
        if (ouv) {
          const r = Store.get(K.rapports, []).find(x => x && x.id === ouv.dataset.ouvrir);
          if (!r) return;
          sauver(true);
          R = fusion(nouvelleIntervention(), r);
          ecrireRapportLocal();
          panneau.closest('.sheet').remove();
          rendreTout();
          toast('Fiche rouverte');
        } else if (sup) {
          const id = sup.dataset.suppr;
          if (id === R.id) { toast('C\'est la fiche en cours : préparez d\'abord une nouvelle fiche', 3500); return; }
          if (!(await Dialogue.confirmer('Supprimer cette fiche préparée ?', { ok: 'Supprimer', danger: true }))) return;
          Store.set(K.rapports, Store.get(K.rapports, []).filter(x => x && x.id !== id));
          noterSuppression('f', id);
          panneau.closest('.sheet').remove();
          feuilleFichesPreparees();
        }
      });
    });
  }

  /* ---------- Technicien : réception d'une fiche ---------- */
  function estIPhoneNavigateur() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let installe = navigator.standalone === true;
    try { installe = installe || window.matchMedia('(display-mode: standalone)').matches; } catch (_) {}
    return ios && !installe;
  }

  /* Lien ouvert (#fiche=…) : la fiche est mise de côté (elle survit à un rechargement),
     l'adresse est nettoyée, puis la fiche est présentée au technicien. */
  async function recevoirFicheDepuisAdresse() {
    const code = Fiche.codeDans(location.hash);
    if (!code) {
      /* Fiche reçue il y a moins de 2 minutes : l'application a pu se recharger juste
         après l'ouverture du lien (installation ou mise à jour) ; on la représente. */
      const recente = !RSAV && Fiche.recues().find(x => Date.now() - new Date(x.recueLe).getTime() < 120000 && !x.vue);
      if (recente && !document.querySelector('.sheet, .assistant')) {
        Fiche.garder(Object.assign({}, recente.fiche), true);
        feuilleFicheRecue(recente.fiche);
      }
      return;
    }
    let f = null;
    try { f = await Fiche.decoder(code); } catch (e) { f = null; }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
    if (!f) { toast('Lien de fiche illisible : demandez au responsable SAV de le renvoyer', 4500); return; }
    if (!Fiche.dejaCreee(f.id)) Fiche.garder(f);
    if (RSAV) {
      toast('Cet appareil est réglé en « Responsable SAV » : passez en « Technicien » (Réglages) pour ouvrir la fiche.', 5000);
      return;
    }
    rendreTout();
    feuilleFicheRecue(f);
  }

  function blocFichesRecues() {
    if (RSAV) return '';
    const l = Fiche.recues();
    if (!l.length) return '';
    return l.map(x => {
      const f = x.fiche, ms = (f.machines || []).map(m => m.designation || m.serie).filter(Boolean);
      return `<div class="card fiche-recue-carte">
        <div class="fiche-recue-tete">${(ICO.mail && ICO.mail(18)) || '📨'} <strong>Fiche d'intervention reçue</strong></div>
        <p class="small" style="margin:4px 0 8px">${f.numero ? 'N° ' + esc(f.numero) + ' — ' : ''}${esc(f.client.nom || 'Client')}${ms.length ? ' — ' + esc(ms.join(', ')) : ''}${f.date ? ' — prévue le ' + esc(Report.frDate(f.date)) : ''}
          ${f.par && f.par.nom ? '<br>Préparée par ' + esc(f.par.nom) : ''}</p>
        <div class="btnrow"><button class="btn sm or" data-a="fiche-voir" data-id="${esc(f.id)}">Voir et créer l'intervention</button>
          <button class="btn sm grey" data-a="fiche-ignorer" data-id="${esc(f.id)}">Ignorer</button></div>
      </div>`;
    }).join('');
  }

  function feuilleFicheRecue(f) {
    const c = f.client || {};
    const deja = Fiche.dejaCreee(f.id);
    const type = Report.TYPES_INTERVENTION[f.type];
    const ligne = (lib, val) => val ? `<div><span>${esc(lib)}</span><strong>${esc(val)}</strong></div>` : '';
    const gens = personnesFiche(f);
    const moiDefaut = gens.length ? moiDansFiche(f) : -1;
    let moiChoisi = moiDefaut;
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Fiche d'intervention reçue</h3>
      <p class="sub">${f.par && f.par.nom ? 'Préparée par ' + esc(f.par.nom) + (f.par.fonction ? ' (' + esc(f.par.fonction) + ')' : '') : 'Préparée par le SAV'}${f.cree ? ' le ' + esc(Report.frDate(f.cree.slice(0, 10))) + ' à ' + esc(Report.heureFr(f.cree)) : ''}</p>
      ${deja ? `<div class="sticky-note" style="margin-bottom:10px;border-color:#f59e0b;background:#fffbeb">Cette fiche a déjà servi à créer
        l'intervention <strong>N° ${esc(deja.numero || '—')}</strong>${deja.id === R.id ? ' (celle en cours)' : ' (Menu → Rapports enregistrés)'}.</div>` : ''}
      <div class="card"><div class="recap">
        ${ligne('N° d\'intervention', f.numero)}${ligne('Client', c.nom)}${ligne('Lieu', c.lieu)}${ligne('Adresse', c.adresse)}
        ${ligne('Contact', [c.contact, c.fonction ? '(' + c.fonction + ')' : '', c.tel].filter(Boolean).join(' '))}
        ${(f.machines || []).map(m => ligne('Machine', [m.designation, m.modele].filter(Boolean).join(' ') + (m.serie ? ' — N° ' + m.serie : ''))).join('')}
        ${ligne('Date prévue', f.date ? Report.frDate(f.date) : '')}${ligne('Type', type ? type.libelle : '')}${ligne('Objet', f.objet)}
        ${ligne('Technicien', f.pour && f.pour.nom ? texteTechnicien(f.pour) : '')}
        ${(f.techniciens || []).map(t => ligne('Avec', texteTechnicien(t))).join('')}
        ${ligne('Langue du rapport', f.langue && typeof I18N !== 'undefined' ? 'français + ' + I18N.natif(f.langue) : '')}
        ${ligne('Copie du rapport à', (f.copiesRapport || []).join(', '))}
      </div></div>
      ${gens.length ? `<div class="card fiche-moi"><h2>Vous êtes</h2>
        <div class="fm-puces">${gens.map((t, k) => `<button type="button" class="fm-puce${k === moiDefaut ? ' on' : ''}" data-moi="${k}">${esc(t.nom)}</button>`).join('')}
          <button type="button" class="fm-puce${moiDefaut < 0 ? ' on' : ''}" data-moi="-1">Quelqu'un d'autre</button></div>
        <p class="small">Les autres personnes de la fiche seront vos collègues sur site.</p></div>` : ''}
      ${(f.pieces || []).length ? `<div class="card"><h2>Pièces à emporter</h2>
        <ul class="fiche-pieces">${f.pieces.map(p => `<li><strong>${esc(p.quantite || 1)} ×</strong> ${esc(p.denomination || '')}${p.reference ? ' <span class="small">réf. ' + esc(p.reference) + '</span>' : ''}</li>`).join('')}</ul></div>` : ''}
      ${f.consignes ? `<div class="sticky-note fiche-consignes"><strong>Consignes</strong><br>${esc(f.consignes).replace(/\n/g, '<br>')}</div>` : ''}
      ${estIPhoneNavigateur() ? `<div class="sticky-note" style="margin-top:10px">Vous utilisez l'application installée sur l'écran d'accueil ?
        Copiez la fiche, puis dans l'application : <strong>Menu → Recevoir une fiche</strong>.
        <div class="btnrow" style="margin-top:8px"><button class="btn sm grey" data-a="fiche-copier">Copier la fiche</button></div></div>` : ''}
      <div class="btnrow" style="margin-top:12px">
        <button class="btn grey" data-a="fermer">Plus tard</button>
        <button class="btn or" data-a="fiche-creer">${deja ? 'Créer une autre intervention' : 'Créer l\'intervention'}</button>
      </div></div>`, (panneau) => {
      panneau.addEventListener('click', async (ev) => {
        if (ev.target.closest('[data-a="fiche-copier"]')) {
          // code d'origine de la fiche : copie immédiate, dans le toucher (exigé par l'iPhone)
          const code = f._code || await Fiche.encoder(f);
          const base = Fiche.adresseApp() || (location.origin + location.pathname);
          const ok = await ecrirePressePapier(base + '#fiche=' + code);
          toast(ok ? 'Fiche copiée : collez-la dans l\'application (Menu → Recevoir une fiche)' : 'Copie impossible', 4000);
          return;
        }
        const bMoi = ev.target.closest('[data-moi]');
        if (bMoi) {
          moiChoisi = +bMoi.dataset.moi;
          $$('[data-moi]', panneau).forEach(x => x.classList.toggle('on', x === bMoi));
          return;
        }
        if (!ev.target.closest('[data-a="fiche-creer"]')) return;
        panneau.closest('.sheet').remove();
        await creerDepuisFiche(f, moiChoisi);
      });
    });
  }

  /* Nouvelle intervention pré-remplie avec la fiche ; l'intervention en cours est
     conservée dans l'historique. */
  /* Personnes nommées dans la fiche : le destinataire d'abord, puis les techniciens sur site. */
  function personnesFiche(f) {
    return [f.pour || {}].concat(f.techniciens || []).filter(t => t && String(t.nom || '').trim());
  }
  /* Qui ouvre la fiche ? Celui dont le nom, l'e-mail ou le téléphone correspond à « Mes
     informations » ; sinon le destinataire (la fiche lui est adressée). */
  function moiDansFiche(f) {
    const moi = { nom: Report.nomComplet(S.technicien), email: S.technicien.email, tel: S.technicien.tel };
    const i = personnesFiche(f).findIndex(t => Report.memePersonne(t, moi));
    return i >= 0 ? i : 0;
  }
  /* « Thomas BERNARD » → prénom Thomas, nom BERNARD (le nom est en capitales) ;
     sans capitales : le premier mot est le prénom. */
  function decouperNom(n) {
    const mots = String(n || '').trim().split(/\s+/).filter(Boolean);
    const maj = mots.filter(m => m.length > 1 && m === m.toUpperCase() && /[A-ZÀ-Ý]/.test(m));
    if (maj.length && maj.length < mots.length) return { prenom: mots.filter(m => maj.indexOf(m) < 0).join(' '), nom: maj.join(' ') };
    return { prenom: mots[0] || '', nom: mots.slice(1).join(' ') };
  }

  async function creerDepuisFiche(f, moiIdx) {
    const dejaFaite = !!Fiche.dejaCreee(f.id);
    if (!rapportVierge(R)) {
      const enCours = R.chrono && R.chrono.debut && !R.chrono.fin;
      const q = enCours
        ? 'L\'intervention N° ' + (R.numero || '—') + ' est en cours. Elle sera conservée dans l\'historique. Créer l\'intervention de la fiche ?'
        : 'L\'intervention N° ' + (R.numero || '—') + ' reste dans l\'historique. Créer l\'intervention de la fiche ?';
      if (!(await Dialogue.confirmer(q, { ok: 'Créer' }))) return;
      sauver(true);
    }
    const gens = personnesFiche(f);
    if (typeof moiIdx !== 'number') moiIdx = moiDansFiche(f);
    const moiFiche = moiIdx >= 0 ? gens[moiIdx] : null;
    /* « Mes informations » pas encore remplies : elles le sont avec la fiche de la
       personne choisie (à vérifier dans la fenêtre qui s'ouvre ensuite). */
    let prerempli = false;
    if (moiFiche && !Report.nomComplet(S.technicien)) {
      const dn = decouperNom(moiFiche.nom);
      S.technicien.prenom = dn.prenom; S.technicien.nom = dn.nom;
      ['fonction', 'tel', 'email'].forEach(k => { if (moiFiche[k] && !S.technicien[k]) S.technicien[k] = moiFiche[k]; });
      Store.set(K.settings, S);
      prerempli = true;
    }
    const c = f.client || {};
    const r = nouvelleIntervention();
    r.numeroAuto = true;
    /* N° d'intervention donné par le responsable SAV : c'est le numéro du rapport.
       Une seconde intervention créée depuis la même fiche prend « -2 », « -3 »… */
    if (f.numero) {
      const pris = new Set(Store.get(K.rapports, []).concat([R]).filter(x => x && x.numero).map(x => String(x.numero).toLowerCase()));
      let n = f.numero, k = 1;
      while (pris.has(n.toLowerCase())) n = f.numero + '-' + (++k);
      r.numero = n;
      r.numeroAuto = false;
    }
    r.typeIntervention = Report.TYPES_INTERVENTION[f.type] ? f.type : 'sav';
    r.date = (f.date && f.date >= todayISO()) ? f.date : todayISO();
    r.objet = f.objet || '';
    ['nom', 'reference', 'numeroClient', 'contact', 'fonction', 'tel', 'email', 'adresse', 'lieu'].forEach(k => { r.client[k] = c[k] || ''; });
    // logo et langue du client : ceux de l'annuaire de ce téléphone
    const local = (c.nom && Clients.parNom) ? Clients.parNom(c.nom, c.contact) : null;
    if (local && local.logo) r.client.logo = local.logo;
    if (local && local.langue) r.client.langue = local.langue;
    if (f.langue) { r.langue = { active: true, code: f.langue }; r.client.langue = f.langue; }
    const ms = (f.machines || []).filter(m => m && (m.designation || m.modele || m.serie));
    if (ms.length) r.machines = ms.map(m => ({ id: uid('m'), designation: m.designation || '', modele: m.modele || '', serie: m.serie || '' }));
    r.machine.designation = r.machines[0].designation; r.machine.modele = r.machines[0].modele; r.machine.serie = r.machines[0].serie;
    /* Collègues sur site : les personnes de la fiche, sauf moi (celle choisie à
       l'ouverture, et quiconque a mon nom, mon e-mail ou mon téléphone). Un collègue en
       copie de l'e-mail ouvre la même fiche : le destinataire devient son collègue. */
    const moi = { nom: Report.nomComplet(S.technicien), email: S.technicien.email, tel: S.technicien.tel };
    const pris = [];
    gens.forEach((t, k) => {
      const n = String(t.nom).trim();
      if (k === moiIdx || Report.memePersonne(t, moi) || pris.some(x => Report.memePersonne(x, t))) return;
      pris.push(t);
      r.techniciens.push({ id: uid('t'), nom: n, fonction: t.fonction || 'Technicien SAV', tel: t.tel || '', email: t.email || '', principal: false });
    });
    r.pieces = (f.pieces || []).map(p => {
      const m = r.machines.find(x => p.machineSerie && x.serie === p.machineSerie) ||
        r.machines.find(x => p.machineNom && (x.designation === p.machineNom || x.modele === p.machineNom));
      const q = parseInt(p.quantite, 10) || 1;
      return { id: uid('p'), denomination: p.denomination || '', reference: p.reference || '', quantite: q, quantitePrevue: q,
        photo: null, machineId: m ? m.id : '', machineSerie: p.machineSerie || '', machineNom: p.machineNom || '',
        prevue: true, statut: '' };
    });
    // copies du rapport demandées par le SAV : en Cc de l'e-mail du rapport, absentes du compte rendu
    if ((f.copiesRapport || []).length) r.copies = f.copiesRapport.join(', ');
    r.fiche = { id: f.id, numero: f.numero || '', par: f.par || {}, cree: f.cree || '', consignes: f.consignes || '', datePrevue: f.date || '',
      recueLe: new Date().toISOString() };
    // créée exprès en plus d'une intervention déjà faite pour cette fiche : jamais un « doublon »
    if (dejaFaite) r.fiche.suite = true;
    R = r;
    Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
    ecrireRapportLocal();
    Fiche.oublier(f.id);
    sauver(true);
    rendreTout();
    // état de départ : tant que rien n'est saisi, la synchro la reconnaît « telle que reçue »
    R.fiche.empreinte0 = empreinteSaisie(R);
    sauver(true);
    window.scrollTo(0, 0);
    toast('Intervention créée depuis la fiche — N° ' + R.numero, 3500);
    if (prerempli || !Report.nomComplet(S.technicien)) setTimeout(() => feuilleIdentite(true), 600);
  }

  /* Menu → Recevoir une fiche : coller le lien reçu (iPhone, application installée). */
  function feuilleCollerFiche() {
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Recevoir une fiche</h3>
      <p class="sub">Collez le lien de la fiche reçu par e-mail (ou le message entier).</p>
      <div class="field"><textarea id="ficheColle" rows="4" placeholder="https://…#fiche=…"></textarea></div>
      <div class="btnrow">
        ${navigator.clipboard && navigator.clipboard.readText ? '<button class="btn grey" data-a="fiche-coller">Coller</button>' : ''}
        <button class="btn or" data-a="fiche-lire">Ouvrir la fiche</button></div>
      <button class="btn grey wide" style="margin-top:10px" data-a="fermer">Fermer</button></div>`, (panneau) => {
      panneau.addEventListener('click', async (ev) => {
        const champ = $('#ficheColle', panneau);
        if (ev.target.closest('[data-a="fiche-coller"]')) {
          try { champ.value = await navigator.clipboard.readText(); } catch (_) { toast('Collez le lien à la main (appui long dans le champ)'); }
          return;
        }
        if (!ev.target.closest('[data-a="fiche-lire"]')) return;
        let f = null;
        try { f = await Fiche.decoder(champ.value); } catch (_) { f = null; }
        if (!f) { toast('Aucune fiche lisible dans ce texte : vérifiez que le lien est complet', 4000); return; }
        if (!Fiche.dejaCreee(f.id)) Fiche.garder(f);
        rendreTout();
        feuilleFicheRecue(f);
      });
    });
  }

  function feuilleMenu() {
    const liste = Store.get(K.rapports, []);
    const ver = (typeof window !== 'undefined' && window.SAV_VERSION) || 'locale';
    const dateVer = (typeof window !== 'undefined' && window.SAV_DATE) || '25/09/2026';
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Menu</h3>
      <p class="sub">${RSAV ? 'Responsable SAV — fiche' : 'Rapport N° ' + esc(R.numero || '—')} — ${esc(R.client.nom || 'client non renseigné')}</p>
      ${RSAV ? `
      <button class="menu-item" data-a="nouveau"><span class="ico">${(ICO.plus && ICO.plus(18)) || ''}</span><span>Nouvelle fiche d'intervention<small>La fiche en cours reste dans les fiches préparées</small></span></button>
      <button class="menu-item" data-a="historique"><span class="ico">${(ICO.folder && ICO.folder(18)) || ''}</span><span>Fiches préparées (${liste.length})<small>Rouvrir, modifier, renvoyer</small></span></button>
      <button class="menu-item" data-a="techniciens"><span class="ico">${(ICO.users && ICO.users(18)) || ''}</span><span>Mes techniciens (${listeTechniciens().length})<small>Votre liste, rangée par site : ajouter, modifier, retirer</small></span></button>
      <button class="menu-item" data-a="synchro"><span class="ico">${(ICO.sync && ICO.sync(18)) || ''}</span><span>Synchroniser PC ⇄ téléphone<small>${esc(texteDerniereSynchro())}</small></span></button>
      <button class="menu-item" data-a="export"><span class="ico">${(ICO.package && ICO.package(18)) || ''}</span><span>Exporter la sauvegarde (JSON)<small>Fiches préparées, techniciens, annuaire, réglages</small></span></button>
      <button class="menu-item" data-a="import"><span class="ico">${(ICO.download && ICO.download(18)) || ''}</span><span>Importer une sauvegarde</span></button>
      <button class="menu-item" data-a="identite"><span class="ico">${(ICO.user && ICO.user(18)) || ''}</span><span>Mes informations<small>${esc(Report.nomComplet(S.technicien) || 'nom, téléphone, e-mail à renseigner')}</small></span></button>
      <button class="menu-item" data-a="annuaire"><span class="ico">${(ICO.users && ICO.users(18)) || ''}</span><span>Annuaire clients<small>Consulter, modifier ou ajouter un client</small></span></button>
      <button class="menu-item" data-a="reglages"><span class="ico">${(ICO.gear && ICO.gear(18)) || ''}</span><span>Réglages<small>Rôle, adresse de l'application, société</small></span></button>
      <button class="menu-item" data-a="actualiser"><span class="ico">${(ICO.clock && ICO.clock(18)) || ''}</span><span>Actualiser l'application<small>Vider le cache et forcer la dernière version</small></span></button>
      <button class="menu-item" data-a="aide"><span class="ico">${(ICO.help && ICO.help(18)) || ''}</span><span>Mode d'emploi</span></button>
      ` : `
      <button class="menu-item" data-a="signer"><span class="ico">${(ICO.signature && ICO.signature(18)) || ''}</span><span>Faire signer le client<small>${R.signatureClient && R.signatureClient.dataUrl ? 'Signé par ' + esc(R.signatureClient.nom || 'le client') : 'Signature tactile sur écran'}</small></span></button>
      <button class="menu-item" data-a="soumettre"><span class="ico">${(ICO.send && ICO.send(18)) || ''}</span><span>Soumettre le rapport<small>Transmission PDF par e-mail</small></span></button>
      <button class="menu-item" data-a="identite"><span class="ico">${(ICO.user && ICO.user(18)) || ''}</span><span>Mes informations<small>${esc(Report.nomComplet(S.technicien) || 'nom, téléphone, e-mail à renseigner')}</small></span></button>
      <button class="menu-item" data-a="annuaire"><span class="ico">${(ICO.users && ICO.users(18)) || (ICO.user && ICO.user(18)) || ''}</span><span>Annuaire clients<small>Consulter, modifier ou ajouter un client hors intervention</small></span></button>
      <button class="menu-item" data-a="sms-arrivee"><span class="ico">${(ICO.sms && ICO.sms(18)) || ''}</span><span>Prévenir le contact par SMS<small>Annoncer votre arrivée sur site au contact client</small></span></button>
      <button class="menu-item" data-a="icones"><span class="ico">${(ICO.palette && ICO.palette(18)) || (ICO.gear && ICO.gear(18)) || ''}</span><span>Icône de l'application<small>Changer l'icône sur l'écran d'accueil Android</small></span></button>
      <button class="menu-item" data-a="reglages"><span class="ico">${(ICO.gear && ICO.gear(18)) || ''}</span><span>Réglages<small>Société, envoi, canevas du rapport</small></span></button>
      <button class="menu-item" data-a="actualiser"><span class="ico">${(ICO.clock && ICO.clock(18)) || ''}</span><span>Actualiser l'application<small>Vider le cache et forcer la dernière version</small></span></button>
      <button class="menu-item" data-a="nouveau"><span class="ico">${(ICO.plus && ICO.plus(18)) || ''}</span><span>Nouvelle intervention<small>Le rapport en cours reste dans l'historique</small></span></button>
      <button class="menu-item" data-a="historique"><span class="ico">${(ICO.folder && ICO.folder(18)) || ''}</span><span>Rapports enregistrés (${liste.length})</span></button>
      <button class="menu-item" data-a="synchro"><span class="ico">${(ICO.sync && ICO.sync(18)) || ''}</span><span>Synchroniser PC ⇄ téléphone<small>${esc(texteDerniereSynchro())}</small></span></button>
      <button class="menu-item" data-a="export"><span class="ico">${(ICO.package && ICO.package(18)) || ''}</span><span>Exporter la sauvegarde (JSON)</span></button>
      <button class="menu-item" data-a="import"><span class="ico">${(ICO.download && ICO.download(18)) || ''}</span><span>Importer une sauvegarde</span></button>
      <button class="menu-item" data-a="recevoir-fiche"><span class="ico">${(ICO.mail && ICO.mail(18)) || ''}</span><span>Recevoir une fiche<small>Coller le lien d'une fiche d'intervention reçue par e-mail</small></span></button>
      <button class="menu-item" data-a="aide"><span class="ico">${(ICO.help && ICO.help(18)) || ''}</span><span>Mode d'emploi</span></button>
      `}
      ${sauvegardeEnRetard() ? `<div class="sticky-note" style="margin-top:8px;border-color:#f59e0b;background:#fffbeb"><strong>Sauvegarde conseillée</strong> — ${joursDepuisSauvegarde() === null ? 'aucune sauvegarde exportée pour l\'instant' : 'dernière il y a ' + joursDepuisSauvegarde() + ' jours'}. Les rapports et photos ne sont que dans ce téléphone : « Exporter la sauvegarde » puis rangez le fichier (Drive, e-mail…).</div>` : ''}
      <div class="sticky-note" style="margin-top:8px">${Store.ok ? 'Tout est conservé sur cet appareil — rien n\'est envoyé sans votre accord.' : 'Stockage local indisponible : pensez à exporter votre travail.'}</div>
      <div style="text-align:center;font-size:11px;color:#64748b;margin:10px 0 4px 0;padding:6px;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0">Version active : <strong>${esc(ver)}</strong> (${esc(dateVer)})</div>
      <button class="btn grey wide" style="margin-top:10px" data-a="fermer">Fermer</button></div>`, (panneau) => {
      panneau.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]:not([data-a="fermer"])');
        if (!b) return;
        const a = b.dataset.a;
        e.target.closest('.sheet').remove();
        if (a === 'signer') signerClient();
        else if (a === 'soumettre') soumettre();
        else if (a === 'identite') feuilleIdentite();
        else if (a === 'annuaire') feuilleAnnuaireClients();
        else if (a === 'techniciens') feuilleTechniciens();
        else if (a === 'synchro') feuilleSynchro();
        else if (a === 'sms-arrivee') feuilleSMSArrivee();
        else if (a === 'icones') feuilleIcones();
        else if (a === 'reglages') feuilleReglages();
        else if (a === 'actualiser') actualiserApp();
        else if (a === 'recevoir-fiche') feuilleCollerFiche();
        else if (a === 'nouveau' && RSAV) nouvelleFiche();
        else if (a === 'historique' && RSAV) feuilleFichesPreparees();
        else if (a === 'nouveau') {
          Dialogue.confirmer('Créer une nouvelle intervention ? Le rapport en cours reste dans l\'historique.', { ok: 'Créer' }).then((oui) => {
            if (!oui) return;
            sauver(true);
            R = nouvelleIntervention();
            R.numeroAuto = true;
            R.typeIntervention = 'sav';
            Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
            ecrireRapportLocal();
            // pas d'enregistrement en base tant que le rapport est vierge (voir rapportVierge)
            rendreTout();
            toast('Nouvelle intervention — N° ' + R.numero);
          });
        } else if (a === 'historique') feuilleHistorique();
        else if (a === 'aide') feuilleAide();
        else if (a === 'export') exporterSauvegarde();
        else if (a === 'import') {
          const inp = document.createElement('input');
          inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = () => {
            const f = inp.files[0]; if (!f) return;
            const r = new FileReader();
            r.onload = async () => {
              try {
                const d = JSON.parse(r.result);
                if (!d || typeof d !== 'object' || d.type === 'synchro-bfr') {
                  toast(d && d.type === 'synchro-bfr' ? 'C\'est le fichier de synchronisation : ouvrez-le depuis « Synchroniser »' : 'Fichier invalide : ce n\'est pas une sauvegarde', 5000);
                  return;
                }
                const roleAvant = S.role || '';
                const bl = await importerSauvegarde(d);
                const morceaux = [bl.rapports + ' intervention(s)'];
                if (bl.photos > 0) morceaux.push(bl.photos + ' photo(s) rétablie(s)');
                if (bl.fiches) morceaux.push(bl.fiches + ' fiche(s) SAV');
                if (bl.clients) morceaux.push(bl.clients + ' fiche(s) de la liste clients');
                if (bl.annuaire) morceaux.push(bl.annuaire + ' fiche(s) d\'annuaire');
                if (bl.reglages) morceaux.push('réglages repris');
                const lignes = ['Sauvegarde importée (' + morceaux.join(', ') + ').'];
                if (bl.conserves) lignes.push(bl.conserves + ' rapport(s) déjà présent(s) dans une version plus récente : conservé(s) tel(s) quel(s).');
                if (!RSAV && bl.rapports && !bl.ouvert) lignes.push('L\'intervention en cours reste ouverte ; les rapports importés sont dans « Rapports enregistrés ».');
                if (lignes.length > 1) await Dialogue.informer(lignes.join('\n'));
                else toast(lignes[0], 4000);
                // le rôle de l'appareil a changé avec les réglages : l'écran correspondant est rechargé
                if (bl.reglages && (S.role || '') !== roleAvant) location.reload();
              } catch (err) {
                console.error(err);
                toast('Fichier invalide : impossible de lire la sauvegarde');
              }
            };
            r.readAsText(f);
          };
          inp.click();
        }
      });
    });
  }

  /* ===================== Rapports enregistrés ======================== */
  const MOIS_MENAGE = 6;
  async function feuilleHistorique() {
    /* Liste légère : seulement les résumés (numéro, client, date, nombre de photos…).
       Les photos ne sont chargées qu'à la réouverture d'un rapport. */
    let liste = null;
    if (typeof RapportDB !== 'undefined' && RapportDB.disponible()) {
      try { liste = await RapportDB.resumes(); } catch (e) { liste = null; }
    }
    if (!liste || !liste.length) {
      liste = Store.get(K.rapports, []).filter(Boolean).map(r => RapportDB.resume(r, null));
    }
    if (R && R.id && !rapportVierge(R)) {
      const resumeR = RapportDB.resume(R, null);
      resumeR.perdues = RapportDB.imagesManquantes ? RapportDB.imagesManquantes(R) : 0;
      const idx = liste.findIndex(x => x.id === R.id);
      if (idx >= 0) liste[idx] = resumeR; else liste.unshift(resumeR);
    }
    liste = liste.filter(r => r && r.id && (r.id === R.id || !r.vierge));
    liste.sort((a, b) => ((b.maj || b.cree || b.date || '') > (a.maj || a.cree || a.date || '') ? 1 : -1));

    // Ménage : rapports terminés (signés, terminés ou transmis) de plus de 6 mois
    const limite = new Date(); limite.setMonth(limite.getMonth() - MOIS_MENAGE);
    const limiteISO = limite.toISOString().slice(0, 10);
    const anciens = liste.filter(r => r.id !== R.id && ['transmis', 'signé', 'terminé'].indexOf(r.statut) !== -1
      && String(r.date || r.maj || '').slice(0, 10) < limiteISO);

    let recherche = '';
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const carte = (r) => `<div class="menu-item" style="flex-direction:column;align-items:stretch;gap:6px">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <strong>${esc(r.numero || '—')} — ${esc(r.client.nom || 'client ?')}</strong>
          <span class="pill">${esc(r.statut || 'brouillon')}</span></div>
        <div class="small">${esc(Report.frDate(r.date))}${r.machine.designation ? ' • ' + esc(r.machine.designation) : ''} • ${r.nbEvenements} évènement(s)${r.nbPhotos ? ' • ' + r.nbPhotos + ' photo(s)' : ''}${r.id === R.id ? ' • <strong>en cours</strong>' : ''}</div>
        ${r.perdues ? `<div class="small" style="color:#b45309">⚠ ${r.perdues} photo(s) introuvable(s) sur ce téléphone (rapport enregistré par une ancienne version). Elles restent dans le PDF déjà envoyé.</div>` : ''}
        <div class="btnrow"><button class="btn sm grey" data-ouvrir="${esc(r.id)}">Rouvrir</button>
          <button class="btn sm danger" data-suppr="${esc(r.id)}">Supprimer</button></div></div>`;

    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Rapports enregistrés</h3>
      <p class="sub">${liste.length} rapport(s) sur ce téléphone.</p>
      ${liste.length > 3 ? `<div class="field"><input type="search" id="histRecherche" placeholder="Rechercher : client, n°, machine, date (ex. 03/2026)" autocomplete="off"></div>` : ''}
      <div id="histListe"></div>
      ${anciens.length ? `<div class="sticky-note" style="margin-top:10px">
        <strong>${anciens.length} rapport(s) terminé(s) de plus de ${MOIS_MENAGE} mois</strong> occupent de la place sur ce téléphone.
        <div class="btnrow" style="margin-top:8px"><button class="btn sm grey" data-a="menage">Faire le ménage</button></div></div>` : ''}
      <button class="btn grey wide" data-a="fermer">Fermer</button></div>`, (panneau) => {
      const zone = $('#histListe', panneau);
      function afficher() {
        const q = norm(recherche).trim();
        const visibles = q ? liste.filter(r => norm([r.numero, r.client.nom, r.machine.designation, Report.frDate(r.date), r.statut].join(' ')).indexOf(q) !== -1) : liste;
        zone.innerHTML = visibles.map(carte).join('') ||
          (q ? '<p class="small">Aucun rapport ne correspond à « ' + esc(recherche) + ' ».</p>' : '<p class="small">Aucun rapport enregistré.</p>');
      }
      afficher();
      const champ = $('#histRecherche', panneau);
      if (champ) champ.addEventListener('input', () => { recherche = champ.value; afficher(); });

      panneau.addEventListener('click', async (e) => {
        const sup = e.target.closest('[data-suppr]');
        const ouv = e.target.closest('[data-ouvrir]');
        if (e.target.closest('[data-a="menage"]')) {
          await faireMenage(anciens);
          const feuille = panneau.closest('.sheet');
          if (feuille) feuille.remove();
          feuilleHistorique();
          return;
        }
        if (sup) {
          const id = sup.dataset.suppr;
          if (id === R.id) { toast('C\'est le rapport en cours : créez d\'abord une nouvelle intervention', 4000); return; }
          if (!(await Dialogue.confirmer('Supprimer définitivement ce rapport et ses photos ?', { ok: 'Supprimer', danger: true }))) return;
          if (typeof RapportDB !== 'undefined') await RapportDB.supprimerRapport(id);
          noterSuppression('r', id);              // la synchro le retire aussi des autres appareils
          Store.set(K.rapports, Store.get(K.rapports, []).filter(x => x.id !== id));
          liste = liste.filter(x => x.id !== id);
          afficher();
          toast('Rapport supprimé');
        } else if (ouv) {
          const id = ouv.dataset.ouvrir;
          if (id === R.id) { panneau.closest('.sheet').remove(); return; }
          if (!(await Dialogue.confirmer('Rouvrir ce rapport ? Le rapport en cours sera conservé au préalable.', { ok: 'Rouvrir' }))) return;
          sauver(true);
          let r = null;
          if (typeof RapportDB !== 'undefined' && RapportDB.disponible()) r = await RapportDB.getRapport(id);
          if (!r) r = Store.get(K.rapports, []).find(x => x.id === id);
          if (r) {
            if (typeof RapportDB !== 'undefined') await RapportDB.restaurerPhotos(r);
            R = fusion(nouvelleIntervention(), r);
            if (r.numeroAuto === undefined) R.numeroAuto = false;
            Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
            ecrireRapportLocal();
            if (typeof RapportDB !== 'undefined') await RapportDB.sauverRapport(R);
          }
          const feuille = panneau.closest('.sheet');
          if (feuille) feuille.remove();
          rendreTout();
          const nbPerdues = RapportDB.imagesManquantes ? RapportDB.imagesManquantes(R) : 0;
          toast(nbPerdues ? 'Rapport ' + R.numero + ' chargé — ' + nbPerdues + ' photo(s) introuvable(s)' : 'Rapport ' + R.numero + ' chargé avec ses photos', nbPerdues ? 5000 : 2600);
        }
      });
    });
  }

  /* Supprime les rapports terminés anciens, seulement après une sauvegarde complète
     récente (moins de 24 h) : rien n'est perdu, tout est dans le fichier exporté. */
  async function faireMenage(anciens) {
    if (!anciens || !anciens.length) return;
    const derniere = Store.get('sav3.derniereSauvegarde', null);
    const recente = derniere && (Date.now() - new Date(derniere).getTime()) < 24 * 3600 * 1000;
    if (!recente) {
      const ok = await Dialogue.confirmer('Avant de supprimer quoi que ce soit, exportez une sauvegarde complète (tous les rapports et leurs photos). Rangez ensuite le fichier en lieu sûr (Drive, e-mail…).',
        { ok: 'Exporter la sauvegarde', annuler: 'Annuler' });
      if (!ok) return;
      const exporte = await exporterSauvegarde();
      if (!exporte) { toast('Sauvegarde non enregistrée : ménage annulé', 4000); return; }
    }
    const plusRecent = anciens.reduce((m, r) => (r.date > m ? r.date : m), '');
    const oui = await Dialogue.confirmer('Supprimer de ce téléphone ' + anciens.length + ' rapport(s) terminé(s) datant au plus tard du ' +
      Report.frDate(plusRecent) + ' ?\nIls restent dans la sauvegarde exportée et dans les PDF déjà envoyés.', { ok: 'Supprimer', danger: true });
    if (!oui) return;
    const ids = new Set(anciens.map(r => r.id));
    for (const id of ids) { if (typeof RapportDB !== 'undefined') await RapportDB.supprimerRapport(id); }
    // ménage : retirés de CET appareil seulement (ils restent dans le fichier de synchro)
    const archives = Store.get(CLE_ARCHIVES, {}) || {};
    ids.forEach(id => { archives[id] = new Date().toISOString(); });
    Store.set(CLE_ARCHIVES, archives);
    Store.set(K.rapports, Store.get(K.rapports, []).filter(x => !ids.has(x.id)));
    toast(ids.size + ' rapport(s) supprimé(s) de ce téléphone', 3500);
  }

  function feuilleAide() {
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Mode d'emploi</h3>
      ${RSAV ? `<p class="sub">Appareil en mode <strong>Responsable SAV</strong> : vous préparez les fiches d'intervention et les envoyez aux techniciens.</p>
      <ol class="liste" style="font-size:14px">
        <li><strong>Client &amp; machine</strong> — client (annuaire), contact, lieu, machine, <em>N° d'intervention</em> (facultatif : il devient le numéro du rapport du technicien ; « Proposer » donne le suivant), <em>date prévue</em>, type et objet.</li>
        <li><strong>Pièces à emporter</strong> — le technicien indiquera sur place celles qui restent chez le client.</li>
        <li><strong>Techniciens</strong> — le destinataire et les autres techniciens sur site, choisis dans <em>Ma liste</em> (rangée par site) ou proposés dès les premières lettres du nom ou du site ; puis les <em>consignes</em> (accès, EPI, contact à l'arrivée).</li>
        <li><strong>Envoyer par e-mail</strong> — la messagerie s'ouvre avec le message et le lien ; les autres techniciens sont en copie. En touchant le lien, le technicien obtient l'intervention toute prête.</li>
      </ol>
      <p class="small">La fiche voyage dans le lien lui-même (après « # ») : elle n'est déposée sur aucun serveur. Menu → <strong>Fiches préparées</strong> pour rouvrir, modifier et renvoyer une fiche ;
        Menu → <strong>Mes techniciens</strong> pour tenir votre liste (nom, fonction, site, téléphone, e-mail).
        Dans un aperçu, indiquez l'adresse de l'application dans Réglages → Rôle.</p>`
      : `<p class="sub">Une fois pour toutes : Menu → <strong>Mes informations</strong> (nom, téléphone, e-mail) — ces coordonnées restent dans le téléphone et partent dans tous vos rapports.</p>
      <p class="sub">Puis quatre gestes, dans l'ordre de l'intervention.</p>
      <ol class="liste" style="font-size:14px">
        <li><strong>Démarrer</strong> — appuyez sur « Démarrer l'intervention » en haut : l'heure de début est enregistrée, et le rapport est daté de ce jour-là (même préparé à l'avance). Pause possible (repas, attente pièce) ; une pause le soir reprise le lendemain ouvre une nouvelle journée.</li>
        <li><strong>Ajouter un évènement</strong> — <em>Travail réalisé</em> (ce que vous avez fait, avec son résultat), <em>Constat</em> (ce que vous avez observé, avec sa priorité), <em>Demande client</em> (devis de pièces ou d'intervention, audit, modification… avec le demandeur et le délai souhaité) ou <em>Formation</em> (opérateurs formés : programme, évaluation, signature de chacun). Texte écrit ou dicté, photo annotée au doigt.</li>
        <li><strong>Point client</strong> — en fin d'intervention (« Terminer » demande si les travaux sont terminés), expliquez le déroulé puis faites signer le client sur l'écran : il coche la case d'accord, puis signe.</li>
        <li><strong>Soumettre le rapport</strong> — le PDF est prêt à être partagé ou joint à l'e-mail pour le client et le responsable SAV ; la version Word se télécharge à part. Vos nom et coordonnées figurent dans le bloc de signature.</li>
      </ol>
      <p class="small"><strong>Orthographe :</strong> bouton <em>Corriger</em> sous les textes : il propose, vous décidez ; aucun texte n'est modifié sans vous. Les accords et toute l'orthographe s'activent dans Réglages → Correcteur.</p>
      <p class="small"><strong>Heures :</strong> une pause oubliée se rattrape dans <em>Ajuster</em> (champ « Pause », en minutes) ; elle est déduite et imprimée à côté des horaires. Rien n'est changé tant que vous n'avez pas touché « Enregistrer ».</p>
      <p class="small"><strong>Photos complémentaires :</strong> vue d'ensemble, plaque de la machine… dans la carte du même nom, sous les pièces ; elles sont imprimées à la fin du rapport.</p>
      <p class="small"><strong>PC et téléphone :</strong> Menu → <em>Synchroniser PC ⇄ téléphone</em>. Un fichier commun rangé dans votre OneDrive / iCloud Drive / Google Drive met la même chose sur les deux, sans doublon et sans e-mail (« Comment faire ? » dans cet écran).</p>
      <p class="small"><strong>Sauvegarde :</strong> Menu → <em>Exporter la sauvegarde</em> (tout, avec les photos). À l'import, rien de plus récent n'est remplacé et vos réglages ne sont repris qu'avec votre accord.</p>
      <p class="small"><strong>Fiche préparée par le SAV :</strong> touchez le lien de l'intervention » : tout est déjà rempli. Pour chaque pièce préparée, indiquez « Laissée sur site » ou « Rapportée ».
        iPhone avec l'application sur l'écran d'accueil : « Copier la fiche », puis Menu → Recevoir une fiche.</p>`}
      <div class="sep"></div>
      <p class="small"><strong>Client étranger :</strong> dans <em>Client &amp; machine</em>, cochez « Traduire le rapport dans la langue du client » et choisissez la langue (anglais, allemand, néerlandais, espagnol, italien, portugais). Deux rapports sont alors créés : le français et la version du client. La langue est retenue pour ce client.
        Les libellés du rapport sont toujours traduits. Les commentaires que vous saisissez le sont par le traducteur de l'appareil quand il en a un (Chrome sur ordinateur : « Préparer la langue sur cet appareil », une fois, puis même hors connexion) ;
        sinon, seulement si vous activez <em>Réglages → Traduction du rapport → service en ligne</em> (il faut du réseau, et les textes sont envoyés à ce service). L'écran d'envoi dit combien de textes ont été traduits.</p>
      ${RSAV ? '' : '<p class="small">Un évènement reste modifiable à tout moment : appuyez dessus pour reprendre l\'assistant.</p>'}
      <p class="small"><strong>Installation :</strong> dans Chrome, menu ⋮ → « Ajouter à l'écran d'accueil ». L'application fonctionne ensuite hors connexion.</p>
      <p class="small"><strong>Version de l'application :</strong> <span id="versionAppli">${self.SAV_VERSION || 'non versionnée'} (${self.SAV_DATE || '25/09/2026'})</span> — si l'application ne se met pas à jour, ce numéro (au support) dit quelle version tourne sur ce téléphone.</p>
      <button class="btn grey wide" data-a="fermer">Fermer</button></div>`);
  }

  /* ===================== Correcteur d'orthographe =========================
     Bouton « Corriger » sous les textes (évènements, compte rendu, consignes) :
     les fautes sont surlignées, chacune avec sa correction à accepter ou à ignorer.
       - Toujours : le correcteur de l'application (dans le téléphone, hors connexion) :
         accents des termes techniques, pluriels, participes, apostrophes, majuscules.
       - Si activé (Réglages → Correcteur) : LanguageTool, le correcteur libre de
         référence (orthographe, accords, conjugaison, grammaire). Le texte vérifié lui
         est envoyé, seulement quand on touche « Corriger » ; LanguageTool ne le conserve pas.
     Les noms du client, des contacts, des machines et des techniciens, les références
     et les codes (avec chiffres ou en capitales) ne sont jamais signalés. */
  const Correcteur = {
    URL: 'https://api.languagetool.org/v2/check',
    entites: function () {
      const l = [];
      const c = R.client || {};
      [c.nom, c.contact, c.lieu].forEach(x => l.push(x));
      (R.machines || []).concat([R.machine || {}]).forEach(m => { if (m) l.push(m.designation, m.modele, m.serie); });
      (R.techniciens || []).forEach(t => t && l.push(t.nom));
      l.push(Report.nomComplet(S.technicien), S.technicien.prenom, S.technicien.nom);
      if (R.envoi) [R.envoi.nom].concat((R.envoi.equipe || []).map(t => t && t.nom)).forEach(x => l.push(x));
      return l.map(x => String(x || '').trim()).filter(x => x.length > 1);
    },
    /* Suggestions du correcteur de l'application : différences mot à mot entre le texte
       et sa version corrigée. */
    local: function (texte) {
      if (typeof CorrecteurFR === 'undefined' || !CorrecteurFR.corrigerTexte) return [];
      let corr;
      try { corr = CorrecteurFR.corrigerTexte(texte, this.entites()); } catch (e) { return []; }
      if (!corr || corr === texte) return [];
      /* Comparaison mot à mot (les espaces ne comptent pas) ; une suite de mots changés
         donne une suggestion par mot quand le nombre de mots est le même (« les verin » →
         « Les », « vérins »), sinon une seule (« l etancheite » → « l'étanchéité »). */
      const mots = (t) => { const o = []; const re = /\S+/g; let x; while ((x = re.exec(t))) o.push({ m: x[0], d: x.index, f: x.index + x[0].length }); return o; };
      const ma = mots(texte), mb = mots(corr);
      const n = ma.length, m = mb.length;
      if (n * m > 400000) return [];
      const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = ma[i].m === mb[j].m ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      const groupes = [];
      let i = 0, j = 0, g = null;
      const fermer = () => { if (g) { groupes.push(g); g = null; } };
      while (i < n || j < m) {
        if (i < n && j < m && ma[i].m === mb[j].m) { fermer(); i++; j++; continue; }
        if (!g) g = { a: [], b: [], posA: i < n ? ma[i].d : texte.length };
        if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { g.b.push(mb[j]); j++; } else { g.a.push(ma[i]); i++; }
      }
      fermer();
      const out = [];
      groupes.forEach(gr => {
        if (gr.a.length && gr.a.length === gr.b.length) {
          gr.a.forEach((w, k) => out.push({ offset: w.d, length: w.f - w.d, remplacement: gr.b[k].m }));
        } else if (gr.a.length) {
          const d = gr.a[0].d, f = gr.a[gr.a.length - 1].f;
          out.push({ offset: d, length: f - d, remplacement: gr.b.length ? corr.slice(gr.b[0].d, gr.b[gr.b.length - 1].f) : '' });
        } else if (gr.b.length) {
          // mot ajouté : collé au texte qui suit (ou en fin de texte)
          out.push({ offset: gr.posA, length: 0, remplacement: corr.slice(gr.b[0].d, gr.b[gr.b.length - 1].f) + (gr.posA < texte.length ? ' ' : '') });
        }
      });
      const hunks = out;
      const sans = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return hunks.filter(h => texte.slice(h.offset, h.offset + h.length).trim() || h.remplacement.trim()).map(h => {
        const avant = texte.slice(h.offset, h.offset + h.length);
        const message = avant.toLowerCase() === h.remplacement.toLowerCase() ? 'Majuscule ou ponctuation'
          : sans(avant).toLowerCase() === sans(h.remplacement).toLowerCase() ? 'Accent manquant' : 'Orthographe ou accord';
        return { offset: h.offset, length: h.length, message: message, remplacements: [h.remplacement], source: 'local' };
      });
    },
    /* LanguageTool : orthographe, accords, conjugaison. */
    enLigne: async function (texte) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const minuterie = setTimeout(() => { if (ctrl) ctrl.abort(); }, 12000);
      try {
        const corps = new URLSearchParams({ text: texte, language: 'fr' });
        const rep = await fetch(this.URL, { method: 'POST', body: corps, signal: ctrl ? ctrl.signal : undefined,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        if (rep.status === 429) throw new Error('trop de vérifications à la suite : réessayez dans une minute');
        if (!rep.ok) throw new Error('réponse ' + rep.status);
        const d = await rep.json();
        const noms = this.entites().map(x => x.toLowerCase());
        return (d.matches || []).map(x => ({
          offset: x.offset, length: x.length, message: x.message || x.shortMessage || 'À vérifier',
          remplacements: (x.replacements || []).slice(0, 4).map(r => r.value).filter(v => v != null),
          source: 'lt', type: x.rule && x.rule.issueType
        })).filter(x => {
          const mot = texte.substr(x.offset, x.length);
          if (!mot.trim()) return !!x.remplacements.length;
          if (/\d/.test(mot) || (/^[A-ZÀ-Ý0-9-]{2,}$/.test(mot) && x.type === 'misspelling')) return false;   // références, codes
          const bas = mot.toLowerCase();
          return !noms.some(nm => nm.indexOf(bas) >= 0 && x.type === 'misspelling');
        });
      } finally { clearTimeout(minuterie); }
    },
    /* Les deux réunies : LanguageTool l'emporte là où les deux signalent le même endroit. */
    verifier: async function (texte) {
      const local = this.local(texte);
      if (!(S.correcteur && S.correcteur.enLigne)) return { liste: local, enLigne: 'off' };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return { liste: local, enLigne: 'horsligne' };
      try {
        const lt = await this.enLigne(texte);
        const chevauche = (a, b) => a.offset < b.offset + Math.max(b.length, 1) && b.offset < a.offset + Math.max(a.length, 1);
        return { liste: lt.concat(local.filter(x => !lt.some(y => chevauche(x, y)))).sort((a, b) => a.offset - b.offset), enLigne: 'ok' };
      } catch (e) {
        return { liste: local, enLigne: 'erreur', erreur: (e && e.name === 'AbortError') ? 'pas de réponse' : (e && e.message) || 'injoignable' };
      }
    }
  };

  /* Fenêtre de correction : le texte avec ses fautes surlignées, et pour chacune la
     correction à accepter ou à ignorer. appliquer(nouveauTexte) enregistre chaque
     correction acceptée dans le champ d'origine. */
  function feuilleCorrection(texteDepart, appliquer, titre) {
    let texte = String(texteDepart || '');
    let liste = [], etat = null;
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>${esc(titre || 'Corriger le texte')}</h3>
      <div class="cor-texte" id="corTexte"></div>
      <div id="corListe"><p class="hint">Vérification en cours…</p></div>
      <div class="cor-etat" id="corEtat"></div>
      <div class="btnrow" style="margin-top:12px">
        <button type="button" class="btn ghost" data-cor="tout" disabled>Tout corriger</button>
        <button type="button" class="btn or" data-a="fermer">Terminer</button></div></div>`, async (panneau) => {
      const rendre = () => {
        // aucune suggestion ne chevauche la précédente
        liste = liste.sort((a, b) => a.offset - b.offset).filter((x, k, t) => !k || x.offset >= t[k - 1].offset + t[k - 1].length);
        let h = '', pos = 0;
        liste.forEach((x, k) => {
          h += esc(texte.slice(pos, x.offset)) + `<mark data-cor-i="${k}" class="${x.source === 'lt' ? 'lt' : ''}">${esc(texte.substr(x.offset, x.length)) || '&#8203;'}</mark>`;
          pos = x.offset + x.length;
        });
        $('#corTexte', panneau).innerHTML = (h + esc(texte.slice(pos))).replace(/\n/g, '<br>') || '<em>(texte vide)</em>';
        $('#corListe', panneau).innerHTML = liste.length ? liste.map((x, k) => `<div class="cor-item" data-k="${k}">
            <div class="cor-mot"><s>${esc(texte.substr(x.offset, x.length)) || '(rien)'}</s>${x.remplacements.length ? ' → <strong>' + esc(x.remplacements[0]) + '</strong>' : ''}</div>
            <div class="small">${esc(x.message)}</div>
            <div class="cor-choix">${x.remplacements.map((r, n) => `<button type="button" class="btn sm${n ? ' ghost' : ' or'}" data-cor="appliquer" data-k="${k}" data-r="${n}">${esc(r) || '(supprimer)'}</button>`).join('')}
              <button type="button" class="btn sm grey" data-cor="ignorer" data-k="${k}">Ignorer</button></div></div>`).join('')
          : `<div class="cor-ok">${(ICO.check && ICO.check(18)) || '✓'} ${etat ? 'Aucune faute trouvée.' : ''}</div>`;
        $('[data-cor="tout"]', panneau).disabled = !liste.some(x => x.remplacements.length);
      };
      const appliquerUne = (k, n) => {
        const x = liste[k];
        if (!x || x.remplacements[n] == null) return;
        const r = x.remplacements[n], delta = r.length - x.length;
        texte = texte.slice(0, x.offset) + r + texte.slice(x.offset + x.length);
        liste.splice(k, 1);
        liste.forEach(y => { if (y.offset >= x.offset + x.length) y.offset += delta; });
      };
      panneau.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-cor]');
        if (!b) {
          const m = ev.target.closest('mark[data-cor-i]');
          if (m) { const it = $('.cor-item[data-k="' + m.dataset.corI + '"]', panneau); if (it) it.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
          return;
        }
        const a = b.dataset.cor;
        if (a === 'appliquer') { appliquerUne(+b.dataset.k, +b.dataset.r); appliquer(texte); rendre(); }
        else if (a === 'ignorer') { liste.splice(+b.dataset.k, 1); rendre(); }
        else if (a === 'tout') {
          for (let k = liste.length - 1; k >= 0; k--) if (liste[k].remplacements.length) appliquerUne(k, 0);
          appliquer(texte); rendre();
          toast('Corrections appliquées');
        } else if (a === 'activer') {
          S.correcteur = Object.assign({}, S.correcteur, { enLigne: true });
          Store.set(K.settings, S);
          lancer();
        }
      });
      const lancer = async () => {
        $('#corListe', panneau).innerHTML = '<p class="hint">Vérification en cours…</p>';
        etat = await Correcteur.verifier(texte);
        liste = etat.liste;
        rendre();
        const e = $('#corEtat', panneau);
        e.innerHTML = etat.enLigne === 'ok'
          ? 'Vérifié avec <a href="https://languagetool.org" target="_blank" rel="noopener">LanguageTool</a> (orthographe, accords, conjugaison) et le correcteur de l\'application.'
          : etat.enLigne === 'off'
            ? `Vérification de base (dans le téléphone) : accents, pluriels, participes, majuscules.
               <button type="button" class="btn sm ghost" data-cor="activer" style="margin-top:6px">Vérifier aussi les accords et toute l'orthographe</button>
               <span class="small" style="display:block;margin-top:4px">Le texte est alors envoyé au correcteur en ligne LanguageTool, seulement quand vous touchez « Corriger » ; il n'est pas conservé. Réglable dans Réglages → Correcteur.</span>`
            : etat.enLigne === 'horsligne' ? 'Hors connexion : vérification de base seulement (accents, pluriels, majuscules).'
            : 'Correcteur en ligne injoignable (' + esc(etat.erreur || '') + ') : vérification de base seulement.';
      };
      await lancer();
    });
  }

  /* ===================== Écoute globale =============================== */
  function brancher() {
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (t.closest && t.closest('.sheet, .assistant')) return;
      if (t.dataset && t.dataset.k) {
        setPath(R, t.dataset.k, t.value); planifier();
        if (t.dataset.k === 'faitLe') R.faitLeAuto = false;
        if (RSAV && /^envoi\./.test(t.dataset.k)) majManqueFiche();
      }
    });
    document.addEventListener('change', (e) => {
      const t = e.target;
      // champ retiré de l'écran (redessiné) : son « change » tardif écraserait la nouvelle valeur
      if (!t.isConnected) return;
      if (t.closest && t.closest('.sheet, .assistant')) return;
      // case à cocher liée à l'intervention (data-kb : valeur vrai / faux)
      if (t.dataset && t.dataset.kb) { setPath(R, t.dataset.kb, !!t.checked); planifier(); return; }
      if (t.dataset && t.dataset.k) {
        setPath(R, t.dataset.k, t.value); planifier();
        /* Un champ texte est déjà enregistré à la frappe. Le « change » d'un texte
           arrive quand on touche ailleurs, par exemple le bouton « Soumettre » :
           redessiner l'écran à ce moment remplaçait le bouton sous le doigt et le
           premier appui était perdu. On ne redessine donc que pour les listes,
           dates et cases. */
        const texte = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|email|tel|search|url|number)?$/.test(t.type || ''));
        if (!texte) rendreTout();
      }
    });

    document.addEventListener('click', (e) => {
      const bApercu = e.target.closest('[data-a="apercu-ev"]');
      if (bApercu) {
        e.stopPropagation();
        apercuEvenement(bApercu.dataset.id);
        return;
      }
      const bModifier = e.target.closest('[data-a="modifier-ev"]');
      if (bModifier) {
        e.stopPropagation();
        editerEvenement(bModifier.dataset.id);
        return;
      }
      const bBascule = e.target.closest('[data-a="basculer-nature"]');
      if (bBascule) {
        e.stopPropagation();
        basculerNature(bBascule.dataset.id);
        return;
      }
      const carte = e.target.closest('[data-ev]');
      if (carte) { editerEvenement(carte.dataset.ev); return; }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const a = b.dataset.a;
      if (a === 'chrono-demarrer') {
        /* Pas d'intervention sans technicien identifié : son nom et son code
           figurent dans le rapport et dans son numéro. */
        if (!Report.nomComplet(S.technicien)) {
          toast('Indiquez d\'abord votre nom : il figure sur le rapport', 3200);
          feuilleIdentite(true, demarrerChrono);
        } else demarrerChrono();
      }
      else if (a === 'chrono-pause') basculerPause();
      else if (a === 'chrono-terminer') terminerChrono();
      else if (a === 'chrono-reprendre') reprendreIntervention();
      else if (a === 'chrono-oubli') feuilleOubliChrono();
      else if (a === 'chrono-ajuster') feuilleAjusterChrono();
      else if (a === 'editer-trajet') feuilleTrajet(false);
      else if (a === 'cloturer-retour-reel') feuilleTrajet(true);
      else if (a === 'ajouter-ev') ajouterEvenement();
      else if (a === 'ajouter-formation') ajouterEvenement('formation');
      else if (a === 'ajouter-demande') ajouterEvenement('demande');
      else if (a === 'editer-client') feuilleClient();
      else if (a === 'sms-arrivee') feuilleSMSArrivee();
      else if (a === 'ajouter-piece') feuillePiece();
      // fiche d'intervention : responsable SAV
      else if (a === 'fiche-envoyer') envoyerFiche('mail');
      else if (a === 'fiche-copier-lien') envoyerFiche('lien');
      else if (a === 'fiche-copier-message') envoyerFiche('message');
      else if (a === 'fiche-partager') envoyerFiche('partager');
      else if (a === 'fiche-nouvelle') nouvelleFiche();
      else if (a === 'fiche-destinataire') remplirTechnicien('dest', techniciensConnus().find(x => x.nom === b.dataset.nom));
      else if (a === 'fiche-liste-tech') feuilleTechniciens();
      else if (a === 'corriger-champ') {
        const k = b.dataset.cible;
        const champ = document.querySelector('[data-k="' + k + '"]');
        if (champ) setPath(R, k, champ.value);
        feuilleCorrection(getPath(R, k) || '', (t) => {
          setPath(R, k, t); planifier();
          const c = document.querySelector('[data-k="' + k + '"]');
          if (c) c.value = t;
        });
      }
      else if (a === 'fiche-ajouter-tech') {
        equipeFiche().push({ id: uid('t'), nom: '', fonction: '', tel: '', email: '' });
        planifier(); rendreTout();
        const champs = $$('#zoneEvenements input[data-tech-sugg]');
        if (champs.length) champs[champs.length - 1].focus();
      }
      else if (a === 'fiche-retirer-tech') {
        equipeFiche().splice(+b.dataset.i, 1);
        planifier(); rendreTout();
      }
      // fiche reçue : technicien
      else if (a === 'fiche-voir') {
        const x = Fiche.recues().find(y => y.fiche.id === b.dataset.id);
        if (x) feuilleFicheRecue(x.fiche);
      }
      else if (a === 'fiche-ignorer') {
        Dialogue.confirmer('Ignorer cette fiche ? Elle disparaît de l\'écran (le lien de l\'e-mail reste utilisable).', { ok: 'Ignorer' })
          .then(oui => { if (oui) { Fiche.oublier(b.dataset.id); rendreTout(); } });
      }
      // pièce préparée par le SAV : laissée sur site ou rapportée
      else if (a === 'piece-statut') {
        const pc = (R.pieces || []).find(x => x.id === b.dataset.id);
        if (pc) {
          pc.statut = pc.statut === b.dataset.statut ? '' : b.dataset.statut;
          Cache.pdf = Cache.docx = null; Cache.clePdf = Cache.cleDocx = '';
          planifier(); rendreTout();
        }
      }
      else if (a === 'voir-photo-pc') {
        const id = b.dataset.id;
        const pc = (R.pieces || []).find(p => p.id === id);
        if (pc && pc.photo) {
          afficherVisionneusePhoto(pc.photo, pc.denomination || 'Pièce de rechange', pc.reference ? 'Réf : ' + pc.reference : '');
        }
      }
      else if (a === 'editer-piece') {
        const id = b.dataset.id;
        const pc = (R.pieces || []).find(p => p.id === id);
        if (pc) feuillePiece(pc);
      }
      else if (a === 'supprimer-piece') {
        const id = b.dataset.id;
        const idx = (R.pieces || []).findIndex(p => p.id === id);
        if (idx >= 0) Dialogue.confirmer('Supprimer cette pièce de rechange ?', { ok: 'Supprimer', danger: true }).then((oui) => {
          if (!oui) return;
          const i2 = (R.pieces || []).findIndex(p => p.id === id);
          if (i2 < 0) return;
          R.pieces.splice(i2, 1);
          if (typeof RapportDB !== 'undefined') RapportDB.supprimerPhoto('pc_' + id);
          planifier(); rendreTout();
          toast('Pièce supprimée');
        });
      }
      else if (a === 'signer') signerClient();
      else if (a === 'effacer-signature') {
        Dialogue.confirmer('Effacer la signature du client ?', { ok: 'Effacer', danger: true }).then((oui) => {
          if (!oui) return;
          R.signatureClient = { nom: '', fonction: '', dataUrl: '', date: '', heure: '' };
          // le rapport n'est plus « signé » : il retrouve l'état que donne le chrono
          R.statut = R.chrono.fin ? 'terminé' : ((R.chrono.debut || (R.jours || []).length) ? 'en cours' : 'brouillon');
          if (typeof RapportDB !== 'undefined') RapportDB.supprimerPhoto('sig_client_' + R.id);
          planifier(); rendreTout();
        });
      }
      else if (a === 'soumettre') soumettre();
      else if (a === 'apercu') apercuPDF();
      else if (a === 'word') docx().then(res => { telecharger(res.blob, res.filename); toast('Version Word enregistrée'); });
      else if (a === 'photos-zip') dossierPhotos();
      else if (a === 'menu') feuilleMenu();
      else if (a === 'identite') feuilleIdentite();
      else if (a === 'photos-libres') feuillePhotosLibres();
    });

    const bAjouter = $('#btnAjouter');
    if (bAjouter) bAjouter.addEventListener('click', ajouterEvenement);

    const bAjouterPiece = $('#btnAjouterPiece');
    if (bAjouterPiece) bAjouterPiece.addEventListener('click', () => feuillePiece(null));

    const bSigner = $('#btnSigner');
    if (bSigner) bSigner.addEventListener('click', signerClient);

    const bSoumettre = $('#btnSoumettre');
    if (bSoumettre) bSoumettre.addEventListener('click', soumettre);

    const bMenu = $('#btnMenu');
    if (bMenu) bMenu.addEventListener('click', feuilleMenu);

    window.addEventListener('beforeunload', () => { if (dirty) sauver(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) sauver(true); });
  }

  function feuilleAjusterChrono() {
    synchroniserEntites();
    const c = R.chrono;
    /* Champ « date et heure » : il attend l'heure LOCALE. toISOString() donnait l'heure
       UTC : le champ affichait 06:00 pour 08:00, et chaque « Enregistrer » décalait
       le début et la fin de 1 à 2 heures. */
    const val = (iso) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (isNaN(d)) return '';
      return todayISO(d) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    };
    if (!Array.isArray(R.jours)) R.jours = [];
    /* Brouillon : rien ne touche au rapport avant « Enregistrer ». Avant, cocher « plusieurs
       jours » réécrivait la journée (pause de 60 min d'office) et « Annuler » n'annulait rien. */
    const B = { multi: !!R.multiJours, jours: JSON.parse(JSON.stringify(R.jours)) };
    const totalBrouillon = () => B.jours.reduce((t, j) => t + Report.msJour(j), 0) + ((c.jourEnCours && c.debut) ? Report.dureeMs(c) : 0);
    const texteTotal = () => { const t = totalBrouillon(); return (Report.formatDuree(t) || '0 min') + ' (' + Report.dureeDecimale(t) + ' h)'; };
    // pause de la journée unique : celle notée avec le chrono (bouton Pause), en minutes
    const pauseNotee = c.debut ? Report.jourDepuisChrono(c, c.fin || null).pauseMinutes : 0;

    function recalculerJour(j) {
      if (j.debut && j.fin) {
        const [hd, md] = (j.debut || '0:0').split(':').map(Number);
        const [hf, mf] = (j.fin || '0:0').split(':').map(Number);
        let ecart = (hf * 60 + mf) - (hd * 60 + md);
        if (ecart < 0) ecart += 1440;                 // journée qui passe minuit (travail de nuit)
        const min = ecart - (Number(j.pauseMinutes) || 0);
        j.dureeHeures = Math.max(0, Math.round(min * 100 / 60) / 100);
        j.dureeMs = Math.max(0, min * 60000);
      } else {
        j.dureeHeures = 0;
        j.dureeMs = 0;
      }
    }

    function rafraichirJoursDOM(pEl) {
      const zone = $('#listeJours', pEl);
      if (!zone) return;
      zone.innerHTML = B.jours.map((j, idx) => {
        recalculerJour(j);
        const durLabel = j.dureeMs > 0 ? Report.texteDureeJour(Report.msJour(j)) : '0 min';
        return `
        <div class="card" style="margin:0;padding:12px;background:var(--fond,#f8fafc);border:1px solid var(--bord,#e2e8f0);position:relative">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong style="font-size:0.95rem">Journée ${idx + 1}</strong>
            <button type="button" class="btn sm danger" data-rm-jour="${idx}" style="padding:2px 8px;font-size:0.8rem">${(ICO.trash && ICO.trash(12)) || ''} Retirer</button>
          </div>
          <div class="field" style="margin-bottom:8px"><label>Date</label>
            <input type="date" data-j-k="date" data-j-i="${idx}" value="${esc(j.date || todayISO())}"></div>
          <div class="grid2" style="margin-bottom:8px">
            <div class="field"><label>Début</label><input type="time" data-j-k="debut" data-j-i="${idx}" value="${esc(j.debut || '08:00')}"></div>
            <div class="field"><label>Fin</label><input type="time" data-j-k="fin" data-j-i="${idx}" value="${esc(j.fin || '17:00')}"></div>
          </div>
          <div class="grid2" style="margin-bottom:8px">
            <div class="field"><label>Pause (min)</label><input type="number" min="0" step="5" data-j-k="pauseMinutes" data-j-i="${idx}" value="${esc(j.pauseMinutes != null ? j.pauseMinutes : 60)}"></div>
            <div class="field"><label>Durée calculée</label><input type="text" readonly value="${esc(durLabel)}" style="background:#f1f5f9;font-weight:600"></div>
          </div>
          <div class="field"><label>Activité / Travaux réalisés</label>
            <input type="text" data-j-k="description" data-j-i="${idx}" value="${esc(j.description || '')}" placeholder="Ex. Démontage, expertise et remplacement réducteur"></div>
        </div>`;
      }).join('') || '<p class="small">Aucune journée enregistrée pour le moment. Cliquez sur « Ajouter une journée » ci-dessous.</p>';

      const totTxt = $('#totJoursTxt', pEl);
      if (totTxt) totTxt.textContent = texteTotal();
    }

    const multi = B.multi;

    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Ajuster les heures</h3>
      <p class="sub">Relevé quotidien ou chrono de l'intervention.</p>
      <div class="agreement" style="margin-bottom:14px;padding:10px;background:var(--fond-alt,#f1f5f9);border-radius:8px">
        <input type="checkbox" id="ajMultiJours" ${multi ? 'checked' : ''}>
        <label for="ajMultiJours"><strong>Intervention sur plusieurs jours (multi-jours)</strong></label>
      </div>
      <div id="blocChronoUnique" ${multi ? 'hidden' : ''}>
        <div class="field"><label>Début sur site</label><input type="datetime-local" id="ajDebut" value="${val(c.debut)}"></div>
        <div class="field"><label>Fin sur site</label><input type="datetime-local" id="ajFin" value="${val(c.fin)}"></div>
        <div class="grid2">
          <div class="field"><label>Pause (min)</label><input type="number" min="0" step="5" inputmode="numeric" id="ajPause" value="${pauseNotee}"></div>
          <div class="field"><label>Durée sur site</label><input type="text" readonly id="ajDuree" value="" style="background:#f1f5f9;font-weight:600"></div>
        </div>
        <p class="small" id="ajPauseNote">Repas, attente… : la pause est déduite de la durée sur site.${(c.pauses || []).length
          ? ' Notée avec le chrono : ' + esc(c.pauses.map(x => Report.heureFr(x.d) + '–' + (x.f ? Report.heureFr(x.f) : '…')).join(', ')) + '.' : ''}</p>
      </div>
      <div id="blocMultiJours" ${multi ? '' : 'hidden'}>
        <p class="small">Saisissez les horaires et temps de pause pour chaque journée. Les heures cumulées sont calculées automatiquement.</p>
        <p class="small" style="color:#0369a1" ${(c.debut && !c.fin) ? '' : 'hidden'}><strong>Journée en cours</strong> depuis ${esc(Report.heureFr(c.debut) || '')} : elle s'ajoutera au relevé à « Terminer » ou à la pause du soir.</p>
        <div id="listeJours" style="display:flex;flex-direction:column;gap:12px;margin:12px 0"></div>
        <button type="button" class="btn sm grey" id="btnAjouterJour">+ Ajouter une journée</button>
        <div style="margin-top:14px;padding:10px 12px;background:#e0f2fe;border-radius:8px;display:flex;justify-content:space-between;align-items:center">
          <span style="font-weight:600;color:#0369a1">Total cumulé :</span>
          <strong style="font-size:1.1rem;color:#0284c7" id="totJoursTxt">${esc(texteTotal())}</strong>
        </div>
      </div>
      <div class="btnrow" style="margin-top:16px"><button class="btn grey" data-a="fermer">Annuler</button>
        <button class="btn" data-a="ok-ajust">Enregistrer</button></div></div>`, (panneau) => {

      rafraichirJoursDOM(panneau);

      /* Journée unique : durée recalculée à chaque saisie (début, fin, pause). */
      const majDureeUnique = () => {
        const d = $('#ajDebut', panneau).value, f = $('#ajFin', panneau).value;
        const pm = Math.max(0, parseFloat($('#ajPause', panneau).value) || 0);
        const champ = $('#ajDuree', panneau);
        if (!d || !f) { champ.value = '—'; return; }
        const ms = new Date(f) - new Date(d) - pm * 60000;
        champ.value = ms > 0 ? (Report.formatDuree(ms) + ' (' + Report.dureeDecimale(ms) + ' h)') : 'pause trop longue';
        champ.style.color = ms > 0 ? '' : '#b91c1c';
      };
      ['#ajDebut', '#ajFin', '#ajPause'].forEach(id => { const el = $(id, panneau); if (el) el.addEventListener('input', majDureeUnique); });
      majDureeUnique();

      const caseMulti = $('#ajMultiJours', panneau);
      const blocMulti = $('#blocMultiJours', panneau);
      const blocChrono = $('#blocChronoUnique', panneau);

      if (caseMulti) {
        caseMulti.addEventListener('change', () => {
          B.multi = !!caseMulti.checked;
          if (B.multi && B.jours.length === 0 && !(c.debut && !c.fin)) {
            /* Première journée : celle que le chrono a mesurée (mêmes heures, même pause) ;
               sans chrono, une journée type à corriger. Chrono en marche : pas de journée
               inventée, la journée en cours rejoindra le relevé à « Terminer ». */
            const j1 = (c.debut && c.fin)
              ? Object.assign({ id: uid('j') }, Report.jourDepuisChrono(c, c.fin))
              : { id: uid('j'), date: R.date || todayISO(), debut: '08:00', fin: '17:00', pauseMinutes: 60, description: '' };
            recalculerJour(j1);
            B.jours.push(j1);
          }
          if (blocMulti) blocMulti.hidden = !B.multi;
          if (blocChrono) blocChrono.hidden = B.multi;
          rafraichirJoursDOM(panneau);
        });
      }

      panneau.addEventListener('input', (e) => {
        const jk = e.target.dataset.jK, ji = e.target.dataset.jI;
        if (jk && ji !== undefined) {
          const idx = parseInt(ji, 10);
          if (B.jours[idx]) {
            B.jours[idx][jk] = (jk === 'pauseMinutes') ? (parseFloat(e.target.value) || 0) : e.target.value;
            recalculerJour(B.jours[idx]);
            const carteJour = e.target.closest('.card');
            if (carteJour) {
              const inDuree = carteJour.querySelector('input[readonly]');
              if (inDuree) inDuree.value = B.jours[idx].dureeMs > 0 ? Report.texteDureeJour(Report.msJour(B.jours[idx])) : '0 min';
            }
            const totTxt = $('#totJoursTxt', panneau);
            if (totTxt) totTxt.textContent = texteTotal();
          }
        }
      });

      panneau.addEventListener('click', (e) => {
        const btnJ = e.target.closest('#btnAjouterJour');
        if (btnJ) {
          const derDate = B.jours.length ? B.jours.map(j => j.date || '').sort().pop() : R.date;
          let prochDate = derDate || todayISO();
          try {
            const dObj = new Date(derDate || todayISO());
            dObj.setDate(dObj.getDate() + 1);
            prochDate = dObj.toISOString().slice(0, 10);
          } catch (err) {}
          const nouvJour = {
            id: uid('j'),
            date: prochDate,
            debut: '08:00',
            fin: '17:00',
            pauseMinutes: 60,
            description: ''
          };
          recalculerJour(nouvJour);
          B.jours.push(nouvJour);
          rafraichirJoursDOM(panneau);
          return;
        }

        const rmJ = e.target.closest('[data-rm-jour]');
        if (rmJ) {
          const idx = parseInt(rmJ.dataset.rmJour, 10);
          if (B.jours.length > idx) {
            B.jours.splice(idx, 1);
            rafraichirJoursDOM(panneau);
          }
          return;
        }

        if (e.target.closest('[data-a="ok-ajust"]')) {
          if (!B.multi) {
            const d = $('#ajDebut', panneau).value, f = $('#ajFin', panneau).value;
            const pm = Math.max(0, Math.round(parseFloat($('#ajPause', panneau).value) || 0));
            if (d && f && new Date(f) <= new Date(d)) { toast('La fin doit être après le début'); return; }
            if (d && f && pm * 60000 >= new Date(f) - new Date(d)) { toast('La pause dépasse le temps sur site'); return; }
            R.multiJours = false;
            R.chrono.debut = d ? new Date(d).toISOString() : null;
            R.chrono.fin = f ? new Date(f).toISOString() : null;
            appliquerPauseUnique(R.chrono, pm);
          } else {
            B.jours.forEach(recalculerJour);
            const passage = !R.multiJours;
            R.jours = Report.trierJours(B.jours);        // relevé rangé par date
            R.multiJours = true;
            // passage en plusieurs jours : la journée du chrono est maintenant dans le relevé
            // (chrono terminé), ou devient la journée en cours (chrono en marche)
            if (passage && c.debut) { if (c.fin) R.chrono = chronoVide(); else R.chrono.jourEnCours = true; }
          }
          planifier(); rendreTout();
          e.target.closest('.sheet').remove();
          toast('Heures mises à jour');
        }
      });
    });
  }

  function feuillePhotosLibres() {
    Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div><h3>Photos complémentaires</h3>
      <p class="sub">Photos qui ne sont pas rattachées à un évènement (vue d'ensemble, plaque machine…).</p>
      <div class="photos">${(R.photosLibres || []).map((p, i) => `<div class="photo">
        <img src="${p.dataUrl}" alt=""><button class="rm" data-rm="${i}">${(ICO.close && ICO.close(14)) || '✕'}</button>
        <input type="text" class="cap" value="${esc(p.legende || '')}" data-leg="${i}" placeholder="Légende"></div>`).join('') || '<p class="small">Aucune photo.</p>'}</div>
      <div class="filebtn" style="margin-top:10px"><input type="file" id="plInput" accept="image/*" capture="environment" multiple>
        <label for="plInput">${(ICO.camera && ICO.camera(16)) || ''} Prendre une photo</label></div>
      <div class="filebtn" style="margin-top:8px"><input type="file" id="plInputGal" accept="image/*" multiple>
        <label for="plInputGal">${(ICO.image && ICO.image(16)) || ''} Choisir dans la galerie</label></div>
      <button class="btn grey wide" style="margin-top:10px" data-a="fermer">Fermer</button></div>`, (panneau) => {
      panneau.addEventListener('input', (e) => {
        if (e.target.dataset.leg !== undefined) { R.photosLibres[+e.target.dataset.leg].legende = e.target.value; planifier(); }
      });
      panneau.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) {
          const retiree = R.photosLibres.splice(+rm.dataset.rm, 1)[0];
          if (retiree && retiree.id && typeof RapportDB !== 'undefined') RapportDB.supprimerPhoto(retiree.id);
          planifier(); e.target.closest('.sheet').remove(); feuillePhotosLibres(); return;
        }
        if (e.target.closest('[data-a="fermer"]')) rendreTout();      // le compteur de l'écran suit
      });
      const ajouterPhotos = async (e) => {
        const fichiers = Array.prototype.slice.call(e.target.files || []);
        for (const f of fichiers) {
          const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => {
              const img = new Image();
              img.onload = () => {
                const s = Math.min(1, 1600 / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.82));
              };
              img.onerror = reject; img.src = r.result;
            };
            r.onerror = reject; r.readAsDataURL(f);
          });
          const pid = uid('phl');
          const photoItem = { id: pid, dataUrl: dataUrl, legende: '', annotations: [] };
          R.photosLibres.push(photoItem);
          if (typeof RapportDB !== 'undefined') {
            RapportDB.sauverPhoto(pid, dataUrl, 'photosLibres', (typeof R !== 'undefined' && R && R.id) || '');
          }
        }
        planifier(); e.target.closest('.sheet').remove(); feuillePhotosLibres();
      };
      $('#plInput', panneau).addEventListener('change', ajouterPhotos);
      $('#plInputGal', panneau).addEventListener('change', ajouterPhotos);
    });
  }

  /* ===================== Temps de route & Déplacement ================= */
  function feuilleTrajet(modeCloture) {
    if (!R.trajet || typeof R.trajet !== 'object') {
      R.trajet = {
        actif: false,
        allerDateDepart: '', allerHeureDepart: '', allerDateArrivee: '', allerHeureArrivee: '', allerDureeMinutes: 0,
        retourDateDepart: '', retourHeureDepart: '', retourDateArrivee: '', retourHeureArrivee: '', retourDureeMinutes: 0, retourEstime: true,
        retourReelDateDepart: '', retourReelHeureDepart: '', retourReelDateArrivee: '', retourReelHeureArrivee: '', retourReelDureeMinutes: 0,
        retourCloture: false, note: ''
      };
    }
    const tr = R.trajet;
    const c = R.chrono || {};
    /* Intervention sur plusieurs jours : l'aller a lieu le premier jour, le retour le
       dernier (avant, le retour était proposé à la date du premier jour, sans heure). */
    const jours = (R.multiJours && Array.isArray(R.jours)) ? R.jours.filter(j => j && j.date) : [];
    const premierJour = jours[0], dernierJour = jours[jours.length - 1];
    const dateJour = (premierJour && premierJour.date) || R.date || todayISO();
    const dateRetour = (c.jourEnCours && c.debut) ? todayISO(new Date(c.debut)) : ((dernierJour && dernierJour.date) || dateJour);
    const heureFinChrono = (c.fin ? Report.heureFr(c.fin) : '') || ((!c.jourEnCours && dernierJour && dernierJour.fin) || '');

    let allerDateDep = tr.allerDateDepart || dateJour;
    let allerHeureDep = tr.allerHeureDepart || '';
    let allerDateArr = tr.allerDateArrivee || dateJour;
    let allerHeureArr = tr.allerHeureArrivee || (premierJour && premierJour.debut) || (c.debut ? Report.heureFr(c.debut) : '');
    let allerMin = Number(tr.allerDureeMinutes) || 0;

    let retourDateDep = tr.retourDateDepart || dateRetour;
    let retourHeureDep = tr.retourHeureDepart || heureFinChrono || '';
    let retourDateArr = tr.retourDateArrivee || dateRetour;
    let retourHeureArr = tr.retourHeureArrivee || '';
    let retourMin = Number(tr.retourDureeMinutes) || allerMin || 0;

    let retourCloture = modeCloture ? true : !!tr.retourCloture;
    let retourReelDateDep = tr.retourReelDateDepart || dateRetour;
    let retourReelHeureDep = tr.retourReelHeureDepart || heureFinChrono || '';
    let retourReelDateArr = tr.retourReelDateArrivee || dateRetour;
    let retourReelHeureArr = tr.retourReelHeureArrivee || '';
    let retourReelMin = Number(tr.retourReelDureeMinutes) || 0;
    let note = tr.note || '';

    function calcDiff(hd, ha, dd, da) {
      if (!hd || !ha) return 0;
      const p1 = hd.split(':').map(Number);
      const p2 = ha.split(':').map(Number);
      if (isNaN(p1[0]) || isNaN(p1[1]) || isNaN(p2[0]) || isNaN(p2[1])) return 0;
      let m1 = p1[0] * 60 + p1[1];
      let m2 = p2[0] * 60 + p2[1];
      if (dd && da && dd !== da) {
        const d1 = new Date(dd).getTime();
        const d2 = new Date(da).getTime();
        if (!isNaN(d1) && !isNaN(d2)) {
          m2 += Math.round((d2 - d1) / 86400000) * 1440;
        }
      } else if (m2 < m1) {
        m2 += 1440;
      }
      return Math.max(0, m2 - m1);
    }

    function addMinutes(hd, mins) {
      if (!hd) return '';
      const p = hd.split(':').map(Number);
      if (isNaN(p[0]) || isNaN(p[1])) return '';
      const tot = (p[0] * 60 + p[1] + (Number(mins) || 0)) % 1440;
      const h = Math.floor(tot / 60);
      const m = tot % 60;
      return ('0' + h).slice(-2) + ':' + ('0' + m).slice(-2);
    }

    function formatMin(m) {
      if (!m && m !== 0) return '—';
      const h = Math.floor(m / 60);
      const min = m % 60;
      if (h === 0) return min + ' min';
      return h + ' h ' + ('0' + min).slice(-2);
    }

    if (!allerMin && allerHeureDep && allerHeureArr) {
      allerMin = calcDiff(allerHeureDep, allerHeureArr, allerDateDep, allerDateArr);
    }
    if (!retourMin) {
      retourMin = allerMin;
    }
    if (retourHeureDep && !retourHeureArr && retourMin) {
      retourHeureArr = addMinutes(retourHeureDep, retourMin);
    }

    const panneau = Ouvrir.ouvrir(null, `<div class="panel">
      <div class="grab"></div>
      <h3>Temps de route &amp; Déplacement</h3>
      <p class="sub">Horaires aller et retour pour le débriefing client et le suivi d'activité post-intervention.</p>

      <!-- Section ALLER -->
      <div style="background:#f8fafc;border:1px solid var(--bord);border-radius:10px;padding:12px;margin-bottom:14px">
        <div style="font-weight:700;color:var(--bfr-secondary);margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
          <span>🚗 Trajet Aller (Départ &rarr; Client)</span>
          <span id="badgeDureeAller" class="pill" style="background:#e0f2fe;color:#0369a1">${formatMin(allerMin)}</span>
        </div>
        
        <div class="grid2">
          <div class="field">
            <label>Date départ aller</label>
            <input type="date" id="trAllerDateDep" value="${esc(allerDateDep)}">
          </div>
          <div class="field">
            <label>Heure départ aller</label>
            <div style="display:flex;gap:6px">
              <input type="time" id="trAllerHeureDep" value="${esc(allerHeureDep)}">
              <button type="button" class="btn sm grey" data-a="maintenant-aller-dep" style="min-width:44px;padding:2px 8px;font-size:11px" title="Maintenant">Maint.</button>
            </div>
          </div>
        </div>

        <div class="grid2">
          <div class="field">
            <label>Date arrivée sur site</label>
            <input type="date" id="trAllerDateArr" value="${esc(allerDateArr)}">
          </div>
          <div class="field">
            <label>Heure arrivée sur site</label>
            <div style="display:flex;gap:6px">
              <input type="time" id="trAllerHeureArr" value="${esc(allerHeureArr)}">
              <button type="button" class="btn sm grey" data-a="maintenant-aller-arr" style="min-width:44px;padding:2px 8px;font-size:11px" title="Maintenant">Maint.</button>
            </div>
          </div>
        </div>

        <div class="field" style="margin-top:6px">
          <label>Durée aller calculée (minutes)</label>
          <input type="number" id="trAllerMin" min="0" step="5" value="${allerMin || ''}" placeholder="Ex. 135 pour 2 h 15">
        </div>
      </div>

      <!-- Section RETOUR ESTIMÉ -->
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:12px;margin-bottom:14px">
        <div style="font-weight:700;color:#92400e;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center">
          <span>🔄 Trajet Retour (Estimé pour le débrief)</span>
          <span id="badgeDureeRetourEstime" class="pill" style="background:#fef3c7;color:#92400e">${formatMin(retourMin)}</span>
        </div>
        <p class="small" style="color:#78350f;margin-bottom:10px;line-height:1.4">
          ℹ️ En débrief chez le client avant signature, la durée retour est automatiquement calquée sur l'aller. Vous pouvez l'ajuster si nécessaire.
        </p>

        <div class="grid2">
          <div class="field">
            <label>Départ retour estimé</label>
            <input type="time" id="trRetourHeureDep" value="${esc(retourHeureDep)}">
          </div>
          <div class="field">
            <label>Durée estimée (minutes)</label>
            <input type="number" id="trRetourMin" min="0" step="5" value="${retourMin || ''}" placeholder="Identique aller">
          </div>
        </div>

        <div class="field">
          <label>Arrivée retour estimée calculée</label>
          <input type="time" id="trRetourHeureArr" value="${esc(retourHeureArr)}" readonly style="background:#f1f5f9;cursor:not-allowed">
        </div>
      </div>

      <!-- Section CLÔTURE POST-INTERVENTION -->
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:12px;margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <label style="font-weight:700;color:#166534;display:flex;align-items:center;gap:6px;cursor:pointer;margin:0">
            <input type="checkbox" id="trRetourCloture" ${retourCloture ? 'checked' : ''}>
            🏠 Confirmer le retour réel (post-intervention)
          </label>
          <span id="badgeClotureStatus" class="pill" style="font-size:10px;${retourCloture ? 'background:#dcfce7;color:#166534' : 'background:#f1f5f9;color:#64748b'}">${retourCloture ? 'Confirmé' : 'En attente'}</span>
        </div>
        
        <div id="blocRetourReel" style="${retourCloture ? '' : 'display:none;'}margin-top:10px">
          <div class="grid2">
            <div class="field">
              <label>Départ réel retour</label>
              <input type="time" id="trRetourReelHeureDep" value="${esc(retourReelHeureDep)}">
            </div>
            <div class="field">
              <label>Arrivée réelle retour</label>
              <div style="display:flex;gap:6px">
                <input type="time" id="trRetourReelHeureArr" value="${esc(retourReelHeureArr)}">
                <button type="button" class="btn sm grey" data-a="maintenant-reel-arr" style="min-width:44px;padding:2px 8px;font-size:11px" title="Maintenant">Maint.</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="field" style="margin-bottom:14px">
        <label>Observations trajet (trafic, déviation…)</label>
        <input type="text" id="trNote" value="${esc(note)}" placeholder="Ex. Trafic fluide, ou 30 min de bouchon A6">
      </div>

      <!-- Récapitulatif dynamique -->
      <div style="background:#0f172a;color:#fff;border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:13px">
        <div style="display:flex;justify-content:space-between;margin-bottom:4px">
          <span style="color:#94a3b8">🚗 Total route :</span>
          <strong id="trApercuRoute">${formatMin((allerMin || 0) + (retourCloture && retourReelMin ? retourReelMin : (retourMin || 0)))}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;margin-bottom:4px">
          <span style="color:#94a3b8">⏱️ Heures sur site :</span>
          <strong>${Report.formatDuree(duree()) || '0 min'}</strong>
        </div>
        <div style="border-top:1px solid #334155;padding-top:6px;margin-top:6px;display:flex;justify-content:space-between;font-size:14px;color:var(--bfr-cyan-vif)">
          <span>🏁 TOTAL MOBILISÉ :</span>
          <strong id="trApercuTotal">${formatMin(Math.round(duree() / 60000) + (allerMin || 0) + (retourCloture && retourReelMin ? retourReelMin : (retourMin || 0)))}</strong>
        </div>
      </div>

      <div class="btnrow" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div>
          <button class="btn grey" data-a="fermer">Annuler</button>
          ${tr.actif ? `<button type="button" class="btn sm danger" data-a="supprimer-trajet" style="margin-left:8px">Effacer le trajet</button>` : ''}
        </div>
        <button class="btn" data-a="sauvegarder-trajet">Enregistrer le trajet</button>
      </div>
    </div>`, (pEl) => {
      const inAllerDateDep = $('#trAllerDateDep', pEl);
      const inAllerHeureDep = $('#trAllerHeureDep', pEl);
      const inAllerDateArr = $('#trAllerDateArr', pEl);
      const inAllerHeureArr = $('#trAllerHeureArr', pEl);
      const inAllerMin = $('#trAllerMin', pEl);

      const inRetHeureDep = $('#trRetourHeureDep', pEl);
      const inRetMin = $('#trRetourMin', pEl);
      const inRetHeureArr = $('#trRetourHeureArr', pEl);

      const chkCloture = $('#trRetourCloture', pEl);
      const blocReel = $('#blocRetourReel', pEl);
      const badgeCloture = $('#badgeClotureStatus', pEl);
      const inReelHeureDep = $('#trRetourReelHeureDep', pEl);
      const inReelHeureArr = $('#trRetourReelHeureArr', pEl);
      const inNote = $('#trNote', pEl);

      const bAller = $('#badgeDureeAller', pEl);
      const bRetour = $('#badgeDureeRetourEstime', pEl);
      const apRoute = $('#trApercuRoute', pEl);
      const apTotal = $('#trApercuTotal', pEl);

      /* Le retour estimé suit l'aller tant que sa durée n'a pas été saisie à la main (avant, il
         gardait sa première valeur : aller corrigé de 90 à 85 min, retour resté à 90). */
      let retourSuit = !Number(tr.retourDureeMinutes) || Number(tr.retourDureeMinutes) === Number(tr.allerDureeMinutes);

      function mettreAJour() {
        let aM = parseInt(inAllerMin.value, 10);
        if (isNaN(aM)) {
          aM = calcDiff(inAllerHeureDep.value, inAllerHeureArr.value, inAllerDateDep.value, inAllerDateArr.value);
          if (aM > 0) inAllerMin.value = aM;
        }
        bAller.textContent = formatMin(aM || 0);

        let rM = parseInt(inRetMin.value, 10);
        if (retourSuit || isNaN(rM) || rM <= 0) {
          rM = aM || 0;
          inRetMin.value = rM > 0 ? rM : '';
        }
        bRetour.textContent = formatMin(rM || 0);

        if (inRetHeureDep.value && rM > 0) {
          inRetHeureArr.value = addMinutes(inRetHeureDep.value, rM);
        }

        const isCloture = chkCloture.checked;
        blocReel.style.display = isCloture ? '' : 'none';
        badgeCloture.textContent = isCloture ? 'Confirmé' : 'En attente';
        badgeCloture.style.background = isCloture ? '#dcfce7' : '#f1f5f9';
        badgeCloture.style.color = isCloture ? '#166534' : '#64748b';

        let reelM = 0;
        if (isCloture) {
          reelM = calcDiff(inReelHeureDep.value, inReelHeureArr.value, inAllerDateArr.value, inAllerDateArr.value);
        }

        const routeTot = (aM || 0) + (isCloture && reelM > 0 ? reelM : (rM || 0));
        apRoute.textContent = formatMin(routeTot);
        const siteM = Math.round(duree() / 60000);
        apTotal.textContent = formatMin(siteM + routeTot);
      }

      function maintenantHeure() {
        const d = new Date();
        return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      }

      pEl.addEventListener('input', (e) => {
        if (e.target === inAllerHeureDep || e.target === inAllerHeureArr) {
          const m = calcDiff(inAllerHeureDep.value, inAllerHeureArr.value, inAllerDateDep.value, inAllerDateArr.value);
          inAllerMin.value = m || '';
        }
        // durée du retour saisie à la main : elle ne suit plus l'aller (champ vidé : elle le suit de nouveau)
        if (e.target === inRetMin) retourSuit = !(parseInt(inRetMin.value, 10) > 0);
        mettreAJour();
      });

      chkCloture.addEventListener('change', mettreAJour);

      pEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-a="maintenant-aller-dep"]')) {
          inAllerHeureDep.value = maintenantHeure();
          const m = calcDiff(inAllerHeureDep.value, inAllerHeureArr.value, inAllerDateDep.value, inAllerDateArr.value);
          if (m > 0) inAllerMin.value = m;
          mettreAJour();
          return;
        }
        if (e.target.closest('[data-a="maintenant-aller-arr"]')) {
          inAllerHeureArr.value = maintenantHeure();
          const m = calcDiff(inAllerHeureDep.value, inAllerHeureArr.value, inAllerDateDep.value, inAllerDateArr.value);
          if (m > 0) inAllerMin.value = m;
          mettreAJour();
          return;
        }
        if (e.target.closest('[data-a="maintenant-reel-arr"]')) {
          inReelHeureArr.value = maintenantHeure();
          mettreAJour();
          return;
        }
        if (e.target.closest('[data-a="supprimer-trajet"]')) {
          Dialogue.confirmer('Voulez-vous retirer le temps de route de ce rapport ?', { ok: 'Retirer', danger: true }).then((oui) => {
            if (!oui) return;
            R.trajet = {
              actif: false,
              allerDateDepart: '', allerHeureDepart: '', allerDateArrivee: '', allerHeureArrivee: '', allerDureeMinutes: 0,
              retourDateDepart: '', retourHeureDepart: '', retourDateArrivee: '', retourHeureArrivee: '', retourDureeMinutes: 0, retourEstime: true,
              retourReelDateDepart: '', retourReelHeureDepart: '', retourReelDateArrivee: '', retourReelHeureArrivee: '', retourReelDureeMinutes: 0,
              retourCloture: false, note: ''
            };
            sauver(true);
            Cache.pdf = Cache.docx = null;
            Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
            rendreTout();
            const feuille = pEl.closest('.sheet');
            if (feuille) feuille.remove();
            toast('Temps de route retiré');
          });
          return;
        }
        if (e.target.closest('[data-a="sauvegarder-trajet"]')) {
          let aM = parseInt(inAllerMin.value, 10);
          if (isNaN(aM)) aM = calcDiff(inAllerHeureDep.value, inAllerHeureArr.value, inAllerDateDep.value, inAllerDateArr.value);
          let rM = parseInt(inRetMin.value, 10);
          if (isNaN(rM)) rM = aM;

          const isCloture = chkCloture.checked;
          let reelM = isCloture ? calcDiff(inReelHeureDep.value, inReelHeureArr.value, inAllerDateArr.value, inAllerDateArr.value) : 0;

          R.trajet = {
            actif: true,
            allerDateDepart: inAllerDateDep.value,
            allerHeureDepart: inAllerHeureDep.value,
            allerDateArrivee: inAllerDateArr.value,
            allerHeureArrivee: inAllerHeureArr.value,
            allerDureeMinutes: aM || 0,

            retourDateDepart: inAllerDateArr.value,
            retourHeureDepart: inRetHeureDep.value,
            retourDateArrivee: inAllerDateArr.value,
            retourHeureArrivee: inRetHeureArr.value,
            retourDureeMinutes: rM || 0,
            retourEstime: !isCloture,

            retourReelDateDepart: isCloture ? inAllerDateArr.value : '',
            retourReelHeureDepart: isCloture ? inReelHeureDep.value : '',
            retourReelDateArrivee: isCloture ? inAllerDateArr.value : '',
            retourReelHeureArrivee: isCloture ? inReelHeureArr.value : '',
            retourReelDureeMinutes: reelM || 0,
            retourCloture: isCloture,
            note: inNote ? inNote.value.trim() : ''
          };

          sauver(true);
          Cache.pdf = Cache.docx = null;
          Cache.clePdf = Cache.cleDocx = Cache.cleTrad = '';
          rendreTout();
          pEl.closest('.sheet').remove();
          toast(isCloture ? 'Trajet et retour réel enregistrés' : 'Temps de route enregistré (retour estimé)');
        }
      });
    });
    return panneau;
  }

  /* ===================== Démarrage ==================================== */
  function demarrer() {
    if (RSAV) {
      // responsable SAV : ni chrono ni évènements, la barre du bas ajoute des pièces à emporter
      document.body.classList.add('mode-rsav');
      const lib = document.querySelector('#btnAjouterPiece .texte-long');
      const libC = document.querySelector('#btnAjouterPiece .texte-court');
      if (lib) lib.textContent = 'Ajouter une pièce à emporter';
      if (libC) libC.textContent = 'Pièce à emporter';
    }
    brancher();
    if (RSAV) brancherSuggestionsTechniciens();
    rendreTout();
    // fiche d'intervention ouverte par un lien (au lancement, ou appli déjà ouverte)
    recevoirFicheDepuisAdresse();
    window.addEventListener('hashchange', () => { recevoirFicheDepuisAdresse(); });
    if (!Store.ok) setTimeout(() => toast('Mode aperçu : stockage local indisponible', 4000), 1200);
    /* Premier lancement : on demande ses coordonnées au technicien, mais sans interrompre
       une saisie déjà commencée (aucune autre feuille ouverte). */
    if (!Report.nomComplet(S.technicien)) setTimeout(() => {
      if (!document.querySelector('.sheet, .assistant')) feuilleIdentite(true);
    }, 900);
    // Pas de service worker dans un cadre (artefact Claude, aperçu) : seulement en page principale
    let pagePrincipale = true;
    try { pagePrincipale = window.self === window.top; } catch (_) { pagePrincipale = false; }
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0 && pagePrincipale) {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        try { reg.update(); } catch (_) {}
        reg.addEventListener('updatefound', () => {
          const nouveau = reg.installing;
          if (nouveau) {
            nouveau.addEventListener('statechange', () => {
              if (nouveau.state === 'installed' && navigator.serviceWorker.controller) {
                toast('Mise à jour prête : actualisation...', 2500);
                setTimeout(() => window.location.reload(), 1000);
              }
            });
          }
        });
      }).catch(() => {});

      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'NOUVELLE_VERSION') {
          /* Version annoncée = celle de cette page (première installation) : rien à recharger.
             Avant, la page se rechargeait une seconde après le premier lancement, et ce qui
             venait d'être tapé dans « Mes informations » était perdu. */
          if (ev.data.version && window.SAV_VERSION && ev.data.version === window.SAV_VERSION) return;
          toast('Nouvelle version activée : actualisation...', 2500);
          setTimeout(() => window.location.reload(), 800);
        }
      });

      // Détection proactive et anti-cache d'une nouvelle version sur GitHub Pages
      if (typeof fetch !== 'undefined') {
        fetch('sw.js?t=' + Date.now(), { cache: 'no-store' })
          .then((rep) => rep && rep.ok ? rep.text() : '')
          .then((code) => {
            const match = code.match(/CACHE\s*=\s*'bfr-fiche-sav-([a-f0-9]+)'/);
            if (match && match[1] && window.SAV_VERSION && match[1] !== window.SAV_VERSION) {
              toast('Nouvelle version BFR détectée : mise à niveau...', 2200);
              setTimeout(() => actualiserApp(), 1200);
            }
          })
          .catch(() => {});
      }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
  else demarrer();

  window.APP = {
    get rapport() { return R; }, get reglages() { return S; },
    Fiche: Fiche, lienFiche: lienFiche,
    mailFiche: async () => mailFiche(Fiche.depuis(R), await lienFiche(), 'Fiche'),
    // synchronisation (tests) : contenu du fichier commun en texte
    synchro: { avec: async (texte, opts) => { const r = await synchroniserAvec(texte, opts); return { texte: await r.blob.text(), resume: r.resume, stats: r.stats }; },
      fusion: fusionSynchro, FichierSynchro: FichierSynchro,
      // (tests) identifiants des images rangées sur cet appareil
      images: async () => [...(await RapportDB.clesPhotos())] },
    sauver: sauver, planifier: planifier,
    pdf: pdf, docx: docx, rendreTout: rendreTout, toast: toast,
    destinatairesMail: destinatairesMail, destinatairesSAV: destinatairesSAV, destinatairesClient: destinatairesClient, destinataires: destinataires,
    feuilleMenu: feuilleMenu, feuilleIcones: feuilleIcones, soumettre: soumettre,
    feuilleEnvoi: feuilleEnvoi, fichiersEnvoi: fichiersEnvoi, actualiserApp: actualiserApp,
    apercuEvenement: apercuEvenement, feuillePiece: feuillePiece, afficherVisionneusePhoto: afficherVisionneusePhoto,
    feuilleTrajet: feuilleTrajet, feuilleAnnuaireClients: feuilleAnnuaireClients,
    feuilleClient: feuilleClient, feuilleReglages: feuilleReglages,
    feuilleSMSArrivee: feuilleSMSArrivee
  };
})();
