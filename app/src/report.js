/* =========================================================================
   report.js — Génération du rapport selon un canevas (PDF + Word)
   Le canevas décrit l'ordre et le contenu des sections. Par défaut :
     1. Synthèse          4. Priorité basse
     2. Sécurité & urgences 5. Informations
     3. Priorité haute    6. Travaux réalisés / à prévoir
                          7. Photos complémentaires  8. Validation client
   Dépend de : pdf.js (window.Pdf) et docx.js (window.Docx)
   ========================================================================= */
(function (global) {
  'use strict';

  const M = { margin: 34 };

  /* Couleurs du modèle « Compte rendu d'intervention » BFR :
     cyan #06BAF2 (titre et bandeaux), texte gris anthracite #58595B. */
  const CYAN = [6 / 255, 186 / 255, 242 / 255];
  const COULEURS_PDF = {
    cyan: CYAN, cyanClair: [0.906, 0.969, 0.988],
    bleu: CYAN, bleuClair: [0.906, 0.969, 0.988],
    bandeau: [0.96, 0.98, 1], bord: [0.84, 0.87, 0.91], bordFort: [0.55, 0.6, 0.66],
    texte: [0.345, 0.349, 0.365], gris: [0.5, 0.5, 0.5], blanc: [1, 1, 1]
  };

  /* « Travaux terminés » (Oui / Non / Partiellement) : c'est un choix, pas un texte.
     Les anciennes versions laissaient le correcteur y ajouter un point (« Oui. »),
     d'où la valeur relue sans ponctuation ni majuscule. */
  const ETATS_TRAVAUX = { oui: 'Oui', non: 'Non', partiellement: 'Partiellement' };
  const COULEURS_TERMINES = { Oui: '#15803d', Non: '#b91c1c', Partiellement: '#c2410c' };
  function travauxTermines(i) {
    const v = String((i && i.travauxTermines) || '').trim().replace(/[.!\s]+$/, '').toLowerCase();
    return ETATS_TRAVAUX[v] || '';
  }

  /* Pied de page : le nom de la société puis l'adresse du site de Blyes.
     Réglages → Compte rendu → « Adresse(s) du pied de page » permet d'en mettre
     une autre (une ligne par adresse, deux au plus). */
  const ADRESSE_BFR = '50 allée des érables, 01150 Blyes, France';
  function lignesPiedPage(s) {
    const so = (s && s.societe) || {};
    let adresses = String(so.piedPage || '').split('\n').map(l => l.trim()).filter(Boolean);
    if (!adresses.length) {
      // anciens réglages « adresse du siège / du 2e site » : seulement celles saisies
      adresses = [valeur(so.siege1), valeur(so.siege2)].filter(Boolean);
    }
    if (!adresses.length) adresses = [ADRESSE_BFR];
    return [valeur(so.nom) || 'BFR SYSTEMS'].concat(adresses.slice(0, 2));
  }

  /* ===================== Outils ======================================= */
  function hexRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return [0.2, 0.25, 0.33];
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function hexDocx(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    return m ? m[1].toUpperCase() : '334155';
  }
  function hexClair(hex, melange) {
    const [r, g, b] = hexRgb(hex);
    const k = melange == null ? 0.86 : melange;
    return [r + (1 - r) * k, g + (1 - g) * k, b + (1 - b) * k];
  }
  function slug(s) {
    return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'client';
  }
  function pad2(n) { return ('0' + (n || 0)).slice(-2); }
  function frDate(iso) {
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso);
  }
  function heureFr(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function valeur(v) { return (v === undefined || v === null || String(v).trim() === '') ? '' : String(v); }

  /* Identité du technicien : « Prénom NOM » à partir des champs des réglages.
     Si le technicien n'a rempli qu'un seul champ (ancienne saisie « nom et prénom »),
     on l'affiche tel quel plutôt que de le déformer. */
  function nomComplet(t) {
    t = t || {};
    const prenom = valeur(t.prenom).trim(), nom = valeur(t.nom).trim();
    if (prenom && nom) return prenom + ' ' + nom.toUpperCase();
    return (prenom || nom).trim();
  }
  /* Coordonnées du technicien, prêtes à être imprimées : « 06 12 34 56 78 · j@ex.fr » */
  function contactTech(t) {
    t = t || {};
    return [valeur(t.tel).trim(), valeur(t.email).trim()].filter(Boolean).join(' · ');
  }
  /* Nom du technicien tel qu'il doit apparaître dans un rapport : le nom saisi dans
     l'intervention, sinon celui mémorisé dans les réglages (identité du collègue). */
  function nomTechnicien(i, s) {
    return valeur(i && i.technicien).trim() || nomComplet(s && s.technicien);
  }

  function listeMachines(i) {
    if (i && Array.isArray(i.machines) && i.machines.length > 0) {
      const valides = i.machines.filter(m => m && (valeur(m.designation) || valeur(m.modele) || valeur(m.serie)));
      if (valides.length > 0) return valides;
    }
    if (i && i.machine && (valeur(i.machine.designation) || valeur(i.machine.modele) || valeur(i.machine.serie))) {
      return [i.machine];
    }
    return [];
  }

  function infoMachinePiece(p, intervention) {
    if (!p) return { id: '', serie: '', designation: '', libelle: '—', court: '—' };
    const ms = (intervention && (intervention.machines || [])) || [];
    let m = null;
    if (p.machineId) {
      m = ms.find(x => x && x.id === p.machineId);
    }
    if (!m && p.machineSerie) {
      m = ms.find(x => x && x.serie === p.machineSerie);
    }
    if (!m && p.machineNom) {
      m = ms.find(x => x && (x.designation === p.machineNom || x.modele === p.machineNom));
    }
    if (!m && intervention && intervention.machine) {
      if (p.machineSerie && intervention.machine.serie === p.machineSerie) {
        m = intervention.machine;
      } else if (p.machineNom && (intervention.machine.designation === p.machineNom || intervention.machine.modele === p.machineNom)) {
        m = intervention.machine;
      }
    }
    const serie = ((m && m.serie) ? m.serie : (p.machineSerie || '')).trim();
    const nom = ((m && (m.designation || m.modele)) ? (m.designation || m.modele) : (p.machineNom || '')).trim();
    const id = (m && m.id) || p.machineId || '';

    let libelle = '—';
    let court = '—';
    if (serie && nom) {
      libelle = 'N° de série : ' + serie + ' — ' + nom;
      court = 'N° ' + serie + ' (' + nom + ')';
    } else if (serie) {
      libelle = 'N° de série : ' + serie;
      court = 'N° ' + serie;
    } else if (nom) {
      libelle = nom;
      court = nom;
    }
    return { id: id, serie: serie, designation: nom, libelle: libelle, court: court };
  }

  /* ---------- Même personne ? ----------
     « René TISSOT », « TISSOT René », « rene tissot » : même nom (accents, casse,
     ordre des mots et ponctuation ignorés). Même e-mail, ou même numéro de téléphone
     (9 derniers chiffres) : même personne aussi. */
  function cleNomPersonne(n) {
    return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');
  }
  function memePersonne(a, b) {
    a = a || {}; b = b || {};
    const ka = cleNomPersonne(a.nom), kb = cleNomPersonne(b.nom);
    if (ka && kb && ka === kb) return true;
    /* Même e-mail ou même téléphone : la même personne seulement si les noms ne se
       contredisent pas (un mot du nom en commun, ou l'un des deux sans nom). Avant, deux
       collègues joignables au même numéro (standard, téléphone d'équipe) ou à la même
       adresse passaient pour une seule personne, et l'un d'eux disparaissait du rapport. */
    if (ka && kb) {
      const mots = (k) => k.split(' ').filter(m => m.length >= 3);
      const ma = mots(ka), mb = mots(kb);
      if (!ma.some(m => mb.indexOf(m) >= 0)) return false;
    }
    const ea = String(a.email || '').trim().toLowerCase(), eb = String(b.email || '').trim().toLowerCase();
    if (ea && eb && ea === eb) return true;
    const ta = String(a.tel || '').replace(/\D/g, '').slice(-9), tb = String(b.tel || '').replace(/\D/g, '').slice(-9);
    return ta.length === 9 && ta === tb;
  }
  /* Collègues du rapport : les techniciens non principaux, jamais l'auteur lui-même
     (une fiche du SAV ouverte par son destinataire le mettait en collègue de lui-même). */
  function collegues(i, s) {
    const liste = (i && Array.isArray(i.techniciens)) ? i.techniciens : [];
    const t = (s && s.technicien) || {};
    const moi = { nom: nomTechnicien(i, s), email: t.email, tel: t.tel };
    const principal = liste.find(x => x && x.principal);
    const vus = new Set();
    return liste.filter(x => {
      if (!x || x.principal || !valeur(x.nom) || memePersonne(x, moi) || (principal && memePersonne(x, principal))) return false;
      const k = cleNomPersonne(x.nom);
      if (vus.has(k)) return false;
      vus.add(k);
      return true;
    });
  }

  function listeTechniciens(i, s) {
    if (i && Array.isArray(i.techniciens) && i.techniciens.length > 0) {
      const principal = i.techniciens.filter(t => t && t.principal && valeur(t.nom));
      const valides = principal.concat(collegues(i, s));
      if (valides.length > 0) return valides;
    }
    const nom = nomTechnicien(i, s);
    const fonction = (s && s.technicien && s.technicien.fonction) || 'Technicien SAV';
    return [{ nom: nom, fonction: fonction, principal: true }];
  }

  /** Durée cumulée du chrono (pauses déduites), en millisecondes. */
  function dureeMs(chrono, maintenant) {
    if (!chrono || !chrono.debut) return 0;
    const ref = maintenant || Date.now();
    const deb = new Date(chrono.debut).getTime();
    const fin = chrono.fin ? new Date(chrono.fin).getTime() : ref;
    let total = Math.max(0, fin - deb);
    // une pause ne compte que pendant la présence sur site (début → fin, ou maintenant)
    (chrono.pauses || []).forEach(function (p) {
      const debutP = Math.max(new Date(p.d).getTime(), deb);
      const finP = Math.min(p.f ? new Date(p.f).getTime() : ref, fin);
      total -= Math.max(0, finP - debutP);
    });
    // pause en cours : le temps ne court pas
    if (chrono.enPause && chrono.debutPause && !chrono.fin) {
      total -= Math.max(0, ref - new Date(chrono.debutPause).getTime());
    }
    return Math.max(0, total);
  }

  /* ---------- Interventions sur plusieurs jours ----------
     Le relevé (i.jours) contient les journées terminées ; le chrono ne mesure que
     la journée en cours (i.chrono.jourEnCours). */
  function dateLocale(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  /* Journée du relevé tirée du chrono : date, début, fin, pauses, durée exacte.
     finIso : fin de la journée (par défaut maintenant). */
  function jourDepuisChrono(c, finIso, maintenant) {
    const deb = new Date(c.debut).getTime();
    const ref = finIso ? new Date(finIso).getTime() : (maintenant || Date.now());
    let pausesMs = 0;
    (c.pauses || []).forEach(function (p) {
      const d = Math.max(new Date(p.d).getTime(), deb), f = p.f ? new Date(p.f).getTime() : ref;
      pausesMs += Math.max(0, Math.min(f, ref) - d);
    });
    if (c.enPause && c.debutPause) pausesMs += Math.max(0, ref - Math.max(new Date(c.debutPause).getTime(), deb));
    const ms = Math.max(0, ref - deb - pausesMs);
    return {
      date: dateLocale(new Date(deb)), debut: heureFr(c.debut), fin: heureFr(new Date(ref).toISOString()),
      pauseMinutes: Math.round(pausesMs / 60000), description: '',
      dureeMs: ms, dureeHeures: Math.round(ms / 36000) / 100
    };
  }
  /* Copie du rapport pour l'impression : la journée en cours apparaît dans le relevé. */
  /* Phrase d'accord du client : celle des réglages, sinon la phrase par défaut. La même
     est affichée à côté de la case à cocher de l'écran de signature. */
  function mentionClient(s) {
    return valeur(s && s.impression && s.impression.mentionClient) ||
      "Le client reconnaît avoir pris connaissance du présent rapport, avoir reçu les explications du technicien et accepte les constats et travaux décrits.";
  }
  function pourRapport(i) {
    if (!i || !i.multiJours) return i;
    let jours = (i.jours || []).slice(), chrono = i.chrono;
    if (chrono && chrono.jourEnCours && chrono.debut) {
      const j = jourDepuisChrono(chrono, chrono.fin || null);
      j.enCours = !chrono.fin;
      jours.push(j);
      chrono = Object.assign({}, chrono, { jourEnCours: false });
    }
    if (!jours.length) return i;
    return Object.assign({}, i, { jours: trierJours(jours), chrono: chrono });
  }
  /* Relevé dans l'ordre des dates : une journée ajoutée après coup se place à sa date
     (avant, le rapport pouvait annoncer « du 15/12 au 14/12 »). */
  function trierJours(jours) {
    const cmp = (a, b) => String(a || '') < String(b || '') ? -1 : (String(a || '') > String(b || '') ? 1 : 0);
    return (jours || []).map(function (j, k) { return { j: j, k: k }; })
      .sort(function (a, b) { return cmp(a.j.date, b.j.date) || cmp(a.j.debut, b.j.debut) || (a.k - b.k); })
      .map(function (x) { return x.j; });
  }
  /* Durée d'une journée du relevé, arrondie à la minute : c'est la valeur imprimée, et les
     totaux sont la somme de ces valeurs. Avant, le tableau additionnait des heures arrondies
     au centième : « 6 h 59 » pour trois journées de 2 h 20, et parfois « 23 h 60 ». */
  function msJour(j) {
    if (!j) return 0;
    let ms = 0;
    if (typeof j.dureeMs === 'number') ms = j.dureeMs;
    else if (typeof j.dureeHeures === 'number') ms = j.dureeHeures * 3600000;
    else if (typeof j.duree === 'number') ms = j.duree * 3600000;
    else if (j.debut && j.fin) {
      const p1 = String(j.debut).split(':').map(Number), p2 = String(j.fin).split(':').map(Number);
      let min = (p2[0] * 60 + p2[1]) - (p1[0] * 60 + p1[1]);
      if (min < 0) min += 1440;                       // journée qui passe minuit
      ms = (min - (Number(j.pauseMinutes) || 0)) * 60000;
    }
    return Math.max(0, Math.round(ms / 60000)) * 60000;
  }
  function texteDureeJour(ms) { return ms > 0 ? formatDuree(ms) + ' (' + dureeDecimale(ms) + ' h)' : '—'; }

  function dureeTotale(i, maintenant) {
    if (!i) return 0;
    const jourEnCours = !!(i.chrono && i.chrono.jourEnCours && i.chrono.debut);
    if (i.multiJours && ((Array.isArray(i.jours) && i.jours.length > 0) || jourEnCours)) {
      // journées terminées + journée en cours du chrono
      let totalMs = jourEnCours ? dureeMs(i.chrono, maintenant) : 0;
      (i.jours || []).forEach(function (j) { totalMs += msJour(j); });
      return totalMs;
    }
    return dureeMs(i.chrono, maintenant);
  }

  /* Pause d'une journée unique, à la suite des horaires : « 08:00 - 17:00 (Pause 1 h 00) ». */
  function pauseMinutesJour(i) {
    const c = i && i.chrono;
    return (c && c.debut && !i.multiJours) ? jourDepuisChrono(c, c.fin || null).pauseMinutes : 0;
  }
  function textePause(i, moteur) {
    const pm = pauseMinutesJour(i);
    return pm ? ' (' + (moteur && moteur.L ? moteur.L('Pause') : 'Pause') + ' ' + formatDuree(pm * 60000) + ')' : '';
  }
  function formatDuree(ms) {
    const min = Math.round(ms / 60000);
    if (!min) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return (h ? h + ' h ' + ('0' + m).slice(-2) : m + ' min');
  }
  function dureeDecimale(ms) { return (Math.round(ms / 36000) / 100).toFixed(2).replace('.', ','); }

  function calculerTrajet(trajet, dureeSurSiteMs) {
    if (!trajet || (!trajet.allerHeureDepart && !trajet.allerDureeMinutes && !trajet.actif)) {
      return null;
    }
    const fmt = function (min) {
      if (!min && min !== 0) return '—';
      const h = Math.floor(min / 60);
      const m = min % 60;
      if (h === 0) return m + ' min';
      return h + ' h ' + ('0' + m).slice(-2);
    };
    const dec = function (min) {
      return (Math.round((min / 60) * 100) / 100).toFixed(2).replace('.', ',');
    };
    const diffMinutes = function (hd, ha, dd, da) {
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
          const joursDiff = Math.round((d2 - d1) / 86400000);
          m2 += joursDiff * 1440;
        }
      } else if (m2 < m1) {
        m2 += 1440; // passage de minuit
      }
      return Math.max(0, m2 - m1);
    };

    // 1. Aller
    let allerMin = Number(trajet.allerDureeMinutes) || 0;
    if (!allerMin && trajet.allerHeureDepart && trajet.allerHeureArrivee) {
      allerMin = diffMinutes(trajet.allerHeureDepart, trajet.allerHeureArrivee, trajet.allerDateDepart, trajet.allerDateArrivee);
    }

    // 2. Retour
    let retourMin = 0;
    let retourEstime = true;
    let retDep = trajet.retourHeureDepart || '';
    let retArr = trajet.retourHeureArrivee || '';

    if (trajet.retourCloture) {
      retourEstime = false;
      retDep = trajet.retourReelHeureDepart || retDep;
      retArr = trajet.retourReelHeureArrivee || retArr;
      retourMin = Number(trajet.retourReelDureeMinutes) || 0;
      if (!retourMin && retDep && retArr) {
        retourMin = diffMinutes(retDep, retArr, trajet.retourReelDateDepart, trajet.retourReelDateArrivee);
      }
    }

    if (retourEstime) {
      retourMin = Number(trajet.retourDureeMinutes) || 0;
      if (!retourMin && retDep && retArr) {
        retourMin = diffMinutes(retDep, retArr, trajet.retourDateDepart, trajet.retourDateArrivee);
      }
      if (!retourMin) {
        retourMin = allerMin; // Estimation automatique calquée sur l'aller
      }
      // Si heure de départ retour existe et pas d'heure d'arrivée, calculer l'arrivée estimée
      if (retDep && (!retArr || retArr === '')) {
        const p = retDep.split(':').map(Number);
        if (!isNaN(p[0]) && !isNaN(p[1])) {
          const totM = (p[0] * 60 + p[1] + retourMin) % 1440;
          const hArr = Math.floor(totM / 60);
          const mArr = totM % 60;
          retArr = ('0' + hArr).slice(-2) + ':' + ('0' + mArr).slice(-2);
        }
      }
    }

    const totalRouteMin = allerMin + retourMin;
    const surSiteMin = Math.round((dureeSurSiteMs || 0) / 60000);
    const totalGeneralMin = surSiteMin + totalRouteMin;

    return {
      actif: true,
      aller: {
        dateDepart: trajet.allerDateDepart || '',
        heureDepart: trajet.allerHeureDepart || '',
        dateArrivee: trajet.allerDateArrivee || '',
        heureArrivee: trajet.allerHeureArrivee || '',
        minutes: allerMin,
        texte: fmt(allerMin),
        decimale: dec(allerMin)
      },
      retour: {
        dateDepart: retourEstime ? (trajet.retourDateDepart || '') : (trajet.retourReelDateDepart || ''),
        heureDepart: retDep,
        dateArrivee: retourEstime ? (trajet.retourDateArrivee || '') : (trajet.retourReelDateArrivee || ''),
        heureArrivee: retArr,
        minutes: retourMin,
        texte: fmt(retourMin),
        decimale: dec(retourMin),
        estime: retourEstime
      },
      totalRoute: {
        minutes: totalRouteMin,
        texte: fmt(totalRouteMin),
        decimale: dec(totalRouteMin)
      },
      surSite: {
        minutes: surSiteMin,
        texte: fmt(surSiteMin),
        decimale: dec(surSiteMin)
      },
      totalGeneral: {
        minutes: totalGeneralMin,
        texte: fmt(totalGeneralMin),
        decimale: dec(totalGeneralMin)
      },
      retourCloture: !!trajet.retourCloture,
      note: trajet.note || ''
    };
  }

  function toJpeg(dataUrl, maxW, q) {
    return new Promise(function (resolve) {
      if (!dataUrl) return resolve(null);
      const img = new Image();
      img.onload = function () {
        const scale = Math.min(1, (maxW || 1200) / img.width);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve({ dataUrl: c.toDataURL('image/jpeg', q || 0.85), w: c.width, h: c.height });
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  }

  /* Numérotation des sections du rapport. Les titres du canevas portent un numéro fixe
     (« 3. Points de priorité haute »…) ; les sections vides n'étant pas imprimées, le
     rapport sautait de « 2. » à « 10. ». Les numéros sont donc recalculés à l'impression,
     dans l'ordre des sections réellement présentes. Un titre sans numéro reste tel quel. */
  /* Réglage « Mise en page des évènements » : compacte (défaut) ou une page par évènement. */
  function miseEnPageCompacte(s) {
    return !(s && s.impression && s.impression.miseEnPageEvenements === 'unParPage');
  }

  /* Ratio hauteur / largeur d'une photo (JPEG ou PNG en dataURL). */
  function ratioPhoto(dataUrl) {
    try {
      const d = Pdf.jpegDims(Pdf.dataUrlToBytes(dataUrl));
      if (d && d.w && d.h) return d.h / d.w;
    } catch (_) {}
    return 0.75;
  }

  function numeroteurSections() {
    const deja = new Map();
    let n = 0;
    return function (section, defaut) {
      if (deja.has(section)) return deja.get(section);
      const brut = String((section && section.titre) || defaut || '');
      const m = brut.match(/^\s*\d+\s*[.)]\s*/);
      const titre = m ? (++n) + '. ' + brut.slice(m[0].length) : brut;
      deja.set(section, titre);
      return titre;
    };
  }

  /* Mention composée de plusieurs phrases (mention client + pièces + trajet +
     formation) : traduite en entier si elle est connue, sinon phrase par phrase. */
  function traduirePhrases(txt, langue) {
    if (!global.I18N || !langue || langue === 'fr') return txt;
    const entier = global.I18N.traduire(txt, langue);
    if (entier !== txt) return entier;
    const morceaux = (String(txt).match(/[^.!?]+[.!?]*/g) || []).map(m => m.trim()).filter(Boolean);
    const traduits = morceaux.map(m => global.I18N.traduire(m, langue));
    return traduits.some((t, k) => t !== morceaux[k]) ? traduits.join(' ') : txt;
  }

  /* Pièces imprimées dans le rapport : celles posées ou laissées sur site. Une pièce
     préparée par le responsable SAV n'y figure que si le technicien l'a indiquée
     « laissée sur site » (rapportée ou sans choix : absente du rapport du client). */
  function piecesRapport(i) {
    return ((i && i.pieces) || []).filter(p => p && (p.denomination || p.designation || p.reference || p.quantite) &&
      (p.prevue ? p.statut === 'laissee' : p.statut !== 'rapportee'));
  }

  /* Place à réserver sous le titre « Pièces de rechange » : en-tête + 2 lignes du tableau. */
  function reservePieces(pcs) {
    const avecPhotos = (pcs || []).some(it => it && it.photo);
    return 20 + (avecPhotos ? 80 : 22) * Math.min((pcs || []).length, 2) + 10 - 16;
  }

  /* ===================== Canevas par défaut =========================== */
  function canevasDefaut() {
    return {
      nom: 'Canevas standard',
      sections: [
        { id: 'synthese', type: 'synthese', titre: '1. Synthèse de l\'intervention' },
        { id: 'secu', type: 'evenements', titre: '2. Sécurité et urgences', categories: ['SECURITE', 'URGENT'] },
        { id: 'haute', type: 'evenements', titre: '3. Points de priorité haute', categories: ['HAUTE'] },
        { id: 'basse', type: 'evenements', titre: '4. Points de priorité basse', categories: ['BASSE'] },
        { id: 'info', type: 'evenements', titre: '5. Informations complémentaires', categories: ['INFO'] },
        { id: 'actions', type: 'texte', titre: '6. Travaux réalisés', champ: 'actions' },
        { id: 'prevoir', type: 'texte', titre: '7. Travaux à prévoir', champ: 'aPrevoir' },
        { id: 'pieces', type: 'pieces', titre: '8. Pièces de rechange' },
        { id: 'photos', type: 'photos', titre: '9. Photos complémentaires' },
        { id: 'signature', type: 'signature', titre: '10. Validation' }
      ]
    };
  }

  /* ===================== Travaux réalisés / constats ==================
     Un évènement est soit un TRAVAIL RÉALISÉ (ce que le technicien a fait),
     soit un CONSTAT (ce qu'il a observé, avec une priorité). Les évènements
     enregistrés avant cette distinction sont des constats. */
  function estTravail(ev) { return !!ev && ev.nature === 'travail'; }
  const COULEUR_TRAVAIL = '#15803d';
  const RESULTATS = {
    // travail prévu (entretien, remplacement planifié…) réalisé comme prévu
    termine: { libelle: 'Terminé', couleur: '#0f766e' },
    // travail de dépannage : le problème est-il réglé ?
    resolu: { libelle: 'Résolu', couleur: '#15803d' },
    partiel: { libelle: 'Partiellement résolu', couleur: '#c2410c' },
    surveiller: { libelle: 'À surveiller', couleur: '#b45309' }
  };
  const TYPES_INTERVENTION = {
    sav: { libelle: 'SAV / dépannage', titre: "Compte rendu d'intervention" },
    audit: { libelle: 'Audit', titre: "Rapport d'audit" },
    mixte: { libelle: 'SAV + audit', titre: "Compte rendu d'intervention et d'audit" }
  };
  function titreRapport(i) {
    const t = TYPES_INTERVENTION[i && i.typeIntervention];
    return t ? t.titre : "Compte rendu d'intervention";
  }
  /* Ligne de conclusion sous le texte d'un évènement : résultat d'un travail,
     ou « corrigé sur place » pour un constat. */
  function mentionEvenement(ev) {
    if (estDemande(ev)) {
      const dl = delaiDemande(ev);
      return dl ? { texte: 'Délai souhaité : ' + dl.libelle, couleur: dl.couleur } : null;
    }
    if (estTravail(ev)) {
      const r = RESULTATS[ev.resultat];
      return r ? { texte: 'Résultat : ' + r.libelle, couleur: r.couleur } : null;
    }
    if (ev && ev.corrige) return { texte: 'Corrigé sur place pendant l\'intervention', couleur: COULEUR_TRAVAIL };
    return null;
  }

  /* ===================== Formation des opérateurs =====================
     Troisième nature d'évènement : une session de formation donnée aux
     opérateurs du client. Elle réunit tout ce qui prouve la formation :
     intitulé, date et horaires, formateur, programme (points abordés),
     méthode d'évaluation, documents remis, et pour chaque participant sa
     fonction, son évaluation et sa signature (feuille d'émargement). */
  const COULEUR_FORMATION = '#6d28d9';
  const FOND_FORMATION = '#ede9fe';
  function estFormation(ev) { return !!ev && ev.nature === 'formation'; }
  function estConstat(ev) { return !!ev && !estTravail(ev) && !estFormation(ev) && !estDemande(ev); }

  /* ===================== Demandes du client ===========================
     Quatrième nature d'évènement : ce que le client demande pendant
     l'intervention et qui appelle une suite (devis de pièces, devis
     d'intervention, audit, formation, modification…), avec le demandeur,
     le délai souhaité et, pour un devis de pièces, la liste des pièces. */
  const COULEUR_DEMANDE = '#0369a1';
  const TYPES_DEMANDE = [
    { id: 'devis-pieces', libelle: 'Devis pièces', note: 'pièces de rechange, kit d\'usure' },
    { id: 'devis-intervention', libelle: 'Devis intervention', note: 'réparation, révision, prestation' },
    { id: 'audit', libelle: 'Audit', note: 'expertise, diagnostic de ligne' },
    { id: 'formation', libelle: 'Formation', note: 'opérateurs, maintenance' },
    { id: 'amelioration', libelle: 'Modification / amélioration', note: 'option, évolution, nouveau format' },
    { id: 'autre', libelle: 'Autre demande', note: '' }
  ];
  const DELAIS_DEMANDE = [
    { id: 'urgent', libelle: 'Urgent', couleur: '#b91c1c' },
    { id: 'semaine', libelle: 'Sous une semaine', couleur: '#c2410c' },
    { id: 'mois', libelle: 'Sous un mois', couleur: '#0369a1' },
    { id: 'sans', libelle: 'Sans urgence', couleur: '#475569' }
  ];
  function estDemande(ev) { return !!ev && ev.nature === 'demande'; }
  function demandeDe(ev) {
    const d = (ev && ev.demande) || {};
    return {
      type: valeur(d.type), demandeur: valeur(d.demandeur), fonction: valeur(d.fonction), contact: valeur(d.contact),
      delai: valeur(d.delai),
      pieces: (Array.isArray(d.pieces) ? d.pieces : []).filter(x => x && (valeur(x.denomination) || valeur(x.reference)))
    };
  }
  function typeDemande(ev) {
    return TYPES_DEMANDE.find(t => t.id === demandeDe(ev).type) || { id: '', libelle: 'Demande client' };
  }
  function delaiDemande(ev) { return DELAIS_DEMANDE.find(t => t.id === demandeDe(ev).delai) || null; }
  /* Texte imprimé d'une demande : demandeur, texte, pièces demandées (libellés traduits par L). */
  function texteDemande(ev, L) {
    L = L || (t => t);
    const d = demandeDe(ev), lignes = [];
    if (d.demandeur) lignes.push(L('Demandé par') + ' : ' + d.demandeur + (d.fonction ? ' (' + d.fonction + ')' : '') + (d.contact ? ' — ' + d.contact : ''));
    if (valeur(ev && ev.texte)) lignes.push(valeur(ev.texte));
    if (d.pieces.length) {
      lignes.push(L('Pièces demandées') + ' :');
      d.pieces.forEach(x => lignes.push('•  ' + (parseInt(x.quantite, 10) || 1) + ' × ' + (valeur(x.denomination) || '—') +
        (valeur(x.reference) ? ' — ' + L('réf.') + ' ' + valeur(x.reference) : '')));
    }
    return lignes.join('\n');
  }
  /* « 2 — Devis pièces, Audit » */
  function texteDemandes(evs, L) {
    L = L || (t => t);
    const types = [];
    evs.forEach(ev => { const t = L(typeDemande(ev).libelle); if (types.indexOf(t) < 0) types.push(t); });
    return evs.length + (types.length ? ' — ' + types.join(', ') : '');
  }
  const INTITULES_FORMATION = ['Conduite de la machine', 'Changement de format', 'Nettoyage et hygiène',
    'Maintenance de premier niveau', 'Sécurité de la machine', 'Prise en main après mise en service'];
  const POINTS_FORMATION = [
    { id: 'securite', libelle: "Consignes de sécurité : arrêts d'urgence, protecteurs, consignation" },
    { id: 'presentation', libelle: 'Présentation de la machine et de ses organes' },
    { id: 'marche', libelle: 'Mise en marche et arrêt' },
    { id: 'conduite', libelle: 'Conduite en production (pupitre et écran)' },
    { id: 'format', libelle: 'Changement de format et réglages' },
    { id: 'alarmes', libelle: 'Alarmes, défauts et remise en route' },
    { id: 'nettoyage', libelle: 'Nettoyage et hygiène' },
    { id: 'maintenance', libelle: 'Maintenance de premier niveau : graissage, contrôles' }
  ];
  const METHODES_FORMATION = {
    pratique: 'Mise en pratique sur la machine',
    observation: 'Observation au poste de travail',
    oral: 'Questions orales',
    ecrit: 'Questionnaire écrit'
  };
  const DOCUMENTS_FORMATION = {
    manuel: "Manuel d'utilisation",
    modes: 'Modes opératoires / fiches de poste',
    support: 'Support de formation'
  };
  const EVALUATIONS = {
    acquis: { libelle: 'Acquis', couleur: '#15803d', fond: '#dcfce7' },
    consolider: { libelle: 'À consolider', couleur: '#c2410c', fond: '#ffedd5' },
    non: { libelle: 'Non acquis', couleur: '#b91c1c', fond: '#fee2e2' }
  };
  const FONCTIONS_OPERATEUR = ['Opérateur', 'Conducteur de ligne', "Chef d'équipe", 'Régleur',
    'Technicien de maintenance', 'Responsable de production'];

  function heureCourte(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function nouvelleFormation(opts) {
    opts = opts || {};
    const d = opts.maintenant || new Date();
    return {
      // sujets : intitulés proposés, choisis à plusieurs ; intitule : sujet ou précision écrit à la main
      sujets: [], intitule: '', date: dateLocale(d), debut: heureCourte(d), fin: '',
      formateur: valeur(opts.formateur),
      points: [], methodes: [], documents: [], autresDocuments: '',
      participants: []
    };
  }
  /* Sujets choisis, dans l'ordre de la liste proposée. Une formation enregistrée
     avant le choix multiple avait un seul intitulé : s'il fait partie de la liste,
     c'est son sujet. */
  function sujetsDe(f) {
    f = f || {};
    // un sujet absent de la liste (liste modifiée depuis) est gardé, après ceux de la liste
    let sujets = Array.isArray(f.sujets) ? f.sujets.map(x => valeur(x).trim()).filter(Boolean) : [];
    let intitule = valeur(f.intitule).trim();
    if (!Array.isArray(f.sujets) && INTITULES_FORMATION.indexOf(intitule) >= 0) { sujets = [intitule]; intitule = ''; }
    const rang = (x) => { const k = INTITULES_FORMATION.indexOf(x); return k < 0 ? INTITULES_FORMATION.length : k; };
    sujets = sujets.filter((x, k) => sujets.indexOf(x) === k)
      .map((x, k) => ({ x: x, k: k })).sort((a, b) => (rang(a.x) - rang(b.x)) || (a.k - b.k)).map(o => o.x);
    return { sujets: sujets, intitule: intitule };
  }
  /* Titre de la session : les sujets choisis puis le sujet écrit à la main,
     chacun traduit par L (libellés du pack de langue). */
  function titreFormation(f, L) {
    L = L || (t => t);
    const sj = sujetsDe(f);
    return sj.sujets.map(x => L(x)).concat(sj.intitule ? [L(sj.intitule)] : []).join(', ');
  }
  /* Formation d'un évènement, complétée et nettoyée (jamais modifiée). */
  function formationDe(ev) {
    const f = (ev && ev.formation) || {};
    const sj = sujetsDe(f);
    return {
      sujets: sj.sujets, intitule: sj.intitule, titre: titreFormation(f),
      date: valeur(f.date) || (ev && ev.heure && !isNaN(new Date(ev.heure)) ? dateLocale(new Date(ev.heure)) : ''),
      debut: valeur(f.debut), fin: valeur(f.fin), formateur: valeur(f.formateur).trim(),
      points: (Array.isArray(f.points) ? f.points : []).filter(pt => pt && valeur(pt.libelle).trim()),
      methodes: (Array.isArray(f.methodes) ? f.methodes : []).filter(m => METHODES_FORMATION[m]),
      documents: (Array.isArray(f.documents) ? f.documents : []).filter(x => DOCUMENTS_FORMATION[x]),
      autresDocuments: valeur(f.autresDocuments).trim(),
      participants: (Array.isArray(f.participants) ? f.participants : []).filter(p => p && valeur(p.nom).trim())
    };
  }
  function minutesDe(h) {
    const m = /^(\d{1,2}):(\d{2})/.exec(valeur(h));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  /* Durée de la session en minutes (une session qui passe minuit est comptée). */
  function dureeFormation(f) {
    const a = minutesDe(f && f.debut), b = minutesDe(f && f.fin);
    if (a === null || b === null) return 0;
    return (b - a + 1440) % 1440;
  }
  function texteMinutes(min) {
    if (!min) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return h ? h + ' h ' + pad2(m) : m + ' min';
  }
  /* Signé : la signature est là, ou elle a été recueillie (date) et attend
     d'être relue dans la base photos. */
  function participantSigne(p) { return !!(p && (valeur(p.signature) || p.signeA)); }
  /* Bilan d'une session : comptes et éléments manquants pour valider la formation. */
  function bilanFormation(ev) {
    const f = formationDe(ev);
    const ps = f.participants;
    const c = { acquis: 0, consolider: 0, non: 0 };
    ps.forEach(p => { if (c[p.evaluation] !== undefined) c[p.evaluation]++; });
    const evalues = c.acquis + c.consolider + c.non;
    const signes = ps.filter(participantSigne).length;
    const manques = [];
    if (!f.titre) manques.push('le sujet');
    const duree = dureeFormation(f);
    if (!f.debut || !f.fin) manques.push('les horaires');
    else if (!duree || duree > 12 * 60) manques.push('des horaires cohérents (durée ' + (texteMinutes(duree) || '0 min') + ')');
    if (!f.points.length) manques.push('le programme');
    if (!f.methodes.length) manques.push("la méthode d'évaluation");
    if (!ps.length) manques.push('les participants');
    if (ps.length && evalues < ps.length) manques.push((ps.length - evalues) + (ps.length - evalues > 1 ? ' évaluations' : ' évaluation'));
    if (ps.length && signes < ps.length) manques.push((ps.length - signes) + (ps.length - signes > 1 ? ' signatures' : ' signature'));
    return {
      f: f, participants: ps, n: ps.length, acquis: c.acquis, consolider: c.consolider, non: c.non,
      evalues: evalues, signes: signes, manques: manques, complet: !manques.length, duree: duree
    };
  }
  /* Évènement réellement saisi (les évènements créés puis abandonnés sont ignorés). */
  function evRenseigne(e) {
    if (!e) return false;
    if (estDemande(e)) { const d = demandeDe(e); return !!(d.type || valeur(e.texte) || d.pieces.length); }
    if (e.domaine || valeur(e.texte)) return true;
    const f = e.formation || {};
    return estFormation(e) && (!!titreFormation(f) || (f.participants || []).some(p => p && valeur(p.nom).trim()));
  }
  function demandesDe(intervention) {
    return ((intervention && intervention.evenements) || [])
      .filter(e => estDemande(e) && evRenseigne(e))
      .sort((a, b) => new Date(a.heure || 0) - new Date(b.heure || 0));
  }
  function formationsDe(intervention) {
    return ((intervention && intervention.evenements) || [])
      .filter(e => estFormation(e) && evRenseigne(e))
      .sort((a, b) => new Date(a.heure || 0) - new Date(b.heure || 0));
  }
  /* « 2 sessions — 6 participants (Acquis : 5, À consolider : 1) » */
  function texteFormes(e, L) {
    const ns = e.formations.length, f = e.formes;
    let t = ns + ' ' + L(ns > 1 ? 'sessions' : 'session') + ' — ' + f.n + ' ' + L(f.n > 1 ? 'participants' : 'participant');
    if (f.n) {
      const parts = [L('Acquis') + ' : ' + f.acquis];
      if (f.consolider) parts.push(L('À consolider') + ' : ' + f.consolider);
      if (f.non) parts.push(L('Non acquis') + ' : ' + f.non);
      t += ' (' + parts.join(', ') + ')';
    }
    return t;
  }
  /* Phrase de la validation finale quand le rapport contient une formation. */
  const MENTION_FORMATION = "Le client confirme que les opérateurs listés dans la partie « Formation des opérateurs » ont suivi la formation décrite.";

  /* ===================== Données dérivées ============================= */
  function catalogue(reglages) {
    const S = reglages || {};
    const domaines = {};
    (S.domaines || []).forEach(d => { domaines[d.id] = d; });
    const categories = {};
    (S.categories || []).forEach(c => { categories[c.id] = c; });
    return { domaines: domaines, categories: categories };
  }

  function etat(intervention, reglages) {
    const { domaines, categories } = catalogue(reglages);
    const evs = (intervention.evenements || []).filter(evRenseigne);
    const travaux = evs.filter(estTravail);
    const constats = evs.filter(estConstat);
    const formations = evs.filter(estFormation);
    const demandes = evs.filter(estDemande);
    const parCategorie = {}, parDomaine = {};
    (reglages.categories || []).forEach(c => { parCategorie[c.id] = 0; });
    (reglages.domaines || []).forEach(d => { parDomaine[d.id] = 0; });
    // les catégories (priorités) ne concernent que les constats
    constats.forEach(function (e) {
      parCategorie[e.categorie || 'INFO'] = (parCategorie[e.categorie || 'INFO'] || 0) + 1;
    });
    evs.forEach(function (e) { if (e.domaine && !estFormation(e) && !estDemande(e)) parDomaine[e.domaine] = (parDomaine[e.domaine] || 0) + 1; });
    const duree = dureeTotale(intervention);
    const nbPhotos = evs.reduce(function (a, e) { return a + (e.photos || []).length; }, 0) +
      (intervention.photosLibres || []).length;
    // formation : participants de toutes les sessions et leurs évaluations
    const bilans = formations.map(bilanFormation);
    const somme = (k) => bilans.reduce((a, b) => a + b[k], 0);
    return {
      domaines: domaines, categories: categories, evenements: evs, parCategorie: parCategorie,
      travaux: travaux, constats: constats, corriges: constats.filter(e => e.corrige).length,
      formations: formations, bilansFormation: bilans, demandes: demandes,
      formes: { n: somme('n'), acquis: somme('acquis'), consolider: somme('consolider'), non: somme('non'), signes: somme('signes'),
        // une même personne à deux sessions n'est comptée qu'une fois parmi les « opérateurs formés »
        distincts: new Set([].concat.apply([], bilans.map(b => b.participants.map(p => valeur(p.nom).trim().toLowerCase())))).size },
      parDomaine: parDomaine, duree: duree, nbPhotos: nbPhotos,
      securite: (parCategorie.SECURITE || 0) + (parCategorie.URGENT || 0)
    };
  }

  function evenementsDe(intervention, section) {
    const cats = section.categories || [];
    const rang = (e) => (section.parPriorite ? cats.indexOf(e.categorie || 'INFO') : 0);
    return (intervention.evenements || [])
      .filter(e => evRenseigne(e) && estConstat(e) && cats.indexOf(e.categorie || 'INFO') >= 0)
      .sort((a, b) => (rang(a) - rang(b)) || (new Date(a.heure || 0) - new Date(b.heure || 0)));
  }
  function travauxDe(intervention) {
    return (intervention.evenements || [])
      .filter(e => evRenseigne(e) && estTravail(e))
      .sort((a, b) => new Date(a.heure || 0) - new Date(b.heure || 0));
  }

  /* Plan du rapport selon le type d'intervention.
     - SAV / dépannage : les travaux réalisés d'abord, puis les points relevés ;
     - Audit           : les constats par priorité, puis les travaux éventuels ;
     - SAV + audit     : partie travaux, puis partie constats par priorité.
     Un rapport ancien (sans type) garde le canevas des réglages, sauf s'il contient
     des travaux réalisés : il prend alors le plan « SAV + audit ». */
  function canevasRapport(i, s) {
    const base = (s && s.canevas && s.canevas.sections) ? s.canevas.sections : canevasDefaut().sections;
    const type = (i && i.typeIntervention) || ((i && (i.evenements || []).some(estTravail)) ? 'mixte' : '');
    const sectionFormation = base.filter(x => x && x.type === 'formation')[0] ||
      { id: 'formation', type: 'formation', titre: '0. Formation des opérateurs' };
    const sectionDemandes = base.filter(x => x && x.type === 'demandes')[0] ||
      { id: 'demandes', type: 'demandes', titre: '0. Demandes du client' };
    if (!type) {
      /* Canevas des réglages : les parties Formation et Demandes du client sont
         ajoutées (avant les travaux à prévoir, les pièces, les photos et la validation)
         quand le rapport en contient. */
      const ajouts = [];
      if (formationsDe(i).length && !base.some(x => x && x.type === 'formation')) ajouts.push(sectionFormation);
      if (demandesDe(i).length && !base.some(x => x && x.type === 'demandes')) ajouts.push(sectionDemandes);
      if (!ajouts.length) return base;
      const k = base.findIndex(x => x && (x.id === 'prevoir' || ['pieces', 'photos', 'signature'].indexOf(x.type) >= 0));
      return k < 0 ? base.concat(ajouts) : base.slice(0, k).concat(ajouts, base.slice(k));
    }
    const d = {};
    canevasDefaut().sections.forEach(x => { d[x.id] = x; });
    base.forEach(x => { if (x && x.id) d[x.id] = x; });   // reprend les titres personnalisés
    const avec = (x, titre) => Object.assign({}, x, { titre: titre });
    const travaux = { id: 'travaux', type: 'travaux', titre: '0. Travaux réalisés' };
    const fin = [d.prevoir, d.pieces, d.photos, d.signature].filter(Boolean);
    if (type === 'sav') {
      return [d.synthese, travaux,
        // tous les constats dans une seule partie, les plus prioritaires d'abord
        { id: 'constats', type: 'evenements', titre: '0. Points relevés', parPriorite: true,
          categories: ['SECURITE', 'URGENT', 'HAUTE', 'BASSE', 'INFO'].concat(((s && s.categories) || []).map(c => c.id)) },
        sectionFormation, sectionDemandes]
        .concat(fin);
    }
    /* Catégories ajoutées dans les réglages : aucune partie de ces deux plans ne les
       prenait, leurs constats étaient comptés en synthèse mais jamais imprimés. */
    const parties = [d.secu, d.haute, d.basse, d.info].filter(Boolean);
    const couvertes = {};
    parties.forEach(x => (x.categories || []).forEach(c => { couvertes[c] = true; }));
    const restantes = ((s && s.categories) || []).map(c => c && c.id).filter(c => c && !couvertes[c]);
    const autres = (titre) => restantes.length ? [{ id: 'autres', type: 'evenements', titre: titre, categories: restantes }] : [];
    if (type === 'audit') {
      return [d.synthese].concat(parties, autres('0. Autres points relevés'), [travaux, sectionFormation, sectionDemandes], fin);
    }
    return [d.synthese, travaux,
      avec(d.secu, '0. Constats — Sécurité et urgences'), avec(d.haute, '0. Constats — Priorité haute'),
      avec(d.basse, '0. Constats — Priorité basse'), avec(d.info, '0. Constats — Informations complémentaires')]
      .concat(autres('0. Constats — Autres points'), [sectionFormation, sectionDemandes], fin);
  }

  /* ======================================================================
     PDF
     ====================================================================== */
  class RapportPDF {
    constructor(intervention, reglages, opts) {
      intervention = pourRapport(intervention);
      this.i = intervention;
      this.s = reglages || {};
      this.opts = opts || {};
      /* Langue du rapport : 'fr' (défaut) ou le code de la langue du client.
         Les libellés du modèle sont traduits par langues.js, à l'écriture. */
      this.langue = this.opts.langue || (intervention.langue && intervention.langue.code) || 'fr';
      this.canevas = canevasRapport(intervention, this.s);
      this.etat = etat(intervention, reglages);
      /* Aperçu à l'écran : même mise en page, dessinée sur des canvas
         (aucune visionneuse PDF n'est nécessaire dans le navigateur). */
      this.pdf = this.opts.apercu
        ? new Pdf.Apercu({ margin: M.margin, langue: this.langue })
        : new Pdf.Doc({ margin: M.margin, langue: this.langue });
      this.M = this.pdf.margin;
      this.W = this.pdf.W;
      this.H = this.pdf.H;
      this.CW = this.pdf.contentWidth;
      this.C = COULEURS_PDF;
      this.numeroPhoto = 0;
    }

    /* Traduction d'un libellé du catalogue (domaines, catégories) : ce sont
       des libellés, pas des données du terrain. */
    L(txt) {
      return (global.I18N ? global.I18N.traduire(txt, this.langue) : txt);
    }

    /* --- structure de page (modèle « Compte rendu d'intervention ») --- */

    /* Logo de la société, en haut de page, comme dans l'en-tête du modèle. */
    logoEnTete(largeurCm) {
      const p = this.pdf;
      if (!this.logo) return 0;
      const w = (largeurCm || 10.2) * 28.35;                 // cm -> points
      const h = w * (this.logo.h / this.logo.w);
      p.image(this.logo.bytes, this.M, p.y, w, h);
      p.y += h + 14;
      return h;
    }

    /* Première page : logo, bloc client, titre, bloc « Votre contact ». */
    entetePrincipale() {
      const p = this.pdf, i = this.i, s = this.s;

      if (this.logo) {
        const w = 10.2 * 28.35;
        const h = w * (this.logo.h / this.logo.w);
        p.image(this.logo.bytes, this.M, p.y, w, h);
        p.y += h + 22;
      }

      /* Bloc client : nom, e-mail, téléphone (colonne gauche) et logo (droite),
         exactement les variables {Client_Name} {Mail_Client} {numero_client} {Logo_Client}. */
      const cli = i.client || {};
      const logoCli = this.logoClient;
      const haut = p.y;
      const largLogo = logoCli ? Math.min(150, 90 * (logoCli.w / logoCli.h)) : 0;
      const largGauche = this.CW - (largLogo ? largLogo + 16 : 0);
      let y = haut;
      if (valeur(cli.nom)) { p.text(Pdf.trunc(cli.nom, largGauche, 13, true), this.M, y + 10, { size: 13, font: 'F2', color: this.C.texte }); y += 18; }
      if (valeur(cli.email)) { p.text(Pdf.trunc(cli.email, largGauche, 10.5), this.M, y + 9, { size: 10.5, color: this.C.texte }); y += 15; }
      if (valeur(cli.tel)) { p.text(Pdf.trunc('Tél. ' + cli.tel, largGauche, 12.5), this.M, y + 11, { size: 12.5, color: this.C.texte }); y += 17; }
      if (logoCli) {
        const h = largLogo * (logoCli.h / logoCli.w);
        p.image(logoCli.bytes, this.W - this.M - largLogo, haut, largLogo, Math.min(h, 62));
        y = Math.max(y, haut + Math.min(h, 62));
      }
      p.y = y + 26;

      /* Titre du modèle : « Compte rendu d'intervention » puis la date, centrés
         en cyan BFR, comme le style « Titre » du Google Doc (36 pt). */
      const titre = this.L(titreRapport(i));
      let taille = 30;
      // marge de 10 % : la mesure du gras est approchée
      while (taille > 16 && Pdf.measure(titre, taille, true) > this.CW * 0.9) taille -= 1;
      p.text(titre, this.W / 2, p.y + taille, { size: taille, font: 'F2', color: CYAN, align: 'center' });
      p.y += taille + 8;
      p.text(frDate(i.date), this.W / 2, p.y + taille * 0.72, { size: taille * 0.72, font: 'F2', color: CYAN, align: 'center' });
      p.y += taille * 0.72 + 40;

      /* « Votre contact : » puis le bloc technicien
         ({Name_Technicien} {Poste_Tech} {Mail_Tech} {Num_Tech}). */
      const t = s.technicien || {};
      p.text('Votre contact :', this.M, p.y + 10, { size: 10.5, color: this.C.texte });
      p.y += 20;
      const yBloc = p.y;
      p.text(nomComplet(t) || '—', this.M, yBloc + 11, { size: 12.5, font: 'F2', color: this.C.texte });
      let yt = yBloc + 26;
      const self = this;
      [t.fonction, t.email, t.tel ? 'Tél. ' + t.tel : ''].filter(Boolean).forEach(function (l) {
        p.text(Pdf.trunc(String(l), self.CW, 10.5), self.M, yt, { size: 10.5, color: self.C.texte });
        yt += 15;
      });
      const colleguesP1 = collegues(i, s);
      if (colleguesP1.length > 0) {
        yt += 6;
        p.text(Pdf.trunc(this.L('Accompagné de') + ' : ' + colleguesP1.map(c => c.nom + (c.fonction ? ' (' + self.L(c.fonction) + ')' : '')).join(', '), self.CW, 10),
          self.M, yt, { size: 10, font: 'F2', color: self.C.texte });
        yt += 15;
      }
      p.y = yt + 20;
    }

    /* Pages suivantes : logo réduit et rappel du rapport. */
    enteteSuite() {
      const p = this.pdf, C = this.C;
      if (this.logo) {
        const w = 5.4 * 28.35;
        const h = w * (this.logo.h / this.logo.w);
        p.image(this.logo.bytes, this.M, p.y, w, h);
        p.text(Pdf.trunc('N° ' + valeur(this.i.numero) + ' — ' + valeur(this.i.client && this.i.client.nom), this.CW * 0.65, 9.6),
          this.W - this.M, p.y + h - 3, { size: 9.6, color: C.gris, align: 'right' });
        p.y += h + 8;
      } else {
        p.text(Pdf.trunc(valeur(this.s.societe.nom), this.CW / 3, 10.5, true), this.M, 26, { size: 10.5, font: 'F2', color: C.cyan });
        p.text(Pdf.trunc('N° ' + valeur(this.i.numero) + ' — ' + valeur(this.i.client && this.i.client.nom), this.CW * 0.62, 9.6),
          this.W - this.M, 26, { size: 9.6, color: C.gris, align: 'right' });
        p.y = 34;
      }
      p.line(this.M, p.y, this.W - this.M, p.y, { color: C.bord });
      p.y += 16;
      this.yHautPage = p.y;
    }

    /* Bas de la zone imprimable (au-dessus du pied de page). */
    limiteBas() { return this.pdf.H - this.M - 30; }
    /* Hauteur disponible sur une page de suite, sous l'en-tête et un bandeau de section. */
    hauteurUtile() { return this.limiteBas() - (this.yHautPage || 120) - 26; }

    /* Page 2 du modèle : destinataire, adresse, lieu et date, attention. */
    pageLettre() {
      const p = this.pdf, C = this.C, i = this.i, s = this.s, cli = i.client || {};
      const larg = this.CW * 0.62;
      p.text(Pdf.trunc(valeur(cli.nom), larg, 12.5, true), this.M, p.y + 11, { size: 12.5, font: 'F2', color: C.texte });
      p.y += 22;
      Pdf.wrap(valeur(cli.adresse) || valeur(cli.lieu), larg, 10.5).forEach(function (l) {
        p.text(l, this.M, p.y + 10, { size: 10.5, color: C.texte });
        p.y += 15;
      }, this);
      p.y += 18;
      p.text('À ' + valeur((s.societe && s.societe.lieuLettre) || 'Blyes') + ', le ' + frDate(i.date) + ',',
        this.M, p.y + 10, { size: 10.5, color: C.texte });
      p.y += 22;
      p.text("À l'attention de " + valeur(cli.contact) + ',', this.M, p.y + 10, { size: 10.8, color: C.texte });
      p.y += 26;
    }

    /* ---------- bandeaux, blocs et tableaux ---------- */

    saut(hauteur) {
      const p = this.pdf;
      if (p.y + (hauteur || 0) > p.H - this.M - 30) { p.newPage(); this.enteteSuite(); return true; }
      return false;
    }

    /* Bandeau de section du modèle : fond cyan, texte blanc (petites capitales). */
    titre(txt, sousTitre, reserver) {
      this.saut(42 + (reserver || 0));
      const p = this.pdf, y = p.y, C = this.C;
      let taille = 12.0;
      const large = this.CW - 14 - (sousTitre ? Pdf.measure(sousTitre, 9, false) + 12 : 0);
      while (taille > 8.0 && Pdf.measure(txt, taille, true) > large) taille -= 0.5;
      p.rect(this.M, y, this.CW, 20, { fill: CYAN });
      p.text(txt.toUpperCase(), this.M + 8, y + 13.8, { size: taille, font: 'F2', color: C.blanc });
      if (sousTitre) p.text(sousTitre, this.W - this.M - 8, y + 13.8, { size: 9, color: C.blanc, align: 'right' });
      p.y = y + 26;
    }

    kv(pairs) {
      /* Les lignes sans étiquette (compteur, n° de parc…) ne sont pas imprimées. */
      pairs = (pairs || []).filter(function (it) { return it[0] && valeur(it[1]); });
      const p = this.pdf, C = this.C, gap = 10, colW = (this.CW - gap) / 2;
      let k = 0;
      while (k < pairs.length) {
        const ligne = [];
        while (k < pairs.length && ligne.length < 2) {
          if (pairs[k][2] && ligne.length === 1) break;
          ligne.push(pairs[k]); k++;
        }
        const largeurs = ligne.length === 2 ? [colW, colW] : [ligne[0][2] ? this.CW : colW];
        let h = 0;
        ligne.forEach(function (it, idx) {
          h = Math.max(h, 14 + Pdf.wrap(valeur(it[1]) || '—', largeurs[idx] - 16, 9.8).length * 12.6);
        });
        this.saut(h + 2);
        const y = p.y;
        let x = this.M;
        for (let idx = 0; idx < ligne.length; idx++) {
          p.rect(x, y, largeurs[idx], h, { fill: C.bandeau, stroke: C.bord, lineWidth: 0.5 });
          p.text(ligne[idx][0], x + 8, y + 11.5, { size: 7.8, font: 'F2', color: C.gris });
          p.paragraph(valeur(ligne[idx][1]) || '—', x + 8, y + 13, largeurs[idx] - 16, { size: 9.8, lineHeight: 12.6, color: C.texte });
          x += largeurs[idx] + gap;
        }
        p.y = y + h + 1.5;
      }
      p.y += 6;
    }

    blocTexte(titre, contenu) {
      const p = this.pdf, C = this.C;
      const texte = valeur(contenu);
      const lh = 13.5;
      const lignes = Pdf.wrap(texte || '—', this.CW - 16, 9.8);
      let idx = 0;
      while (idx < lignes.length) {
        const place = Math.floor((p.H - this.M - 16 - p.y - (idx === 0 && titre ? 18 : 4)) / lh);
        if (place < 3) { p.newPage(); this.enteteSuite(); continue; }
        const n = Math.min(place, lignes.length - idx);
        if (idx === 0 && titre) {
          p.text(titre, this.M + 7, p.y + 10, { size: 9.6, font: 'F2', color: C.gris });
          p.y += 15;
        }
        p.rect(this.M, p.y, this.CW, n * lh + 8, { stroke: C.bord, lineWidth: 0.6 });
        for (let j = 0; j < n; j++) p.text(lignes[idx + j], this.M + 8, p.y + 10.5 + j * lh, { size: 9.8, color: C.texte });
        p.y += n * lh + 10;
        idx += n;
      }
      p.y += 4;
    }

    /** Photos avec dimensions harmonisées et centrage propre dans le cadre */
    async photos(liste, avecNumero, estEvenement) {
      const p = this.pdf, C = this.C;
      if (!liste || !liste.length) return;
      const self = this;
      const gap = 10;
      const colW = (this.CW - gap) / 2;
      const hHarmoniseeGrille = 165;       // Hauteur standardisée uniforme pour grille 2 colonnes
      const wHarmoniseeSeule = Math.min(this.CW, 360);  // Format héro pour photo unique
      const hHarmoniseeSeule = 220;        // Hauteur standardisée pour photo unique

      // Cas 1 : Photo unique -> centrée en format standardisé héro
      if (liste.length === 1) {
        const item = liste[0];
        const bytes = Pdf.dataUrlToBytes(item.dataUrl);
        const dims = Pdf.jpegDims(bytes);
        const rImg = (dims.w && dims.h) ? (dims.w / dims.h) : (4 / 3);
        const rBox = (wHarmoniseeSeule - 4) / (hHarmoniseeSeule - 4);

        let imgW, imgH;
        if (rImg >= rBox) {
          imgW = wHarmoniseeSeule - 4;
          imgH = imgW / rImg;
        } else {
          imgH = hHarmoniseeSeule - 4;
          imgW = imgH * rImg;
        }

        const cadreX = this.M + (this.CW - wHarmoniseeSeule) / 2;
        const legendeTexte = avecNumero ? ('Photo ' + (++this.numeroPhoto) + (item.legende ? ' — ' + item.legende : '')) : (item.legende || '');
        const placeRequise = hHarmoniseeSeule + (legendeTexte ? 18 : 0) + 10;
        if (!estEvenement) {
          this.saut(placeRequise);
        }
        const cadreY = p.y;

        p.rect(cadreX, cadreY, wHarmoniseeSeule, hHarmoniseeSeule, { stroke: C.bord, lineWidth: 0.5 });
        const imgX = cadreX + 2 + (wHarmoniseeSeule - 4 - imgW) / 2;
        const imgY = cadreY + 2 + (hHarmoniseeSeule - 4 - imgH) / 2;
        p.image(bytes, imgX, imgY, imgW, imgH);

        if (legendeTexte) {
          p.text(Pdf.trunc(legendeTexte, wHarmoniseeSeule, 8.6), cadreX + wHarmoniseeSeule / 2, cadreY + hHarmoniseeSeule + 12, { size: 8.6, color: C.gris, align: 'center' });
        }
        p.y = cadreY + placeRequise;
        return;
      }

      // Cas 2 : Deux photos ou plus -> grille 2 colonnes avec dimensions harmonisées
      let i = 0;
      for (const item of liste) {
        if (i % 2 === 0) this.lotEnCours = [];
        this.lotEnCours.push(item);
        if (this.lotEnCours.length === 2 || i === liste.length - 1) {
          const lot = this.lotEnCours;
          const legende = avecNumero || lot.some(it => valeur(it.legende));
          const placeRequise = hHarmoniseeGrille + (legende ? 18 : 0) + 10;
          if (!estEvenement) {
            this.saut(placeRequise);
          }
          const y = p.y;

          lot.forEach(function (it, k) {
            const bytes = Pdf.dataUrlToBytes(it.dataUrl);
            const dims = Pdf.jpegDims(bytes);
            const rImg = (dims.w && dims.h) ? (dims.w / dims.h) : (4 / 3);
            const rBox = (colW - 4) / (hHarmoniseeGrille - 4);

            let imgW, imgH;
            if (rImg >= rBox) {
              imgW = colW - 4;
              imgH = imgW / rImg;
            } else {
              imgH = hHarmoniseeGrille - 4;
              imgW = imgH * rImg;
            }

            const x = self.M + k * (colW + gap);
            // Cadre uniforme identique pour toutes les photos
            p.rect(x, y, colW, hHarmoniseeGrille, { stroke: C.bord, lineWidth: 0.5 });
            const imgX = x + 2 + (colW - 4 - imgW) / 2;
            const imgY = y + 2 + (hHarmoniseeGrille - 4 - imgH) / 2;
            p.image(bytes, imgX, imgY, imgW, imgH);

            if (legende) {
              const texte = avecNumero ? ('Photo ' + (++self.numeroPhoto) + (it.legende ? ' — ' + it.legende : '')) : (it.legende || '');
              p.text(Pdf.trunc(texte, colW, 8.2), x, y + hHarmoniseeGrille + 10, { size: 8.2, color: C.gris });
            }
          });
          p.y = y + placeRequise;
        }
        i++;
      }
    }

    /** Bandeau coloré d'un évènement : [n° k/n] domaine — [machine] · heure · CATÉGORIE. */
    bandeauEvenement(ev, numero) {
      const { domaines, categories } = this.etat;
      const cat = estDemande(ev) ? { libelle: typeDemande(ev).libelle, couleur: COULEUR_DEMANDE }
        : estTravail(ev) ? { libelle: 'Travail réalisé', couleur: COULEUR_TRAVAIL }
        : (categories[ev.categorie || 'INFO'] || { libelle: 'Informatif', couleur: '#475569' });
      const dom = estDemande(ev) ? { libelle: 'Demande client', icone: '' } : (domaines[ev.domaine] || { libelle: '—', icone: '' });
      const p = this.pdf, C = this.C;
      const couleur = hexRgb(cat.couleur);
      const fond = hexClair(cat.couleur, 0.9);
      p.rect(this.M, p.y, this.CW, 18, { fill: fond, stroke: couleur, lineWidth: 0.5 });
      p.rect(this.M, p.y, 4, 18, { fill: couleur });
      const libDom = (numero ? numero + '  ·  ' : '') + this.L(dom.libelle);
      const libMach = ev.machineNom ? ' — [' + ev.machineNom + ']' : '';
      p.text(Pdf.trunc(libDom + libMach, this.CW * 0.5, 9.6, true), this.M + 9, p.y + 12.6, { size: 9.6, font: 'F2', color: couleur });
      p.text(heureFr(ev.heure), this.M + this.CW * 0.62, p.y + 12.6, { size: 8.8, color: C.gris, align: 'center' });
      p.text(this.L(cat.libelle).toUpperCase(), this.M + this.CW - 9, p.y + 12.6, { size: 9.0, font: 'F2', color: couleur, align: 'right' });
      p.y += 24;
    }

    /* ---------- Mise en page compacte des évènements ----------
       La place d'un évènement dépend de son nombre de photos :
         0 photo    : bandeau + texte pleine largeur ;
         1 photo    : texte à gauche, photo à droite ;
         2 photos   : texte, puis les deux photos côte à côte ;
         3-4 photos : texte, puis grille de 2 colonnes.
       Les évènements se suivent sur la page ; un évènement n'est jamais coupé
       entre deux pages (sauf s'il est plus haut qu'une page entière). */
    dispositionEvenement(ev) {
      const lh = 13.6, gap = 10;
      const sources = (ev.photos || []).filter(ph => ph && ph.dataUrl);
      const photos = sources.map(ph => {
        const bytes = Pdf.dataUrlToBytes(ph.dataUrl);
        const d = Pdf.jpegDims(bytes);
        return { bytes: bytes, r: (d.w && d.h) ? d.w / d.h : 4 / 3, legende: ph.legende || '' };
      });
      const texte = valeur(ev.texte) || '(aucune annotation)';
      const n = photos.length;
      const L = { sources: sources, photos: photos, texte: texte, n: n, lh: lh, gap: gap, hBandeau: 24, apres: 16, hLegende: n ? 14 : 0,
        mention: mentionEvenement(ev) };
      const hMention = L.mention ? lh + 2 : 0;
      if (n === 1) {
        L.mode = 'cote';
        L.wPhoto = Math.round(this.CW * 0.44);
        L.wTexte = this.CW - L.wPhoto - gap;
        L.lignes = Pdf.wrap(texte, L.wTexte - 18, 10.0);
        const hNaturelle = (L.wPhoto - 4) / photos[0].r + 4;
        L.hPhoto = Math.round(Math.max(130, Math.min(215, hNaturelle)));
        L.hBoite = Math.max(L.lignes.length * lh + 10 + hMention, L.hPhoto);
        L.hCorps = Math.max(L.hBoite, L.hPhoto + L.hLegende);
      } else {
        L.mode = n === 0 ? 'texte' : 'grille';
        L.lignes = Pdf.wrap(texte, this.CW - 18, 10.0);
        L.hBoite = Math.max(L.lignes.length, 1) * lh + 10 + hMention;
        L.colW = (this.CW - gap) / 2;
        L.hCase = n === 2 ? 180 : 150;
        L.rangs = Math.ceil(n / 2);
        L.hCorps = L.hBoite + (n ? 10 + L.rangs * (L.hCase + L.hLegende + 6) : 0);
      }
      L.hTotal = L.hBandeau + L.hCorps + L.apres;
      return L;
    }

    cadrePhoto(ph, x, y, w, h) {
      const p = this.pdf, C = this.C;
      p.rect(x, y, w, h, { stroke: C.bord, lineWidth: 0.5 });
      const rBox = (w - 4) / (h - 4);
      let iw, ih;
      if (ph.r >= rBox) { iw = w - 4; ih = iw / ph.r; } else { ih = h - 4; iw = ih * ph.r; }
      p.image(ph.bytes, x + 2 + (w - 4 - iw) / 2, y + 2 + (h - 4 - ih) / 2, iw, ih);
      const legende = this.L('Photo') + ' ' + (++this.numeroPhoto) + (ph.legende ? ' — ' + ph.legende : '');
      p.text(Pdf.trunc(legende, w, 8.4), x + w / 2, y + h + 10, { size: 8.4, color: C.gris, align: 'center' });
    }

    blocEvenementCompact(ev, numero, L) {
      const p = this.pdf, C = this.C;
      this.bandeauEvenement(ev, numero);
      const y0 = p.y;
      const largeurTexte = L.mode === 'cote' ? L.wTexte : this.CW;
      p.rect(this.M, y0, largeurTexte, L.hBoite, { stroke: C.bord, lineWidth: 0.5 });
      for (let j = 0; j < L.lignes.length; j++) {
        p.text(L.lignes[j], this.M + 9, y0 + 10.5 + j * L.lh, { size: 10.0, color: C.texte });
      }
      if (L.mention) {
        p.text(Pdf.trunc(this.L(L.mention.texte), largeurTexte - 18, 9.6, true), this.M + 9, y0 + 10.5 + L.lignes.length * L.lh + 2,
          { size: 9.6, font: 'F2', color: hexRgb(L.mention.couleur) });
      }
      if (L.mode === 'cote') {
        this.cadrePhoto(L.photos[0], this.M + L.wTexte + L.gap, y0, L.wPhoto, L.hPhoto);
      } else if (L.mode === 'grille') {
        let y = y0 + L.hBoite + 10;
        for (let r = 0; r < L.rangs; r++) {
          for (let c = 0; c < 2; c++) {
            const k = r * 2 + c;
            if (k >= L.n) break;
            // nombre impair : la dernière photo est centrée sous les autres
            const seule = (k === L.n - 1) && (L.n % 2 === 1);
            const x = seule ? this.M + (this.CW - L.colW) / 2 : this.M + c * (L.colW + L.gap);
            this.cadrePhoto(L.photos[k], x, y, L.colW, L.hCase);
          }
          y += L.hCase + L.hLegende + 6;
        }
      }
      p.y = y0 + L.hCorps + L.apres;
    }

    /* Évènement plus haut qu'une page (texte très long) : il commence en haut d'une
       page, le texte se poursuit sur les pages suivantes, puis les photos. */
    async blocEvenementLong(ev, numero, L, titreSection) {
      if (this.pdf.y > (this.yHautPage || 0) + 40) {
        this.pdf.newPage(); this.enteteSuite();
        this.titre(titreSection, this.L('suite'));
      }
      this.bandeauEvenement(ev, numero);
      this.blocTexte(null, L.texte);
      if (L.mention) { this.saut(18); this.pdf.text(this.L(L.mention.texte), this.M + 9, this.pdf.y + 8, { size: 9.6, font: 'F2', color: hexRgb(L.mention.couleur) }); this.pdf.y += 16; }
      if (L.n) await this.photos(L.sources.map(ph => ({ dataUrl: ph.dataUrl, legende: ph.legende || '' })), true, false);
      this.pdf.y += 6;
    }

    /** Un évènement : bandeau coloré (catégorie + domaine + heure), texte, photos.
        Mise en page « une page par évènement » (réglage). */
    async blocEvenement(ev, index) {
      const p = this.pdf, C = this.C;
      const texte = valeur(ev.texte) || '(aucune annotation)';
      const lh = 13.6;
      const lignes = Pdf.wrap(texte, this.CW - 18, 10.0);
      const photosEv = (ev.photos || []).filter(ph => ph.dataUrl);

      // 1. Bandeau de domaine / machine / heure / catégorie
      this.bandeauEvenement(ev, '');

      // 2. Encadré de texte / commentaire
      const nbLignes = Math.max(lignes.length, 1);
      const hBoite = nbLignes * lh + 10;
      if (p.y + hBoite + 4 > this.limiteBas()) {
        /* Texte plus haut que la place restante : il se poursuit sur les pages suivantes
           (avant, il était dessiné d'un bloc, par-dessus le pied de page et hors de la page). */
        this.blocTexte(null, texte);
      } else {
        p.rect(this.M, p.y, this.CW, hBoite, { stroke: C.bord, lineWidth: 0.5 });
        for (let j = 0; j < lignes.length; j++) {
          p.text(lignes[j], this.M + 9, p.y + 10.5 + j * lh, { size: 10.0, color: C.texte });
        }
        p.y += hBoite + 4;
      }
      const mention = mentionEvenement(ev);
      if (mention) { this.saut(18); p.text(this.L(mention.texte), this.M + 9, p.y + 9, { size: 9.6, font: 'F2', color: hexRgb(mention.couleur) }); p.y += 16; }
      p.y += 10;

      // 3. Photos harmonisées de l'évènement : une rangée qui ne tient plus passe à la page suivante
      if (photosEv.length) {
        await this.photos(photosEv.map(ph => ({ dataUrl: ph.dataUrl, legende: ph.legende || '' })), true, false);
      }
    }

    /* ---------- Formation des opérateurs ---------- */

    /** Bandeau violet d'une session : [n° k/n] intitulé — [machine] · horaires · FORMATION. */
    bandeauFormation(ev, numero, f) {
      const p = this.pdf, C = this.C;
      const couleur = hexRgb(COULEUR_FORMATION);
      p.rect(this.M, p.y, this.CW, 18, { fill: hexClair(COULEUR_FORMATION, 0.9), stroke: couleur, lineWidth: 0.5 });
      p.rect(this.M, p.y, 4, 18, { fill: couleur });
      const lib = (numero ? numero + '  ·  ' : '') + (titreFormation(f, t => this.L(t)) || this.L('Formation')) +
        (ev.machineNom ? ' — [' + ev.machineNom + ']' : '');
      p.text(Pdf.trunc(lib, this.CW * 0.56, 9.6, true), this.M + 9, p.y + 12.6, { size: 9.6, font: 'F2', color: couleur });
      const horaires = [f.debut, f.fin].filter(Boolean).join(' - ');
      if (horaires) p.text(horaires, this.M + this.CW * 0.7, p.y + 12.6, { size: 8.8, color: C.gris, align: 'center' });
      p.text(this.L('Formation').toUpperCase(), this.M + this.CW - 9, p.y + 12.6, { size: 9.0, font: 'F2', color: couleur, align: 'right', bold: true });
      p.y += 24;
    }

    /** Programme : un point abordé par ligne, précédé d'une coche violette. */
    programmeFormation(f) {
      const p = this.pdf, C = this.C, violet = hexRgb(COULEUR_FORMATION);
      if (!f.points.length) return;
      const lh = 12.6;
      const items = f.points.map(pt => Pdf.wrap(this.L(pt.libelle), this.CW - 30, 9.6));
      this.saut(18 + Math.min(items.reduce((a, l) => a + l.length, 0), 4) * lh);
      p.text('Programme de la formation (points abordés)', this.M + 2, p.y + 10, { size: 9.4, font: 'F2', color: C.gris });
      p.y += 17;
      items.forEach(lignes => {
        const h = lignes.length * lh + 2;
        this.saut(h);
        const y = p.y;
        p.line(this.M + 8, y + 5.2, this.M + 11.2, y + 8.6, { color: violet, width: 1.6 });
        p.line(this.M + 11.2, y + 8.6, this.M + 17.5, y + 1.4, { color: violet, width: 1.6 });
        lignes.forEach((l, k) => p.text(l, this.M + 24, y + 9.2 + k * lh, { size: 9.6, color: C.texte }));
        p.y = y + h;
      });
      p.y += 8;
    }

    /** Feuille d'émargement : n°, nom, fonction, évaluation et signature de chaque participant. */
    async emargementFormation(b) {
      const p = this.pdf, C = this.C, violet = hexRgb(COULEUR_FORMATION);
      const ps = b.participants;
      if (!ps.length) {
        this.saut(36);
        p.text("Feuille d'émargement", this.M + 2, p.y + 10, { size: 9.4, font: 'F2', color: C.gris });
        p.text('Aucun participant enregistré.', this.M + 8, p.y + 26, { size: 9.6, color: C.gris });
        p.y += 38;
        return;
      }
      const colN = 24, reste = this.CW - colN;
      const colNom = Math.round(reste * 0.31), colFct = Math.round(reste * 0.25), colEval = Math.round(reste * 0.18);
      const colSig = reste - colNom - colFct - colEval;
      const xs = [this.M, this.M + colN, this.M + colN + colNom, this.M + colN + colNom + colFct, this.M + colN + colNom + colFct + colEval];
      const largeurs = [colN, colNom, colFct, colEval, colSig];
      const hEntete = 20, hLigne = 40;
      // le titre du tableau reste avec l'en-tête et les deux premières lignes
      this.saut(16 + hEntete + hLigne * Math.min(ps.length, 2) + 6);
      p.text("Feuille d'émargement", this.M + 2, p.y + 10, { size: 9.4, font: 'F2', color: C.gris });
      p.y += 16;
      let y = p.y;
      const entete = () => {
        p.rect(this.M, y, this.CW, hEntete, { fill: hexClair(COULEUR_FORMATION, 0.9), stroke: C.bordFort, lineWidth: 0.6 });
        [['N°', true], ['Nom et prénom'], ['Fonction / poste'], ['Évaluation', true], ['Signature', true]].forEach((c, k) => {
          const x = c[1] ? xs[k] + largeurs[k] / 2 : xs[k] + 6;
          p.text(c[0], x, y + 13.5, { size: 9.2, font: 'F2', color: violet, align: c[1] ? 'center' : 'left', bold: true });
          if (k) p.line(xs[k], y, xs[k], y + hEntete, { color: C.bordFort, width: 0.6 });
        });
        y += hEntete;
      };
      entete();
      for (let k = 0; k < ps.length; k++) {
        const pa = ps[k];
        if (y + hLigne > this.limiteBas()) { p.newPage(); this.enteteSuite(); y = p.y + 4; entete(); }
        p.rect(this.M, y, this.CW, hLigne, { fill: [1, 1, 1], stroke: C.bord, lineWidth: 0.4 });
        const yc = y + hLigne / 2 + 3.4;
        p.text(String(k + 1), xs[0] + colN / 2, yc, { size: 9.2, color: C.gris, align: 'center' });
        const deuxLignes = (txt, x, w, opt) => {
          const lignes = Pdf.wrap(txt, w, opt.size, opt.bold).slice(0, 2);
          lignes.forEach((l, j) => p.text(Pdf.trunc(l, w, opt.size, opt.bold), x, yc - (lignes.length - 1) * 5.6 + j * 11.2, opt));
        };
        deuxLignes(valeur(pa.nom).trim(), xs[1] + 6, colNom - 12, { size: 9.6, font: 'F2', bold: true, color: C.texte });
        deuxLignes(valeur(pa.fonction) ? this.L(valeur(pa.fonction).trim()) : '—', xs[2] + 6, colFct - 12, { size: 9.0, color: C.texte });
        const ev = EVALUATIONS[pa.evaluation];
        p.text(ev ? ev.libelle : 'Non évalué', xs[3] + colEval / 2, yc,
          { size: 9.2, font: ev ? 'F2' : 'F1', bold: !!ev, color: ev ? hexRgb(ev.couleur) : C.gris, align: 'center' });
        const sig = valeur(pa.signature) ? await toJpeg(pa.signature, 500, 0.85) : null;
        if (sig) {
          const maxW = colSig - 10, maxH = hLigne - 6;
          let w = maxW, h = w * (sig.h / sig.w);
          if (h > maxH) { h = maxH; w = h * (sig.w / sig.h); }
          p.image(Pdf.dataUrlToBytes(sig.dataUrl), xs[4] + (colSig - w) / 2, y + (hLigne - h) / 2, w, h);
        } else {
          p.text(pa.signeA ? 'Signé' : 'Non signé', xs[4] + colSig / 2, yc, { size: 8.8, color: C.gris, align: 'center' });
        }
        for (let c = 1; c < 5; c++) p.line(xs[c], y, xs[c], y + hLigne, { color: C.bord, width: 0.4 });
        y += hLigne;
      }
      p.y = y + 6;
    }

    /** Une session de formation complète. */
    async blocFormation(ev, numero, titreSection) {
      const p = this.pdf, i = this.i, s = this.s;
      const b = bilanFormation(ev), f = b.f;
      // une session commence sur une page où tiennent son bandeau, sa fiche et le début du programme
      if (p.y + 170 > this.limiteBas()) { p.newPage(); this.enteteSuite(); this.titre(titreSection, this.L('suite')); }
      this.bandeauFormation(ev, numero, f);
      const horaires = [f.debut, f.fin].filter(Boolean).join(' - ');
      const duree = texteMinutes(b.duree);
      const docs = f.documents.map(x => this.L(DOCUMENTS_FORMATION[x])).concat(f.autresDocuments ? [f.autresDocuments] : []);
      const sujets = titreFormation(f, t => this.L(t));
      const plusieurs = (f.sujets.length + (f.intitule ? 1 : 0)) > 1;
      const coupe = Pdf.measure(sujets, 9.6, true) > this.CW * 0.56 - 30;   // le bandeau l'a raccourci
      this.kv([
        ['Formateur', f.formateur || nomTechnicien(i, s) || '—'],
        ['Date et horaires', [frDate(f.date), horaires].filter(Boolean).join(', ') + (duree ? ' (' + duree + ')' : '') || '—'],
        // plusieurs sujets : la liste complète, sur toute la largeur (le bandeau peut la couper)
        [plusieurs ? 'Sujets' : (coupe ? 'Sujet' : ''), sujets, true],
        ["Méthode d'évaluation", f.methodes.map(m => this.L(METHODES_FORMATION[m])).join(', ') || '—', true],
        ['Documents remis', docs.join(', ') || '—', true]
      ]);
      this.programmeFormation(f);
      if (valeur(ev.texte)) this.blocTexte('Contenu et observations', ev.texte);
      await this.emargementFormation(b);
      if (b.n) {
        // bilan de la session
        const morceaux = [b.n + ' ' + this.L(b.n > 1 ? 'participants' : 'participant'),
          this.L('Acquis') + ' : ' + b.acquis];
        if (b.consolider) morceaux.push(this.L('À consolider') + ' : ' + b.consolider);
        if (b.non) morceaux.push(this.L('Non acquis') + ' : ' + b.non);
        morceaux.push(this.L('Émargement') + ' : ' + b.signes + '/' + b.n);
        this.saut(20);
        p.text(Pdf.trunc(this.L('Bilan') + ' : ' + morceaux.join('  ·  '), this.CW - 8, 9.6, true), this.M + 4, p.y + 10,
          { size: 9.6, font: 'F2', color: hexRgb(b.signes === b.n && b.evalues === b.n ? COULEUR_FORMATION : '#c2410c') });
        p.y += 18;
      }
      // attestation de la session
      let attestation = 'Chaque participant atteste, par sa signature, avoir suivi la formation décrite ci-dessus. Le formateur atteste l\'évaluation indiquée pour chaque participant.';
      if (b.consolider || b.non) attestation += ' Un complément de formation est recommandé pour les participants « À consolider » ou « Non acquis ».';
      const texteAtt = traduirePhrases(attestation, this.langue);
      const hA = Pdf.wrap(texteAtt, this.CW - 16, 8.6).length * 11.4 + 8;
      this.saut(hA + 4);
      p.rect(this.M, p.y, this.CW, hA, { fill: hexClair(COULEUR_FORMATION, 0.94), stroke: hexClair(COULEUR_FORMATION, 0.6), lineWidth: 0.5 });
      p.paragraph(texteAtt, this.M + 8, p.y + 2, this.CW - 16, { size: 8.6, lineHeight: 11.4, color: [0.3, 0.16, 0.55] });
      p.y += hA + 10;
      const phs = (ev.photos || []).filter(ph => ph && ph.dataUrl);
      if (phs.length) await this.photos(phs.map(ph => ({ dataUrl: ph.dataUrl, legende: ph.legende || '' })), true, false);
      p.y += 10;
    }

    texteFormes() { return texteFormes(this.etat, t => this.L(t)); }

    async blocSynthese() {
      const p = this.pdf, C = this.C, i = this.i, e = this.etat;
      // bandeau de compteurs par catégorie
      // une case « Travaux réalisés » (en vert) puis une case par priorité de constat
      const cases = [];
      if (e.travaux.length) cases.push({ n: e.travaux.length, libelle: 'Travaux réalisés', couleur: COULEUR_TRAVAIL });
      (this.s.categories || []).filter(c => e.parCategorie[c.id])
        .forEach(c => cases.push({ n: e.parCategorie[c.id], libelle: c.libelle, couleur: c.couleur }));
      if (e.formes.n) cases.push({ n: e.formes.distincts, libelle: 'Opérateurs formés', couleur: COULEUR_FORMATION });
      if (cases.length) {
        const nb = cases.length;
        const caseW = (this.CW - (nb - 1) * 5) / nb;
        this.saut(33);
        const y = p.y;
        cases.forEach(function (c, k) {
          const x = this.M + k * (caseW + 5);
          p.rect(x, y, caseW, 33, { fill: hexClair(c.couleur, 0.88), stroke: hexRgb(c.couleur), lineWidth: 0.5 });
          p.text(String(c.n), x + caseW / 2, y + 16, { size: 16, font: 'F2', color: hexRgb(c.couleur), align: 'center' });
          p.text(Pdf.trunc(this.L(c.libelle), caseW - 6, 7.8), x + caseW / 2, y + 27.5, { size: 7.8, color: C.gris, align: 'center' });
        }, this);
        p.y = y + 41;
      }
      // répartition par domaine + chrono
      const domaines = (this.s.domaines || []).filter(d => e.parDomaine[d.id]);
      const lignes = [];
      domaines.forEach(function (d) {
        lignes.push([d.libelle, String(e.parDomaine[d.id]) + ' évènement(s)']);
      });
      lignes.push(['Heures passées sur site', formatDuree(e.duree) ? formatDuree(e.duree) + ' (' + dureeDecimale(e.duree) + ' h)' : '—']);
      lignes.push(['Photos jointes', String(e.nbPhotos)]);
      lignes.push(['Points de sécurité / urgence', String(e.securite)]);
      if (e.corriges) lignes.push(['Constats corrigés sur place', String(e.corriges)]);
      if (e.formations.length) lignes.push(['Formation des opérateurs', this.texteFormes()]);
      if (e.demandes.length) lignes.push(['Demandes du client', texteDemandes(e.demandes, t => this.L(t))]);
      if (travauxTermines(i)) lignes.push(['Travaux terminés', travauxTermines(i)]);
      this.kv(lignes.map(function (l) { return [l[0], l[1], true]; }));

      if (valeur(i.resumeTechnicien)) this.blocTexte('Synthèse du technicien', i.resumeTechnicien);
      if (valeur(i.objet)) this.blocTexte('Objet / demande du client', i.objet);
    }

    async blocPieces(pcs) {
      const p = this.pdf, C = this.C;
      if (!pcs || !pcs.length) return;
      const avecPhotos = pcs.some(it => it && it.photo);
      /* Photos en grand : vignette de 2,5 cm (72 pt) dans une colonne de 2,9 cm. */
      const TAILLE_PHOTO = 72;
      const colPhotoW = avecPhotos ? TAILLE_PHOTO + 10 : 0;
      const remW = this.CW - colPhotoW;
      const colDenomW = avecPhotos ? Math.round(remW * 0.34) : Math.round(this.CW * 0.36);
      const colRefW = avecPhotos ? Math.round(remW * 0.22) : Math.round(this.CW * 0.22);
      const colMachW = avecPhotos ? Math.round(remW * 0.31) : Math.round(this.CW * 0.28);
      const colQteW = remW - (colDenomW + colRefW + colMachW);
      const hLigne = avecPhotos ? TAILLE_PHOTO + 8 : 22;
      const hEntete = 20;

      // en-tête + 2 lignes au moins sur la page (même réserve que pour le titre de la section)
      this.saut(hEntete + hLigne * Math.min(pcs.length, 2) + 10);
      let y = p.y;

      const tracerEntete = () => {
        p.rect(this.M, y, this.CW, hEntete, { fill: C.bleuClair, stroke: C.bordFort, lineWidth: 0.6 });
        let curX = this.M;
        if (avecPhotos) {
          p.text(this.L('Photo'), curX + colPhotoW / 2, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu, align: 'center' });
          p.line(curX + colPhotoW, y, curX + colPhotoW, y + hEntete, { color: C.bordFort, width: 0.6 });
          curX += colPhotoW;
        }
        p.text(this.L('Dénomination'), curX + 7, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });
        p.line(curX + colDenomW, y, curX + colDenomW, y + hEntete, { color: C.bordFort, width: 0.6 });
        curX += colDenomW;
        p.text(this.L('Référence'), curX + 7, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });
        p.line(curX + colRefW, y, curX + colRefW, y + hEntete, { color: C.bordFort, width: 0.6 });
        curX += colRefW;
        p.text(this.L('Machine (N° série)'), curX + 7, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });
        p.line(curX + colMachW, y, curX + colMachW, y + hEntete, { color: C.bordFort, width: 0.6 });
        curX += colMachW;
        p.text(this.L('Quantité'), curX + colQteW / 2, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu, align: 'center' });
        y += hEntete;
      };

      tracerEntete();

      for (let idx = 0; idx < pcs.length; idx++) {
        const item = pcs[idx];
        if (y + hLigne > p.H - this.M - 35) {
          p.newPage();
          this.enteteSuite();
          y = p.y + 4;
          tracerEntete();
        }

        const fond = (idx % 2 === 1) ? [0.97, 0.98, 0.99] : [1, 1, 1];
        p.rect(this.M, y, this.CW, hLigne, { fill: fond, stroke: C.bord, lineWidth: 0.4 });
        let rowX = this.M;

        if (avecPhotos) {
          if (item.photo) {
            try {
              /* toJpeg() renvoie { dataUrl, w, h } : les octets de l'image sont à
                 extraire du dataUrl (avant, le code lisait un « jp.bytes » qui n'existe
                 pas : la photo n'était jamais dessinée et la case affichait « — »). */
              const jp = await toJpeg(item.photo, 500, 0.85);
              const octets = (jp && jp.dataUrl) ? Pdf.dataUrlToBytes(jp.dataUrl) : null;
              if (octets) {
                const rImg = (jp.w && jp.h) ? (jp.w / jp.h) : 1;
                const maxBox = TAILLE_PHOTO;
                let imgW = maxBox, imgH = maxBox;
                if (rImg >= 1) {
                  imgH = maxBox / rImg;
                } else {
                  imgW = maxBox * rImg;
                }
                const imgX = rowX + (colPhotoW - imgW) / 2;
                const imgY = y + (hLigne - imgH) / 2;
                p.image(octets, imgX, imgY, imgW, imgH);
              } else {
                p.text('—', rowX + colPhotoW / 2, y + hLigne / 2 + 3.5, { size: 9.4, color: C.gris, align: 'center' });
              }
            } catch (_) {
              p.text('—', rowX + colPhotoW / 2, y + hLigne / 2 + 3.5, { size: 9.4, color: C.gris, align: 'center' });
            }
          } else {
            p.text('—', rowX + colPhotoW / 2, y + hLigne / 2 + 3.5, { size: 9.4, color: C.gris, align: 'center' });
          }
          p.line(rowX + colPhotoW, y, rowX + colPhotoW, y + hLigne, { color: C.bord, width: 0.4 });
          rowX += colPhotoW;
        }

        const denom = valeur(item.denomination || item.designation) || '—';
        const ref = valeur(item.reference) || '—';
        const qte = String(valeur(item.quantite) || 1);
        const machInfo = infoMachinePiece(item, this.i);
        const textY = avecPhotos ? (y + hLigne / 2 + 3.5) : (y + 14.5);

        if (avecPhotos) {
          // ligne haute : la dénomination peut tenir sur 3 lignes, centrées verticalement
          const lignesDenom = Pdf.wrap(denom, colDenomW - 14, 9.4).slice(0, 3);
          const y0 = y + hLigne / 2 + 3.5 - (lignesDenom.length - 1) * 6;
          lignesDenom.forEach((l, k) => p.text(Pdf.trunc(l, colDenomW - 14, 9.4, false), rowX + 7, y0 + k * 12, { size: 9.4, color: C.texte }));
        } else {
          p.text(Pdf.trunc(denom, colDenomW - 14, 9.4, false), rowX + 7, textY, { size: 9.4, color: C.texte });
        }
        p.line(rowX + colDenomW, y, rowX + colDenomW, y + hLigne, { color: C.bord, width: 0.4 });
        rowX += colDenomW;

        p.text(Pdf.trunc(ref, colRefW - 14, 9.4, false), rowX + 7, textY, { size: 9.4, font: 'F2', color: C.texte });
        p.line(rowX + colRefW, y, rowX + colRefW, y + hLigne, { color: C.bord, width: 0.4 });
        rowX += colRefW;

        if (avecPhotos) {
          if (machInfo.serie) {
            const yS = machInfo.designation ? y + hLigne / 2 - 2.5 : textY;
            p.text(Pdf.trunc('N° ' + machInfo.serie, colMachW - 14, 9.4, false), rowX + 7, yS, { size: 9.4, font: 'F2', color: C.bleu });
            if (machInfo.designation) {
              p.text(Pdf.trunc(machInfo.designation, colMachW - 14, 8.5, false), rowX + 7, yS + 13, { size: 8.5, color: C.texte });
            }
          } else {
            p.text(Pdf.trunc(machInfo.designation || '—', colMachW - 14, 9.4, false), rowX + 7, textY, { size: 9.4, color: machInfo.designation ? C.texte : C.gris });
          }
        } else {
          p.text(Pdf.trunc(machInfo.libelle || '—', colMachW - 14, 9.2, false), rowX + 7, textY, { size: 9.2, color: (machInfo.libelle && machInfo.libelle !== '—') ? C.texte : C.gris });
        }
        p.line(rowX + colMachW, y, rowX + colMachW, y + hLigne, { color: C.bord, width: 0.4 });
        rowX += colMachW;

        p.text(qte, rowX + colQteW / 2, textY, { size: 9.4, font: 'F2', color: C.texte, align: 'center' });

        y += hLigne;
      }

      p.y = y + 5;
      const mentionPcs = this.L('La signature du client vaut pour acceptation du devis final et validation des pièces de rechange ci-dessus.');
      p.paragraph(mentionPcs, this.M + 4, p.y, this.CW - 8, { size: 8.5, font: 'F1', color: C.gris });
      p.y += 13;
    }

    async blocJours(jours) {
      const p = this.pdf, C = this.C;
      if (!jours || !jours.length) return;
      const colDateW = this.CW * 0.18;
      const colHorairesW = this.CW * 0.22;
      const colPauseW = this.CW * 0.14;
      const colDureeW = this.CW * 0.18;
      const colDescW = this.CW * 0.28;
      const hLigne = 20;
      const hEntete = 20;

      this.saut(hEntete + hLigne * Math.min(jours.length + 1, 3) + 20);
      let y = p.y;

      const dessinerEntete = () => {
        p.rect(this.M, y, this.CW, hEntete, { fill: C.bleuClair, stroke: C.bordFort, lineWidth: 0.6 });
        p.text(this.L('Date'), this.M + 6, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });
        p.text(this.L('Horaires sur site'), this.M + colDateW + 6, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });
        p.text(this.L('Pause'), this.M + colDateW + colHorairesW + colPauseW / 2, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu, align: 'center' });
        p.text(this.L('Durée sur site'), this.M + colDateW + colHorairesW + colPauseW + colDureeW / 2, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu, align: 'center' });
        p.text(this.L('Activité / Travaux'), this.M + colDateW + colHorairesW + colPauseW + colDureeW + 6, y + 13.5, { size: 9.4, font: 'F2', color: C.bleu });

        let cx = this.M + colDateW;
        p.line(cx, y, cx, y + hEntete, { color: C.bordFort, width: 0.6 });
        cx += colHorairesW;
        p.line(cx, y, cx, y + hEntete, { color: C.bordFort, width: 0.6 });
        cx += colPauseW;
        p.line(cx, y, cx, y + hEntete, { color: C.bordFort, width: 0.6 });
        cx += colDureeW;
        p.line(cx, y, cx, y + hEntete, { color: C.bordFort, width: 0.6 });
        y += hEntete;
      };

      dessinerEntete();

      let totalMs = 0;
      for (let idx = 0; idx < jours.length; idx++) {
        const item = jours[idx];
        if (y + hLigne > p.H - this.M - 35) {
          p.newPage();
          this.enteteSuite();
          y = p.y + 4;
          dessinerEntete();
        }

        const fond = (idx % 2 === 1) ? [0.97, 0.98, 0.99] : [1, 1, 1];
        p.rect(this.M, y, this.CW, hLigne, { fill: fond, stroke: C.bord, lineWidth: 0.4 });

        const dt = frDate(item.date) || '—';
        const hor = item.enCours ? (item.debut + ' - ' + this.L('en cours')) : ((item.debut && item.fin) ? (item.debut + ' - ' + item.fin) : (item.debut || item.fin || '—'));
        const pauseTxt = item.pauseMinutes ? (item.pauseMinutes + ' min') : '—';
        const msJ = msJour(item);
        totalMs += msJ;
        const durTxt = texteDureeJour(msJ);
        const desc = valeur(item.description || item.activite) || '—';

        p.text(Pdf.trunc(dt, colDateW - 8, 9.2, false), this.M + 6, y + 13.5, { size: 9.2, color: C.texte });
        p.text(Pdf.trunc(hor, colHorairesW - 8, 9.2, false), this.M + colDateW + 6, y + 13.5, { size: 9.2, color: C.texte });
        p.text(pauseTxt, this.M + colDateW + colHorairesW + colPauseW / 2, y + 13.5, { size: 9.2, color: C.texte, align: 'center' });
        p.text(durTxt, this.M + colDateW + colHorairesW + colPauseW + colDureeW / 2, y + 13.5, { size: 9.2, font: 'F2', color: C.texte, align: 'center' });
        p.text(Pdf.trunc(desc, colDescW - 8, 9.2, false), this.M + colDateW + colHorairesW + colPauseW + colDureeW + 6, y + 13.5, { size: 9.2, color: C.texte });

        let cx = this.M + colDateW;
        p.line(cx, y, cx, y + hLigne, { color: C.bord, width: 0.4 });
        cx += colHorairesW;
        p.line(cx, y, cx, y + hLigne, { color: C.bord, width: 0.4 });
        cx += colPauseW;
        p.line(cx, y, cx, y + hLigne, { color: C.bord, width: 0.4 });
        cx += colDureeW;
        p.line(cx, y, cx, y + hLigne, { color: C.bord, width: 0.4 });

        y += hLigne;
      }

      // Ligne total cumulé
      p.rect(this.M, y, this.CW, hLigne, { fill: C.bleuClair, stroke: C.bordFort, lineWidth: 0.6 });
      p.text(this.L('Total cumulé'), this.M + 6, y + 13.5, { size: 9.5, font: 'F2', color: C.bleu });
      const totTxt = texteDureeJour(totalMs);
      p.text(totTxt, this.M + colDateW + colHorairesW + colPauseW + colDureeW / 2, y + 13.5, { size: 9.5, font: 'F2', color: C.bleu, align: 'center' });
      y += hLigne + 8;
      p.y = y;
    }

    /* Mention de validation (mention client + pièces + trajet + formation), traduite. */
    mentionValidation() {
      const i = this.i, s = this.s;
      const pcs = piecesRapport(i);
      let mention = mentionClient(s);
      if (pcs.length > 0) {
        mention += " La signature du client vaut pour acceptation du devis final et validation des pièces de rechange ci-dessus.";
      }
      const tr = calculerTrajet(i.trajet, this.etat.duree);
      // seulement tant que le retour réel n'est pas confirmé (avant, la phrase restait après)
      if (tr && tr.actif && tr.retour && tr.retour.estime) {
        mention += " La durée du trajet retour est estimée sur la base du trajet aller constaté.";
      }
      if (this.etat.formations.length) mention += ' ' + MENTION_FORMATION;
      return traduirePhrases(mention, this.langue);
    }
    /* Hauteur du bloc de validation : le titre « Validation » la réserve, pour ne
       jamais rester seul en bas de page. */
    hauteurValidation() {
      const hT = Pdf.wrap(this.mentionValidation(), this.CW - 16, 8.8).length * 11.8 + 10;
      const hEtat = (travauxTermines(this.i) || valeur(this.i.faitLe)) ? 22 : 0;
      return hEtat + hT + 124 + 26;
    }

    async blocSignatures(titre) {
      const p = this.pdf, C = this.C, i = this.i, s = this.s;
      const sigClient = await toJpeg((i.signatureClient || {}).dataUrl, 900, 0.9);
      const sigTech = await toJpeg(s.technicien && s.technicien.signature, 900, 0.9);
      const mentionTraduite = this.mentionValidation();
      const hT = Pdf.wrap(mentionTraduite, this.CW - 16, 8.8).length * 11.8 + 10;
      const hBloc = 124;
      // comme sur la fiche papier : « Travaux terminés : Oui — Fait le … » avant les signatures
      const tt = travauxTermines(i), faitLe = valeur(i.faitLe);
      const hEtat = (tt || faitLe) ? 22 : 0;
      this.saut(hEtat + hT + hBloc + 26);
      if (hEtat) {
        const yE = p.y + 12;
        if (tt) {
          const lib = this.L('Travaux terminés') + ' :';   // l'espace final serait retiré à l'impression
          p.text(lib, this.M, yE, { size: 10.5, font: 'F2', color: C.texte });
          p.text(this.L(tt), this.M + Pdf.measure(lib, 10.5, true) + 5, yE, { size: 10.5, font: 'F2', color: hexRgb(COULEURS_TERMINES[tt]) });
        }
        if (faitLe) p.text(this.L('Fait le') + ' ' + frDate(faitLe), this.M + this.CW, yE, { size: 10, color: C.texte, align: 'right' });
        p.y += hEtat;
      }
      const y0 = p.y;
      p.rect(this.M, y0, this.CW, hT, { fill: [1, 0.976, 0.929], stroke: [0.99, 0.9, 0.6], lineWidth: 0.5 });
      p.paragraph(mentionTraduite, this.M + 8, y0 + 3, this.CW - 16, { size: 8.8, lineHeight: 11.8, color: [0.42, 0.29, 0.05] });
      const y = y0 + hT + 10;
      const colW = (this.CW - 10) / 2;
      // fonction (traduite si c'est une fonction proposée par l'appli) et contact de chaque colonne
      const moteur = this;
      const personnes = [i.signatureClient || {}, { fonction: s.technicien && s.technicien.fonction, contact: contactTech(s.technicien) }];
      const lignesMention = personnes.map(function (c) {
        const fct = valeur(c.fonction) ? moteur.L(valeur(c.fonction).trim()) : '', contact = valeur(c.contact);
        const une = [fct, contact].filter(Boolean).join(' — ');
        if (!une) return [];
        const large = colW - 14;
        if (Pdf.measure(une, 8.5, false) <= large) return [{ t: une, size: 8.5 }];
        // sur deux lignes ; une ligne encore trop longue est écrite un peu plus petit, puis coupée en dernier recours
        return [fct, contact].filter(Boolean).map(function (l) {
          const w = Pdf.measure(l, 8.5, false);
          const size = w <= large ? 8.5 : Math.max(6.8, Math.floor(8.5 * large / w * 10) / 10);
          return { t: Pdf.trunc(l, large, size, false), size: size };
        });
      });
      const decalage = lignesMention.some(function (l) { return l.length > 1; }) ? 11 : 0;
      [0, 1].forEach(function (k) {
        const x = this.M + k * (colW + 10);
        p.rect(x, y, colW, hBloc, { stroke: C.bordFort, lineWidth: 0.8 });
        p.rect(x + 0.5, y + 0.5, colW - 1, 17, { fill: C.bleuClair });
        p.text(k === 0 ? 'Le client (bon pour accord)' : 'Le technicien', x + 7, y + 12, { size: 9.4, font: 'F2', color: C.bleu });
        p.line(x, y + 17.5, x + colW, y + 17.5, { color: C.bordFort, width: 0.8 });
        const c = k === 0 ? (i.signatureClient || {}) : { nom: nomTechnicien(i, s), fonction: s.technicien && s.technicien.fonction, contact: contactTech(s.technicien), date: i.date, heure: heureFr(i.chrono && i.chrono.fin) };
        p.text(Pdf.trunc(valeur(c.nom) || '—', colW - 14, 10.5, true), x + 7, y + 32, { size: 10.5, font: 'F2', color: C.texte });
        /* « fonction — téléphone · e-mail » sur une ligne quand elle tient dans le cadre ;
           sinon la fonction sur une ligne et le contact sur la suivante (avant, un e-mail
           un peu long sortait du cadre et de la page). Les deux colonnes gardent le même pas. */
        const mention = lignesMention[k];
        mention.forEach(function (l, n) { p.text(l.t, x + 7, y + 45 + n * 11, { size: l.size, color: C.gris }); });
        const yDate = y + 57 + decalage;
        p.text('Date : ' + frDate(c.date || i.date) + (c.heure ? ' à ' + c.heure : ''), x + 7, yDate, { size: 8.5, color: C.gris });
        const sig = k === 0 ? sigClient : sigTech;
        if (sig) {
          const maxW = colW - 20, maxH = hBloc - 68 - decalage;
          let w = maxW, h = w * (sig.h / sig.w);
          if (h > maxH) { h = maxH; w = h * (sig.w / sig.h); }
          p.image(Pdf.dataUrlToBytes(sig.dataUrl), x + (colW - w) / 2, yDate + 7, w, h);
        } else {
          p.text('Signature non recueillie', x + colW / 2, y + 80 + decalage, { size: 9.0, color: C.gris, align: 'center' });
        }
      }, this);

      const colleguesSig = collegues(i, s);
      if (colleguesSig.length > 0) {
        const txtCol = this.L('Accompagné de') + ' : ' + colleguesSig.map(c => c.nom + (c.fonction ? ' (' + this.L(c.fonction) + ')' : '')).join(', ');
        p.text(Pdf.trunc(txtCol, this.CW - 14, 8.6, false), this.M + 4, y + hBloc + 8, { size: 8.6, color: C.gris });
        p.y = y + hBloc + 20;
      } else {
        p.y = y + hBloc + 10;
      }
    }

    /* --- génération --- */
    async generer() {
      const p = this.pdf, i = this.i, s = this.s;
      const now = new Date();
      this.dateEdition = 'Édité le ' + now.toLocaleDateString('fr-FR') + ' à ' +
        now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

      /* Logo de la société (celui du modèle par défaut) et logo du client. */
      if (s.societe && s.societe.logo) {
        const jp = await toJpeg(s.societe.logo, 460, 0.92);
        if (jp) this.logo = { bytes: Pdf.dataUrlToBytes(jp.dataUrl), w: jp.w, h: jp.h };
      }
      if (i.client && i.client.logo) {
        const jc = await toJpeg(i.client.logo, 460, 0.92);
        if (jc) this.logoClient = { bytes: Pdf.dataUrlToBytes(jc.dataUrl), w: jc.w, h: jc.h };
      }

      /* ---- Page 1 du modèle : logo, bloc client, titre, « Votre contact » ---- */
      this.entetePrincipale();

      /* ---- Page 2 du modèle : destinataire, date, « À l'attention de » ---- */
      p.newPage();
      this.pageLettre();

      /* ---- Corps du compte rendu (sections du canevas) ---- */
      this.titre('Intervention', valeur(i.numero) ? 'N° ' + valeur(i.numero) : null, 60);

      const machines = listeMachines(i);
      const techniciens = listeTechniciens(i, s);
      const kvLignes = [];

      if (machines.length <= 1) {
        const m = machines[0] || i.machine || {};
        kvLignes.push(['Machine / équipement', valeur(m.designation) || '—', true]);
        kvLignes.push(['Modèle', [valeur(m.marque), valeur(m.modele)].filter(Boolean).join(' ') || '—']);
        kvLignes.push(['N° de série', valeur(m.serie) || '—']);
      } else {
        machines.forEach((m, idx) => {
          const tit = (this.L('Machine') + ' ' + (idx + 1)) + (valeur(m.designation) ? ' : ' + valeur(m.designation) : '');
          const det = [
            valeur(m.modele) ? this.L('Modèle') + ' : ' + valeur(m.modele) : '',
            valeur(m.serie) ? this.L('N° de série') + ' : ' + valeur(m.serie) : ''
          ].filter(Boolean).join('  |  ');
          kvLignes.push([tit, det || '—', true]);
        });
      }

      /* Compteur et n° de parc ne sont plus demandés : affichés seulement
         s'ils ont été saisis (rapports importés ou anciens brouillons). */
      if (valeur(i.machine && (i.machine.compteur || i.machine.parc))) {
        kvLignes.push([valeur(i.machine.compteur) ? 'Compteur' : '', [valeur(i.machine.compteur), valeur(i.machine.parc)].filter(Boolean).join(' — ')]);
      }

      kvLignes.push(['Objet / demande', valeur(i.objet) || '—', true]);
      kvLignes.push(['Lieu', valeur(i.client && i.client.lieu) || '—']);
      kvLignes.push(['Contact sur site', [valeur(i.client && i.client.contact), valeur(i.client && i.client.fonction)].filter(Boolean).join(' — ') || '—']);
      kvLignes.push(['Téléphone / e-mail client', [valeur(i.client && i.client.tel), valeur(i.client && i.client.email)].filter(Boolean).join(' / ') || '—']);

      if (i.multiJours && Array.isArray(i.jours) && i.jours.length > 0) {
        const datesJ = i.jours.map(j => frDate(j.date)).filter(Boolean);
        const plageDate = (datesJ.length > 1) ? (datesJ[0] + ' ' + this.L('au') + ' ' + datesJ[datesJ.length - 1]) : (datesJ[0] || frDate(i.date));
        kvLignes.push(['Date d\'intervention', plageDate]);
        kvLignes.push(['Horaires sur site', i.jours.length + ' ' + this.L(i.jours.length > 1 ? 'Journées d\'intervention' : 'Journée')]);
      } else {
        kvLignes.push(['Date d\'intervention', frDate(i.date)]);
        kvLignes.push(['Horaires sur site', [heureFr(i.chrono && i.chrono.debut) || '—', heureFr(i.chrono && i.chrono.fin) || 'en cours'].join(' - ') + textePause(i, this)]);
      }

      kvLignes.push(['Durée sur site', formatDuree(this.etat.duree) ? formatDuree(this.etat.duree) + ' (' + dureeDecimale(this.etat.duree) + ' h)' : '—']);

      const tr = calculerTrajet(i.trajet, this.etat.duree);
      if (tr && tr.actif) {
        if (tr.aller.heureDepart || tr.aller.heureArrivee) {
          const horAller = [tr.aller.heureDepart || '—', tr.aller.heureArrivee || '—'].join(' - ');
          kvLignes.push([this.L('Trajet aller'), horAller + ' (' + tr.aller.texte + ')']);
        } else if (tr.aller.minutes) {
          kvLignes.push([this.L('Trajet aller'), tr.aller.texte + ' (' + tr.aller.decimale + ' h)']);
        }
        if (tr.retour.heureDepart || tr.retour.heureArrivee || tr.retour.minutes) {
          const horRetour = [tr.retour.heureDepart ? (tr.retour.estime ? '~' : '') + tr.retour.heureDepart : '—', tr.retour.heureArrivee ? (tr.retour.estime ? '~' : '') + tr.retour.heureArrivee : '—'].join(' - ');
          const tagEstime = tr.retour.estime ? ' [' + this.L('estimé') + ']' : '';
          kvLignes.push([this.L(tr.retour.estime ? 'Trajet retour (estimé)' : 'Trajet retour'), horRetour + ' (' + tr.retour.texte + tagEstime + ')']);
        }
        kvLignes.push([this.L('Total déplacement'), tr.totalRoute.texte + ' (' + tr.totalRoute.decimale + ' h)']);
        kvLignes.push([this.L('Total général (site + route)'), tr.totalGeneral.texte + ' (' + tr.totalGeneral.decimale + ' h)', true]);
      }

      if (techniciens.length <= 1) {
        kvLignes.push(['Technicien', nomTechnicien(i, s) || '—']);
      } else {
        const txtTechs = techniciens.map(t => t.nom + (t.fonction ? ' (' + this.L(t.fonction) + ')' : '') + (t.principal ? ' [' + this.L('Technicien principal') + ']' : '')).join(' · ');
        kvLignes.push(['Technicien(s) sur site', txtTechs, true]);
      }

      this.kv(kvLignes);

      if (i.multiJours && Array.isArray(i.jours) && i.jours.length > 0) {
        this.titre('Relevé des journées d\'intervention', i.jours.length + ' ' + this.L(i.jours.length > 1 ? 'Journées d\'intervention' : 'Journée'), 90);
        await this.blocJours(i.jours);
      }

      let piecesRendues = false;
      let dernierTypeEtaitEvenement = false;
      // Sections du canevas
      const num = numeroteurSections();
      for (const section of this.canevas) {
        if (section.type === 'synthese') {
          this.titre(num(section, 'Synthèse'));
          await this.blocSynthese();
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'evenements' || section.type === 'travaux' || section.type === 'demandes') {
          const sectionTravaux = section.type === 'travaux', sectionDemandes = section.type === 'demandes';
          // une demande s'imprime comme un évènement : son texte réunit demandeur, détail et pièces
          const evs = sectionDemandes ? demandesDe(i).map(ev => Object.assign({}, ev, { texte: texteDemande(ev, t => this.L(t)) }))
            : sectionTravaux ? travauxDe(i) : evenementsDe(i, section);
          // section « Travaux réalisés » : le résumé écrit (champ Travaux réalisés) en tête
          const resume = sectionTravaux ? valeur(i.actions) : '';
          if (!evs.length && !resume) continue;
          if (!evs.length) {
            if (dernierTypeEtaitEvenement) { this.pdf.newPage(); this.enteteSuite(); }
            this.titre(num(section, 'Travaux réalisés'));
            this.blocTexte(null, resume);
            dernierTypeEtaitEvenement = false;
            continue;
          }
          const motNombre = sectionDemandes ? (evs.length > 1 ? 'demandes' : 'demande')
            : sectionTravaux ? (evs.length > 1 ? 'travaux' : 'travail') : 'évènements';
          if (miseEnPageCompacte(this.s)) {
            const titreSection = num(section, 'Évènements');
            const dispos = evs.map(ev => this.dispositionEvenement(ev));
            const sousTitre = evs.length > 1 ? evs.length + ' ' + this.L(motNombre) : null;
            // le bandeau de section ne reste jamais seul en bas de page
            this.titre(titreSection, sousTitre, Math.min(dispos[0].hTotal + (resume ? 40 : 0), this.hauteurUtile()));
            if (resume) this.blocTexte(null, resume);
            for (let k = 0; k < evs.length; k++) {
              const L = dispos[k];
              const numero = evs.length > 1 ? (k + 1) + '/' + evs.length : '';
              if (L.hTotal > this.hauteurUtile()) { await this.blocEvenementLong(evs[k], numero, L, titreSection); continue; }
              if (this.pdf.y + L.hTotal > this.limiteBas()) {
                this.pdf.newPage(); this.enteteSuite();
                this.titre(titreSection, this.L('suite'));
              }
              this.blocEvenementCompact(evs[k], numero, L);
            }
            dernierTypeEtaitEvenement = false;
            continue;
          }
          if (resume) {
            this.pdf.newPage(); this.enteteSuite();
            this.titre(num(section, 'Travaux réalisés'));
            this.blocTexte(null, resume);
          }
          let idx = 0;
          for (const ev of evs) {
            idx++;
            // Réglage « une page par évènement » : 1 seul évènement avec ses photos par page.
            this.pdf.newPage();
            this.enteteSuite();
            const sousTitre = evs.length > 1 ? (this.L('Évènement') + ' ' + idx + ' / ' + evs.length) : null;
            this.titre(num(section, 'Évènements'), sousTitre);
            await this.blocEvenement(ev, idx);
          }
          dernierTypeEtaitEvenement = true;
        } else if (section.type === 'formation') {
          const fs = formationsDe(i);
          if (!fs.length) continue;
          if (dernierTypeEtaitEvenement) { this.pdf.newPage(); this.enteteSuite(); }
          const titreSection = num(section, 'Formation des opérateurs');
          const nb = this.etat.formes.distincts;
          this.titre(titreSection, nb ? nb + ' ' + this.L(nb > 1 ? 'participants' : 'participant') : null, 150);
          for (let k = 0; k < fs.length; k++) {
            await this.blocFormation(fs[k], fs.length > 1 ? (k + 1) + '/' + fs.length : '', titreSection);
          }
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'texte') {
          const contenu = valeur(i[section.champ]);
          if (!contenu) continue;
          if (dernierTypeEtaitEvenement) {
            this.pdf.newPage();
            this.enteteSuite();
          }
          this.titre(num(section, 'Texte'), null, 40);   // au moins deux lignes de texte sous le titre
          this.blocTexte(null, contenu);
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'pieces') {
          piecesRendues = true;
          const pcs = piecesRapport(i);
          if (!pcs.length) continue;
          if (dernierTypeEtaitEvenement) {
            this.pdf.newPage();
            this.enteteSuite();
          }
          // le titre ne reste jamais seul en bas de page : il réserve l'en-tête et 2 lignes du tableau
          this.titre(num(section, 'Pièces de rechange'), pcs.length + ' pièce(s)', reservePieces(pcs));
          await this.blocPieces(pcs);
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'photos') {
          const libres = (i.photosLibres || []).filter(ph => ph.dataUrl);
          if (!libres.length) continue;
          if (dernierTypeEtaitEvenement) {
            this.pdf.newPage();
            this.enteteSuite();
          }
          this.titre(num(section, 'Photos'), libres.length + ' photo(s)', 220);
          await this.photos(libres.map(ph => ({ dataUrl: ph.dataUrl, legende: valeur(ph.legende) })), true, false);
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'signature') {
          if (!piecesRendues) {
            const pcs = piecesRapport(i);
            if (pcs.length) {
              if (dernierTypeEtaitEvenement) {
                this.pdf.newPage();
                this.enteteSuite();
              }
              this.titre(num({ titre: '0. ' + this.L('Pièces de rechange') }), pcs.length + ' pièce(s)', reservePieces(pcs));
              await this.blocPieces(pcs);
              piecesRendues = true;
              dernierTypeEtaitEvenement = false;
            }
          }
          if (dernierTypeEtaitEvenement) {
            this.pdf.newPage();
            this.enteteSuite();
          }
          this.titre(num(section, 'Validation'), null, this.hauteurValidation());
          await this.blocSignatures();
          dernierTypeEtaitEvenement = false;
        }
      }

      // pied de page : société + adresse du site + n° de page
      const self = this, doc = this.pdf;
      const sieges = lignesPiedPage(s);
      doc.addFooters(function (d, num, total) {
        const y = d.H - 20;
        d.line(d.margin, y - 26, d.W - d.margin, y - 26, { color: COULEURS_PDF.bord, width: 0.6 });
        const largeur = d.W - 2 * d.margin - 75;
        sieges.forEach(function (ligne, k) {
          d.text(Pdf.trunc(ligne, largeur, k === 0 ? 8.2 : 7.4, k === 0), d.margin, y - 16 + k * 9.2,
            { size: k === 0 ? 8.2 : 7.4, font: k === 0 ? 'F2' : 'F1', color: COULEURS_PDF.gris });
        });
        d.text('Page ' + num + ' / ' + total, d.W - d.margin, y - 8, { size: 8.0, font: 'F2', color: COULEURS_PDF.gris, align: 'right' });
      });

      if (this.opts.apercu) return { apercu: doc, filename: nomFichier(this.i, 'pdf', this.opts.suffixe ? this.langue : null) };
      return { blob: doc.blob(), filename: nomFichier(this.i, 'pdf', this.opts.suffixe ? this.langue : null) };
    }
  }

  /* Nom du fichier : « Rapport_20260921_260921-01_CLIENT.pdf ». Quand le
     rapport existe en deux langues, chacune porte son code (_FR / _NL…) pour
     que le client et le SAV s'y retrouvent dans la pièce jointe. */
  function nomFichier(i, ext, langue) {
    const d = (i.date || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const machNom = (i.machine && i.machine.designation) || (i.machines && i.machines[0] && i.machines[0].designation) || '';
    const morceaux = ['Rapport', d, i.numero ? slug(i.numero) : '', slug(i.client && i.client.nom),
      slug(machNom)];
    if (langue) morceaux.push(String(langue).toUpperCase());
    return morceaux.filter(Boolean).join('_') + '.' + ext;
  }

  /* ======================================================================
     WORD (.docx)
     ====================================================================== */
  class RapportWord {
    constructor(intervention, reglages, opts) {
      intervention = pourRapport(intervention);
      this.i = intervention;
      this.s = reglages || {};
      this.opts = opts || {};
      this.langue = this.opts.langue || (intervention.langue && intervention.langue.code) || 'fr';
      this.canevas = canevasRapport(intervention, this.s);
      this.etat = etat(intervention, reglages);
      this.doc = new Docx.Doc({
        langue: this.langue,
        auteur: (this.s.societe && this.s.societe.nom) || 'Application SAV',
        /* Pied de page : nom de la société + adresse du site, et numérotation. */
        pied: lignesPiedPage(this.s)
      });
      this.doc.titreDoc = this.L(titreRapport(intervention)) +
        (this.langue === 'fr' ? ' N° ' : ' No. ') + valeur(intervention.numero);
      this.numeroPhoto = 0;
    }

    /* Traduction d'un libellé du catalogue (domaines, catégories). */
    L(txt) {
      return (global.I18N ? global.I18N.traduire(txt, this.langue) : txt);
    }

    /* En-tête d'un évènement : n°, domaine, machine, [TRAVAIL RÉALISÉ] ou
       [PRIORITÉ], heure. */
    morceauxEvenement(ev, numero) {
      const dom = estDemande(ev) ? { libelle: 'Demande client' } : (this.etat.domaines[ev.domaine] || { libelle: '—' });
      const b = estDemande(ev) ? { libelle: typeDemande(ev).libelle, couleur: COULEUR_DEMANDE }
        : estTravail(ev) ? { libelle: 'Travail réalisé', couleur: COULEUR_TRAVAIL }
        : (this.etat.categories[ev.categorie || 'INFO'] || { libelle: 'Informatif', couleur: '#475569' });
      const morc = [];
      if (numero) morc.push({ t: numero + '   ', font: 'Poppins', gras: true, taille: 10.5, couleur: '94A3B8' });
      morc.push({ t: this.L(dom.libelle), font: 'Poppins', gras: true, taille: 11.5, couleur: '332E72' });
      if (ev.machineNom) morc.push({ t: '   [' + ev.machineNom + ']', font: 'Poppins', gras: true, taille: 10.5, couleur: '06BAF2' });
      morc.push(
        { t: '   [' + this.L(b.libelle).toUpperCase() + ']', font: 'Poppins', gras: true, taille: 10.5, couleur: hexDocx(b.couleur) },
        { t: heureFr(ev.heure) ? '   ' + heureFr(ev.heure) : '', taille: 9.5, couleur: '94A3B8' }
      );
      return morc;
    }

    /* « Résultat : … » d'un travail ou « Corrigé sur place » d'un constat. */
    mentionWord(ev) {
      const m = mentionEvenement(ev);
      return m ? { t: this.L(m.texte), gras: true, taille: 10, couleur: hexDocx(m.couleur) } : null;
    }

    texteFormes() { return texteFormes(this.etat, t => this.L(t)); }

    /* Une session de formation : fiche, programme, observations, feuille
       d'émargement (signatures), bilan, attestation et photos. */
    formationWord(ev, numero) {
      const d = this.doc, i = this.i, s = this.s;
      const b = bilanFormation(ev), f = b.f;
      const violet = hexDocx(COULEUR_FORMATION);
      const morc = [];
      if (numero) morc.push({ t: numero + '   ', font: 'Poppins', gras: true, taille: 10.5, couleur: '94A3B8' });
      morc.push({ t: titreFormation(f, t => this.L(t)) || this.L('Formation'), font: 'Poppins', gras: true, taille: 11.5, couleur: '332E72' });
      if (ev.machineNom) morc.push({ t: '   [' + ev.machineNom + ']', font: 'Poppins', gras: true, taille: 10.5, couleur: '06BAF2' });
      morc.push({ t: '   [' + this.L('Formation').toUpperCase() + ']', font: 'Poppins', gras: true, taille: 10.5, couleur: violet });
      d.para(morc, { avant: 200, apres: 60, avecSuivant: true });

      const horaires = [f.debut, f.fin].filter(Boolean).join(' - ');
      const duree = texteMinutes(b.duree);
      const docs = f.documents.map(x => this.L(DOCUMENTS_FORMATION[x])).concat(f.autresDocuments ? [f.autresDocuments] : []);
      const etiq = (t) => ({ texte: this.L(t), gras: true, fond: 'F5F3FF' });
      d.tableau([
        [etiq('Formateur'), { texte: f.formateur || nomTechnicien(i, s) || '—' },
         etiq('Date et horaires'), { texte: [frDate(f.date), horaires].filter(Boolean).join(', ') + (duree ? ' (' + duree + ')' : '') || '—' }],
        [etiq("Méthode d'évaluation"), { texte: f.methodes.map(m => this.L(METHODES_FORMATION[m])).join(', ') || '—' },
         etiq('Documents remis'), { texte: docs.join(', ') || '—' }]
      ], { largeurs: [18, 32, 18, 32] });

      if (f.points.length) {
        d.para(this.L('Programme de la formation (points abordés)'), { font: 'Poppins', gras: true, taille: 10.5, couleur: '58595B', avant: 60, apres: 40, avecSuivant: true });
        f.points.forEach((pt, k) => d.para([{ t: '✓  ', gras: true, couleur: violet }, { t: this.L(pt.libelle) }],
          { taille: 10.5, apres: 20, avecSuivant: k < f.points.length - 1 }));
      }
      if (valeur(ev.texte)) {
        d.para(this.L('Contenu et observations'), { font: 'Poppins', gras: true, taille: 10.5, couleur: '58595B', avant: 80, apres: 40, avecSuivant: true });
        d.para(ev.texte, { taille: 10.5, apres: 80, encadre: true });
      }

      d.para(this.L("Feuille d'émargement"), { font: 'Poppins', gras: true, taille: 10.5, couleur: '58595B', avant: 80, apres: 40, avecSuivant: true });
      if (!b.n) {
        d.para(this.L('Aucun participant enregistré.'), { taille: 10, couleur: '64748B', apres: 80 });
      } else {
        const ent = (t, align) => ({ texte: this.L(t), gras: true, couleur: violet, fond: 'EDE9FE', align: align });
        const lignes = [[ent('N°', 'center'), ent('Nom et prénom'), ent('Fonction / poste'), ent('Évaluation', 'center'), ent('Signature', 'center')]];
        b.participants.forEach((pa, k) => {
          const evl = EVALUATIONS[pa.evaluation];
          const sig = valeur(pa.signature);
          lignes.push([
            { texte: String(k + 1), align: 'center', couleur: '64748B' },
            { texte: valeur(pa.nom).trim(), gras: true },
            { texte: valeur(pa.fonction) ? this.L(valeur(pa.fonction).trim()) : '—' },
            { texte: evl ? this.L(evl.libelle) : this.L('Non évalué'), gras: !!evl, align: 'center', couleur: evl ? hexDocx(evl.couleur) : '64748B' },
            sig ? { image: sig, imageCm: Math.min(3.4, 1.3 / ratioPhoto(sig)), align: 'center' }
              : { texte: this.L(pa.signeA ? 'Signé' : 'Non signé'), align: 'center', couleur: '64748B' }
          ]);
        });
        d.tableau(lignes, { largeurs: [7, 30, 25, 16, 22] });
        const morceaux = [b.n + ' ' + this.L(b.n > 1 ? 'participants' : 'participant'), this.L('Acquis') + ' : ' + b.acquis];
        if (b.consolider) morceaux.push(this.L('À consolider') + ' : ' + b.consolider);
        if (b.non) morceaux.push(this.L('Non acquis') + ' : ' + b.non);
        morceaux.push(this.L('Émargement') + ' : ' + b.signes + '/' + b.n);
        d.para([{ t: this.L('Bilan') + ' : ', gras: true, couleur: violet }, { t: morceaux.join('  ·  '), gras: true }], { taille: 10.5, apres: 60 });
      }
      let attestation = 'Chaque participant atteste, par sa signature, avoir suivi la formation décrite ci-dessus. Le formateur atteste l\'évaluation indiquée pour chaque participant.';
      if (b.consolider || b.non) attestation += ' Un complément de formation est recommandé pour les participants « À consolider » ou « Non acquis ».';
      d.para(traduirePhrases(attestation, this.langue), { taille: 9.5, couleur: '5B21B6', apres: 120, encadre: true });

      const phs = (ev.photos || []).filter(x => x && x.dataUrl);
      if (phs.length) {
        const legende = (ph) => this.L('Photo') + ' ' + (++this.numeroPhoto) + (ph.legende ? ' — ' + ph.legende : '');
        const lignesTab = [];
        for (let j = 0; j < phs.length; j += 2) {
          const lot = phs.slice(j, j + 2);
          lignesTab.push(lot.map(ph => ({ image: ph.dataUrl, imageCm: Math.min(7, 5 / ratioPhoto(ph.dataUrl)), legende: legende(ph) }))
            .concat(lot.length === 1 ? [{ texte: '' }] : []));
        }
        d.tableau(lignesTab, { largeurs: [50, 50], sansBordures: true });
      }
    }

    async generer() {
      const d = this.doc, i = this.i, s = this.s;

      /* Logo de la société en en-tête, répété sur chaque page (comme le modèle). */
      const logo = valeur(s.societe && s.societe.logo) || valeur(global.LOGO_BFR);
      if (logo) {
        const jp = await toJpeg(logo, 1200, 0.92);
        if (jp) d.logoEntete(jp.dataUrl);
      }

      /* Bloc client du modèle : {Client_Name} {Mail_Client} {numero_client} | {Logo_Client} */
      const cli = i.client || {};
      const logoCli = cli.logo ? await toJpeg(cli.logo, 460, 0.92) : null;
      const runsBlocClient = [
        { t: valeur(cli.nom), gras: true, taille: 13, font: 'Poppins' },
        { t: valeur(cli.email), taille: 10.5, saut: true },
        { t: valeur(cli.tel) ? 'Tél. ' + cli.tel : '', taille: 12.5, saut: true }
      ].filter(function (r) { return r.t; });
      if (logoCli) {
        d.image(logoCli.dataUrl, 4.5, { hauteurMaxCm: 2.2 });
      }
      d.tableau([[{ texte: runsBlocClient }, { texte: '' },
                  { texte: '' }]], { largeurs: [70, 15, 15], sansBordures: true });

      /* Titre du modèle : cyan BFR, centré */
      d.grandTitre(titreRapport(i), i.typeIntervention === 'mixte' ? 24 : 30);
      d.grandTitre(frDate(i.date), 22);
      d.para('', { taille: 6, apres: 200 });

      /* « Votre contact : » + bloc technicien */
      d.para(this.L('Votre contact :'), { font: 'Poppins', taille: 10.5, couleur: '58595B', apres: 40 });
      d.para([{ t: Report.nomComplet(s.technicien) || '—', gras: true, taille: 12.5, font: 'Poppins' }], { apres: 20 });
      [(s.technicien || {}).fonction, (s.technicien || {}).email, (s.technicien || {}).tel ? 'Tél. ' + s.technicien.tel : '']
        .filter(Boolean).forEach(function (l) { d.para(l, { taille: 10.5, couleur: '58595B', apres: 0 }); });

      const colleguesP1Word = collegues(i, s);
      if (colleguesP1Word.length > 0) {
        d.para([{ t: this.L('Accompagné de') + ' : ', gras: true, font: 'Poppins' }, { t: colleguesP1Word.map(c => c.nom + (c.fonction ? ' (' + this.L(c.fonction) + ')' : '')).join(', ') }],
          { taille: 10, couleur: '58595B', avant: 20, apres: 20 });
      }

      /* Page 2 du modèle : destinataire, lieu et date, « À l'attention de » */
      d.sautDePage();
      d.para([{ t: valeur(cli.nom), gras: true, taille: 12.5, font: 'Poppins' }], { apres: 20 });
      String(valeur(cli.adresse) || valeur(cli.lieu)).split('\n').forEach(function (l) {
        d.para(l, { taille: 10.5, couleur: '58595B', apres: 0 });
      });
      d.para('', { taille: 6, apres: 140 });
      d.para('À ' + (valeur(s.societe && s.societe.lieuLettre) || 'Blyes') + ', le ' + frDate(i.date) + ',',
        { taille: 10.5, couleur: '58595B', apres: 60 });
      d.para("À l'attention de " + valeur(cli.contact) + ',', { taille: 10.8, couleur: '58595B', apres: 200 });

      const machinesWord = listeMachines(i);
      const techniciensWord = listeTechniciens(i, s);
      const machPrincipalWord = machinesWord[0] || i.machine || {};
      const machLabelWord = machinesWord.length > 1
        ? machinesWord.map(m => m.designation).filter(Boolean).join(' ; ')
        : (valeur(machPrincipalWord.designation) || '—');
      const modLabelWord = machinesWord.length > 1
        ? machinesWord.map(m => m.modele).filter(Boolean).join(' ; ')
        : ([valeur(machPrincipalWord.marque), valeur(machPrincipalWord.modele)].filter(Boolean).join(' ') || '—');
      const numSerieLabelWord = machinesWord.length > 1
        ? machinesWord.map(m => m.serie).filter(Boolean).join(' ; ')
        : (valeur(machPrincipalWord.serie) || '—');

      const techLabelWord = techniciensWord.length > 1
        ? techniciensWord.map(t => t.nom + (t.fonction ? ' (' + this.L(t.fonction) + ')' : '')).join(' · ')
        : (nomTechnicien(i, s) || '—');

      let horLabelWord = (heureFr(i.chrono && i.chrono.debut) || '—') + ' - ' + (heureFr(i.chrono && i.chrono.fin) || this.L('en cours')) + textePause(i, this);
      if (i.multiJours && Array.isArray(i.jours) && i.jours.length > 0) {
        horLabelWord = i.jours.length + ' ' + this.L(i.jours.length > 1 ? 'Journées d\'intervention' : 'Journée');
      }

      const tr = calculerTrajet(i.trajet, this.etat.duree);
      let lignesTrajetWord = [];
      if (tr && tr.actif) {
        const horAller = (tr.aller.heureDepart && tr.aller.heureArrivee) ? (tr.aller.heureDepart + ' - ' + tr.aller.heureArrivee) : '—';
        const horRetour = (tr.retour.heureDepart && tr.retour.heureArrivee) ? ((tr.retour.estime ? '~' : '') + tr.retour.heureDepart + ' - ' + (tr.retour.estime ? '~' : '') + tr.retour.heureArrivee) : '—';
        lignesTrajetWord = [
          [
            { texte: this.L('Trajet aller'), gras: true },
            { texte: horAller + ' (' + tr.aller.texte + ')' },
            { texte: this.L(tr.retour.estime ? 'Trajet retour (estimé)' : 'Trajet retour'), gras: true },
            { texte: horRetour + ' (' + tr.retour.texte + (tr.retour.estime ? ' [' + this.L('estimé') + ']' : '') + ')' }
          ],
          [
            { texte: this.L('Total déplacement'), gras: true },
            { texte: tr.totalRoute.texte + ' (' + tr.totalRoute.decimale + ' h)' },
            { texte: this.L('Total général (site + route)'), gras: true, fond: 'E8EFFA' },
            { texte: tr.totalGeneral.texte + ' (' + tr.totalGeneral.decimale + ' h)', gras: true, fond: 'E8EFFA' }
          ]
        ];
      }

      d.bandeau('Intervention');
      d.tableau([
        [{ texte: this.L('Client'), gras: true }, { texte: valeur(i.client && i.client.nom) || '—' },
         { texte: this.L('Machine'), gras: true }, { texte: machLabelWord }],
        [{ texte: this.L('Lieu'), gras: true }, { texte: valeur(i.client && i.client.lieu) || '—' },
         { texte: this.L('Modèle'), gras: true }, { texte: modLabelWord }],
        [{ texte: this.L('Adresse client'), gras: true }, { texte: valeur(i.client && i.client.adresse) || '—' },
         { texte: this.L('N° de série'), gras: true }, { texte: numSerieLabelWord }],
        [{ texte: this.L('Contact sur site'), gras: true },
         { texte: [valeur(i.client && i.client.contact), valeur(i.client && i.client.fonction)].filter(Boolean).join(' — ') || '—' },
         { texte: this.L(techniciensWord.length > 1 ? 'Techniciens sur site' : 'Technicien'), gras: true }, { texte: techLabelWord }],
        [{ texte: this.L('Téléphone / e-mail'), gras: true },
         { texte: [valeur(i.client && i.client.tel), valeur(i.client && i.client.email)].filter(Boolean).join(' / ') || '—' },
         { texte: this.L('Horaires sur site'), gras: true },
         { texte: horLabelWord }]
      ].concat(
        /* Compteur / n° de parc : plus demandés, imprimés seulement s'ils existent. */
        valeur(i.machine && (i.machine.compteur || i.machine.parc))
          ? [[{ texte: 'Compteur / N° de parc', gras: true },
              { texte: [valeur(i.machine.compteur), valeur(i.machine.parc)].filter(Boolean).join(' — ') },
              { texte: this.L('Durée sur site'), gras: true },
              { texte: formatDuree(this.etat.duree) || '—' }]]
          : [[{ texte: this.L('Durée sur site'), gras: true },
              { texte: formatDuree(this.etat.duree) || '—' }, { texte: '' }, { texte: '' }]]
      ).concat(lignesTrajetWord), { largeurs: [18, 32, 18, 32], enteteFond: 'F1F5F9' });

      // Si plusieurs machines, tableau récapitulatif détaillé des machines
      if (machinesWord.length > 1) {
        d.bandeau(this.L('Machines visitées'));
        const enteteMach = [
          { texte: this.L('Machine'), gras: true, fond: 'E8EFFA' },
          { texte: this.L('Modèle'), gras: true, fond: 'E8EFFA' },
          { texte: this.L('N° de série'), gras: true, fond: 'E8EFFA' }
        ];
        const lignesMach = machinesWord.map(m => [
          { texte: m.designation || '—' },
          { texte: m.modele || '—' },
          { texte: m.serie || '—' }
        ]);
        d.tableau([enteteMach].concat(lignesMach), { largeurs: [40, 30, 30] });
      }

      // Si intervention multi-jours, tableau récapitulatif des journées
      if (i.multiJours && Array.isArray(i.jours) && i.jours.length > 0) {
        d.bandeau(this.L('Relevé des journées d\'intervention'));
        const enteteJours = [
          { texte: this.L('Date'), gras: true, fond: 'E8EFFA' },
          { texte: this.L('Horaires sur site'), gras: true, fond: 'E8EFFA' },
          { texte: this.L('Pause'), gras: true, align: 'center', fond: 'E8EFFA' },
          { texte: this.L('Durée sur site'), gras: true, align: 'center', fond: 'E8EFFA' },
          { texte: this.L('Activité / Travaux'), gras: true, fond: 'E8EFFA' }
        ];
        let totMs = 0;
        const lignesJours = i.jours.map(item => {
          const dt = frDate(item.date) || '—';
          const hor = item.enCours ? (item.debut + ' - ' + this.L('en cours')) : ((item.debut && item.fin) ? (item.debut + ' - ' + item.fin) : (item.debut || item.fin || '—'));
          const pauseTxt = item.pauseMinutes ? (item.pauseMinutes + ' min') : '—';
          const msJ = msJour(item);
          totMs += msJ;
          const durTxt = texteDureeJour(msJ);
          const desc = valeur(item.description || item.activite) || '—';
          return [
            { texte: dt },
            { texte: hor },
            { texte: pauseTxt, align: 'center' },
            { texte: durTxt, gras: true, align: 'center' },
            { texte: desc }
          ];
        });
        const durTotTxt = texteDureeJour(totMs);
        lignesJours.push([
          { texte: this.L('Total cumulé'), gras: true, fond: 'E8EFFA' },
          { texte: '', fond: 'E8EFFA' },
          { texte: '', fond: 'E8EFFA' },
          { texte: durTotTxt, gras: true, align: 'center', fond: 'E8EFFA' },
          { texte: '', fond: 'E8EFFA' }
        ]);
        d.tableau([enteteJours].concat(lignesJours), { largeurs: [18, 20, 14, 18, 30] });
      }

      let piecesRendues = false;
      let dernierTypeEtaitEvenement = false;
      const num = numeroteurSections();
      for (const section of this.canevas) {
        if (section.type === 'synthese') {
          d.bandeau(num(section, 'Synthèse'));
          const lignes = (this.etat.travaux.length
            ? [[{ texte: this.L('Travaux réalisés'), gras: true, couleur: hexDocx(COULEUR_TRAVAIL) },
                { texte: String(this.etat.travaux.length), align: 'center', gras: true, couleur: hexDocx(COULEUR_TRAVAIL) }]]
            : []).concat((this.s.categories || []).filter(c => this.etat.parCategorie[c.id])
            .map(c => [{ texte: this.L(c.libelle) }, { texte: String(this.etat.parCategorie[c.id]), align: 'center', gras: true }]))
            .concat(this.etat.formes.n
              ? [[{ texte: this.L('Opérateurs formés'), gras: true, couleur: hexDocx(COULEUR_FORMATION) },
                  { texte: String(this.etat.formes.distincts), align: 'center', gras: true, couleur: hexDocx(COULEUR_FORMATION) }]]
              : []);
          if (lignes.length) d.tableau([[{ texte: 'Catégorie', gras: true }, { texte: 'Nombre', gras: true, align: 'center' }]].concat(lignes),
            { largeurs: [70, 30], enteteFond: 'E8EFFA' });
          if (this.etat.corriges) d.para(this.L('Constats corrigés sur place') + ' : ' + this.etat.corriges,
            { taille: 10.5, gras: true, couleur: hexDocx(COULEUR_TRAVAIL), apres: 60 });
          if (this.etat.formations.length) d.para([{ t: this.L('Formation des opérateurs') + ' : ', gras: true, couleur: hexDocx(COULEUR_FORMATION) },
            { t: this.texteFormes() }], { taille: 10.5, apres: 60 });
          if (this.etat.demandes.length) d.para([{ t: this.L('Demandes du client') + ' : ', gras: true, couleur: hexDocx(COULEUR_DEMANDE) },
            { t: texteDemandes(this.etat.demandes, t => this.L(t)) }], { taille: 10.5, apres: 60 });
          if (travauxTermines(i)) d.para([{ t: this.L('Travaux terminés') + ' : ', gras: true },
            { t: this.L(travauxTermines(i)), gras: true, couleur: hexDocx(COULEURS_TERMINES[travauxTermines(i)]) }],
            { taille: 10.5, apres: 60 });
          const dom = (this.s.domaines || []).filter(x => this.etat.parDomaine[x.id])
            .map(x => this.L(x.libelle) + ' : ' + this.etat.parDomaine[x.id]);
          if (dom.length) d.para(dom.join('   •   '), { taille: 10.5, couleur: '334155', apres: 60 });
          d.para(this.L('Heures passées sur site') + ' : ' + (formatDuree(this.etat.duree) || '—') +
            (this.etat.duree ? ' (' + dureeDecimale(this.etat.duree) + ' h)' : '') + '   •   ' + this.L('Photos') + ' : ' + this.etat.nbPhotos,
            { taille: 10.5, apres: 120 });
          if (valeur(i.resumeTechnicien)) {
            d.para('Synthèse du technicien', { font: 'Poppins', gras: true, taille: 11.5, apres: 40 });
            d.para(i.resumeTechnicien, { taille: 10.5, apres: 120 });
          }
          if (valeur(i.objet)) {
            d.para('Objet / demande du client', { font: 'Poppins', gras: true, taille: 11.5, apres: 40 });
            d.para(i.objet, { taille: 10.5, apres: 120 });
          }
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'evenements' || section.type === 'travaux' || section.type === 'demandes') {
          const sectionTravaux = section.type === 'travaux', sectionDemandes = section.type === 'demandes';
          const evs = sectionDemandes ? demandesDe(i).map(ev => Object.assign({}, ev, { texte: texteDemande(ev, t => this.L(t)) }))
            : sectionTravaux ? travauxDe(i) : evenementsDe(i, section);
          // section « Travaux réalisés » : le résumé écrit (champ Travaux réalisés) en tête
          const resume = sectionTravaux ? valeur(i.actions) : '';
          if (!evs.length && !resume) continue;
          const titreSection = this.L(num(section, sectionDemandes ? 'Demandes du client' : sectionTravaux ? 'Travaux réalisés' : 'Évènements'));
          if (!evs.length) {
            if (dernierTypeEtaitEvenement) d.sautDePage();
            d.bandeau(titreSection);
            d.para(resume, { taille: 10.5, apres: 120 });
            dernierTypeEtaitEvenement = false;
            continue;
          }
          const motNombre = sectionDemandes ? (evs.length > 1 ? 'demandes' : 'demande')
            : sectionTravaux ? (evs.length > 1 ? 'travaux' : 'travail') : 'évènements';
          if (miseEnPageCompacte(this.s)) {
            /* Même logique que le PDF : évènements à la suite, mise en page selon le
               nombre de photos (0 : texte ; 1 : texte | photo ; 2 et plus : grille). */
            d.bandeau(titreSection + (evs.length > 1 ? ' — ' + evs.length + ' ' + this.L(motNombre) : ''));
            if (resume) d.para(resume, { taille: 10.5, apres: 120 });
            let k = 0;
            for (const ev of evs) {
              k++;
              d.para(this.morceauxEvenement(ev, evs.length > 1 ? k + '/' + evs.length : ''), { avant: 200, apres: 50, avecSuivant: true });
              const texteEv = valeur(ev.texte) || '(aucune annotation)';
              const mention = this.mentionWord(ev);
              const phs = (ev.photos || []).filter(x => x.dataUrl);
              const legende = (ph) => this.L('Photo') + ' ' + (++this.numeroPhoto) + (ph.legende ? ' — ' + ph.legende : '');
              if (phs.length === 1) {
                // texte à gauche, photo à droite (6,8 cm de côté au plus)
                const r = ratioPhoto(phs[0].dataUrl);
                const cm = Math.min(6.8, 6.8 / r);
                const runs = String(texteEv).split('\n').map((l, n) => ({ t: l, saut: n > 0 }));
                if (mention) runs.push(Object.assign({ saut: true }, mention));
                d.tableau([
                  [{ texte: runs, taille: 10.5, fond: 'F2F7FD', vAlign: 'top' }, { image: phs[0].dataUrl, imageCm: cm, legende: legende(phs[0]) }]
                ], { largeurs: [56, 44], sansBordures: true });
              } else {
                d.para(texteEv, { taille: 10.5, apres: mention ? 30 : 80, encadre: true, avecSuivant: phs.length > 0 || !!mention });
                if (mention) d.para([mention], { apres: 80, avecSuivant: phs.length > 0 });
                if (phs.length) {
                  // grille de 2 colonnes : 2 photos = 8 × 6 cm, 3-4 photos = 7 × 5 cm
                  const maxL = phs.length === 2 ? 8 : 7, maxH = phs.length === 2 ? 6 : 5;
                  const lignesTab = [];
                  for (let j = 0; j < phs.length; j += 2) {
                    const lot = phs.slice(j, j + 2);
                    lignesTab.push(lot.map(ph => {
                      const r = ratioPhoto(ph.dataUrl);
                      return { image: ph.dataUrl, imageCm: Math.min(maxL, maxH / r), legende: legende(ph) };
                    }).concat(lot.length === 1 ? [{ texte: '' }] : []));
                  }
                  d.tableau(lignesTab, { largeurs: [50, 50], sansBordures: true });
                }
              }
            }
            dernierTypeEtaitEvenement = false;
            continue;
          }
          if (resume) {
            d.sautDePage();
            d.bandeau(titreSection);
            d.para(resume, { taille: 10.5, apres: 120 });
          }
          let idx = 0;
          for (const ev of evs) {
            idx++;
            // Réglage « une page par évènement ».
            d.sautDePage();
            const sousTitre = evs.length > 1 ? (' — ' + this.L('Évènement') + ' ' + idx + ' / ' + evs.length) : '';
            d.bandeau(titreSection + sousTitre);
            d.para(this.morceauxEvenement(ev, ''), { avant: 140, apres: 50 });
            const mention = this.mentionWord(ev);
            d.para(valeur(ev.texte) || '(aucune annotation)', { taille: 10.5, apres: mention ? 30 : 80, encadre: true });
            if (mention) d.para([mention], { apres: 80 });

            const phs = (ev.photos || []).filter(x => x.dataUrl);
            if (phs.length === 1) {
              this.numeroPhoto++;
              d.image(phs[0].dataUrl, 14, { hauteurMaxCm: 9.5, legende: 'Photo ' + this.numeroPhoto + (phs[0].legende ? ' — ' + phs[0].legende : '') });
            } else if (phs.length > 1) {
              for (const ph of phs) {
                this.numeroPhoto++;
                d.image(ph.dataUrl, 11.5, { hauteurMaxCm: 7.5, legende: 'Photo ' + this.numeroPhoto + (ph.legende ? ' — ' + ph.legende : '') });
              }
            }
          }
          dernierTypeEtaitEvenement = true;
        } else if (section.type === 'formation') {
          const fs = formationsDe(i);
          if (!fs.length) continue;
          if (dernierTypeEtaitEvenement) d.sautDePage();
          const nb = this.etat.formes.distincts;
          d.bandeau(this.L(num(section, 'Formation des opérateurs')) +
            (nb ? ' — ' + nb + ' ' + this.L(nb > 1 ? 'participants' : 'participant') : ''));
          for (let k = 0; k < fs.length; k++) {
            this.formationWord(fs[k], fs.length > 1 ? (k + 1) + '/' + fs.length : '');
          }
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'texte') {
          const contenu = valeur(i[section.champ]);
          if (!contenu) continue;
          if (dernierTypeEtaitEvenement) d.sautDePage();
          d.bandeau(num(section, 'Texte'));
          d.para(contenu, { taille: 10.5, apres: 120 });
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'pieces') {
          piecesRendues = true;
          const pcs = piecesRapport(i);
          if (!pcs.length) continue;
          if (dernierTypeEtaitEvenement) d.sautDePage();
          d.bandeau(num(section, 'Pièces de rechange'));
          const avecPhotos = pcs.some(p => p && p.photo);
          const enteteTab = avecPhotos ? [
            { texte: this.L('Photo'), gras: true, align: 'center', fond: 'E8EFFA' },
            { texte: this.L('Dénomination'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Référence'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Machine (N° série)'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Quantité'), gras: true, align: 'center', fond: 'E8EFFA' }
          ] : [
            { texte: this.L('Dénomination'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Référence'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Machine (N° série)'), gras: true, fond: 'E8EFFA' },
            { texte: this.L('Quantité'), gras: true, align: 'center', fond: 'E8EFFA' }
          ];
          const lignesTab = pcs.map(p => {
            const machInfo = infoMachinePiece(p, i);
            if (avecPhotos) {
              return [
                p.photo ? { image: p.photo, imageCm: Math.min(2.6, 2.6 / ratioPhoto(p.photo)), align: 'center' } : { texte: '—', align: 'center' },
                { texte: p.denomination || p.designation || '—' },
                { texte: p.reference || '—' },
                { texte: machInfo.libelle || '—' },
                { texte: String(p.quantite || 1), align: 'center' }
              ];
            }
            return [
              { texte: p.denomination || p.designation || '—' },
              { texte: p.reference || '—' },
              { texte: machInfo.libelle || '—' },
              { texte: String(p.quantite || 1), align: 'center' }
            ];
          });
          d.tableau([enteteTab].concat(lignesTab), { largeurs: avecPhotos ? [18, 30, 20, 22, 10] : [36, 24, 28, 12] });
          d.para(this.L('La signature du client vaut pour acceptation du devis final et validation des pièces de rechange ci-dessus.'), { taille: 9.5, couleur: '64748B', apres: 120 });
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'photos') {
          const libres = (i.photosLibres || []).filter(ph => ph.dataUrl);
          if (!libres.length) continue;
          if (dernierTypeEtaitEvenement) d.sautDePage();
          d.bandeau(num(section, 'Photos'));
          libres.forEach(function (ph, k) { d.image(ph.dataUrl, 13, { hauteurMaxCm: 8.5, legende: valeur(ph.legende) || ('Photo ' + (k + 1)) }); });
          dernierTypeEtaitEvenement = false;
        } else if (section.type === 'signature') {
          if (!piecesRendues) {
            const pcs = piecesRapport(i);
            if (pcs.length) {
              if (dernierTypeEtaitEvenement) d.sautDePage();
              d.bandeau(num({ titre: '0. ' + this.L('Pièces de rechange') }));
              const avecPhotos = pcs.some(p => p && p.photo);
              const enteteTab = avecPhotos ? [
                { texte: this.L('Photo'), gras: true, align: 'center', fond: 'E8EFFA' },
                { texte: this.L('Dénomination'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Référence'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Machine (N° série)'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Quantité'), gras: true, align: 'center', fond: 'E8EFFA' }
              ] : [
                { texte: this.L('Dénomination'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Référence'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Machine (N° série)'), gras: true, fond: 'E8EFFA' },
                { texte: this.L('Quantité'), gras: true, align: 'center', fond: 'E8EFFA' }
              ];
              const lignesTab = pcs.map(p => {
                const machInfo = infoMachinePiece(p, i);
                if (avecPhotos) {
                  return [
                    p.photo ? { image: p.photo, imageCm: Math.min(2.6, 2.6 / ratioPhoto(p.photo)), align: 'center' } : { texte: '—', align: 'center' },
                    { texte: p.denomination || p.designation || '—' },
                    { texte: p.reference || '—' },
                    { texte: machInfo.libelle || '—' },
                    { texte: String(p.quantite || 1), align: 'center' }
                  ];
                }
                return [
                  { texte: p.denomination || p.designation || '—' },
                  { texte: p.reference || '—' },
                  { texte: machInfo.libelle || '—' },
                  { texte: String(p.quantite || 1), align: 'center' }
                ];
              });
              d.tableau([enteteTab].concat(lignesTab), { largeurs: avecPhotos ? [18, 30, 20, 22, 10] : [36, 24, 28, 12] });
              d.para(this.L('La signature du client vaut pour acceptation du devis final et validation des pièces de rechange ci-dessus.'), { taille: 9.5, couleur: '64748B', apres: 120 });
              piecesRendues = true;
              dernierTypeEtaitEvenement = false;
            }
          }
          if (dernierTypeEtaitEvenement) d.sautDePage();
          d.bandeau(num(section, 'Validation'));
          let mention = mentionClient(this.s);
          const pcs = piecesRapport(i);
          if (pcs.length > 0) {
            mention += " La signature du client vaut pour acceptation du devis final et validation des pièces de rechange ci-dessus.";
          }
          if (tr && tr.actif && tr.retour && tr.retour.estime) {
            mention += " La durée du trajet retour est estimée sur la base du trajet aller constaté.";
          }
          if (this.etat.formations.length) mention += ' ' + MENTION_FORMATION;
          const ttW = travauxTermines(i), faitLeW = valeur(i.faitLe);
          if (ttW || faitLeW) {
            d.tableau([[
              { texte: ttW ? [{ t: this.L('Travaux terminés') + ' : ', gras: true },
                { t: this.L(ttW), gras: true, couleur: hexDocx(COULEURS_TERMINES[ttW]) }] : '' },
              { texte: faitLeW ? this.L('Fait le') + ' ' + frDate(faitLeW) : '', align: 'right' }
            ]], { largeurs: [60, 40], sansBordures: true });
          }
          d.para(traduirePhrases(mention, this.langue), { taille: 9.8, apres: 160, encadre: true });
          const cli = i.signatureClient || {};
          const sansSignature = this.L('Signature non recueillie');
          const caseSignature = (img) => img ? { image: img, imageCm: 5.2 } : { texte: sansSignature, couleur: '64748B', align: 'center' };
          const ligAccompagne = (colleguesP1Word.length > 0)
            ? [[{ texte: '' }, { texte: this.L('Accompagné de') + ' : ' + colleguesP1Word.map(c => c.nom + (c.fonction ? ' (' + this.L(c.fonction) + ')' : '')).join(', ') }]]
            : [];
          d.tableau([
            [{ texte: this.L('Le client (bon pour accord)'), gras: true, fond: 'E8EFFA' }, { texte: this.L('Le technicien'), gras: true, fond: 'E8EFFA' }],
            [{ texte: valeur(cli.nom) || '—' }, { texte: valeur(i.technicien) || valeur(s.technicien && s.technicien.nom) || '—' }],
            [{ texte: valeur(cli.fonction) || '' }, { texte: [valeur(s.technicien && s.technicien.fonction) ? this.L(valeur(s.technicien.fonction).trim()) : '', contactTech(s.technicien)].filter(Boolean).join(' — ') }]
          ].concat(ligAccompagne).concat([
            [{ texte: 'Date : ' + frDate(cli.date || i.date) + (cli.heure ? ' à ' + cli.heure : '') },
             { texte: 'Date : ' + frDate(i.date) + (heureFr(i.chrono && i.chrono.fin) ? ' à ' + heureFr(i.chrono && i.chrono.fin) : '') }],
            /* Signatures dans leur case, comme dans le PDF (avant : celle du client était posée
               sous le tableau, celle du technicien et « Signature non recueillie » manquaient). */
            [caseSignature(cli.dataUrl), caseSignature(s.technicien && s.technicien.signature)]
          ]), { largeurs: [50, 50] });
        }
      }
      return { blob: this.doc.blob(), filename: nomFichier(this.i, 'docx', this.opts.suffixe ? this.langue : null) };
    }
  }

  /* ===================== E-mails ====================================== */
  function variables(intervention, reglages) {
    intervention = pourRapport(intervention);
    const e = etat(intervention, reglages);
    const i = intervention;
    const lignes = e.constats
      .filter(x => x.categorie === 'SECURITE' || x.categorie === 'URGENT' || x.categorie === 'HAUTE')
      .map(function (x) {
        const cat = e.categories[x.categorie] || {};
        const dom = e.domaines[x.domaine] || {};
        return '[' + (cat.libelle || x.categorie) + '] ' + (dom.libelle || '') + ' : ' + valeur(x.texte).split('\n')[0].slice(0, 180);
      });
    /* Noms des variables du modèle « Compte rendu d'intervention » BFR
       (Google Doc de référence) : {Client_Name} {Mail_Client} {numero_client}
       {Logo_Client} {Date} {Name_Technicien} {Poste_Tech} {Mail_Tech} {Num_Tech}
       {Client_Adress} {Client_Contact}. */
    const c = i.client || {}, t = reglages.technicien || {};
    const modele = {
      Client_Name: valeur(c.nom), Mail_Client: valeur(c.email),
      numero_client: valeur(c.tel),                       // téléphone du client (saisi si absent de la liste)
      Logo_Client: valeur(c.logo),                        // vide = place laissée vide dans le compte rendu
      Date: frDate(i.date),
      Name_Technicien: nomTechnicien(i, reglages), Poste_Tech: valeur(t.fonction),
      Mail_Tech: valeur(t.email), Num_Tech: valeur(t.tel),
      Client_Adress: valeur(c.adresse || c.lieu), Client_Contact: valeur(c.contact)
    };
    return Object.assign(modele, {
      numero: valeur(i.numero), affaire: valeur(i.numero),
      client: valeur(i.client && i.client.nom), contact: valeur(i.client && i.client.contact),
      lieu: valeur(i.client && (i.client.lieu || i.client.adresse)),
      date: frDate(i.date),
      machine: (function () {
        const ms = listeMachines(i);
        if (ms.length > 1) {
          return ms.map(m => [m.designation, m.modele].filter(Boolean).join(' ')).filter(Boolean).join(' ; ');
        }
        if (ms.length === 1) {
          return [ms[0].designation, ms[0].modele].filter(Boolean).join(' ') || ms[0].designation || ms[0].modele || '';
        }
        return [i.machine && i.machine.designation, i.machine && i.machine.modele].filter(Boolean).join(' ') || (i.machine && i.machine.designation) || '';
      })(),
      serie: valeur(i.machine && i.machine.serie),
      technicien: nomTechnicien(i, reglages) || 'Technicien SAV',
      fonction: valeur(t.fonction || (i.technicien && i.technicien.fonction) || (reglages && reglages.technicien && reglages.technicien.fonction) || 'Technicien SAV'),
      societe: valeur(reglages && reglages.societe && reglages.societe.nom) || 'BFR SYSTEMS',
      debut: (i.multiJours && (i.jours || []).length) ? valeur(i.jours[0].debut) : heureFr(i.chrono && i.chrono.debut),
      fin: (i.multiJours && (i.jours || []).length) ? valeur(i.jours[i.jours.length - 1].fin) : heureFr(i.chrono && i.chrono.fin),
      pause: pauseMinutesJour(i) ? formatDuree(pauseMinutesJour(i) * 60000) : '',
      duree: formatDuree(e.duree) || '—',
      nbEvenements: String(e.evenements.length),
      nbTravaux: String(e.travaux.length), nbConstats: String(e.constats.length),
      travauxTermines: travauxTermines(i), faitLe: frDate(i.faitLe),
      nbCorriges: String(e.corriges),
      nbFormations: String(e.formations.length), nbFormes: String(e.formes.distincts),
      formation: e.formations.length ? texteFormes(e, t => t) : '',
      nbDemandes: String(e.demandes.length), demandes: e.demandes.length ? texteDemandes(e.demandes) : '',
      typeIntervention: (TYPES_INTERVENTION[i.typeIntervention] || {}).libelle || '',
      titreRapport: titreRapport(i),
      nbSecurite: String(e.parCategorie.SECURITE || 0),
      nbUrgent: String(e.parCategorie.URGENT || 0),
      nbHaute: String(e.parCategorie.HAUTE || 0),
      nbBasse: String(e.parCategorie.BASSE || 0),
      nbInfo: String(e.parCategorie.INFO || 0),
      nbPhotos: String(e.nbPhotos),
      pointsCles: lignes.length ? lignes.join('\n') : 'Aucun point de sécurité ou d\'urgence relevé.',
      resume: valeur(i.resumeTechnicien), actions: valeur(i.actions), aPrevoir: valeur(i.aPrevoir)
    });
  }

  function appliquer(tpl, vars) {
    return String(tpl || '').replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars[k] !== undefined ? vars[k] : m; });
  }
  function objetMail(i, s, langueClient) {
    const nomLangue = (langueClient && langueClient !== 'fr' && global.I18N) ? global.I18N.nom(langueClient) : null;
    const base = (s && s.mail && s.mail.objet) || 'Rapport d\'intervention N° {{numero}} — {{client}} — {{date}}';
    if (nomLangue) {
      const objCl = (typeof objetMailClient === 'function') ? objetMailClient(i, s, langueClient) : null;
      if (objCl) {
        return objCl + ' [FR + ' + nomLangue + ']';
      }
      return appliquer(base + ' [FR + ' + nomLangue + ']', variables(i, s));
    }
    return appliquer(base, variables(i, s));
  }
  function corpsMail(i, s, langue) {
    /* Le texte saisi dans les réglages est utilisé tel quel. Avant, il était remplacé en
       silence par le texte par défaut dès qu'il contenait « Cordialement », {{technicien}}
       ou quelques autres mots (les anciens modèles sont repris une fois pour toutes à la
       mise à jour, voir la migration corpsMailV2). */
    const tpl = String((s && s.mail && s.mail.corps) || '').trim() ? s.mail.corps : defaultCorpsMail();
    const vars = variables(i, s);
    let corps = appliquer(tpl, vars);
    // Nettoyer les parenthèses vides si le lieu n'est pas renseigné (ex: "CLIENT () — MACHINE" -> "CLIENT — MACHINE")
    corps = corps.replace(/\s*\(\s*\)\s*/g, ' ').replace(/\s+—\s*\./g, '.').replace(/[ \t]{2,}/g, ' ');
    const phrase = (langue && langue !== 'fr' && global.I18N) ? global.I18N.phraseTraduction(langue) : null;
    return phrase ? corps + '\n\n' + phrase : corps;
  }
  function defaultCorpsMail() {
    return [
      'Bonjour,',
      '',
      'Veuillez trouver ci-joint le compte rendu d\'intervention N° {{numero}} du {{date}}, concernant {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Temps passé sur site : {{duree}}.',
      '',
      'Le rapport complet avec le détail des travaux, relevés techniques, pièces et signatures est joint au présent message.'
    ].join('\n');
  }

  /* --- Dictionnaire des fonctions techniques (traductions professionnelles) --- */
  const DICT_FCT_SAV = {
    'technicien sav': {
      en: 'Field Service Technician', de: 'Servicetechniker', nl: 'Servicetechnicus',
      es: 'Técnico de Servicio', it: 'Tecnico di assistenza', pt: 'Técnico de assistência'
    },
    'technicien': {
      en: 'Service Technician', de: 'Techniker', nl: 'Technicus',
      es: 'Técnico', it: 'Tecnico', pt: 'Técnico'
    },
    'responsable sav': {
      en: 'Service Manager', de: 'Kundendienstleiter', nl: 'Servicemanager',
      es: 'Responsable de Servicio', it: 'Responsabile assistenza', pt: 'Responsável de assistência'
    }
  };
  function traduireFonction(f, langue) {
    if (!f || !langue || langue === 'fr') return f || '';
    const fBas = f.trim().toLowerCase();
    if (DICT_FCT_SAV[fBas] && DICT_FCT_SAV[fBas][langue]) return DICT_FCT_SAV[fBas][langue];
    return f;
  }

  /* --- Modèles multilingues pour e-mails dédiés Client & SAV --- */
  const OBJET_CLIENT = {
    en: 'Service report #{{numero}} — {{client}} — {{date}}',
    de: 'Servicebericht Nr. {{numero}} — {{client}} — {{date}}',
    nl: 'Serviceverslag nr. {{numero}} — {{client}} — {{date}}',
    es: 'Informe de intervención n.º {{numero}} — {{client}} — {{date}}',
    it: 'Rapporto di intervento n. {{numero}} — {{client}} — {{date}}',
    pt: 'Relatório de intervenção n.º {{numero}} — {{client}} — {{date}}'
  };

  const CORPS_CLIENT = {
    en: [
      'Hello,',
      '',
      'Please find attached the service report #{{numero}} of {{date}}, regarding {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Time spent on site: {{duree}}.',
      '',
      'Both the official French report and the English version are attached to this message, including full details of completed work, technical measurements, spare parts, and signatures.',
      '',
      'We remain at your disposal for any further information.',
      '',
      'Best regards,',
      '{{signatureClient}}'
    ].join('\n'),
    de: [
      'Guten Tag,',
      '',
      'anbei erhalten Sie den Servicebericht Nr. {{numero}} vom {{date}} betreffend {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Arbeitszeit vor Ort: {{duree}}.',
      '',
      'Der offizielle französische Bericht sowie die deutsche Fassung sind dieser Nachricht beigefügt, einschließlich aller Einzelheiten zu den durchgeführten Arbeiten, technischen Messungen, Ersatzteilen und Unterschriften.',
      '',
      'Für weitere Auskünfte stehen wir Ihnen gerne zur Verfügung.',
      '',
      'Mit freundlichen Grüßen,',
      '{{signatureClient}}'
    ].join('\n'),
    nl: [
      'Geachte,',
      '',
      'In bijlage vindt u het serviceverslag nr. {{numero}} van {{date}}, betreffende {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Tijd doorgebracht op locatie: {{duree}}.',
      '',
      'Zowel het officiële Franse rapport als de Nederlandse versie zijn bijgevoegd, inclusief alle details van de uitgevoerde werkzaamheden, technische metingen, reserveonderdelen en handtekeningen.',
      '',
      'Wij blijven graag tot uw beschikking voor verdere inlichtingen.',
      '',
      'Met vriendelijke groet,',
      '{{signatureClient}}'
    ].join('\n'),
    es: [
      'Estimado/a cliente,',
      '',
      'Adjunto encontrará el informe de intervención n.º {{numero}} del {{date}}, relativo a {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Tiempo en las instalaciones: {{duree}}.',
      '',
      'Se adjuntan a este mensaje tanto el informe oficial en francés como la versión en español, con el detalle de los trabajos realizados, mediciones técnicas, piezas y firmas.',
      '',
      'Quedamos a su entera disposición para cualquier información adicional.',
      '',
      'Atentamente,',
      '{{signatureClient}}'
    ].join('\n'),
    it: [
      'Gentile cliente,',
      '',
      'In allegato inviamo il rapporto di intervento n. {{numero}} del {{date}}, relativo a {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Tempo trascorso in loco: {{duree}}.',
      '',
      'Al presente messaggio sono allegati sia il rapporto ufficiale in francese sia la versione in italiano, con il dettaglio dei lavori eseguiti, misurazioni tecniche, ricambi e firme.',
      '',
      'Restiamo a sua completa disposizione per ogni ulteriore informazione.',
      '',
      'Cordiali saluti,',
      '{{signatureClient}}'
    ].join('\n'),
    pt: [
      'Estimado(a) cliente,',
      '',
      'Em anexo enviamos o relatório de intervenção n.º {{numero}} de {{date}}, referente a {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Tempo passado no local: {{duree}}.',
      '',
      'Encontram-se em anexo a esta mensagem o relatório oficial em francês e a versão em português, com o detalhe dos trabalhos executados, medições técnicas, peças e assinaturas.',
      '',
      'Permanecemos à sua inteira disposição para qualquer informação adicional.',
      '',
      'Com os melhores cumprimentos,',
      '{{signatureClient}}'
    ].join('\n')
  };

  function objetMailClient(i, s, langue) {
    if (!langue || langue === 'fr') return objetMail(i, s);
    const tpl = OBJET_CLIENT[langue] || objetMail(i, s);
    return appliquer(tpl, variables(i, s));
  }

  function corpsMailClient(i, s, langue) {
    if (!langue || langue === 'fr') return corpsMail(i, s);
    const tpl = CORPS_CLIENT[langue] || defaultCorpsMail();
    const vars = variables(i, s);
    const fctTraduite = traduireFonction(vars.fonction, langue);
    const sigLignes = [vars.technicien, fctTraduite, vars.societe].filter(Boolean);
    vars.signatureClient = sigLignes.join('\n');
    let corps = appliquer(tpl, vars);
    corps = corps.replace(/\s*\(\s*\)\s*/g, ' ').replace(/\s+—\s*\./g, '.').replace(/[ \t]{2,}/g, ' ');
    return corps;
  }

  function objetMailSAV(i, s, langueClient) {
    const nomLangue = (langueClient && langueClient !== 'fr' && global.I18N) ? global.I18N.nom(langueClient) : null;
    const base = (s && s.mail && s.mail.objet) || 'Rapport d\'intervention N° {{numero}} — {{client}} — {{date}}';
    const tag = nomLangue ? ' [FR + ' + nomLangue + ']' : '';
    return appliquer(base + tag, variables(i, s));
  }

  function corpsMailSAV(i, s, langueClient) {
    const vars = variables(i, s);
    const tr = (i && i.trajet && typeof calculerTrajet === 'function')
      ? calculerTrajet(i.trajet, (typeof dureeTotale === 'function' ? dureeTotale(i) : 0))
      : null;
    let infoTrajet = '';
    if (tr && (tr.totalRoute.minutes > 0 || tr.totalGeneral.minutes > 0)) {
      infoTrajet = '\nDéplacement aller : ' + tr.aller.texte + ' | Déplacement retour : ' + tr.retour.texte + ' (' + (tr.retour.estime ? 'estimé' : 'réel') + ') | Total déplacement : ' + tr.totalRoute.texte + '\nTotal général intervention : ' + tr.totalGeneral.texte + '.';
    }
    const nomLangue = (langueClient && langueClient !== 'fr' && global.I18N) ? global.I18N.nom(langueClient) : null;
    const mentionBilingue = nomLangue
      ? '\n\nNote transmission bilingue : Les 2 rapports sont joints au présent message (rapport officiel de référence en français + version traduite en ' + nomLangue + ' transmise au client).'
      : '';
    const tpl = [
      'Bonjour,',
      '',
      'Veuillez trouver ci-joint le compte rendu d\'intervention N° {{numero}} du {{date}}, concernant {{client}} ({{lieu}}) — {{machine}}.',
      '',
      'Temps passé sur site : {{duree}}.' + infoTrajet + mentionBilingue,
      '',
      'Le rapport complet avec le détail des travaux, relevés techniques, pièces et signatures est joint au présent message.'
    ].join('\n');
    let corps = appliquer(tpl, vars);
    corps = corps.replace(/\s*\(\s*\)\s*/g, ' ').replace(/\s+—\s*\./g, '.').replace(/[ \t]{2,}/g, ' ');
    return corps;
  }

  function corpsMailBilingue(i, s, langueClient) {
    if (!langueClient || langueClient === 'fr') return corpsMail(i, s);
    const corpsCl = corpsMailClient(i, s, langueClient);
    const corpsSv = corpsMailSAV(i, s, langueClient);
    return corpsCl + '\n\n__________________________________________________\n[Version française / Information SAV BFR]\n\n' + corpsSv;
  }

  /* ---------- SMS d'arrivée sur site pour le contact client ---------- */
  function texteSMSArrivee(i, s, langue) {
    const vars = variables(i, s);
    const techNom = vars.technicien || 'Le technicien SAV';
    const techTel = (s && s.technicien && s.technicien.tel) ? s.technicien.tel.trim() : '';
    const contact = (i && i.client && i.client.contact) ? i.client.contact.trim() : '';
    const site = (i && i.client && (i.client.lieu || i.client.nom)) ? (i.client.lieu || i.client.nom).trim() : '';
    const mach = (i && i.machine && i.machine.designation) ? i.machine.designation.trim() : '';
    const lang = (langue || (i && i.langue && i.langue.active && i.langue.code) || 'fr').toLowerCase();

    if (lang === 'en') {
      const salutation = contact ? ('Hello ' + contact + ',') : 'Hello,';
      const precisionMach = mach ? (' for the service intervention on ' + mach) : ' for the service intervention';
      const precisionSite = site ? (' at ' + site) : '';
      const joignable = techTel ? ('\nYou can reach me at ' + techTel + '.') : '';
      return `${salutation}\n${techNom} from BFR Systems.\nI have arrived on site${precisionSite}${precisionMach}.${joignable}\nSee you shortly.`;
    }
    if (lang === 'de') {
      const salutation = contact ? ('Guten Tag ' + contact + ',') : 'Guten Tag,';
      const precisionMach = mach ? (' an ' + mach) : '';
      const precisionSite = site ? (' bei ' + site) : '';
      const joignable = techTel ? ('\nSie erreichen mich unter ' + techTel + '.') : '';
      return `${salutation}\n${techNom} von BFR Systems.\nIch bin vor Ort eingetroffen${precisionSite} für den SAV-Einsatz${precisionMach}.${joignable}\nBis gleich.`;
    }
    if (lang === 'nl') {
      const salutation = contact ? ('Goedendag ' + contact + ',') : 'Goedendag,';
      const precisionMach = mach ? (' aan ' + mach) : '';
      const precisionSite = site ? (' bij ' + site) : '';
      const joignable = techTel ? ('\nU kunt mij bereiken op ' + techTel + '.') : '';
      return `${salutation}\n${techNom} van BFR Systems.\nIk ben ter plaatse aangekomen${precisionSite} voor de service-interventie${precisionMach}.${joignable}\nTot zo.`;
    }

    // Français par défaut
    const salutation = contact ? ('Bonjour ' + contact + ',') : 'Bonjour,';
    const precisionMach = mach ? (' sur votre équipement ' + mach) : '';
    const precisionSite = site ? (' sur votre site (' + site + ')') : ' sur votre site';
    const joignable = techTel ? ('\nJe reste joignable au ' + techTel + '.') : '';
    return `${salutation}\n${techNom} de la société BFR Systems.\nJe suis bien arrivé${precisionSite} pour l'intervention SAV${precisionMach}.${joignable}\nÀ tout de suite.`;
  }

  global.Report = {
    /* opts : { langue: 'en', suffixe: true } pour la version traduite. */
    genererPDF: function (i, s, opts) { return new RapportPDF(i, s, opts).generer(); },
    /* Aperçu dans l'application : renvoie un canvas par page. */
    apercu: async function (i, s, opts) {
      opts = opts || {};
      const r = await new RapportPDF(i, s, Object.assign({}, opts, { apercu: true })).generer();
      const pages = await Pdf.rendrePages(r.apercu, opts);
      return { pages: pages, doc: r.apercu, filename: r.filename };
    },
    genererDOCX: function (i, s, opts) { return new RapportWord(i, s, opts).generer(); },
    canevasDefaut: canevasDefaut,
    etat: etat, evenementsDe: evenementsDe, dureeMs: dureeMs, dureeTotale: dureeTotale, formatDuree: formatDuree,
    msJour: msJour, trierJours: trierJours, texteDureeJour: texteDureeJour, mentionClient: mentionClient,
    dureeDecimale: dureeDecimale, calculerTrajet: calculerTrajet, frDate: frDate, heureFr: heureFr, valeur: valeur, slug: slug,
    listeMachines: listeMachines, listeTechniciens: listeTechniciens,
    objetMail: objetMail, corpsMail: corpsMail, defaultCorpsMail: defaultCorpsMail, variables: variables,
    objetMailClient: objetMailClient, corpsMailClient: corpsMailClient,
    objetMailSAV: objetMailSAV, corpsMailSAV: corpsMailSAV,
    corpsMailBilingue: corpsMailBilingue, texteSMSArrivee: texteSMSArrivee,
    infoMachinePiece: infoMachinePiece, piecesRapport: piecesRapport,
    estTravail: estTravail, travauxDe: travauxDe, travauxTermines: travauxTermines,
    jourDepuisChrono: jourDepuisChrono, pauseMinutesJour: pauseMinutesJour, memePersonne: memePersonne, collegues: collegues, pourRapport: pourRapport, dateLocale: dateLocale, titreRapport: titreRapport, canevasRapport: canevasRapport,
    mentionEvenement: mentionEvenement, RESULTATS: RESULTATS,
    estDemande: estDemande, demandeDe: demandeDe, typeDemande: typeDemande, delaiDemande: delaiDemande, demandesDe: demandesDe,
    texteDemande: texteDemande, texteDemandes: texteDemandes, TYPES_DEMANDE: TYPES_DEMANDE, DELAIS_DEMANDE: DELAIS_DEMANDE,
    COULEUR_DEMANDE: COULEUR_DEMANDE, TYPES_INTERVENTION: TYPES_INTERVENTION,
    COULEUR_TRAVAIL: COULEUR_TRAVAIL,
    estFormation: estFormation, estConstat: estConstat, evRenseigne: evRenseigne, formationsDe: formationsDe,
    nouvelleFormation: nouvelleFormation, formationDe: formationDe, sujetsDe: sujetsDe, titreFormation: titreFormation, bilanFormation: bilanFormation,
    dureeFormation: dureeFormation, texteMinutes: texteMinutes, participantSigne: participantSigne,
    COULEUR_FORMATION: COULEUR_FORMATION, FOND_FORMATION: FOND_FORMATION, INTITULES_FORMATION: INTITULES_FORMATION,
    POINTS_FORMATION: POINTS_FORMATION, METHODES_FORMATION: METHODES_FORMATION, DOCUMENTS_FORMATION: DOCUMENTS_FORMATION,
    EVALUATIONS: EVALUATIONS, FONCTIONS_OPERATEUR: FONCTIONS_OPERATEUR, MENTION_FORMATION: MENTION_FORMATION,
    traduirePhrases: traduirePhrases,
    nomComplet: nomComplet, contactTech: contactTech, nomTechnicien: nomTechnicien
  };
})(window);
