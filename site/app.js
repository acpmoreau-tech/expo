/* Expos Paris – application web (aucune dépendance hormis Leaflet pour la carte).
 * Les données viennent de data/expos.json, produit chaque matin par expo_sync (GitHub Actions).
 * Favoris et « à voir » sont gardés dans le navigateur (localStorage).
 */
"use strict";

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const JOURS_LONGS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const FERME_BIENTOT_JOURS = 14;

const etat = {
  donnees: null,
  onglet: "expos",
  q: "",
  quand: "",          // "" | "aujourdhui" | "48h"
  gratuit: false,
  fermeBientot: false,
  creneauxLibres: false,
  enfants: false,
  evenements: false,
  theme: "",
  arr: "",
  age: "",
  tri: "fin",
  favoris: new Set(JSON.parse(localStorage.getItem("favoris") || "[]")),
  aVoir: new Set(JSON.parse(localStorage.getItem("aVoir") || "[]")),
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
function fmtDuree(min) {
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} jours`;
}

/* ---------- Calculs sur une fiche ---------- */

function creneauxDe(item) { return etat.donnees.parItem.get(item.id) || []; }

const LIBRE = new Set(["Disponible", "Peu de places"]);
const MAX_HEURES_EN_LIGNE = 3; // au-delà, la ligne du jour résume et la grille des heures se déplie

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
  if (ecart < 48 * 60) return { texte: `Dans ${fmtDuree(ecart)} (${p.debut.slice(0, 10) === now.slice(0, 10) ? "" : fmtJour(p.debut) + " "}${fmtHeure(p.debut)})`, classe: ecart < 6 * 60 ? "ok" : "" };
  return { texte: `Prochaine ouverture ${fmtJour(p.debut)} ${fmtHeure(p.debut)}`, classe: "" };
}

function visitableDans(item, now, heures) {
  const limite = minutes(now) + heures * 60;
  const p = prochaine(item, now);
  if (!p) return false;
  if (p.debut.length === 10) return minutes(p.debut + "T00:00") <= limite;
  return minutes(p.debut) <= limite;
}
function visitableAujourdhui(item, now) {
  const p = prochaine(item, now);
  return !!p && p.debut.slice(0, 10) === now.slice(0, 10);
}
function joursAvantFermeture(item, now) { return item.fin ? joursEntre(now.slice(0, 10), item.fin) : null; }
function estEnfants(item) { return !["Exposition", "Événement"].includes(item.type) || !!item.enfants; }
function aCreneauxLibres(item, now) { return joursDe(item, now).some((j) => LIBRE.has(j.dispo)); }

/* ---------- Filtres ---------- */

function sansAccents(s) { return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }

function filtrer(now) {
  const q = sansAccents(etat.q.trim());
  return etat.donnees.items.filter((it) => {
    if (etat.onglet === "expos" && !(it.type === "Exposition" || (etat.evenements && it.type === "Événement"))) return false;
    if (etat.onglet === "enfants" && !estEnfants(it)) return false;
    if (etat.onglet === "favoris" && !(etat.favoris.has(it.id) || etat.aVoir.has(it.id))) return false;
    if (it.fin && it.fin < now.slice(0, 10)) return false;
    if (q && !sansAccents(`${it.titre} ${it.lieu} ${(it.themes || []).join(" ")} ${it.description || ""}`).includes(q)) return false;
    if (etat.quand === "aujourdhui" && !visitableAujourdhui(it, now)) return false;
    if (etat.quand === "48h" && !visitableDans(it, now, 48)) return false;
    if (etat.gratuit && !(it.prix || "").startsWith("Gratuit")) return false;
    if (etat.fermeBientot) { const j = joursAvantFermeture(it, now); if (j === null || j > FERME_BIENTOT_JOURS) return false; }
    if (etat.creneauxLibres && !aCreneauxLibres(it, now)) return false;
    if (etat.enfants && etat.onglet === "expos" && !it.enfants) return false;
    if (etat.theme && !(it.themes || []).includes(etat.theme)) return false;
    if (etat.arr && it.arrondissement !== etat.arr) return false;
    if (etat.age !== "") {
      if (!estEnfants(it)) return false;
      if (it.ageMin != null && it.ageMin > Number(etat.age)) return false;
    }
    return true;
  });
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
  return liste.slice().sort((a, b) => (cle(a) < cle(b) ? -sens : cle(a) > cle(b) ? sens : 0));
}

// Note moyenne de la presse ramenée sur 5 (0 si aucune critique).
function noteSur5(it) {
  const c = it.critiques || [];
  return c.length ? c.reduce((t, x) => t + (x.note * 5) / (x.sur || 5), 0) / c.length : 0;
}
function etoiles(note, sur = 5) { return "★".repeat(note) + "☆".repeat(Math.max(0, sur - note)); }

/* ---------- Affichage ---------- */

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
  const fav = etat.favoris.has(it.id), av = etat.aVoir.has(it.id);
  const dates = it.fin ? (it.debut && it.debut > now.slice(0, 10) ? `Du ${fmtDate(it.debut)} au ${fmtDate(it.fin)}` : `Jusqu'au ${fmtDate(it.fin)}`) : "";
  return `<article class="carte" data-id="${esc(it.id)}" tabindex="0">
    <div class="vignette">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
      <div class="actions-rapides">
        <button class="rond ${fav ? "on" : ""}" data-action="favori" aria-label="Favori" aria-pressed="${fav}">♥</button>
        <button class="rond ${av ? "on" : ""}" data-action="avoir" aria-label="À voir" aria-pressed="${av}">🔖</button>
      </div>
    </div>
    <div class="corps">
      <p class="type">${esc(it.type)}${(it.themes || []).filter((t) => t !== "Autre").map((t) => ` · ${esc(t)}`).join("")}</p>
      <h2>${esc(it.titre)}</h2>
      <p class="lieu">${esc(it.lieu)}${it.arrondissement ? ` · ${esc(arrLibelle(it.arrondissement))}` : ""}</p>
      ${dates ? `<p class="dates">${dates}</p>` : ""}
      ${st ? `<p class="statut ${st.classe}">${esc(st.texte)}</p>` : ""}
      <div class="badges">${badges(it, now)}</div>
    </div>
  </article>`;
}

function arrLibelle(cp) {
  if (/^75\d{3}$/.test(cp)) { const n = Number(cp.slice(3)) % 100 || 16; return n === 1 ? "1er" : `${n}e`; }
  return cp;
}

function afficher() {
  if (!etat.donnees) return;
  const now = maintenantParis();
  const liste = trier(filtrer(now), now);
  const vueListe = ["expos", "enfants", "favoris"].includes(etat.onglet);
  $("#vue-liste").hidden = !vueListe;
  $("#vue-carte").hidden = etat.onglet !== "carte";
  $("#vue-agenda").hidden = etat.onglet !== "agenda";
  document.querySelectorAll(".puce[data-onglets]").forEach((b) => { b.hidden = etat.onglet !== b.dataset.onglets; });

  const nom = { expos: etat.evenements ? "fiche" : "exposition", enfants: "activité", favoris: "favori", carte: "lieu", agenda: "fiche" }[etat.onglet];
  $("#resume").textContent = `${liste.length} ${nom}${liste.length > 1 ? "s" : ""}`
    + (etat.onglet === "favoris" && !liste.length ? " — touchez ♥ ou 🔖 sur une fiche pour l'ajouter ici" : "");
  $("#vide").hidden = liste.length > 0 || etat.onglet === "favoris";

  if (vueListe) $("#vue-liste").innerHTML = liste.map((it) => carte(it, now)).join("");
  else if (etat.onglet === "carte") afficherCarte(liste);
  else afficherAgenda(liste, now);
  compterFiltres();
  sauverFiltres();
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

/* ---------- Agenda : séances, créneaux, débuts et derniers jours ---------- */

function afficherAgenda(liste, now) {
  const today = now.slice(0, 10);
  const nbJours = 21;
  const visibles = new Map(liste.map((it) => [it.id, it]));
  const jours = new Map();
  for (let i = 0; i < nbJours; i++) jours.set(ajouterJours(today, i), []);
  const ajouter = (jour, ligne) => { if (jours.has(jour)) jours.get(jour).push(ligne); };

  // Une ligne par fiche et par jour ; avec « Créneaux libres », les jours complets sont masqués.
  for (const it of liste) {
    for (const j of joursDe(it, now)) {
      if (etat.creneauxLibres && !LIBRE.has(j.dispo)) continue;
      const heures = heuresAMontrer(j);
      const quoi = !j.horaires.length ? texteSeances(j.resume.seances)
        : heures.length && heures.length <= MAX_HEURES_EN_LIGNE ? heures.map((c) => fmtHeure(c.debut)).join(" · ")
        : `${heures.length || j.horaires.length} horaires`;
      const premiere = (heures[0] || j.horaires[0])?.debut;
      ajouter(j.jour, { tri: premiere ? fmtHeure(premiere) : "00", it, quoi, creneau: j });
    }
  }
  for (const it of liste) {
    if (it.fin) ajouter(it.fin, { tri: "~", it, quoi: "Dernier jour", classe: "alerte" });
    if (it.debut && it.debut >= today) ajouter(it.debut, { tri: "~", it, quoi: "Ouverture", classe: "vert" });
  }
  const html = [];
  for (const [jour, lignes] of jours) {
    if (!lignes.length) continue;
    lignes.sort((a, b) => (a.tri < b.tri ? -1 : a.tri > b.tri ? 1 : 0));
    const titre = jour === today ? "Aujourd'hui" : jour === ajouterJours(today, 1) ? "Demain" : fmtJour(jour, true);
    html.push(`<h3>${titre}</h3><ul>${lignes.map((l) => `<li data-id="${esc(l.it.id)}" tabindex="0">
      <span class="quand ${l.classe || ""}">${esc(l.quand || l.quoi)}</span>
      <span class="quoi"><strong>${esc(l.it.titre)}</strong><br><small>${esc(l.it.lieu)}</small></span>
      ${l.creneau ? `<span class="dispo ${classeDispo(l.creneau.dispo)}">${esc(libelleDispo(l.creneau, "Voir billetterie"))}</span>` : ""}
    </li>`).join("")}</ul>`);
  }
  $("#vue-agenda").innerHTML = html.join("") || `<p class="vide">Rien de prévu sur les ${nbJours} prochains jours avec ces filtres.</p>`;
  $("#resume").textContent = `Les ${nbJours} prochains jours : séances, créneaux, ouvertures et derniers jours`;
}
function texteSeances(n) { return n ? `${n} séance${n > 1 ? "s" : ""}` : "Billets"; }
function classeDispo(d) { return { Disponible: "ok", "Peu de places": "moyen", Complet: "ko" }[d] || ""; }
// « Disponible · 12 places » quand la billetterie donne le nombre de places restantes.
function libelleDispo(c, inconnue) {
  if (c.dispo === "Inconnue") return inconnue;
  const places = c.places != null && c.dispo !== "Complet" ? ` · ${c.places} place${c.places > 1 ? "s" : ""}` : "";
  return c.dispo + places;
}

/* ---------- Fiche détaillée ---------- */

function ouvrirFiche(id) {
  const it = etat.donnees.items.find((x) => x.id === id);
  if (!it) return;
  const now = maintenantParis();
  const today = now.slice(0, 10);
  const st = statut(it, now);
  const creneaux = joursDe(it, now).slice(0, 30);
  const complets = new Set(creneaux.filter((j) => j.dispo === "Complet").map((j) => j.jour));
  const horaires = (it.ouvertures || []).filter(([d, f]) => (f || d) > now && !complets.has(d.slice(0, 10))).slice(0, 7);
  const fav = etat.favoris.has(it.id), av = etat.aVoir.has(it.id);
  const itineraire = it.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}` : it.adresse ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.adresse)}` : null;
  const dlg = $("#fiche");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    ${it.image ? `<img class="banniere" src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    <div class="fiche-corps">
      ${it.credit ? `<p class="credit">Photo : ${esc(it.credit)}</p>` : ""}
      <p class="type">${esc(it.type)}${(it.themes || []).filter((t) => t !== "Autre").map((t) => ` · ${esc(t)}`).join("")}</p>
      <h2>${esc(it.titre)}</h2>
      <p class="lieu">${esc(it.lieu)}${it.adresse ? `<br><small>${esc(it.adresse)}</small>` : ""}</p>
      <p class="dates">${it.debut ? `Du ${fmtDate(it.debut)} ` : ""}${it.fin ? `${it.debut ? "au" : "Jusqu'au"} ${fmtDate(it.fin)}` : ""}</p>
      ${st ? `<p class="statut ${st.classe}">${esc(st.texte)}</p>` : ""}
      <div class="badges">${badges(it, now)}</div>
      <div class="boutons">
        ${it.lienResa ? `<a class="btn principal" href="${esc(it.lienResa)}" target="_blank" rel="noopener">Réserver</a>` : ""}
        ${it.page && it.page !== it.lienResa ? `<a class="btn" href="${esc(it.page)}" target="_blank" rel="noopener">Page officielle</a>` : ""}
        ${itineraire ? `<a class="btn" href="${esc(itineraire)}" target="_blank" rel="noopener">Itinéraire</a>` : ""}
        <button class="btn ${fav ? "on" : ""}" data-action="favori">♥ ${fav ? "Favori" : "Ajouter aux favoris"}</button>
        <button class="btn ${av ? "on" : ""}" data-action="avoir">🔖 ${av ? "À voir" : "Marquer « à voir »"}</button>
      </div>
      ${critiques(it)}
      ${descriptionHtml(it)}
      ${encartBilletterie(it)}
      ${creneaux.length ? `${it.billetterie ? "" : "<h3>Créneaux</h3>"}<ul class="liste-creneaux">${creneaux.map(ligneJour).join("")}</ul>
          <p class="note">${it.tempsReel ? "Disponibilités relevées ce matin sur la billetterie officielle." : "Séances de l'agenda officiel : disponibilité à vérifier sur la billetterie."}</p>` : ""}
      ${horaires.length ? `<h3>Prochaines ouvertures</h3><ul class="liste-creneaux">${horaires.map(([d, f]) => `<li><span>${fmtJour(d)}</span><span>${fmtHeure(d)}${f && f.slice(0, 10) === d.slice(0, 10) && f > d ? "–" + fmtHeure(f) : ""}</span></li>`).join("")}</ul>` : ""}
      ${it.prixDetail || it.prix ? `<h3>Prix</h3><p>${esc(it.prixDetail || it.prix)}</p>` : ""}
      ${it.reservation ? `<p><strong>Réservation :</strong> ${esc(it.reservation.toLowerCase())}</p>` : ""}
      ${it.public ? `<h3>Public</h3><p>${esc(it.public)}</p>` : ""}
    </div>`;
  dlg.dataset.id = it.id;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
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
    <a class="btn principal" href="${esc(it.billetterie.url)}" target="_blank" rel="noopener">Voir les créneaux sur la billetterie officielle</a></div>`;
}

// Une ligne par jour : 3 horaires libres ou moins sur la ligne, sinon un résumé qui déplie la grille des heures.
function ligneJour(j) {
  const heures = heuresAMontrer(j);
  let detail = "";
  if (!j.horaires.length) detail = j.resume.seances ? ` · ${texteSeances(j.resume.seances)}` : "";
  else if (heures.length && heures.length <= MAX_HEURES_EN_LIGNE) detail = heures.map((c) => ` · ${fmtHeure(c.debut)}`).join("");
  else if (heures.length) detail = ` · ${heures.length} horaires ${j.libres.length ? "libres" : ""}, de ${fmtHeure(heures[0].debut)} à ${fmtHeure(heures[heures.length - 1].debut)}`.replace(" ,", ",");
  const releve = (j.resume || j.horaires[0] || {}).releve;
  const ligne = `<span class="jour-texte">${fmtJour(j.jour)}${detail}${releve ? `<small class="releve">Relevé du ${fmtJour(releve)} à ${fmtHeure(releve)}</small>` : ""}</span>
    <span class="dispo ${classeDispo(j.dispo)}">${esc(libelleDispo(j, "À vérifier"))}</span>`;
  if (heures.length <= MAX_HEURES_EN_LIGNE) return `<li><div class="ligne-jour">${ligne}</div></li>`;
  const grille = j.horaires.map((c) => `<span class="heure ${classeDispo(c.dispo)}" title="${esc(libelleDispo(c, "À vérifier"))}">${fmtHeure(c.debut)}</span>`).join("");
  return `<li><details><summary class="ligne-jour">${ligne}</summary><div class="grille-heures">${grille}</div></details></li>`;
}

/* ---------- Favoris ---------- */

function basculer(type, id) {
  const ens = type === "favori" ? etat.favoris : etat.aVoir;
  ens.has(id) ? ens.delete(id) : ens.add(id);
  localStorage.setItem(type === "favori" ? "favoris" : "aVoir", JSON.stringify([...ens]));
  afficher();
  if ($("#fiche").open && $("#fiche").dataset.id === id) ouvrirFiche(id);
}

/* ---------- Filtres : interface et mémorisation ---------- */

const CLES_FILTRES = ["onglet", "q", "quand", "gratuit", "fermeBientot", "creneauxLibres", "enfants", "evenements", "theme", "arr", "age", "tri"];
function sauverFiltres() { localStorage.setItem("filtres", JSON.stringify(Object.fromEntries(CLES_FILTRES.map((k) => [k, etat[k]])))); }
function chargerFiltres() { try { Object.assign(etat, JSON.parse(localStorage.getItem("filtres") || "{}")); } catch { /* ignoré */ } }

function compterFiltres() {
  const n = ["theme", "arr", "age"].filter((k) => etat[k] !== "").length;
  $("#nb-filtres").hidden = !n;
  $("#nb-filtres").textContent = n;
  document.querySelectorAll(".puce").forEach((b) => {
    const f = b.dataset.filtre;
    b.classList.toggle("on", f === "quand" ? etat.quand === b.dataset.valeur : !!etat[f]);
  });
  document.querySelectorAll(".onglets button").forEach((b) => b.classList.toggle("actif", b.dataset.onglet === etat.onglet));
}

function remplirSelect(sel, valeurs, libelle = (v) => v) {
  sel.insertAdjacentHTML("beforeend", valeurs.map((v) => `<option value="${esc(v)}">${esc(libelle(v))}</option>`).join(""));
}

function brancher() {
  const d = etat.donnees;
  remplirSelect($("#f-theme"), [...new Set(d.items.flatMap((i) => i.themes || []))].filter((t) => t !== "Autre").sort());
  remplirSelect($("#f-arr"), [...new Set(d.items.map((i) => i.arrondissement).filter(Boolean))].sort(), (cp) => /^75/.test(cp) ? `Paris ${arrLibelle(cp)}` : cp);
  remplirSelect($("#f-age"), Array.from({ length: 17 }, (_, i) => String(i)), (a) => a === "0" ? "Moins d'un an" : `${a} an${a > 1 ? "s" : ""}`);
  const champs = { "#f-theme": "theme", "#f-arr": "arr", "#f-age": "age", "#f-tri": "tri" };
  for (const [sel, cle] of Object.entries(champs)) {
    $(sel).value = etat[cle];
    $(sel).addEventListener("change", (e) => { etat[cle] = e.target.value; afficher(); });
  }
  $("#q").value = etat.q;
  let minuterie;
  $("#q").addEventListener("input", (e) => { clearTimeout(minuterie); minuterie = setTimeout(() => { etat.q = e.target.value; afficher(); }, 150); });
  $("#btn-filtres").addEventListener("click", () => {
    const f = $("#filtres"); f.hidden = !f.hidden; $("#btn-filtres").setAttribute("aria-expanded", String(!f.hidden));
  });
  $("#reinit").addEventListener("click", () => {
    Object.assign(etat, { q: "", quand: "", gratuit: false, fermeBientot: false, creneauxLibres: false, enfants: false, evenements: false, theme: "", arr: "", age: "", tri: "fin" });
    for (const [sel, cle] of Object.entries(champs)) $(sel).value = etat[cle];
    $("#q").value = "";
    afficher();
  });
  $("#puces").addEventListener("click", (e) => {
    const b = e.target.closest(".puce"); if (!b) return;
    const f = b.dataset.filtre;
    if (f === "quand") etat.quand = etat.quand === b.dataset.valeur ? "" : b.dataset.valeur;
    else etat[f] = !etat[f];
    afficher();
  });
  document.querySelector(".onglets").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-onglet]"); if (!b) return;
    etat.onglet = b.dataset.onglet; window.scrollTo(0, 0); afficher();
  });
  // Clics sur les cartes, l'agenda et la fiche
  document.body.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]");
    if (action) {
      const id = action.closest("[data-id]")?.dataset.id;
      if (id) { e.stopPropagation(); basculer(action.dataset.action, id); }
      return;
    }
    const el = e.target.closest(".carte[data-id], .agenda li[data-id]");
    if (el) ouvrirFiche(el.dataset.id);
  });
  document.body.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const el = e.target.closest(".carte[data-id], .agenda li[data-id]");
    if (el) ouvrirFiche(el.dataset.id);
  });
  $("#fiche").addEventListener("click", (e) => {
    if (e.target === $("#fiche")) $("#fiche").close();
    const suite = e.target.closest(".lire-suite");
    if (suite) { suite.previousElementSibling.classList.remove("replie"); suite.remove(); }
  });
  $("#apropos").addEventListener("click", (e) => { if (e.target === $("#apropos")) $("#apropos").close(); });
  $("#btn-apropos").addEventListener("click", ouvrirApropos);
  $("#alerte-sources").addEventListener("click", (e) => { if (e.target.closest("[data-apropos]")) ouvrirApropos(); });
}

/* ---------- Démarrage ---------- */

async function demarrer() {
  chargerFiltres();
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
  } catch (err) {
    $("#resume").textContent = "Impossible de charger les données. Vérifiez la connexion puis rechargez la page.";
    console.error(err);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
demarrer();
