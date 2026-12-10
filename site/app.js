/* Expos Paris – application web (aucune dépendance hormis Leaflet pour la carte).
 * Les données viennent de data/expos.json, produit chaque matin par expo_sync (GitHub Actions).
 * Favoris, « à voir » et choix d'affichage sont gardés dans le navigateur (localStorage).
 */
"use strict";

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const JOURS_LONGS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const FERME_BIENTOT_JOURS = 14;

const etat = {
  donnees: null,
  section: "expos",   // ce qu'on cherche : "expos" | "enfants" | "favoris"
  affichage: "liste", // façon de l'afficher : "liste" | "carte" | "agenda"
  q: "",
  quand: "",          // "" | "aujourdhui" | "demain" | "weekend" | "date" (quandDate)
  quandDate: "",
  gratuit: false,
  fermeBientot: false,
  creneauxLibres: false,
  enfants: false,
  evenements: false,
  theme: "",
  arr: "",
  age: "",
  tri: "fin",
  // Vue compacte par défaut sur téléphone, grandes cartes sur ordinateur (choix mémorisé par appareil).
  vue: localStorage.getItem("vue") || (matchMedia("(max-width: 600px)").matches ? "compacte" : "cartes"),
  agendaJour: "", // jour choisi dans la bande de l'agenda (pas mémorisé : aujourd'hui à la prochaine visite)
  agendaFavoris: false,
  favoris: new Set(JSON.parse(localStorage.getItem("favoris") || "[]")),
  aVoir: new Set(JSON.parse(localStorage.getItem("aVoir") || "[]")),
  listePartagee: null, // fiches d'une liste reçue par lien (#liste=…), en attente d'être ajoutées aux favoris
};

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- Dates : tout est en heure de Paris, sous forme « AAAA-MM-JJTHH:MM » ---------- */

function maintenantParis() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// Convertit une heure murale en nombre de minutes (pour calculer des écarts).
function minutes(s) {
  const [d, t = "00:00"] = s.split("T");
  const [y, m, j] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return Date.UTC(y, m - 1, j, h, mi) / 60000;
}
function dateObj(s) { const [y, m, j] = s.slice(0, 10).split("-").map(Number); return new Date(Date.UTC(y, m - 1, j)); }
function ajouterJours(jour, n) { const d = dateObj(jour); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function joursEntre(a, b) { return Math.round((dateObj(b) - dateObj(a)) / 86400000); }
function fmtJour(s, long = false) {
  const d = dateObj(s);
  return `${(long ? JOURS_LONGS : JOURS)[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`;
}
function fmtDate(s) { const d = dateObj(s); return `${d.getUTCDate()} ${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }
function fmtHeure(s) { return s.length > 10 ? s.slice(11, 16).replace(":", "h") : ""; }
// Moment d'une visite en langage courant : « aujourd'hui à 15h30 », « demain à 14h00 », « samedi à 10h00 »
// (dans les 6 jours), sinon la date : « jeu. 17 déc. à 10h30 ». Dans moins d'une heure : « dans 40 min (10h40) ».
function quandTexte(debut, now) {
  const n = joursEntre(now.slice(0, 10), debut), h = fmtHeure(debut);
  const ecart = minutes(debut) - minutes(now);
  if (n === 0 && ecart < 60) return `dans ${fmtDuree(ecart)} (${h})`;
  if (n === 0) return `aujourd'hui à ${h}`;
  if (n === 1) return `demain à ${h}`;
  if (n < 7) return `${JOURS_LONGS[dateObj(debut).getUTCDay()]} à ${h}`;
  return `${fmtJour(debut)} à ${h}`;
}
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function fmtDuree(min) {
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} jours`;
}

/* ---------- Calculs sur une fiche ---------- */

function creneauxDe(item) { return etat.donnees.parItem.get(item.id) || []; }

const LIBRE = new Set(["Disponible", "Peu de places"]);

// Créneaux regroupés par jour (à partir d'aujourd'hui, horaires déjà passés exclus) :
// [{ jour, horaires, resume, libres, dispo, places }]. `dispo` est l'état de la journée.
function joursDe(item, now) {
  const today = now.slice(0, 10);
  const parJour = new Map();
  for (const c of creneauxDe(item)) {
    const jour = c.debut.slice(0, 10);
    if (jour < today || (c.debut.length > 10 && c.debut < now)) continue;
    if (!parJour.has(jour)) parJour.set(jour, { jour, horaires: [], resume: null });
    const j = parJour.get(jour);
    if (c.debut.length > 10) j.horaires.push(c); else j.resume = c;
  }
  const jours = [];
  for (const j of parJour.values()) {
    if (j.horaires.length) {
      j.horaires.sort((a, b) => (a.debut < b.debut ? -1 : 1));
      j.libres = j.horaires.filter((c) => LIBRE.has(c.dispo));
      const connus = j.horaires.filter((c) => c.dispo !== "Inconnue").length;
      if (!connus) j.dispo = "Inconnue";
      else if (!j.libres.length) j.dispo = "Complet";
      // Peu d'horaires encore libres dans la journée, ou seulement des horaires presque complets.
      else if (!j.libres.some((c) => c.dispo === "Disponible") || j.libres.length / connus < 0.25) j.dispo = "Peu de places";
      else j.dispo = "Disponible";
      const avecPlaces = j.libres.filter((c) => c.places != null);
      j.places = avecPlaces.length ? avecPlaces.reduce((n, c) => n + c.places, 0) : null;
    } else {
      j.libres = [];
      j.dispo = j.resume.dispo;
      j.places = j.resume.places ?? null;
    }
    jours.push(j);
  }
  return jours.sort((a, b) => (a.jour < b.jour ? -1 : 1));
}

// Heures montrées pour une journée : les horaires libres, ou tous si leur disponibilité est inconnue.
function heuresAMontrer(j) { return j.libres.length ? j.libres : j.dispo === "Inconnue" ? j.horaires : []; }

// Prochaine possibilité de visite : ouverture en cours ou à venir, ou créneau non complet.
// Une ouverture n'est pas proposée un jour où la billetterie est complète.
function prochaine(item, now) {
  const today = now.slice(0, 10);
  const complets = new Set(joursDe(item, now).filter((j) => j.dispo === "Complet").map((j) => j.jour));
  for (const [debut, fin] of item.ouvertures || []) {
    if (complets.has(debut.slice(0, 10))) continue;
    if ((fin || debut) > now) return { debut, fin, enCours: debut <= now };
  }
  for (const c of creneauxDe(item)) {
    if (c.dispo === "Complet") continue;
    if (c.debut.length === 10 ? c.debut >= today : c.debut > now) return { debut: c.debut, creneau: c };
  }
  return null;
}

function statut(item, now) {
  const p = prochaine(item, now);
  if (!p) return null;
  if (p.enCours) return { texte: `Ouvert maintenant${p.fin ? ` jusqu'à ${fmtHeure(p.fin)}` : ""}`, classe: "ok" };
  if (p.debut.length === 10) {
    const n = joursEntre(now.slice(0, 10), p.debut);
    return { texte: n === 0 ? "Créneau disponible aujourd'hui" : n === 1 ? "Créneau disponible demain" : `Créneau le ${fmtJour(p.debut)}`, classe: n <= 1 ? "ok" : "" };
  }
  const ecart = minutes(p.debut) - minutes(now);
  return { texte: majuscule(quandTexte(p.debut, now)), classe: ecart < 6 * 60 ? "ok" : "" };
}

// Jours couverts par la question « Quand ? » (aucun : peu importe).
function joursQuand(now) {
  const today = now.slice(0, 10);
  if (etat.quand === "aujourdhui") return [today];
  if (etat.quand === "demain") return [ajouterJours(today, 1)];
  if (etat.quand === "weekend") {
    const j = dateObj(today).getUTCDay(); // 0 = dimanche
    if (j === 0) return [today];
    const samedi = ajouterJours(today, 6 - j);
    return [samedi, ajouterJours(samedi, 1)];
  }
  if (etat.quand === "date" && etat.quandDate) return [etat.quandDate];
  return [];
}
// Ouvert (ou avec un créneau non complet) ce jour-là ; avec `libre`, seulement s'il reste des places.
function ouvertLe(item, jour, now, libre = false) {
  const j = joursDe(item, now).find((x) => x.jour === jour);
  if (libre) return !!j && LIBRE.has(j.dispo);
  if (j) return j.dispo !== "Complet";
  return (item.ouvertures || []).some(([d, f]) => d.slice(0, 10) === jour && (f || d) > now);
}
function joursAvantFermeture(item, now) { return item.fin ? joursEntre(now.slice(0, 10), item.fin) : null; }
function estEnfants(item) { return !["Exposition", "Événement"].includes(item.type) || !!item.enfants; }
function aCreneauxLibres(item, now) { return joursDe(item, now).some((j) => LIBRE.has(j.dispo)); }

/* ---------- Filtres ---------- */

function sansAccents(s) { return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }

/* Recherche : sans accents ni majuscules, mots incomplets, dans n'importe quel ordre, fautes de frappe tolérées.
   Chaque mot tapé doit se retrouver dans la fiche (titre, lieu, thème, type, arrondissement ou description), en entier
   ou en début de mot. Sans aucun résultat, une faute de frappe par mot est tolérée (deux pour les mots de 8 lettres
   ou plus) dans le titre, le lieu ou le thème, et l'application le signale. */
const MOTS_VIDES = new Set(["de", "du", "des", "la", "le", "les", "et", "au", "aux", "en", "un", "une", "sur", "pour", "par",
  "avec", "dans", "the", "of", "and"].map(simplifier));
// Forme simplifiée d'un mot : quelques sons qui s'écrivent de plusieurs façons sont ramenés à une seule
// (ph/f, th/t, qu/k/c, y/i, w/v), les lettres doublées simplifiées, le s ou x final retiré.
function simplifier(mot) {
  const m = mot.replace(/ph/g, "f").replace(/th/g, "t").replace(/qu/g, "c").replace(/[kq]/g, "c").replace(/y/g, "i")
    .replace(/w/g, "v").replace(/([a-z])\1+/g, "$1");
  return m.length > 3 ? m.replace(/[sx]$/, "") : m;
}
function motsDe(texte) {
  return sansAccents(String(texte || "").replace(/œ/gi, "oe").replace(/æ/gi, "ae"))
    .split(/[^a-z0-9]+/).filter(Boolean).map(simplifier);
}
const INDEX_RECHERCHE = new Map();
function indexDe(it) {
  if (!INDEX_RECHERCHE.has(it.id)) {
    const arr = it.arrondissement ? `${arrLibelle(it.arrondissement)} ${it.arrondissement}` : "";
    INDEX_RECHERCHE.set(it.id, {
      principaux: [...new Set(motsDe(`${it.titre} ${it.lieu} ${(it.themes || []).join(" ")} ${it.type} ${arr}`))],
      description: [...new Set(motsDe(it.description))],
    });
  }
  return INDEX_RECHERCHE.get(it.id);
}
function motsRecherche(q) {
  const mots = motsDe(q);
  const utiles = mots.filter((m) => !MOTS_VIDES.has(m) && !/^[a-z]$/.test(m));
  return utiles.length ? utiles : mots;
}
// Écart entre deux mots : lettres ajoutées, retirées, remplacées ou inversées (distance de Damerau-Levenshtein).
function ecart(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
// Mot tapé présent tel quel : début d'un mot (mot incomplet), ou à l'intérieur d'un mot dès 3 lettres.
function trouve(q, mots) { return mots.some((m) => m.startsWith(q) || (q.length >= 3 && m.includes(q))); }
// Mot tapé avec une faute de frappe : proche d'un mot entier, ou du début d'un mot (mot incomplet et mal tapé).
function proche(q, mots) {
  if (q.length < 4) return false;
  const max = q.length >= 8 ? 2 : 1;
  return mots.some((m) => {
    if (Math.abs(m.length - q.length) <= max && ecart(q, m) <= max) return true;
    for (let n = Math.max(3, q.length - max); n <= q.length + max && n < m.length; n++) if (ecart(q, m.slice(0, n)) <= max) return true;
    return false;
  });
}
let rechercheApprochee = false;           // aucun résultat exact : résultats proches (fautes de frappe)
let rangRecherche = new Map();            // 0 : trouvé dans le titre, le lieu ou le thème ; 1 : seulement dans la description
function rechercher(liste) {
  rechercheApprochee = false;
  rangRecherche = new Map();
  const mots = motsRecherche(etat.q);
  if (!mots.length) return liste;
  const garder = (it, tolerer) => {
    const { principaux, description } = indexDe(it);
    let rang = 0;
    for (const q of mots) {
      if (trouve(q, principaux) || (tolerer && proche(q, principaux))) continue;
      if (trouve(q, description)) { rang = 1; continue; }
      return false;
    }
    rangRecherche.set(it.id, rang);
    return true;
  };
  const exacts = liste.filter((it) => garder(it, false));
  if (exacts.length) return exacts;
  rangRecherche = new Map();
  const proches = liste.filter((it) => garder(it, true));
  rechercheApprochee = proches.length > 0;
  return proches;
}

function filtrer(now) {
  const jours = joursQuand(now);
  return rechercher(etat.donnees.items.filter((it) => {
    if (etat.section === "expos" && !(it.type === "Exposition" || (etat.evenements && it.type === "Événement"))) return false;
    if (etat.section === "enfants" && !estEnfants(it)) return false;
    if (etat.section === "favoris" && etat.listePartagee) { if (!etat.listePartagee.includes(it.id)) return false; }
    else if (etat.section === "favoris" && !(etat.favoris.has(it.id) || etat.aVoir.has(it.id))) return false;
    if (it.fin && it.fin < now.slice(0, 10)) return false;
    if (jours.length && !jours.some((j) => ouvertLe(it, j, now, etat.creneauxLibres))) return false;
    if (etat.gratuit && !(it.prix || "").startsWith("Gratuit")) return false;
    if (etat.fermeBientot) { const j = joursAvantFermeture(it, now); if (j === null || j > FERME_BIENTOT_JOURS) return false; }
    if (etat.creneauxLibres && !jours.length && !aCreneauxLibres(it, now)) return false;
    if (etat.enfants && etat.section === "expos" && !it.enfants) return false;
    if (etat.theme && !(it.themes || []).includes(etat.theme)) return false;
    if (etat.arr && it.arrondissement !== etat.arr) return false;
    if (etat.age !== "" && etat.section === "enfants") {
      if (!estEnfants(it)) return false;
      if (it.ageMin != null && it.ageMin > Number(etat.age)) return false;
    }
    return true;
  }));
}

function trier(liste, now) {
  const cle = {
    fin: (it) => it.fin || "9999",
    prochain: (it) => (prochaine(it, now) || { debut: "9999" }).debut,
    nouveau: (it) => it.debut || "0000",
    az: (it) => sansAccents(it.titre.replace(/^[«"“\s]+/, "")),
    // Mieux notées : note moyenne de la presse décroissante (sur 5), puis fermeture la plus proche.
    note: (it) => `${(9 - noteSur5(it)).toFixed(2)}|${it.fin || "9999"}`,
  }[etat.tri];
  const sens = etat.tri === "nouveau" ? -1 : 1;
  // Pendant une recherche, ce qui est trouvé dans le titre, le lieu ou le thème passe avant le reste.
  const rang = (it) => rangRecherche.get(it.id) || 0;
  return liste.slice().sort((a, b) => rang(a) - rang(b) || (cle(a) < cle(b) ? -sens : cle(a) > cle(b) ? sens : 0));
}

// Note moyenne de la presse ramenée sur 5 (0 si aucune critique).
function noteSur5(it) {
  const c = it.critiques || [];
  return c.length ? c.reduce((t, x) => t + (x.note * 5) / (x.sur || 5), 0) / c.length : 0;
}
function etoiles(note, sur = 5) { return "★".repeat(note) + "☆".repeat(Math.max(0, sur - note)); }

/* Prix court pour les cartes, d'après le texte de l'open data : plein tarif (« 12,50 € »), fourchette sans gratuité
   (« 10 à 13 € ») ou tarif le plus élevé (« De 0 à 14 euros » → « 14 € »). Rien si le texte n'est pas clair. */
function prixCourt(it) {
  const nombre = "(\\d+(?:[,.]\\d+)?)", euros = "\\s*(?:€|euros?)";
  const valeur = (x) => Number(x.replace(",", "."));
  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ","));
  for (const ligne of String(it.prixDetail || "").split("\n").slice(0, 3)) {
    if (/\+\s*\d/.test(ligne)) continue; // « billet d'entrée + 7 € » : supplément, pas un prix
    const plein = ligne.match(new RegExp(`(?:plein tarif|tarif plein)\\D*${nombre}${euros}`, "i"));
    if (plein) return `${fmt(valeur(plein[1]))} €`;
    const de = ligne.match(new RegExp(`de\\s+${nombre}(?:${euros})?\\s*à\\s*${nombre}${euros}`, "i"));
    if (de) {
      const [a, b] = [valeur(de[1]), valeur(de[2])];
      return a > 0 && a < b ? `${fmt(a)} à ${fmt(b)} €` : `${fmt(b)} €`;
    }
    const tous = [...ligne.matchAll(new RegExp(`${nombre}${euros}`, "gi"))].map((m) => valeur(m[1]));
    if (tous.length) return `${fmt(Math.max(...tous))} €`;
  }
  return null;
}

/* ---------- Affichage ---------- */

/* ---------- Nocturnes : expositions ouvertes après 19h ----------
   Sources : horaires de l'open data de la Ville (« ouvertures ») et champ « soirs » de l'export (nocturnes
   régulières relevées sur les sites des musées, complétées par OpenStreetMap ; voir expo_sync/nocturnes.py). */

const SEUIL_NOCTURNE = "19:00"; // choisi par l'utilisateur le 2026-12-10 : « ferme après 19h »
// Heure de fin (« AAAA-MM-JJTHH:MM ») si l'exposition est ouverte après 19h ce jour-là, sinon null.
function nocturneLe(it, jour) {
  if (it.type !== "Exposition") return null;
  let fin = null;
  for (const [d, f] of it.ouvertures || []) {
    if (!f || d.slice(0, 10) !== jour) continue;
    if ((f.slice(0, 10) > jour || f.slice(11, 16) > SEUIL_NOCTURNE) && (!fin || f > fin)) fin = f;
  }
  for (const [j, f] of it.soirs || []) if (j === jour && (!fin || f > fin)) fin = f;
  return fin;
}
// « 21h45 », ou « minuit » pour une fermeture à 0h00 le lendemain.
function heureNocturne(f) { return f.slice(11, 16) === "00:00" ? "minuit" : fmtHeure(f); }
// Prochaine nocturne dans les 7 jours, pas encore finie : { jour, fin }.
function prochaineNocturne(it, now) {
  const today = now.slice(0, 10);
  for (let i = 0; i < 7; i++) {
    const jour = ajouterJours(today, i), fin = nocturneLe(it, jour);
    if (fin && fin > now) return { jour, fin };
  }
  return null;
}
function texteNocturne(n, now) {
  const i = joursEntre(now.slice(0, 10), n.jour);
  const quand = i === 0 ? "ce soir" : i === 1 ? "demain" : JOURS[dateObj(n.jour).getUTCDay()];
  return `Nocturne ${quand} jusqu'à ${heureNocturne(n.fin)}`;
}
function arrCourt(it) { return it.arrondissement ? ` · ${arrLibelle(it.arrondissement)}` : ""; }

// Page « Nocturnes de la semaine » : 7 jours à partir d'aujourd'hui, les lieux ouverts tard et leurs expositions.
function ouvrirNocturnes() {
  const now = maintenantParis(), today = now.slice(0, 10);
  const items = etat.donnees ? etat.donnees.items : [];
  const jours = Array.from({ length: 7 }, (_, i) => {
    const jour = ajouterJours(today, i);
    const lieux = new Map();
    for (const it of items) {
      const fin = nocturneLe(it, jour);
      if (!fin) continue;
      if (!lieux.has(it.lieu)) lieux.set(it.lieu, { lieu: it.lieu, arr: arrCourt(it), fin, expos: [] });
      const l = lieux.get(it.lieu);
      if (fin > l.fin) l.fin = fin;
      l.expos.push(it);
    }
    const liste = [...lieux.values()].sort((a, b) => (a.fin > b.fin ? -1 : a.fin < b.fin ? 1 : a.lieu.localeCompare(b.lieu, "fr")));
    const titre = i === 0 ? `Ce soir · ${fmtJour(jour, true)}` : i === 1 ? `Demain · ${fmtJour(jour, true)}` : majuscule(fmtJour(jour, true));
    // Un musée par ligne ; ses expositions repliées dessous (un toucher les déplie).
    return `<section class="jour-nocturne"><h3>${esc(titre)}</h3>${liste.length ? liste.map((l) => `<details class="nocturne-lieu">
        <summary class="lieu-nocturne"><strong>${esc(l.lieu)}${esc(l.arr)}</strong> <span>jusqu'à ${heureNocturne(l.fin)}</span></summary>
        <div class="expos-nocturne">${l.expos.map((it) => `<button data-ouvrir="${esc(it.id)}">${esc(it.titre)}</button>`).join("")}</div></details>`).join("")
      : `<p class="note">Pas de nocturne connue.</p>`}</section>`;
  }).join("");
  const dlg = $("#nocturnes");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    <div class="fiche-corps">
      <h2>Nocturnes de la semaine</h2>
      <p class="note">Les musées ouverts après 19h, jour par jour. Touchez un musée pour voir ses expositions.</p>
      ${jours}
      <p class="note">D'après les nocturnes habituelles relevées sur les sites des musées, les horaires d'OpenStreetMap et ceux
        publiés par la Ville de Paris (open data « Que faire à Paris ? »). Fêtes et fermetures exceptionnelles : à vérifier sur le
        site du musée. Voir aussi la
        <a href="https://www.paris.fr/pages/vingt-deux-musees-parisiens-ou-passer-la-nuit-25256" target="_blank" rel="noopener">liste des nocturnes de la Ville de Paris</a>.</p>
    </div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

function badges(it, now) {
  const b = [];
  const j = joursAvantFermeture(it, now);
  if (j !== null && j <= FERME_BIENTOT_JOURS) b.push(`<span class="badge alerte">${j === 0 ? "Dernier jour" : `Ferme dans ${j} j`}</span>`);
  if (it.debut && it.debut > now.slice(0, 10)) b.push(`<span class="badge">À venir · ${fmtJour(it.debut)}</span>`);
  if ((it.prix || "").startsWith("Gratuit")) b.push(`<span class="badge vert">${esc(it.prix)}</span>`);
  if (it.reservation === "Obligatoire") b.push(`<span class="badge">Réservation obligatoire</span>`);
  if (it.tempsReel) b.push(`<span class="badge bleu">Créneaux en temps réel</span>`);
  if (it.billetterie) b.push(`<span class="badge">Créneaux sur la billetterie</span>`);
  if (it.ageMin != null) b.push(`<span class="badge">Dès ${it.ageMin} ans</span>`);
  for (const c of it.critiques || []) {
    b.push(`<span class="badge critique" title="Note de ${esc(c.source)} : ${c.note} sur ${c.sur}">${esc(c.source)} ${etoiles(c.note, c.sur)}</span>`);
  }
  return b.join("");
}

function carte(it, now) {
  const st = statut(it, now);
  const noct = prochaineNocturne(it, now);
  const fav = etat.favoris.has(it.id), av = etat.aVoir.has(it.id);
  const dates = it.fin ? datesTexte(it, now) : "";
  const prix = (it.prix || "").startsWith("Gratuit") ? null : prixCourt(it);
  return `<article class="carte" data-id="${esc(it.id)}" tabindex="0">
    <div class="vignette">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
      <div class="actions-rapides">
        <button class="rond ${fav ? "on" : ""}" data-action="favori" aria-label="Favori" aria-pressed="${fav}">${icone("coeur")}</button>
        <button class="rond ${av ? "on" : ""}" data-action="avoir" aria-label="À voir" aria-pressed="${av}">${icone("signet")}</button>
      </div>
    </div>
    <div class="corps">
      <p class="type">${esc(it.type)}${(it.themes || []).filter((t) => t !== "Autre").map((t) => ` · ${esc(t)}`).join("")}</p>
      <h2>${esc(it.titre)}</h2>
      <p class="lieu">${esc(it.lieu)}${it.arrondissement ? ` · ${esc(arrLibelle(it.arrondissement))}` : ""}</p>
      ${dates ? `<p class="dates">${dates}</p>` : ""}
      ${prix ? `<p class="prix-carte">${esc(prix)}</p>` : ""}
      ${st ? `<p class="statut ${st.classe}">${esc(st.texte)}</p>` : ""}
      <div class="badges">${noct ? `<span class="badge badge-nocturne">${esc(texteNocturne(noct, now))}</span>` : ""}${badges(it, now)}</div>
    </div>
  </article>`;
}

function arrLibelle(cp) {
  if (/^75\d{3}$/.test(cp)) { const n = Number(cp.slice(3)) % 100 || 16; return n === 1 ? "1er" : `${n}e`; }
  return cp;
}

function nomResultats(n) {
  const nom = { expos: etat.evenements ? "fiche" : "exposition", enfants: "activité", favoris: "favori" }[etat.section];
  return `${n} ${nom}${n > 1 ? "s" : ""}`;
}

function afficher() {
  if (!etat.donnees) return;
  const now = maintenantParis();
  const liste = trier(filtrer(now), now);
  const vueListe = etat.affichage === "liste";
  $("#vue-liste").hidden = !vueListe;
  $("#vue-carte").hidden = etat.affichage !== "carte";
  $("#vue-agenda").hidden = etat.affichage !== "agenda";

  const note = $("#note-recherche");
  note.hidden = !rechercheApprochee;
  note.textContent = rechercheApprochee ? `Aucun résultat exact pour « ${etat.q.trim()} » : voici les plus proches.` : "";
  $("#resume").textContent = etat.section === "favoris" && etat.listePartagee ? `${liste.length} dans la liste reçue`
    : nomResultats(liste.length) + (etat.section === "favoris" && !liste.length ? " — touchez le cœur ou le signet d'une fiche pour l'ajouter ici" : "");
  afficherIdees(liste, now, vueListe);
  afficherBarreFavoris(vueListe);
  $("#vide").hidden = !vueListe || liste.length > 0 || etat.section === "favoris";
  $("#btn-tri").hidden = !vueListe;
  $("#btn-tri").textContent = TRIS[etat.tri] || TRIS.fin;

  $("#btn-vue").hidden = !vueListe;
  $("#btn-vue").setAttribute("aria-pressed", String(etat.vue === "compacte"));
  $("#vue-liste").classList.toggle("compacte", etat.vue === "compacte");
  if (vueListe) $("#vue-liste").innerHTML = liste.map((it) => carte(it, now)).join("");
  else if (etat.affichage === "carte") afficherCarte(liste);
  else afficherAgenda(liste, now);
  majCommandes();
  sauverFiltres();
}

/* ---------- Accueil « Idées » : quand rien n'est choisi, des rangées à faire défiler pour donner envie ---------- */

function sansFiltre() { return !motsRecherche(etat.q).length && !questionsVisibles().some((q) => valeurQuestion(q)); }

function infoFermeture(it, now) { const j = joursAvantFermeture(it, now); return j === 0 ? "Dernier jour" : `Ferme dans ${j} j`; }

// Rangées de la section en cours : { cle, titre, items, info(it) } ; « Tout voir » applique le filtre `cle`.
function rangeesIdees(liste, now) {
  const today = now.slice(0, 10);
  const weekend = (() => { const q = etat.quand; etat.quand = "weekend"; const j = joursQuand(now); etat.quand = q; return j; })();
  const fermeBientot = liste.filter((it) => { const j = joursAvantFermeture(it, now); return j !== null && j <= FERME_BIENTOT_JOURS; })
    .sort((a, b) => (a.fin < b.fin ? -1 : 1));
  const gratuites = liste.filter((it) => (it.prix || "").startsWith("Gratuit"));
  const placesLe = (it, jours) => {
    for (const jour of jours) {
      const j = joursDe(it, now).find((x) => x.jour === jour && LIBRE.has(x.dispo));
      if (j) return j.libres.length ? majuscule(quandTexte(j.libres[0].debut, now)) : majuscule(JOURS_LONGS[dateObj(jour).getUTCDay()]);
    }
    return "Ce week-end";
  };
  if (etat.section === "enfants") {
    return [
      { cle: "weekend", titre: "Ce week-end", items: liste.filter((it) => weekend.some((j) => ouvertLe(it, j, now))), info: () => "Ce week-end" },
      { cle: "gratuit", titre: "Gratuites", items: gratuites, info: (it) => it.prix },
      { cle: "fermeBientot", titre: "Ferment bientôt", items: fermeBientot, info: (it) => infoFermeture(it, now) },
    ];
  }
  const meilleure = (it) => (it.critiques || []).reduce((m, c) => (!m || c.note / c.sur > m.note / m.sur ? c : m), null);
  return [
    { cle: "fermeBientot", titre: "Ferment bientôt", items: fermeBientot, info: (it) => infoFermeture(it, now) },
    { cle: "places", titre: "Des places ce week-end", items: liste.filter((it) => weekend.some((j) => ouvertLe(it, j, now, true))),
      info: (it) => placesLe(it, weekend) },
    { cle: "gratuit", titre: "Gratuites", items: gratuites, info: (it) => it.prix },
    { cle: "note", titre: "Les mieux notées", items: liste.filter((it) => noteSur5(it) >= 4).sort((a, b) => noteSur5(b) - noteSur5(a)),
      info: (it) => { const c = meilleure(it); return `${c.source} ${etoiles(c.note, c.sur)}`; } },
    { cle: "nouveau", titre: "Viennent d'ouvrir", items: liste.filter((it) => it.debut && it.debut <= today && joursEntre(it.debut, today) <= 21)
      .sort((a, b) => (a.debut > b.debut ? -1 : 1)), info: (it) => (it.debut === today ? "Ouvre aujourd'hui" : `Depuis le ${fmtJour(it.debut)}`) },
  ];
}

function afficherIdees(liste, now, vueListe) {
  const montrer = vueListe && etat.section !== "favoris" && sansFiltre();
  const rangees = montrer ? rangeesIdees(liste, now).filter((r) => r.items.length) : [];
  $("#idees").hidden = !rangees.length;
  $("#titre-liste").hidden = !rangees.length || !liste.length;
  if (!rangees.length) { $("#idees").innerHTML = ""; return; }
  $("#titre-liste").textContent = etat.section === "enfants" ? "Toutes les activités" : "Toutes les expositions";
  $("#idees").innerHTML = rangees.map((r) => `<div class="rangee">
      <div class="rangee-tete"><h2>${esc(r.titre)}</h2><button class="lien" data-idee="${r.cle}">Tout voir</button></div>
      <div class="rangee-piste">${r.items.slice(0, 10).map((it) => `<article class="mini" data-id="${esc(it.id)}" tabindex="0">
        <div class="mini-img">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</div>
        <h3>${esc(it.titre)}</h3><p class="mini-lieu">${esc(it.lieu)}</p><p class="mini-info">${esc(r.info(it))}</p>
      </article>`).join("")}</div>
    </div>`).join("");
}

function toutVoir(cle) {
  if (cle === "fermeBientot") etat.fermeBientot = true;
  else if (cle === "gratuit") etat.gratuit = true;
  else if (cle === "weekend") etat.quand = "weekend";
  else if (cle === "places") Object.assign(etat, { quand: "weekend", creneauxLibres: true });
  else etat.tri = cle; // « note », « nouveau » : un ordre de la liste complète
  afficher();
  ($("#titre-liste").hidden ? $(".barre-resume") : $("#titre-liste")).scrollIntoView({ block: "start" });
}

/* ---------- Mes favoris : liste partagée, état de la synchronisation ---------- */

function afficherBarreFavoris(vueListe) {
  const favoris = etat.section === "favoris";
  const liste = etat.listePartagee;
  $("#bandeau-liste").hidden = !(favoris && liste);
  if (favoris && liste) {
    const fiches = etat.donnees.items.filter((it) => liste.includes(it.id));
    const nom = fiches.every((it) => it.type === "Exposition") ? "exposition" : "fiche";
    $("#bandeau-liste").innerHTML = `<p>Liste partagée : ${fiches.length} ${nom}${fiches.length > 1 ? "s" : ""}</p>
      <button class="btn principal" data-liste="ajouter">Tout ajouter à mes favoris</button>
      <button class="btn" data-liste="fermer">Fermer</button>`;
  }
  $("#barre-favoris").hidden = !favoris || !vueListe || !!liste;
  $("#etat-synchro").textContent = synchro.active ? "Synchronisés sur tous vos appareils" : "Gardés sur cet appareil";
  $("#btn-partager-liste").hidden = !(etat.favoris.size || etat.aVoir.size);
}

async function partagerListe() {
  const ids = [...new Set([...etat.favoris, ...etat.aVoir])];
  const url = `${location.origin}${location.pathname}#liste=${ids.map(encodeURIComponent).join(",")}`;
  const titre = "Ma liste d'expositions (Expos Paris)";
  if (typeof navigator.share === "function") {
    try { await navigator.share({ title: titre, url }); } catch { /* partage annulé */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${titre}\n${url}`);
    message("Lien de votre liste copié : collez-le dans un message.");
  } catch {
    message(`Lien de votre liste : ${url}`);
  }
}

function ajouterListePartagee() {
  for (const id of etat.listePartagee || []) if (!etat.favoris.has(id)) noter(id, "favori", true);
  fermerListePartagee();
  message("Ajoutées à vos favoris.");
}
function fermerListePartagee() {
  etat.listePartagee = null;
  history.replaceState(null, "", location.pathname + location.search);
  sauverJournal();
  afficher();
  envoyerBientot();
}

/* ---------- Carte (Leaflet + OpenStreetMap) ---------- */

let carteLeaflet = null, calque = null;
function afficherCarte(liste) {
  if (!window.L) { $("#carte").textContent = "Carte indisponible (pas de connexion ?)"; return; }
  if (!carteLeaflet) {
    carteLeaflet = L.map("carte", { zoomControl: true }).setView([48.8606, 2.3376], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(carteLeaflet);
    calque = L.layerGroup().addTo(carteLeaflet);
    carteLeaflet.on("popupopen", (e) => {
      e.popup.getElement().querySelectorAll("[data-id]").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); ouvrirFiche(a.dataset.id); }));
    });
  }
  calque.clearLayers();
  const parLieu = new Map();
  for (const it of liste) {
    if (it.lat == null || it.lon == null) continue;
    const cle = `${it.lat.toFixed(4)},${it.lon.toFixed(4)}`;
    if (!parLieu.has(cle)) parLieu.set(cle, []);
    parLieu.get(cle).push(it);
  }
  for (const items of parLieu.values()) {
    const { lat, lon, lieu } = items[0];
    const icone = L.divIcon({ className: "", html: `<div class="marqueur">${items.length}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });
    L.marker([lat, lon], { icon: icone }).addTo(calque).bindPopup(
      `<strong>${esc(lieu)}</strong><ul class="popup">${items.map((it) => `<li><a href="#" data-id="${esc(it.id)}">${esc(it.titre)}</a></li>`).join("")}</ul>`);
  }
  $("#resume").textContent = `${parLieu.size} lieu${parLieu.size > 1 ? "x" : ""} · ${liste.length} fiche${liste.length > 1 ? "s" : ""}`;
  setTimeout(() => carteLeaflet.invalidateSize(), 50);
}

/* ---------- Agenda : le programme du jour, comme au cinéma ----------
   Une bande de jours en haut ; pour le jour choisi, chaque fiche montre ses horaires libres (à toucher pour ouvrir
   la fiche avec cet horaire choisi), ou l'état de la journée quand la billetterie ne donne pas d'horaires.
   Les fiches complètes ce jour-là sont rangées en bas, repliées (choisi par l'utilisateur le 2026-12-10). */

const JOURS_AGENDA = 60; // autant que les créneaux exportés (2 mois)
function jourAgenda(now) {
  const today = now.slice(0, 10), fin = ajouterJours(today, JOURS_AGENDA - 1);
  const dansLaBande = (j) => !!j && j >= today && j <= fin;
  if (dansLaBande(etat.agendaJour)) return etat.agendaJour;
  return joursQuand(now).find(dansLaBande) || today;
}

// Ce que montre une fiche pour un jour : créneaux du jour, badges ; null si rien ce jour-là.
function seanceDuJour(it, jour, now) {
  const j = joursDe(it, now).find((x) => x.jour === jour) || null;
  const dernier = it.fin === jour, ouvre = it.debut === jour;
  if (!j && !dernier && !ouvre) return null;
  // « Seulement s'il reste des places » : ni complet ni « à vérifier » (le badge du jour reste).
  if (j && etat.creneauxLibres && !LIBRE.has(j.dispo)) return dernier || ouvre ? { it, j: null, dernier, ouvre, complet: false } : null;
  return { it, j, dernier, ouvre, complet: !!j && j.dispo === "Complet" };
}

function htmlSeance({ it, j, dernier, ouvre }, jour, today) {
  const arr = arrCourt(it);
  const ouv = (it.ouvertures || []).find(([d]) => d.startsWith(jour));
  const nocturne = nocturneLe(it, jour);
  const horaires = ouv ? `${fmtHeure(ouv[0])} à ${fmtHeure(ouv[1] || ouv[0])}` : "";
  const badge = dernier && ouvre ? "Ce jour seulement" : dernier ? "Dernier jour"
    : ouvre ? (jour === today ? "Ouvre aujourd'hui" : "Premier jour") : "";
  let bas = "";
  const heures = j ? heuresAMontrer(j) : [];
  if (heures.length) {
    bas = `<div class="heures">${heures.map((c) => `<button class="puce-h ${c.dispo === "Peu de places" ? "peu" : c.dispo === "Inconnue" ? "inc" : ""}"
      data-debut="${c.debut}" title="${esc(libelleDispo(c, "À vérifier"))}">${fmtHeure(c.debut)}</button>`).join("")}</div>`;
    if (j.dispo === "Inconnue") bas += `<p class="journee inc">Places à vérifier sur la billetterie</p>`;
  } else if (j && j.dispo !== "Complet") {
    const etatJour = j.dispo === "Inconnue" ? "Places à vérifier sur la billetterie"
      : j.places != null && j.places < 50 ? `Plus que ${j.places} place${j.places > 1 ? "s" : ""}`
      : j.dispo === "Peu de places" ? "Peu de places" : "Places disponibles";
    bas = `<p class="journee ${j.dispo === "Inconnue" ? "inc" : classeDispo(j.dispo)}">${etatJour}${horaires ? ` <span>· ouvert de ${horaires}</span>` : ""}</p>`;
  } else if (j) {
    bas = `<p class="journee ko">Complet</p>`;
  } else if (horaires) {
    bas = `<p class="journee inc">De ${horaires}</p>`;
  }
  return `<article class="seance" data-id="${esc(it.id)}" data-jour="${jour}" tabindex="0">
    <div class="vign">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</div>
    <div class="texte"><h3>${badge ? `<span class="badge-jour${dernier ? "" : " vert"}">${badge}</span> ` : ""}${esc(it.titre)}</h3>
    <p class="ou">${esc(it.lieu)}${arr}</p>${nocturne ? `<p class="badge-nocturne">Nocturne jusqu'à ${heureNocturne(nocturne)}</p>` : ""}</div>${bas}</article>`;
}

function afficherAgenda(liste, now) {
  const today = now.slice(0, 10);
  const jour = jourAgenda(now);
  if (etat.agendaFavoris) liste = liste.filter((it) => etat.favoris.has(it.id) || etat.aVoir.has(it.id));
  const libresLe = (j) => liste.some((it) => { const d = joursDe(it, now).find((x) => x.jour === j); return d && LIBRE.has(d.dispo); });

  const bande = Array.from({ length: JOURS_AGENDA }, (_, i) => {
    const j = ajouterJours(today, i), d = dateObj(j);
    const nom = i === 0 ? "Auj." : i === 1 ? "Dem." : majuscule(JOURS[d.getUTCDay()]);
    // Le mois sur le premier jour de la bande et sur chaque 1er du mois.
    const mois = i === 0 || d.getUTCDate() === 1 ? `<span class="mois">${MOIS[d.getUTCMonth()]}</span>` : "";
    return `<button class="${mois && i ? "debut-mois" : ""}" data-jour-agenda="${j}" aria-pressed="${j === jour}" title="${esc(fmtJour(j, true))}">${mois}${nom}<b>${d.getUTCDate()}</b><span class="pt${libresLe(j) ? "" : " aucun"}"></span></button>`;
  }).join("");

  const seances = liste.map((it) => seanceDuJour(it, jour, now)).filter(Boolean);
  // Du plus tôt au plus tard : premier horaire libre, sinon heure d'ouverture, sinon en fin de liste.
  const premiere = (s) => (s.j && heuresAMontrer(s.j)[0]?.debut) || (s.it.ouvertures || []).find(([d]) => d.startsWith(jour))?.[0] || `${jour}T99`;
  const ouvertes = seances.filter((s) => !s.complet).sort((a, b) => (premiere(a) < premiere(b) ? -1 : premiere(a) > premiere(b) ? 1 : 0));
  const completes = seances.filter((s) => s.complet);

  const nom = etat.section === "enfants" ? "activité" : etat.section === "expos" && !etat.evenements ? "exposition" : "fiche";
  const n = ouvertes.filter((s) => s.j && LIBRE.has(s.j.dispo)).length;
  $("#resume").textContent = `${majuscule(fmtJour(jour, true))} : ${n ? `${n} ${nom}${n > 1 ? "s" : ""}` : `aucune ${nom}`} avec des places`;

  $("#vue-agenda").innerHTML = `<div class="bande-jours" role="group" aria-label="Choisir le jour">${bande}</div>
    <div class="barre-agenda"><label><input type="checkbox" data-agenda="agendaFavoris" ${etat.agendaFavoris ? "checked" : ""}> Mes favoris seulement</label></div>
    ${ouvertes.length ? `<div class="prog">${ouvertes.map((s) => htmlSeance(s, jour, today)).join("")}</div>`
      : `<p class="vide">Rien avec des places ce jour-là. Essayez un autre jour.</p>`}
    ${completes.length ? `<details class="complets"><summary>Complet ce jour-là (${completes.length})</summary>
      <div class="prog">${completes.map((s) => htmlSeance(s, jour, today)).join("")}</div></details>` : ""}`;
  const choisi = $("#vue-agenda .bande-jours [aria-pressed=true]");
  if (choisi) choisi.parentElement.scrollLeft = choisi.offsetLeft - choisi.parentElement.clientWidth / 2 + choisi.clientWidth / 2;
}
function texteSeances(n) { return n ? `${n} séance${n > 1 ? "s" : ""}` : "Billets"; }
function classeDispo(d) { return { Disponible: "ok", "Peu de places": "moyen", Complet: "ko" }[d] || ""; }
// « Disponible · 12 places » quand la billetterie donne le nombre de places restantes.
function libelleDispo(c, inconnue) {
  if (c.dispo === "Inconnue") return inconnue;
  const places = c.places != null && c.dispo !== "Complet" ? ` · ${c.places} place${c.places > 1 ? "s" : ""}` : "";
  return c.dispo + places;
}

/* ---------- Icônes dessinées (pas d'emoji : rendu identique sur tous les téléphones) ---------- */

const ICONES = {
  coeur: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  signet: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  partager: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  itineraire: '<path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  prix: '<circle cx="12" cy="12" r="8.5"/><path d="M15 8.6a4 4 0 1 0 0 6.8M7 11h6M7 13.4h6"/>',
  theme: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.6-.9 1.2-1.8-.5-1-.1-2.2 1.2-2.2h1.8a3.8 3.8 0 0 0 3.8-3.8C20 7.4 16.4 3.5 12 3.5z"/><circle cx="8" cy="11" r="1.2"/><circle cx="11" cy="7.5" r="1.2"/><circle cx="15.5" cy="8.5" r="1.2"/>',
  enfant: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/>',
  reglages: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
};
function icone(nom) {
  return `<svg class="icone" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[nom]}</svg>`;
}

/* ---------- Fiche détaillée ---------- */

let choixFiche = null; // créneau choisi dans la fiche ouverte : { debut, fin? }

function datesTexte(it, now) {
  if (!it.fin) return it.debut ? `À partir du ${fmtDate(it.debut)}` : "";
  return it.debut && it.debut > now.slice(0, 10) ? `Du ${fmtDate(it.debut)} au ${fmtDate(it.fin)}` : `Jusqu'au ${fmtDate(it.fin)}`;
}

// Premier horaire (ou jour) encore libre d'après la billetterie.
function prochainLibre(jours, now) {
  for (const j of jours) {
    if (!LIBRE.has(j.dispo)) continue;
    if (!j.libres.length) return fmtJour(j.jour);
    return quandTexte(j.libres[0].debut, now);
  }
  return null;
}

function ouvrirFiche(id) {
  const it = etat.donnees.items.find((x) => x.id === id);
  if (!it) return;
  const now = maintenantParis();
  const jours = joursDe(it, now).slice(0, 30);
  const libre = prochainLibre(jours, now);
  const noctFiche = prochaineNocturne(it, now);
  // Le prochain créneau libre remplace l'état « Dans … » quand celui-ci vient déjà de la billetterie.
  const st = libre && prochaine(it, now)?.creneau ? null : statut(it, now);
  const complets = new Set(jours.filter((j) => j.dispo === "Complet").map((j) => j.jour));
  const horaires = (it.ouvertures || []).filter(([d, f]) => (f || d) > now && !complets.has(d.slice(0, 10))).slice(0, 7);
  const fav = etat.favoris.has(it.id), av = etat.aVoir.has(it.id);
  const itineraire = it.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}` : it.adresse ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.adresse)}` : null;
  const prix = (it.prixDetail || it.prix || "").split("\n")[0];
  choixFiche = null;
  const dlg = $("#fiche");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    ${photosHtml(it)}
    <div class="fiche-corps">
      ${it.credit ? `<p class="credit">Photo : ${esc(it.credit)}</p>` : ""}
      <p class="type">${esc(it.type)}${(it.themes || []).filter((t) => t !== "Autre").map((t) => ` · ${esc(t)}`).join("")}</p>
      <h2>${esc(it.titre)}</h2>
      <p class="lieu">${esc(it.lieu)}${it.adresse ? `<br><small>${esc(it.adresse)}</small>` : ""}</p>
      <div class="essentiel">
        ${datesTexte(it, now) ? `<p class="dates">${datesTexte(it, now)}</p>` : ""}
        ${st ? `<p class="statut ${st.classe}">${esc(st.texte)}</p>` : ""}
        ${libre ? `<p class="statut ok">Prochain créneau libre : ${esc(libre)}</p>` : ""}
        ${noctFiche ? `<p class="nocturne-fiche">Nocturne ${esc(fmtJour(noctFiche.jour, true))} jusqu'à ${heureNocturne(noctFiche.fin)}</p>` : ""}
        ${prix ? `<p class="prix">${esc(prix.length > 120 ? prix.slice(0, 117) + "…" : prix)}</p>` : ""}
      </div>
      <div class="badges">${badges(it, now)}</div>
      <div class="actions-fiche">
        <button class="action ${fav ? "on" : ""}" data-action="favori" aria-pressed="${fav}">${icone("coeur")}<span>Favori</span></button>
        <button class="action ${av ? "on" : ""}" data-action="avoir" aria-pressed="${av}">${icone("signet")}<span>À voir</span></button>
        <button class="action" data-fiche="partager">${icone("partager")}<span>Partager</span></button>
        <button class="action" data-fiche="agenda" aria-expanded="false">${icone("agenda")}<span>Agenda</span></button>
        ${itineraire ? `<a class="action" href="${esc(itineraire)}" target="_blank" rel="noopener">${icone("itineraire")}<span>Itinéraire</span></a>` : ""}
      </div>
      <div class="menu-agenda" hidden></div>
      ${it.page && it.page !== it.lienResa ? `<p class="page-officielle"><a href="${esc(it.page)}" target="_blank" rel="noopener">Page officielle du lieu</a></p>` : ""}
      ${encartBilletterie(it)}
      ${jours.length ? `${it.billetterie ? "" : "<h3>Créneaux</h3>"}${calendrierHtml(jours, now)}
          <p class="note">${it.tempsReel ? "Disponibilités relevées ce matin sur la billetterie officielle." : "Séances de l'agenda officiel : disponibilité à vérifier sur la billetterie."}</p>` : ""}
      ${horaires.length ? `<h3>Prochaines ouvertures</h3><ul class="liste-creneaux">${horaires.map(([d, f]) => `<li><span>${fmtJour(d)}</span><span>${fmtHeure(d)}${f && f.slice(0, 10) === d.slice(0, 10) && f > d ? "–" + fmtHeure(f) : ""}</span></li>`).join("")}</ul>` : ""}
      ${critiques(it)}
      ${descriptionHtml(it)}
      ${it.prixDetail || it.prix || it.reservation || it.public ? `<div class="infos-pratiques">
        ${it.prixDetail || it.prix ? `<h3>Prix</h3><p>${esc(it.prixDetail || it.prix)}</p>` : ""}
        ${it.reservation ? `<p><strong>Réservation :</strong> ${esc(it.reservation.toLowerCase())}</p>` : ""}
        ${it.public ? `<h3>Public</h3><p>${esc(it.public)}</p>` : ""}
      </div>` : ""}
      ${it.lienResa ? `<div class="barre-reserver">${prixCourt(it) ? `<span class="prix-barre">${esc(prixCourt(it))}</span>` : ""}
        <a class="btn principal large" href="${esc(it.lienResa)}" target="_blank" rel="noopener">Réserver</a></div>` : ""}
    </div>`;
  dlg.dataset.id = it.id;
  dlg._jours = jours;
  const galerie = dlg.querySelector(".galerie");
  if (galerie) galerie.querySelector(".galerie-piste").addEventListener("scroll", () => majGalerie(galerie), { passive: true });
  const premier = jours.find((j) => LIBRE.has(j.dispo)) || jours[0];
  if (premier) choisirJour(premier.jour);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  history.replaceState(null, "", `#f=${encodeURIComponent(it.id)}`);
}

/* Photos de la fiche : une seule en bandeau ; plusieurs dans une galerie qu'on fait défiler (doigt, flèches). */
function photosHtml(it) {
  const photos = (it.images || []).length > 1 ? it.images : it.image ? [it.image] : [];
  if (photos.length < 2) {
    return photos.length ? `<img class="banniere" src="${esc(photos[0])}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
  }
  return `<div class="galerie" role="group" aria-label="Photos">
      <div class="galerie-piste">${photos.map((u, i) => `<img src="${esc(u)}" alt="Photo ${i + 1} sur ${photos.length}" ${i ? 'loading="lazy"' : ""} referrerpolicy="no-referrer" onerror="photoManquante(this)">`).join("")}</div>
      <button type="button" class="galerie-fleche galerie-prec" aria-label="Photo précédente" disabled>‹</button>
      <button type="button" class="galerie-fleche galerie-suiv" aria-label="Photo suivante">›</button>
      <p class="galerie-compte" aria-live="polite">1 / ${photos.length}</p>
    </div>`;
}

/* Photo introuvable : retirée de la galerie (et la galerie entière s'il n'en reste aucune). */
function photoManquante(img) {
  const galerie = img.closest(".galerie");
  img.remove();
  if (galerie && !galerie.querySelector(".galerie-piste img")) galerie.remove();
  else if (galerie) majGalerie(galerie);
}

function majGalerie(galerie) {
  const piste = galerie.querySelector(".galerie-piste");
  const n = piste.querySelectorAll("img").length;
  const i = Math.min(n - 1, Math.round(piste.scrollLeft / Math.max(1, piste.clientWidth)));
  galerie.querySelector(".galerie-compte").textContent = `${i + 1} / ${n}`;
  galerie.querySelector(".galerie-prec").disabled = i <= 0;
  galerie.querySelector(".galerie-suiv").disabled = i >= n - 1;
  galerie.querySelector(".galerie-compte").hidden = galerie.querySelector(".galerie-prec").hidden =
    galerie.querySelector(".galerie-suiv").hidden = n < 2;
}

function defilerGalerie(galerie, sens) {
  const piste = galerie.querySelector(".galerie-piste");
  const i = Math.round(piste.scrollLeft / Math.max(1, piste.clientWidth)) + sens;
  piste.scrollTo({ left: i * piste.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/* Calendrier du mois : une pastille par jour (libre, peu de places, complet, à vérifier) ; un jour touché
   affiche ses horaires dessous. */
function calendrierHtml(jours, now) {
  const today = now.slice(0, 10);
  const parJour = new Map(jours.map((j) => [j.jour, j]));
  const dernier = jours[jours.length - 1].jour;
  const mois = [];
  for (let m = today.slice(0, 7); m <= dernier.slice(0, 7); m = ajouterJours(m + "-01", 32).slice(0, 7)) mois.push(m);
  const blocs = mois.map((m) => {
    const premier = dateObj(m + "-01");
    const decalage = (premier.getUTCDay() + 6) % 7; // lundi en premier
    const cases = Array.from({ length: decalage }, () => `<span class="case-vide"></span>`);
    for (let d = premier; d.getUTCMonth() === premier.getUTCMonth(); d = dateObj(ajouterJours(d.toISOString(), 1))) {
      const jour = d.toISOString().slice(0, 10);
      const j = parJour.get(jour);
      const classe = j ? classeDispo(j.dispo) || "inconnu" : "";
      const etatJour = j ? libelleDispo(j, "à vérifier") : jour < today ? "passé" : "pas de créneau";
      cases.push(`<button class="jour-cal ${classe}" data-jour="${jour}" ${j && jour >= today ? "" : "disabled"}
        aria-pressed="false" aria-label="${fmtJour(jour, true)} : ${esc(etatJour)}">${d.getUTCDate()}</button>`);
    }
    const nom = `${["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"][premier.getUTCMonth()]} ${premier.getUTCFullYear()}`;
    return `<div class="mois"><p class="mois-titre">${nom}</p><div class="grille-mois">
      ${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<span class="jour-semaine">${x}</span>`).join("")}${cases.join("")}</div></div>`;
  });
  return `<div class="calendrier">${blocs.join("")}</div>
    <p class="legende"><span class="puce-legende ok"></span>Libre <span class="puce-legende moyen"></span>Peu de places
      <span class="puce-legende ko"></span>Complet <span class="puce-legende inconnu"></span>À vérifier
      <button class="lien" data-aide>Comment lire les créneaux ?</button></p>
    <div class="detail-jour"></div>`;
}

function choisirJour(jour) {
  const dlg = $("#fiche");
  const j = (dlg._jours || []).find((x) => x.jour === jour);
  if (!j) return;
  dlg.querySelectorAll(".jour-cal").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.jour === jour)));
  choixFiche = !j.horaires.length && LIBRE.has(j.dispo) ? { debut: jour } : null;
  const releve = (j.resume || j.horaires[0] || {}).releve;
  const contenu = j.horaires.length
    ? `<div class="grille-heures">${j.horaires.map((c) => `<button class="heure ${classeDispo(c.dispo)}" data-debut="${c.debut}"
        ${c.dispo === "Complet" ? "disabled" : ""} title="${esc(libelleDispo(c, "À vérifier"))}">${fmtHeure(c.debut)}</button>`).join("")}</div>`
    : `<p>${texteSeances(j.resume.seances)}</p>`;
  dlg.querySelector(".detail-jour").innerHTML = `<p class="detail-entete"><strong class="detail-titre">${fmtJour(jour, true)}</strong>
      <span class="dispo ${classeDispo(j.dispo)}">${esc(libelleDispo(j, "À vérifier"))}</span></p>
    ${releve ? `<small class="releve">Relevé du ${fmtJour(releve)} à ${fmtHeure(releve)}</small>` : ""}${contenu}`;
  majMenuAgenda();
}

function choisirHeure(bouton) {
  const dlg = $("#fiche");
  dlg.querySelectorAll(".detail-jour .heure").forEach((b) => b.classList.toggle("choisie", b === bouton));
  choixFiche = { debut: bouton.dataset.debut };
  majMenuAgenda();
}

// Depuis l'agenda : la fiche s'ouvre sur le jour choisi, et sur l'horaire touché s'il y en a un.
function ouvrirSeance(el, debut) {
  ouvrirFiche(el.dataset.id);
  choisirJour(el.dataset.jour);
  const bouton = debut && [...$("#fiche").querySelectorAll(".detail-jour .heure")].find((b) => b.dataset.debut === debut);
  if (bouton) { choisirHeure(bouton); bouton.scrollIntoView({ block: "center" }); }
}

/* ---------- Partager, ajouter à son agenda ---------- */

function lienFiche(it) { return `${location.origin}${location.pathname}#f=${encodeURIComponent(it.id)}`; }

async function partager(it) {
  const texte = [it.lieu, datesTexte(it, maintenantParis()), it.page || it.lienResa].filter(Boolean).join("\n");
  const url = lienFiche(it);
  if (typeof navigator.share === "function") {
    try { await navigator.share({ title: it.titre, text: texte, url }); } catch { /* partage annulé */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${it.titre}\n${texte}\n${url}`);
    message("Lien copié : collez-le dans un message.");
  } catch {
    message(`Lien de la fiche : ${url}`);
  }
}

function message(texte) {
  const m = $("#message");
  m.textContent = texte;
  m.hidden = false;
  clearTimeout(message.minuterie);
  message.minuterie = setTimeout(() => { m.hidden = true; }, 4000);
}

const DUREE_VISITE = 90; // minutes, quand l'heure de fin n'est pas connue
// Rendez-vous proposé : le créneau choisi dans le calendrier, sinon la prochaine ouverture ou le prochain créneau.
function rendezVous(it) {
  const now = maintenantParis();
  const choix = choixFiche || prochaine(it, now);
  if (!choix) return null;
  const debut = choix.debut;
  if (debut.length === 10) return { debut, fin: null, journee: true };
  const memeJour = choix.fin && choix.fin.slice(0, 10) === debut.slice(0, 10) && choix.fin > debut;
  const fin = memeJour ? choix.fin : new Date((minutes(debut) + DUREE_VISITE) * 60000).toISOString().slice(0, 16);
  return { debut, fin, journee: false };
}

const compact = (s) => s.replace(/[-:]/g, "");
function fmtIcs(s) { return s.length === 10 ? compact(s) : `${compact(s)}00`; }

function majMenuAgenda() {
  const dlg = $("#fiche");
  const menu = dlg.querySelector(".menu-agenda");
  if (!menu) return;
  const it = etat.donnees.items.find((x) => x.id === dlg.dataset.id);
  const rdv = rendezVous(it);
  if (menu.dataset.url) URL.revokeObjectURL(menu.dataset.url);
  if (!rdv) { menu.innerHTML = "<p>Aucune date à proposer.</p>"; return; }
  const finJour = rdv.journee ? ajouterJours(rdv.debut, 1) : rdv.fin;
  const description = [it.lienResa ? `Réserver : ${it.lienResa}` : "", it.page && it.page !== it.lienResa ? it.page : ""].filter(Boolean).join("\n");
  const lieu = [it.lieu, it.adresse].filter(Boolean).join(", ");
  const echapper = (t) => t.replace(/[\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const date = (nom, v) => rdv.journee ? `${nom};VALUE=DATE:${fmtIcs(v)}` : `${nom};TZID=Europe/Paris:${fmtIcs(v)}`;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Expos Paris//FR", "BEGIN:VEVENT",
    `UID:${encodeURIComponent(it.id)}-${fmtIcs(rdv.debut)}@expos-paris`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    date("DTSTART", rdv.debut), date("DTEND", finJour), `SUMMARY:${echapper(it.titre)}`, `LOCATION:${echapper(lieu)}`,
    `DESCRIPTION:${echapper(description)}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  menu.dataset.url = url;
  const google = "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: it.titre, dates: `${fmtIcs(rdv.debut)}/${fmtIcs(finJour)}`, ctz: "Europe/Paris", location: lieu, details: description,
  });
  const quand = rdv.journee ? `le ${fmtJour(rdv.debut)}` : `le ${fmtJour(rdv.debut)} à ${fmtHeure(rdv.debut)}`;
  menu.innerHTML = `<p>Ajouter la visite ${quand}${choixFiche ? "" : " (choisissez un autre horaire dans le calendrier)"} :</p>
    <a class="btn" href="${url}" download="${esc(it.titre.slice(0, 40).replace(/[^\p{L}\p{N} -]/gu, ""))}.ics">Agenda du téléphone</a>
    <a class="btn" href="${esc(google)}" target="_blank" rel="noopener">Google Agenda</a>`;
}

// Description : 3 à 4 lignes, le reste derrière « Lire la suite ».
const DESCRIPTION_COURTE = 280;
function descriptionHtml(it) {
  if (!it.description) return "";
  const longue = it.description.length > DESCRIPTION_COURTE;
  return `<p class="description${longue ? " replie" : ""}">${esc(it.description).replace(/\n/g, "<br>")}</p>`
    + (longue ? `<button class="lien lire-suite">Lire la suite</button>` : "");
}

/* ---------- Sources des données ---------- */

// Nom des sources en échec ce matin (le nom est en tête du message d'erreur, avant « : »).
function sourcesEnEchec(d) {
  return [...new Set((d.erreurs || []).map((e) => e.split(" : ")[0].replace(/\s*\(.*\)\s*$/, "").trim()).filter(Boolean))];
}

function afficherAlerteSources() {
  const noms = sourcesEnEchec(etat.donnees);
  const p = $("#alerte-sources");
  p.hidden = !noms.length;
  if (!noms.length) return;
  p.innerHTML = `⚠️ ${noms.length === 1 ? "1 source n'a pas pu être lue" : `${noms.length} sources n'ont pas pu être lues`} ce matin : `
    + `les créneaux affichés sont ceux du dernier relevé quand il est récent. <button class="lien" data-apropos>Détails</button>`;
}

function ouvrirApropos() {
  const d = etat.donnees;
  const noms = sourcesEnEchec(d);
  const dlg = $("#apropos");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    <div class="fiche-corps">
      <h2>À propos</h2>
      <p>${d ? `Mis à jour ${fmtJour(d.genere)} à ${fmtHeure(d.genere)}` : ""}. Les données sont relues chaque matin.</p>
      <h3>État des sources ce matin</h3>
      ${noms.length ? `<p>Pas pu être lues (file d'attente ou site indisponible) :</p><ul class="etat-sources">${noms.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
        <p class="note">Leurs créneaux sont ceux du relevé précédent (mention « Relevé du … »), s'il date de moins de 3 jours.</p>`
        : "<p>Toutes les sources ont été lues ce matin.</p>"}
      <h3>D'où viennent les données</h3>
      <ul>
        <li>Expositions et activités : open data de la Ville de Paris, « Que faire à Paris ? », sous
          <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener">licence ODbL</a>.</li>
        <li>Créneaux : billetteries officielles des musées, lues sans contourner aucune protection. Quand une billetterie
          ne peut pas être lue, un bouton renvoie vers elle.</li>
        <li>Notes de la presse : note publique des critiques de Télérama (le texte reste réservé à ses abonnés).</li>
        <li>Carte : © contributeurs OpenStreetMap.</li>
      </ul>
      <h3>Photos</h3>
      <p>Les photos appartiennent aux musées et à leurs auteurs ; le crédit est indiqué sur la fiche quand la source le donne.</p>
    </div>`;
  if (!dlg.open) dlg.showModal();
}

function ouvrirAide() {
  const dlg = $("#aide");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    <div class="fiche-corps">
      <h2>Aide</h2>
      <h3>Installer l'application sur le téléphone</h3>
      <p><strong>iPhone (Safari)</strong></p>
      <ol><li>Ouvrir l'application dans Safari.</li><li>Toucher le bouton Partager (carré avec une flèche vers le haut), en bas de l'écran.</li>
        <li>Choisir « Sur l'écran d'accueil », puis « Ajouter ».</li></ol>
      <p><strong>Android (Chrome)</strong></p>
      <ol><li>Ouvrir l'application dans Chrome.</li><li>Toucher les trois points en haut à droite.</li>
        <li>Choisir « Installer l'application » (ou « Ajouter à l'écran d'accueil »), puis confirmer.</li></ol>
      <p>L'icône « Expos Paris » apparaît alors avec les autres applications ; elle s'ouvre même sans connexion (dernières données connues).</p>
      <h3>Comment lire les créneaux</h3>
      <ul>
        <li><span class="puce-legende ok"></span> <strong>Libre</strong> : il reste des places ce jour-là ; touchez le jour pour voir les horaires.</li>
        <li><span class="puce-legende moyen"></span> <strong>Peu de places</strong> : peu d'horaires encore libres, ou presque complets.</li>
        <li><span class="puce-legende ko"></span> <strong>Complet</strong> : plus de place à la vente.</li>
        <li><span class="puce-legende inconnu"></span> <strong>À vérifier</strong> : séance annoncée par l'agenda officiel, sans information de places.</li>
        <li>Les disponibilités sont relevées chaque matin : elles peuvent avoir changé depuis. « Relevé du … » signale un relevé
          plus ancien, quand la billetterie n'a pas pu être lue ce matin.</li>
        <li>« Créneaux sur la billetterie » : la billetterie de ce lieu ne peut pas être lue ; le bouton de la fiche y mène directement.</li>
        <li>Touchez un horaire puis « Agenda » pour l'ajouter à votre agenda, et « Réserver » pour acheter le billet.</li>
      </ul>
    </div>`;
  if (!dlg.open) dlg.showModal();
}

// Notes de la presse : la note publique et un lien vers la critique (réservée aux abonnés).
function critiques(it) {
  if (!(it.critiques || []).length) return "";
  return `<div class="critiques">${it.critiques.map((c) => `<p><span class="etoiles" aria-hidden="true">${etoiles(c.note, c.sur)}</span>
    <strong>${esc(c.source)}</strong> : ${c.note}/${c.sur}
    <a href="${esc(c.url)}" target="_blank" rel="noopener">Lire la critique sur ${esc(c.source)}</a></p>`).join("")}</div>`;
}

// Billetterie que l'application ne peut pas lire : explication et lien direct vers ses créneaux.
function encartBilletterie(it) {
  if (!it.billetterie) return "";
  const raison = it.billetterie.raison === "protegee"
    ? "Sa billetterie est protégée contre les robots : l'application ne peut pas lire ses créneaux."
    : "L'application ne sait pas encore lire sa billetterie.";
  return `<h3>Créneaux</h3><div class="encart-billetterie"><p>${raison}</p>
    <a class="btn" href="${esc(it.billetterie.url)}" target="_blank" rel="noopener">Voir les créneaux sur la billetterie officielle</a></div>`;
}

/* ---------- Favoris ---------- */

/* Chaque changement est noté dans un journal { id: { favori, avoir, t } } (t : heure du changement). Quand le site
   est protégé par Cloudflare Access et que le petit serveur des favoris est activé (adresse api/favoris), le journal
   est envoyé et fusionné avec celui des autres appareils de la même personne : le changement le plus récent
   l'emporte, fiche par fiche. Sinon, tout reste dans ce navigateur. */
const synchro = { active: false, journal: null, minuterie: null };

function chargerJournal() {
  try { synchro.journal = JSON.parse(localStorage.getItem("journalFavoris") || "null"); } catch { synchro.journal = null; }
  if (synchro.journal && typeof synchro.journal === "object") return appliquerJournal();
  synchro.journal = {}; // premier lancement : reprend les favoris déjà gardés dans ce navigateur
  const t = Date.now();
  for (const id of new Set([...etat.favoris, ...etat.aVoir])) synchro.journal[id] = { favori: etat.favoris.has(id), avoir: etat.aVoir.has(id), t };
  sauverJournal();
}
function appliquerJournal() {
  const e = Object.entries(synchro.journal);
  etat.favoris = new Set(e.filter(([, x]) => x.favori).map(([id]) => id));
  etat.aVoir = new Set(e.filter(([, x]) => x.avoir).map(([id]) => id));
}
function sauverJournal() {
  appliquerJournal();
  localStorage.setItem("journalFavoris", JSON.stringify(synchro.journal));
  localStorage.setItem("favoris", JSON.stringify([...etat.favoris]));
  localStorage.setItem("aVoir", JSON.stringify([...etat.aVoir]));
}
function noter(id, type, valeur) {
  const avant = synchro.journal[id] || { favori: false, avoir: false, t: 0 };
  // Heure strictement croissante pour une même fiche, même si l'horloge de l'appareil recule.
  synchro.journal[id] = { ...avant, [type]: valeur, t: Math.max(Date.now(), avant.t + 1) };
}
// Reprend les changements plus récents du serveur ; vrai si cet appareil a des changements que le serveur n'a pas.
function fusionnerJournal(distant) {
  let aEnvoyer = false;
  for (const [id, e] of Object.entries(distant || {})) {
    if (!synchro.journal[id] || e.t > synchro.journal[id].t) synchro.journal[id] = { favori: !!e.favori, avoir: !!e.avoir, t: e.t };
  }
  for (const [id, e] of Object.entries(synchro.journal)) if (!distant?.[id] || e.t > distant[id].t) aEnvoyer = true;
  return aEnvoyer;
}
function rafraichirFavoris(fiche = false) {
  sauverJournal();
  if (!etat.donnees) return;
  afficher();
  if (fiche && $("#fiche").open) ouvrirFiche($("#fiche").dataset.id);
}
async function synchroniser() {
  try {
    const rep = await fetch("api/favoris", { cache: "no-store", headers: { accept: "application/json" } });
    if (!rep.ok || !(rep.headers.get("content-type") || "").includes("json")) throw new Error(rep.status);
    const aEnvoyer = fusionnerJournal((await rep.json()).entrees);
    synchro.active = true;
    rafraichirFavoris();
    if (aEnvoyer) await envoyer();
  } catch {
    synchro.active = false; // pas de serveur (site non protégé, hors connexion) : favoris gardés sur l'appareil
    if (etat.donnees) afficher();
  }
}
async function envoyer() {
  if (!synchro.active) return;
  try {
    const rep = await fetch("api/favoris", { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ entrees: synchro.journal }) });
    if (rep.ok) { fusionnerJournal((await rep.json()).entrees); rafraichirFavoris(); }
  } catch { /* hors connexion : renvoyé à la prochaine synchronisation */ }
}
function envoyerBientot() { clearTimeout(synchro.minuterie); synchro.minuterie = setTimeout(envoyer, 300); }

function basculer(type, id) {
  const cle = type === "favori" ? "favori" : "avoir";
  noter(id, cle, !(synchro.journal[id] || {})[cle]);
  rafraichirFavoris(true);
  envoyerBientot();
}

/* ---------- Filtres : interface et mémorisation ---------- */

const CLES_FILTRES = ["section", "affichage", "q", "quand", "quandDate", "gratuit", "fermeBientot", "creneauxLibres", "enfants",
  "evenements", "theme", "arr", "age", "tri", "agendaFavoris"];
function sauverFiltres() { localStorage.setItem("filtres", JSON.stringify(Object.fromEntries(CLES_FILTRES.map((k) => [k, etat[k]])))); }
function chargerFiltres() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem("filtres") || "{}") || {}; } catch { /* ignoré */ }
  // Anciens réglages : onglets Expos / Enfants / Carte / Agenda / Favoris en bas de l'écran (avant décembre 2026).
  if (o.onglet) {
    if (["carte", "agenda"].includes(o.onglet)) { o.affichage ??= o.onglet; o.section ??= "expos"; } else o.section ??= o.onglet;
    delete o.onglet;
  }
  if (!["", "aujourdhui", "demain", "weekend", "date"].includes(o.quand)) delete o.quand;
  if (!["expos", "enfants", "favoris"].includes(o.section)) delete o.section;
  if (!["liste", "carte", "agenda"].includes(o.affichage)) delete o.affichage;
  Object.assign(etat, Object.fromEntries(Object.entries(o).filter(([k]) => CLES_FILTRES.includes(k))));
}

/* Questions simples (« Quand ? », « Prix »…) : une rangée de boutons ; chacun ouvre un panneau de choix. */
const TRIS = { fin: "Ferment bientôt d'abord", prochain: "Prochaine ouverture d'abord", nouveau: "Plus récentes d'abord",
  az: "Ordre alphabétique", note: "Mieux notées par la presse" };
const QUESTIONS = {
  quand: { libelle: "Quand ?", icone: "agenda", nom: "quand", titre: "Quand voulez-vous y aller ?",
    aide: "Seulement ce qui est ouvert ce jour-là (ou qui a un créneau).", cles: ["quand", "quandDate", "creneauxLibres"] },
  prix: { libelle: "Prix", icone: "prix", nom: "prix", titre: "Combien voulez-vous dépenser ?", cles: ["gratuit"] },
  age: { libelle: "Quel âge ?", icone: "enfant", nom: "âge", titre: "Quel âge a l'enfant ?",
    aide: "Les activités ouvertes à cet âge (ou sans âge minimum indiqué).", cles: ["age"] },
  ou: { libelle: "Où ?", icone: "itineraire", nom: "où", titre: "Dans quel arrondissement ?", cles: ["arr"] },
  theme: { libelle: "Thème", icone: "theme", nom: "thème", titre: "Quel thème ?", cles: ["theme"] },
  plus: { libelle: "Plus", icone: "reglages", nom: "plus", titre: "Autres filtres", cles: ["fermeBientot", "enfants", "evenements", "gratuit"] },
  tri: { titre: "Dans quel ordre ?", cles: ["tri"] },
};
const PAR_DEFAUT = { quand: "", quandDate: "", creneauxLibres: false, gratuit: false, age: "", arr: "", theme: "",
  fermeBientot: false, enfants: false, evenements: false, tri: "fin" };
function questionsVisibles() {
  return etat.section === "enfants" ? ["quand", "age", "ou", "theme", "plus"] : ["quand", "prix", "ou", "theme", "plus"];
}
function libelleAge(a) { return a === "0" ? "Moins d'un an" : `${a} an${a > 1 ? "s" : ""}`; }
function libelleArr(cp) { return /^75/.test(cp) ? `Paris ${arrLibelle(cp)}` : cp; }
// Filtres du panneau « Plus » selon la section : [clé, libellé].
function optionsPlus() {
  const o = [["fermeBientot", "Ferme dans moins de 2 semaines"]];
  if (etat.section === "expos") o.push(["enfants", "Adaptées aux enfants"], ["evenements", "Inclure les rencontres et visites guidées"]);
  if (etat.section === "enfants") o.push(["gratuit", "Gratuites seulement"]);
  return o;
}
// Valeur affichée sur le bouton d'une question active (null : question sans réponse).
function valeurQuestion(q) {
  if (q === "quand") {
    const quand = { aujourdhui: "Aujourd'hui", demain: "Demain", weekend: "Ce week-end" }[etat.quand]
      || (etat.quand === "date" && etat.quandDate ? fmtJour(etat.quandDate) : "");
    return quand ? quand + (etat.creneauxLibres ? " · places libres" : "") : etat.creneauxLibres ? "Places libres" : null;
  }
  if (q === "prix") return etat.gratuit ? "Gratuit" : null;
  if (q === "age") return etat.age !== "" ? libelleAge(etat.age) : null;
  if (q === "ou") return etat.arr ? libelleArr(etat.arr) : null;
  if (q === "theme") return etat.theme || null;
  if (q === "plus") { const n = optionsPlus().filter(([k]) => etat[k]).length; return n ? `Plus · ${n}` : null; }
  return null;
}

function majCommandes() {
  document.querySelectorAll(".sections button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.section === etat.section)));
  document.querySelectorAll(".affichages button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.affichage === etat.affichage)));
  const actives = questionsVisibles().filter((q) => valeurQuestion(q));
  $("#questions").innerHTML = questionsVisibles().map((q) => {
    const Q = QUESTIONS[q], v = valeurQuestion(q);
    const texte = q === "plus" ? esc(v || "Plus") : v ? `<strong>${esc(v)}</strong>` : `${esc(Q.libelle)} <span class="fleche" aria-hidden="true">▾</span>`;
    return `<span class="q-groupe"><button class="q ${v ? "on" : ""}" data-q="${q}" aria-haspopup="dialog">${icone(Q.icone)}<span>${texte}</span></button>${
      v && q !== "plus" ? `<button class="q-x" data-retirer="${q}" aria-label="Retirer : ${esc(Q.nom)}">✕</button>` : ""}</span>`;
  }).join("") + (actives.length ? `<button class="lien tout-effacer" data-tout-effacer>Tout effacer</button>` : "");
}

function effacer(q) {
  for (const k of QUESTIONS[q].cles) {
    if (q === "plus" && !optionsPlus().some(([c]) => c === k)) continue;
    etat[k] = PAR_DEFAUT[k];
  }
}

let questionOuverte = null;
function ouvrirQuestion(q) {
  questionOuverte = q;
  const Q = QUESTIONS[q], d = etat.donnees, now = maintenantParis(), today = now.slice(0, 10);
  const radio = (valeur, libelle, coche, detail = "") => `<label class="option ${coche ? "on" : ""}"><input type="radio" name="choix" value="${esc(valeur)}" aria-label="${esc(libelle)}" ${coche ? "checked" : ""}>
    <span>${esc(libelle)}${detail ? ` <small>· ${esc(detail)}</small>` : ""}</span></label>`;
  const caseACocher = (cle, libelle) => `<label class="option case ${etat[cle] ? "on" : ""}"><input type="checkbox" data-cle="${cle}" aria-label="${esc(libelle)}" ${etat[cle] ? "checked" : ""}>
    <span>${esc(libelle)}</span></label>`;
  let choix = "";
  if (q === "quand") {
    const j = dateObj(today).getUTCDay();
    const samedi = j === 0 ? today : ajouterJours(today, (6 - j) % 7);
    const we = j === 0 ? fmtJour(today) : `${fmtJour(samedi)} et ${fmtJour(ajouterJours(samedi, 1))}`;
    choix = radio("", "Peu importe", !etat.quand) + radio("aujourdhui", "Aujourd'hui", etat.quand === "aujourdhui", fmtJour(today))
      + radio("demain", "Demain", etat.quand === "demain", fmtJour(ajouterJours(today, 1)))
      + radio("weekend", "Ce week-end", etat.quand === "weekend", we)
      + `<label class="option ${etat.quand === "date" ? "on" : ""}"><input type="radio" name="choix" value="date" aria-label="Une autre date" ${etat.quand === "date" ? "checked" : ""}>
          <span>Une autre date</span><input type="date" class="choix-date" aria-label="Choisir une date" min="${today}" value="${esc(etat.quandDate)}"></label>`
      + `<div class="separateur"></div>` + caseACocher("creneauxLibres", "Seulement s'il reste des places");
  } else if (q === "prix") {
    choix = radio("", "Peu importe", !etat.gratuit) + radio("gratuit", "Gratuit seulement", etat.gratuit);
  } else if (q === "age") {
    choix = radio("", "Peu importe", etat.age === "") + Array.from({ length: 17 }, (_, i) => String(i)).map((a) => radio(a, libelleAge(a), etat.age === a)).join("");
  } else if (q === "ou") {
    const arrs = [...new Set(d.items.map((i) => i.arrondissement).filter(Boolean))].sort();
    choix = radio("", "Peu importe", !etat.arr) + arrs.map((a) => radio(a, libelleArr(a), etat.arr === a)).join("");
  } else if (q === "theme") {
    const themes = [...new Set(d.items.flatMap((i) => i.themes || []))].filter((t) => t !== "Autre").sort((a, b) => a.localeCompare(b, "fr"));
    choix = radio("", "Peu importe", !etat.theme) + themes.map((t) => radio(t, t, etat.theme === t)).join("");
  } else if (q === "plus") {
    choix = optionsPlus().map(([cle, libelle]) => caseACocher(cle, libelle)).join("");
  } else if (q === "tri") {
    choix = Object.entries(TRIS).map(([v, l]) => radio(v, l, etat.tri === v)).join("");
  }
  const dlg = $("#feuille");
  dlg.innerHTML = `<div class="poignee" aria-hidden="true"></div>
    <h2 id="feuille-titre">${esc(Q.titre)}</h2>${Q.aide ? `<p class="feuille-aide">${esc(Q.aide)}</p>` : ""}
    <div class="choix">${choix}</div>
    <div class="feuille-boutons"><button type="button" class="btn feuille-effacer">Effacer</button>
      <button type="button" class="btn principal feuille-voir"></button></div>`;
  majVoir();
  if (!dlg.open) dlg.showModal();
}

// Le grand bouton du panneau annonce le nombre de résultats avec les choix en cours.
function majVoir() {
  const n = filtrer(maintenantParis()).length;
  $("#feuille .feuille-voir").textContent = `Voir ${nomResultats(n)}`;
  $("#feuille").querySelectorAll(".option").forEach((o) => o.classList.toggle("on", !!o.querySelector("input:checked")));
}

function choixQuestion(e) {
  const q = questionOuverte, cible = e.target;
  if (cible.dataset.cle) etat[cible.dataset.cle] = cible.checked;
  else if (cible.classList.contains("choix-date")) {
    etat.quandDate = cible.value;
    etat.quand = cible.value ? "date" : "";
    const r = $("#feuille").querySelector('input[value="date"]'); if (r) r.checked = !!cible.value;
  } else if (cible.name === "choix") {
    const v = cible.value;
    if (q === "quand") { etat.quand = v; if (v === "date" && !etat.quandDate) etat.quand = ""; }
    else if (q === "prix") etat.gratuit = v === "gratuit";
    else if (q === "age") etat.age = v;
    else if (q === "ou") etat.arr = v;
    else if (q === "theme") etat.theme = v;
    else if (q === "tri") etat.tri = v;
  }
  afficher();
  majVoir();
}

function brancher() {
  $("#q").value = etat.q;
  let minuterie;
  $("#q").addEventListener("input", (e) => { clearTimeout(minuterie); minuterie = setTimeout(() => { etat.q = e.target.value; afficher(); }, 150); });
  document.querySelector(".sections").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-section]"); if (!b) return;
    etat.section = b.dataset.section; window.scrollTo(0, 0); afficher();
  });
  document.querySelector(".affichages").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-affichage]"); if (!b) return;
    etat.affichage = b.dataset.affichage; afficher();
  });
  $("#questions").addEventListener("click", (e) => {
    const q = e.target.closest("[data-q]")?.dataset.q;
    const retirer = e.target.closest("[data-retirer]")?.dataset.retirer;
    if (q) ouvrirQuestion(q);
    else if (retirer) { effacer(retirer); afficher(); }
    else if (e.target.closest("[data-tout-effacer]")) {
      Object.assign(etat, PAR_DEFAUT, { q: "", tri: etat.tri });
      $("#q").value = "";
      afficher();
    }
  });
  $("#btn-tri").addEventListener("click", () => ouvrirQuestion("tri"));
  const feuille = $("#feuille");
  feuille.addEventListener("change", choixQuestion);
  feuille.addEventListener("click", (e) => {
    if (e.target === feuille || e.target.closest(".feuille-voir")) feuille.close();
    else if (e.target.closest(".feuille-effacer")) { effacer(questionOuverte); afficher(); ouvrirQuestion(questionOuverte); }
  });
  // Clics sur les cartes, l'agenda et la fiche
  document.body.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]");
    if (action) {
      const id = action.closest("[data-id]")?.dataset.id;
      if (id) { e.stopPropagation(); basculer(action.dataset.action, id); }
      return;
    }
    const idee = e.target.closest("[data-idee]");
    if (idee) { toutVoir(idee.dataset.idee); return; }
    const liste = e.target.closest("[data-liste]")?.dataset.liste;
    if (liste === "ajouter") { ajouterListePartagee(); return; }
    if (liste === "fermer") { fermerListePartagee(); return; }
    const jourAgenda = e.target.closest("[data-jour-agenda]");
    if (jourAgenda) { etat.agendaJour = jourAgenda.dataset.jourAgenda; afficher(); return; }
    const seance = e.target.closest(".seance[data-id]");
    if (seance) { ouvrirSeance(seance, e.target.closest(".puce-h[data-debut]")?.dataset.debut); return; }
    const el = e.target.closest(".carte[data-id], .mini[data-id]");
    if (el) ouvrirFiche(el.dataset.id);
  });
  document.body.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.target.matches(".seance[data-id]")) { ouvrirSeance(e.target); return; }
    const el = e.target.closest(".carte[data-id], .mini[data-id]");
    if (el) ouvrirFiche(el.dataset.id);
  });
  $("#btn-partager-liste").addEventListener("click", partagerListe);
  // Retour dans l'application (autre appareil utilisé entre-temps, ou application installée restée en arrière-plan) :
  // favoris relus ; au-delà d'une heure, page rechargée pour avoir la dernière version du site et les données du jour
  // (sauf si une fiche ou un panneau est ouvert).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const ouvert = [...document.querySelectorAll("dialog")].some((d) => d.open);
    if (Date.now() - CHARGE_LE > RECHARGER_APRES && !ouvert) location.reload();
    else synchroniser();
  });
  $("#fiche").addEventListener("click", (e) => {
    const dlg = $("#fiche");
    if (e.target === dlg) dlg.close();
    const it = etat.donnees.items.find((x) => x.id === dlg.dataset.id);
    const fleche = e.target.closest(".galerie-fleche");
    if (fleche) defilerGalerie(fleche.closest(".galerie"), fleche.classList.contains("galerie-suiv") ? 1 : -1);
    const suite = e.target.closest(".lire-suite");
    if (suite) { suite.previousElementSibling.classList.remove("replie"); suite.remove(); }
    const jour = e.target.closest(".jour-cal");
    if (jour) choisirJour(jour.dataset.jour);
    const heure = e.target.closest(".detail-jour .heure");
    if (heure) choisirHeure(heure);
    const action = e.target.closest("[data-fiche]")?.dataset.fiche;
    if (action === "partager") partager(it);
    if (action === "agenda") {
      const menu = dlg.querySelector(".menu-agenda");
      menu.hidden = !menu.hidden;
      e.target.closest("[data-fiche]").setAttribute("aria-expanded", String(!menu.hidden));
      if (!menu.hidden) majMenuAgenda();
    }
    if (e.target.closest("[data-aide]")) ouvrirAide();
  });
  $("#fiche").addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));
  $("#btn-vue").addEventListener("click", () => {
    etat.vue = etat.vue === "compacte" ? "cartes" : "compacte";
    localStorage.setItem("vue", etat.vue);
    afficher();
  });
  $("#vue-agenda").addEventListener("change", (e) => {
    const cle = e.target.dataset.agenda;
    if (cle) { etat[cle] = e.target.checked; afficher(); }
  });
  $("#aide").addEventListener("click", (e) => { if (e.target === $("#aide")) $("#aide").close(); });
  $("#btn-nocturnes").addEventListener("click", ouvrirNocturnes);
  $("#nocturnes").addEventListener("click", (e) => {
    if (e.target === $("#nocturnes")) { $("#nocturnes").close(); return; }
    const b = e.target.closest("[data-ouvrir]");
    if (b) { $("#nocturnes").close(); ouvrirFiche(b.dataset.ouvrir); }
  });
  $("#btn-aide").addEventListener("click", ouvrirAide);
  $("#apropos").addEventListener("click", (e) => { if (e.target === $("#apropos")) $("#apropos").close(); });
  $("#btn-apropos").addEventListener("click", ouvrirApropos);
  $("#alerte-sources").addEventListener("click", (e) => { if (e.target.closest("[data-apropos]")) ouvrirApropos(); });
}

/* ---------- Démarrage ---------- */

const CHARGE_LE = Date.now();
const RECHARGER_APRES = 60 * 60 * 1000; // une heure

async function demarrer() {
  chargerFiltres();
  chargerJournal();
  const recue = location.hash.match(/^#liste=(.*)$/);
  if (recue) {
    etat.listePartagee = recue[1].split(",").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    etat.section = "favoris";
    etat.affichage = "liste";
  }
  try {
    const rep = await fetch("data/expos.json", { cache: "no-cache" });
    if (!rep.ok) throw new Error(rep.status);
    const d = await rep.json();
    d.parItem = new Map();
    for (const c of d.creneaux) { if (!d.parItem.has(c.item)) d.parItem.set(c.item, []); d.parItem.get(c.item).push(c); }
    etat.donnees = d;
    $("#maj").textContent = `Mis à jour ${fmtJour(d.genere)} à ${fmtHeure(d.genere)}`;
    brancher();
    afficherAlerteSources();
    afficher();
    const lien = location.hash.match(/^#f=(.+)$/);
    if (lien) ouvrirFiche(decodeURIComponent(lien[1]));
    synchroniser();
  } catch (err) {
    $("#resume").textContent = "Impossible de charger les données. Vérifiez la connexion puis rechargez la page.";
    console.error(err);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
demarrer();
