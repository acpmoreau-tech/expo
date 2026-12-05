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

// Prochaine possibilité de visite : ouverture en cours ou à venir, ou créneau non complet.
function prochaine(item, now) {
  const today = now.slice(0, 10);
  for (const [debut, fin] of item.ouvertures || []) {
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
function aCreneauxLibres(item, now) {
  const today = now.slice(0, 10);
  return creneauxDe(item).some((c) => (c.dispo === "Disponible" || c.dispo === "Peu de places") && c.debut.slice(0, 10) >= today);
}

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
  }[etat.tri];
  const sens = etat.tri === "nouveau" ? -1 : 1;
  return liste.slice().sort((a, b) => (cle(a) < cle(b) ? -sens : cle(a) > cle(b) ? sens : 0));
}

/* ---------- Affichage ---------- */

function badges(it, now) {
  const b = [];
  const j = joursAvantFermeture(it, now);
  if (j !== null && j <= FERME_BIENTOT_JOURS) b.push(`<span class="badge alerte">${j === 0 ? "Dernier jour" : `Ferme dans ${j} j`}</span>`);
  if (it.debut && it.debut > now.slice(0, 10)) b.push(`<span class="badge">À venir · ${fmtJour(it.debut)}</span>`);
  if ((it.prix || "").startsWith("Gratuit")) b.push(`<span class="badge vert">${esc(it.prix)}</span>`);
  if (it.reservation === "Obligatoire") b.push(`<span class="badge">Réservation obligatoire</span>`);
  if (it.tempsReel) b.push(`<span class="badge bleu">Créneaux en temps réel</span>`);
  if (it.ageMin != null) b.push(`<span class="badge">Dès ${it.ageMin} ans</span>`);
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

  for (const c of etat.donnees.creneaux) {
    const it = visibles.get(c.item);
    if (!it || (c.debut.length > 10 && c.debut < now)) continue;
    ajouter(c.debut.slice(0, 10), { tri: c.debut.length > 10 ? fmtHeure(c.debut) : "00", it, quoi: c.debut.length > 10 ? fmtHeure(c.debut) : `${c.seances || ""} séance${c.seances > 1 ? "s" : ""}`, creneau: c });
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
  const horaires = (it.ouvertures || []).filter(([d, f]) => (f || d) > now).slice(0, 7);
  const creneaux = creneauxDe(it).filter((c) => c.debut.slice(0, 10) >= today).slice(0, 30);
  const fav = etat.favoris.has(it.id), av = etat.aVoir.has(it.id);
  const itineraire = it.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}` : it.adresse ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(it.adresse)}` : null;
  const dlg = $("#fiche");
  dlg.innerHTML = `<form method="dialog"><button class="fermer" aria-label="Fermer">✕</button></form>
    ${it.image ? `<img class="banniere" src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    <div class="fiche-corps">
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
      ${it.description ? `<p class="description">${esc(it.description).replace(/\n/g, "<br>")}</p>` : ""}
      ${creneaux.length ? `<h3>Créneaux</h3><ul class="liste-creneaux">${creneaux.map((c) => `<li>
          <span>${fmtJour(c.debut)}${c.debut.length > 10 ? " " + fmtHeure(c.debut) : c.seances ? ` · ${c.seances} séance${c.seances > 1 ? "s" : ""}` : ""}</span>
          <span class="dispo ${classeDispo(c.dispo)}">${esc(libelleDispo(c, "À vérifier"))}</span></li>`).join("")}</ul>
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
  $("#fiche").addEventListener("click", (e) => { if (e.target === $("#fiche")) $("#fiche").close(); });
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
    afficher();
  } catch (err) {
    $("#resume").textContent = "Impossible de charger les données. Vérifiez la connexion puis rechargez la page.";
    console.error(err);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
demarrer();
