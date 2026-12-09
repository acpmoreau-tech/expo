// Parcours de l'application web avec des données de test fixes (tests/e2e/donnees/expos.json)
// et une horloge figée au jeudi 10 décembre 2026, 10 h (heure de Paris).
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const DONNEES = path.join(__dirname, "donnees", "expos.json");
const MAINTENANT = new Date("2026-12-10T10:00:00+01:00");

async function ouvrir(page, { erreurDonnees = false, erreurs = null } = {}) {
  await page.clock.setFixedTime(MAINTENANT);
  await page.route("**/data/expos.json*", (route) => {
    if (erreurDonnees) return route.fulfill({ status: 500, body: "" });
    if (!erreurs) return route.fulfill({ path: DONNEES });
    // Variante des données de test : sources en échec ce matin-là.
    return route.fulfill({ json: { ...JSON.parse(fs.readFileSync(DONNEES, "utf-8")), erreurs } });
  });
  // Pas d'appel au fond de carte OpenStreetMap pendant les tests.
  await page.route("https://tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/");
}

const resume = (page) => page.locator("#resume");
const cartes = (page) => page.locator("#vue-liste .carte");
const carteNommee = (page, titre) => cartes(page).filter({ has: page.getByRole("heading", { name: titre }) });
const onglet = (page, nom) => page.locator(`.onglets button[data-onglet="${nom}"]`);
const puce = (page, texte) => page.locator("#puces .puce", { hasText: texte });

test.describe("Onglet Expos", () => {
  test("affiche les expositions en cours, triées par date de fermeture", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator("#maj")).toHaveText("Mis à jour jeu. 10 déc. à 06h30");
    await expect(resume(page)).toHaveText("4 expositions");
    await expect(cartes(page).locator("h2")).toHaveText([
      "Monet, les Nymphéas", "Voyage immersif", "Kandinsky en temps réel", "Photographies du Nord",
    ]);
    // Ni l'exposition terminée, ni la conférence (masquée par défaut), ni les ateliers enfants.
    await expect(page.getByText("Exposition terminée")).toHaveCount(0);
    await expect(page.getByText("Conférence sur Monet")).toHaveCount(0);
  });

  test("indique l'état de chaque exposition et ses badges", async ({ page }) => {
    await ouvrir(page);
    const monet = carteNommee(page, "Monet, les Nymphéas");
    await expect(monet.locator(".statut")).toHaveText("Ouvert maintenant jusqu'à 18h00");
    await expect(monet.locator(".badges")).toContainText("Ferme dans 5 j");
    await expect(monet.locator(".badges")).toContainText("Créneaux sur la billetterie");
    await expect(monet.locator(".lieu")).toHaveText("Musée de l'Orangerie · 1er");

    const pompidou = carteNommee(page, "Kandinsky en temps réel");
    // Prochain horaire non complet relevé sur la billetterie (demain 14 h) : l'ouverture de 11 h annoncée
    // par l'agenda officiel aujourd'hui est ignorée, car la billetterie est complète ce jour-là.
    await expect(pompidou.locator(".statut")).toHaveText("Dans 28 h (ven. 11 déc. 14h00)");
    await expect(pompidou.locator(".badges")).toContainText("Créneaux en temps réel");
    await expect(pompidou.locator(".badges")).toContainText("Réservation obligatoire");

    await expect(carteNommee(page, "Photographies du Nord").locator(".badges")).toContainText("Gratuit");
  });

  test("recherche sans tenir compte des accents", async ({ page }) => {
    await ouvrir(page);
    await page.locator("#q").fill("nympheas");
    await expect(resume(page)).toHaveText("1 exposition");
    await expect(cartes(page).locator("h2")).toHaveText(["Monet, les Nymphéas"]);
    await page.locator("#q").fill("aucune expo ne s'appelle ainsi");
    await expect(page.locator("#vide")).toBeVisible();
  });

  const PUCES = [
    ["Aujourd'hui", ["Monet, les Nymphéas"]],
    ["Dans 48 h", ["Monet, les Nymphéas", "Kandinsky en temps réel", "Photographies du Nord"]],
    ["Gratuit", ["Photographies du Nord"]],
    ["Ferme bientôt", ["Monet, les Nymphéas"]],
    ["Créneaux libres", ["Kandinsky en temps réel"]],
    ["Adapté aux enfants", ["Voyage immersif"]],
  ];
  for (const [nom, attendus] of PUCES) {
    test(`filtre rapide « ${nom} »`, async ({ page }) => {
      await ouvrir(page);
      await puce(page, nom).click();
      await expect(puce(page, nom)).toHaveClass(/\bon\b/);
      await expect(cartes(page).locator("h2")).toHaveText(attendus);
      await puce(page, nom).click(); // second appui : filtre retiré
      await expect(resume(page)).toHaveText("4 expositions");
    });
  }

  test("« Rencontres, visites » ajoute les événements", async ({ page }) => {
    await ouvrir(page);
    await puce(page, "Rencontres").click();
    await expect(resume(page)).toHaveText("5 fiches");
    await expect(carteNommee(page, "Conférence sur Monet")).toBeVisible();
  });

  test("filtres avancés : arrondissement, thème, tri, puis « Tout effacer »", async ({ page }) => {
    await ouvrir(page);
    await page.locator("#btn-filtres").click();
    await expect(page.locator("#filtres")).toBeVisible();
    await page.locator("#f-arr").selectOption({ label: "Paris 4e" });
    await expect(cartes(page).locator("h2")).toHaveText(["Kandinsky en temps réel", "Photographies du Nord"]);
    await expect(page.locator("#nb-filtres")).toHaveText("1");
    await page.locator("#f-theme").selectOption("Photo");
    await expect(cartes(page).locator("h2")).toHaveText(["Photographies du Nord"]);
    await page.locator("#reinit").click();
    await page.locator("#f-tri").selectOption("az");
    await expect(cartes(page).locator("h2")).toHaveText([
      "Kandinsky en temps réel", "Monet, les Nymphéas", "Photographies du Nord", "Voyage immersif",
    ]);
    await expect(page.locator("#nb-filtres")).toBeHidden();
  });

  test("les filtres sont mémorisés après rechargement", async ({ page }) => {
    await ouvrir(page);
    await puce(page, "Gratuit").click();
    await expect(resume(page)).toHaveText("1 exposition");
    await page.reload();
    await expect(resume(page)).toHaveText("1 exposition");
    await expect(puce(page, "Gratuit")).toHaveClass(/\bon\b/);
  });
});

test.describe("Fiche détaillée", () => {
  test("montre créneaux, prix et lien de réservation, puis se ferme", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    const fiche = page.locator("#fiche");
    await expect(fiche).toBeVisible();
    await expect(fiche.getByRole("heading", { name: "Kandinsky en temps réel" })).toBeVisible();
    // Un seul grand bouton « Réserver ».
    await expect(fiche.getByRole("link", { name: "Réserver" })).toHaveAttribute("href", "https://exemple.test/pompidou");
    await expect(fiche.locator(".btn.principal")).toHaveCount(1);
    // L'essentiel en haut : prochain créneau libre.
    await expect(fiche.locator(".essentiel")).toContainText("Prochain créneau libre : ven. 11 déc. à 14h00");
    // Les créneaux arrivent avant la description et les informations pratiques.
    const avant = await fiche.locator(".calendrier").evaluate((cal) =>
      !!(cal.compareDocumentPosition(document.querySelector("#fiche .infos-pratiques")) & Node.DOCUMENT_POSITION_FOLLOWING));
    expect(avant).toBe(true);

    // Calendrier du mois : une pastille par jour, colorée selon la disponibilité.
    const cal = fiche.locator(".calendrier");
    await expect(cal.locator(".mois-titre")).toHaveText(["décembre 2026"]);
    const jourCal = (n) => cal.locator(`.jour-cal[data-jour="2026-12-${n}"]`);
    await expect(jourCal(10)).toHaveClass(/\bko\b/);
    await expect(jourCal(11)).toHaveClass(/\bok\b/);
    await expect(jourCal(12)).toHaveClass(/\bok\b/);
    await expect(jourCal(14)).toHaveClass(/\bok\b/);
    await expect(jourCal(13)).toBeDisabled(); // pas de créneau ce jour-là
    await expect(jourCal("09")).toBeDisabled(); // jour passé
    // Le premier jour libre est choisi d'emblée : ses horaires s'affichent dessous.
    const detail = fiche.locator(".detail-jour");
    await expect(jourCal(11)).toHaveAttribute("aria-pressed", "true");
    await expect(detail.locator(".detail-titre")).toHaveText("vendredi 11 déc.");
    await expect(detail.locator(".dispo").first()).toHaveText("Disponible · 13 places");
    await expect(detail.locator(".heure")).toHaveText(["14h00", "15h00", "16h00"]);
    await expect(detail.locator(".heure.ko")).toHaveText(["16h00"]);
    // Journée complète.
    await jourCal(10).click();
    await expect(detail.locator(".dispo").first()).toHaveText("Complet");
    await expect(detail).toContainText("4 séances");
    // Billetterie indisponible lors de la dernière synchro : disponibilité du relevé précédent, datée.
    await jourCal(12).click();
    await expect(detail).toContainText("6 séances");
    await expect(detail.locator(".releve")).toHaveText("Relevé du mer. 9 déc. à 06h30");
    // Journée détaillée heure par heure.
    await jourCal(14).click();
    await expect(detail.locator(".heure")).toHaveCount(16);
    await expect(detail.locator(".heure.ko")).toHaveCount(6);
    await expect(detail.locator(".heure").first()).toHaveText("10h00");
    await expect(detail.locator(".heure.ok").first()).toHaveText("13h00");
    await expect(fiche).toContainText("Disponibilités relevées ce matin sur la billetterie officielle.");
    // Légende et aide.
    await expect(fiche.locator(".legende")).toContainText("Libre");
    // L'ouverture annoncée aujourd'hui n'est pas proposée : la billetterie est complète.
    await expect(fiche).not.toContainText("Prochaines ouvertures");
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await expect(fiche).toBeHidden();
  });

  test("affiche les horaires et l'itinéraire", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    const fiche = page.locator("#fiche");
    await expect(fiche).toContainText("Prochaines ouvertures");
    await expect(fiche).toContainText("09h00–18h00");
    await expect(fiche).toContainText("Plein tarif : 12,50 €");
    await expect(fiche.getByRole("link", { name: "Itinéraire" })).toHaveAttribute("href", /google\.com\/maps\/dir/);
    await expect(fiche.locator(".essentiel")).toContainText("Plein tarif : 12,50 €");
    await expect(fiche.locator(".essentiel")).toContainText("Ouvert maintenant jusqu'à 18h00");
  });

  test("billetterie illisible : bouton direct vers ses créneaux", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    const fiche = page.locator("#fiche");
    await expect(fiche.locator(".encart-billetterie")).toContainText("protégée contre les robots");
    await expect(fiche.getByRole("link", { name: "Voir les créneaux sur la billetterie officielle" }))
      .toHaveAttribute("href", "https://exemple.test/billetterie-orangerie");
    await fiche.getByRole("button", { name: "Fermer" }).click();
    // Fiche dont les créneaux sont lus : pas d'encart.
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    await expect(fiche.locator(".encart-billetterie")).toHaveCount(0);
  });
});

test.describe("Notes de la presse", () => {
  test("note Télérama sur la carte et dans la fiche, avec le lien vers la critique", async ({ page }) => {
    await ouvrir(page);
    const carteNotee = carteNommee(page, "Photographies du Nord");
    await expect(carteNotee.locator(".badge.critique")).toHaveText("Télérama ★★★★☆");
    await expect(carteNotee.locator(".badge.critique")).toHaveAttribute("title", "Note de Télérama : 4 sur 5");
    await expect(carteNommee(page, "Monet, les Nymphéas").locator(".badge.critique")).toHaveCount(0);
    await carteNotee.locator("h2").click();
    const fiche = page.locator("#fiche");
    await expect(fiche.locator(".critiques")).toContainText("Télérama");
    await expect(fiche.locator(".critiques")).toContainText("4/5");
    await expect(fiche.getByRole("link", { name: "Lire la critique sur Télérama" }))
      .toHaveAttribute("href", "https://exemple.test/critique-photo");
  });

  test("tri « Mieux notées » : les expositions notées d'abord", async ({ page }) => {
    await ouvrir(page);
    await page.locator("#btn-filtres").click();
    await page.locator("#f-tri").selectOption("note");
    await expect(cartes(page).locator("h2")).toHaveText([
      "Photographies du Nord", "Voyage immersif", "Monet, les Nymphéas", "Kandinsky en temps réel",
    ]);
  });
});

test.describe("Favoris", () => {
  test("ajout depuis une carte, liste Favoris, conservation après rechargement, retrait", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "favoris").click();
    await expect(resume(page)).toContainText("0 favori");

    await onglet(page, "expos").click();
    const bouton = carteNommee(page, "Photographies du Nord").getByRole("button", { name: "Favori" });
    await bouton.click();
    await expect(bouton).toHaveAttribute("aria-pressed", "true");

    await onglet(page, "favoris").click();
    await expect(resume(page)).toHaveText("1 favori");
    await expect(cartes(page).locator("h2")).toHaveText(["Photographies du Nord"]);

    await page.reload();
    await expect(resume(page)).toHaveText("1 favori");

    // « À voir » depuis la fiche, puis retrait du favori.
    await cartes(page).locator("h2").click();
    const fiche = page.locator("#fiche");
    await expect(fiche.getByRole("button", { name: "Favori" })).toHaveAttribute("aria-pressed", "true");
    await fiche.getByRole("button", { name: "À voir" }).click();
    await expect(fiche.getByRole("button", { name: "À voir" })).toHaveAttribute("aria-pressed", "true");
    await fiche.getByRole("button", { name: "Favori" }).click();
    await expect(fiche.getByRole("button", { name: "Favori" })).toHaveAttribute("aria-pressed", "false");
    await page.locator("#fiche").getByRole("button", { name: "Fermer" }).click();
    await expect(resume(page)).toHaveText("1 favori"); // reste dans la liste grâce à « à voir »
  });
});

test.describe("Onglet Enfants", () => {
  test("liste les activités et filtre par âge", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "enfants").click();
    await expect(resume(page)).toHaveText("3 activités");
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif", "Atelier modelage", "Éveil des tout-petits"]);
    await expect(carteNommee(page, "Atelier modelage").locator(".badges")).toContainText("Dès 6 ans");
    // Les puces propres à l'onglet Expos sont masquées.
    await expect(puce(page, "Adapté aux enfants")).toBeHidden();

    await page.locator("#btn-filtres").click();
    await page.locator("#f-age").selectOption({ label: "3 ans" });
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif", "Éveil des tout-petits"]);
  });
});

test.describe("Onglet Agenda", () => {
  const jour = (page, titre) => page.locator(`#vue-agenda details:has(> summary:text-is("${titre}")) ul`);

  test("regroupe par jour créneaux, ouvertures et derniers jours", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "agenda").click();
    const agenda = page.locator("#vue-agenda");
    await expect(agenda.locator("summary").first()).toHaveText("Aujourd'hui");
    // Jours complets masqués par défaut (reste l'ouverture de l'exposition).
    await expect(jour(page, "Aujourd'hui")).not.toContainText("Complet");
    await expect(jour(page, "Aujourd'hui")).toContainText("Ouverture");
    // Une ligne par fiche et par jour, avec les horaires libres.
    const kandinskyDemain = jour(page, "Demain").locator("li", { hasText: "Kandinsky en temps réel" });
    await expect(kandinskyDemain).toHaveCount(1);
    await expect(kandinskyDemain.locator(".quand")).toHaveText("14h00 · 15h00");
    await expect(kandinskyDemain.locator(".dispo")).toHaveText("Disponible · 13 places");
    await expect(jour(page, "lundi 14 déc.").locator("li", { hasText: "Kandinsky" }).locator(".quand")).toHaveText("10 horaires");
    await expect(jour(page, "samedi 12 déc.")).toContainText("Disponible");
    await expect(jour(page, "samedi 12 déc.")).toContainText("Conférence sur Monet");
    await expect(jour(page, "dimanche 13 déc.")).toContainText("14h00");
    await expect(jour(page, "dimanche 13 déc.")).toContainText("Voir billetterie");
    await expect(jour(page, "mardi 15 déc.").locator("li", { hasText: "Monet, les Nymphéas" })).toContainText("Dernier jour");

    await agenda.locator("li", { hasText: "Atelier modelage" }).click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Atelier modelage" })).toBeVisible();
  });

  test("jours complets sur demande, journées repliables", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "agenda").click();
    await page.getByLabel("Afficher les jours complets").check();
    await expect(jour(page, "Aujourd'hui")).toContainText("Complet");
    await expect(jour(page, "Aujourd'hui")).toContainText("4 séances");
    await page.locator('#vue-agenda summary:text-is("Demain")').click();
    await expect(jour(page, "Demain")).toBeHidden();
  });

  test("« Créneaux libres » masque aussi les jours complets", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "agenda").click();
    await page.getByLabel("Afficher les jours complets").check();
    await puce(page, "Créneaux libres").click();
    const agenda = page.locator("#vue-agenda");
    await expect(jour(page, "Aujourd'hui")).not.toContainText("séances");
    await expect(agenda.locator(".dispo", { hasText: "Complet" })).toHaveCount(0);
    await expect(jour(page, "Demain")).toContainText("Kandinsky en temps réel");
  });

  test("filtre « Mes favoris » et saut à une date", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "enfants").click();
    await carteNommee(page, "Atelier modelage").getByRole("button", { name: "Favori" }).click();
    await onglet(page, "agenda").click();
    await page.getByLabel("Mes favoris seulement").check();
    const agenda = page.locator("#vue-agenda");
    await expect(agenda.locator("li")).toHaveText([/Atelier modelage/]);
    await page.getByLabel("Mes favoris seulement").uncheck();
    await page.getByLabel("Aller au").fill("2026-12-15");
    await expect(page.locator('#vue-agenda summary:text-is("mardi 15 déc.")')).toBeInViewport();
  });
});

test.describe("Onglet Carte", () => {
  test("regroupe les fiches par lieu et ouvre une fiche depuis une bulle", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "carte").click();
    await expect(resume(page)).toHaveText("6 lieux · 7 fiches");
    const marqueurs = page.locator(".marqueur");
    await expect(marqueurs).toHaveCount(6);
    const orangerie = marqueurs.filter({ hasText: "2" });
    await expect(orangerie).toHaveCount(1);
    await orangerie.click();
    const bulle = page.locator(".leaflet-popup");
    await expect(bulle).toContainText("Musée de l'Orangerie");
    await bulle.getByRole("link", { name: "Conférence sur Monet" }).click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Conférence sur Monet" })).toBeVisible();
  });
});

test("message clair si les données ne se chargent pas", async ({ page }) => {
  await ouvrir(page, { erreurDonnees: true });
  await expect(resume(page)).toHaveText("Impossible de charger les données. Vérifiez la connexion puis rechargez la page.");
});

test("aucune erreur JavaScript pendant un tour des onglets", async ({ page }) => {
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await ouvrir(page);
  for (const nom of ["enfants", "carte", "agenda", "favoris", "expos"]) {
    await onglet(page, nom).click();
    await expect(onglet(page, nom)).toHaveClass(/actif/);
  }
  expect(erreurs).toEqual([]);
});

test.describe("Sources et informations", () => {
  test("signale les billetteries qui n'ont pas pu être lues ce matin", async ({ page }) => {
    await ouvrir(page, { erreurs: [
      "Paris Musées : Échec après 4 essais sur https://billetterie.test/x : HTTP Error 503",
      "Grand Palais (Cézanne et nous) : Échec après 4 essais sur https://gp.test/a : HTTP Error 503",
      "Grand Palais (Autre expo) : Échec après 4 essais sur https://gp.test/b : HTTP Error 503",
    ] });
    const alerte = page.locator("#alerte-sources");
    await expect(alerte).toBeVisible();
    await expect(alerte).toContainText("2 sources n'ont pas pu être lues ce matin");
    await alerte.getByRole("button", { name: "Détails" }).click();
    const apropos = page.locator("#apropos");
    await expect(apropos).toBeVisible();
    await expect(apropos.locator(".etat-sources li")).toHaveText(["Paris Musées", "Grand Palais"]);
  });

  test("page « À propos » : sources des données, licence et état des sources", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator("#alerte-sources")).toBeHidden();
    await page.getByRole("button", { name: "À propos" }).click();
    const apropos = page.locator("#apropos");
    await expect(apropos).toBeVisible();
    await expect(apropos).toContainText("Que faire à Paris ?");
    await expect(apropos.getByRole("link", { name: /ODbL/ })).toHaveAttribute("href", /opendatacommons\.org/);
    await expect(apropos).toContainText("Toutes les sources ont été lues ce matin.");
    await expect(apropos).toContainText("Mis à jour jeu. 10 déc. à 06h30");
    await apropos.getByRole("button", { name: "Fermer" }).click();
    await expect(apropos).toBeHidden();
  });

  test("plusieurs photos : galerie à faire défiler dans la fiche", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Photographies du Nord").locator("h2").click();
    const fiche = page.locator("#fiche");
    const galerie = fiche.locator(".galerie");
    await expect(galerie).toBeVisible();
    await expect(galerie.locator("img")).toHaveCount(3);
    await expect(fiche.locator(".banniere")).toHaveCount(0);
    const compte = galerie.locator(".galerie-compte");
    await expect(compte).toHaveText("1 / 3");
    const precedente = galerie.getByRole("button", { name: "Photo précédente" });
    const suivante = galerie.getByRole("button", { name: "Photo suivante" });
    await expect(precedente).toBeDisabled();
    await suivante.click();
    await expect(compte).toHaveText("2 / 3");
    await suivante.click();
    await expect(compte).toHaveText("3 / 3");
    await expect(suivante).toBeDisabled();
    await precedente.click();
    await expect(compte).toHaveText("2 / 3");
    // Glisser du doigt (défilement de la bande de photos) met aussi le compteur à jour.
    await galerie.locator(".galerie-piste").evaluate((el) => { el.scrollLeft = 0; });
    await expect(compte).toHaveText("1 / 3");
    // Le crédit photo reste affiché.
    await expect(fiche.locator(".credit")).toHaveText("Photo : © Maison européenne de la photographie");
    // Une seule photo : pas de galerie, la photo en bandeau comme avant.
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    await expect(fiche.locator(".banniere")).toHaveAttribute("src", "icons/icon-192.png");
    await expect(fiche.locator(".galerie")).toHaveCount(0);
  });

  test("description longue repliée, crédit de la photo", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Photographies du Nord").locator("h2").click();
    const fiche = page.locator("#fiche");
    const description = fiche.locator(".description");
    await expect(description).toHaveClass(/replie/);
    await fiche.getByRole("button", { name: "Lire la suite" }).click();
    await expect(description).not.toHaveClass(/replie/);
    await expect(fiche.getByRole("button", { name: "Lire la suite" })).toHaveCount(0);
    await expect(fiche.locator(".credit")).toHaveText("Photo : © Maison européenne de la photographie");
    // Description courte : rien à replier.
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    await expect(fiche.locator(".description")).not.toHaveClass(/replie/);
    await expect(fiche.getByRole("button", { name: "Lire la suite" })).toHaveCount(0);
  });

  test("tous les raccourcis de filtre sont visibles sans faire défiler", async ({ page }) => {
    await ouvrir(page);
    for (const texte of ["Aujourd'hui", "Dans 48 h", "Gratuit", "Ferme bientôt", "Créneaux libres"]) {
      await expect(puce(page, texte)).toBeInViewport({ ratio: 1 });
    }
  });
});

test.describe("Confort sur téléphone", () => {
  test("vue compacte par défaut sur téléphone, grandes cartes sur ordinateur, choix mémorisé", async ({ page }, info) => {
    await ouvrir(page);
    const telephone = info.project.name === "telephone";
    const liste = page.locator("#vue-liste");
    const bouton = page.locator("#btn-vue");
    if (telephone) {
      await expect(liste).toHaveClass(/compacte/);
      await expect(bouton).toHaveAttribute("aria-pressed", "true");
      // Au moins 4 fiches visibles d'un coup.
      for (let i = 0; i < 4; i++) await expect(cartes(page).nth(i)).toBeInViewport();
    } else {
      await expect(liste).not.toHaveClass(/compacte/);
    }
    await bouton.click();
    await expect(liste).toHaveClass(telephone ? /^(?!.*compacte)/ : /compacte/);
    await page.reload();
    await expect(liste).toHaveClass(telephone ? /^(?!.*compacte)/ : /compacte/);
  });

  test("icônes dessinées : pas d'emoji dans la barre des onglets", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator(".onglets svg")).toHaveCount(5);
    const texte = await page.locator(".onglets").innerText();
    expect(texte).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  test("mode sombre automatique", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await ouvrir(page);
    const fond = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [r, g, b] = fond.match(/\d+/g).map(Number);
    expect(r + g + b).toBeLessThan(150);
    const carteFond = await cartes(page).first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(carteFond).not.toBe("rgb(255, 255, 255)");
  });
});

test.describe("Partager et ajouter à l'agenda", () => {
  test("partager une fiche : titre, lieu, lien direct et lien officiel", async ({ page }) => {
    await page.addInitScript(() => {
      window.__partages = [];
      navigator.share = (d) => { window.__partages.push(d); return Promise.resolve(); };
    });
    await ouvrir(page);
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    await page.locator("#fiche").getByRole("button", { name: "Partager" }).click();
    const partages = await page.evaluate(() => window.__partages);
    expect(partages).toHaveLength(1);
    expect(partages[0].title).toBe("Monet, les Nymphéas");
    expect(partages[0].text).toContain("Musée de l'Orangerie");
    expect(partages[0].text).toContain("Jusqu'au 15 déc. 2026");
    expect(partages[0].text).toContain("https://exemple.test/monet");
    expect(partages[0].url).toMatch(/#f=t%3Amonet$/);
  });

  test("sans partage natif, le lien est copié", async ({ page, context }, info) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
    await ouvrir(page);
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    await page.locator("#fiche").getByRole("button", { name: "Partager" }).click();
    await expect(page.locator("#message")).toHaveText("Lien copié : collez-le dans un message.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("#f=t%3Amonet");
  });

  test("un lien direct ouvre la fiche", async ({ page }) => {
    await page.clock.setFixedTime(MAINTENANT);
    await page.route("**/data/expos.json*", (route) => route.fulfill({ path: DONNEES }));
    await page.goto("/#f=t%3Aphoto");
    await expect(page.locator("#fiche").getByRole("heading", { name: "Photographies du Nord" })).toBeVisible();
    await page.locator("#fiche").getByRole("button", { name: "Fermer" }).click();
    await expect(page).not.toHaveURL(/#f=/);
  });

  test("ajouter le créneau choisi à son agenda (fichier .ics et Google Agenda)", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    const fiche = page.locator("#fiche");
    await fiche.locator('.jour-cal[data-jour="2026-12-14"]').click();
    await fiche.locator(".detail-jour .heure", { hasText: "15h30" }).click();
    await expect(fiche.locator(".detail-jour .heure.choisie")).toHaveText("15h30");
    await fiche.getByRole("button", { name: "Agenda" }).click();
    const menu = fiche.locator(".menu-agenda");
    await expect(menu).toContainText("lun. 14 déc. à 15h30");
    const google = menu.getByRole("link", { name: "Google Agenda" });
    await expect(google).toHaveAttribute("href", /calendar\.google\.com.*dates=20261214T153000%2F20261214T170000.*ctz=Europe%2FParis/);
    const [telechargement] = await Promise.all([
      page.waitForEvent("download"),
      menu.getByRole("link", { name: "Agenda du téléphone" }).click(),
    ]);
    const ics = fs.readFileSync(await telechargement.path(), "utf-8");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;TZID=Europe/Paris:20261214T153000");
    expect(ics).toContain("DTEND;TZID=Europe/Paris:20261214T170000");
    expect(ics).toContain("SUMMARY:Kandinsky en temps réel");
    expect(ics).toContain("https://exemple.test/pompidou");
  });

  test("sans créneau choisi : la prochaine ouverture, avec son heure de fin", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Photographies du Nord").locator("h2").click();
    const fiche = page.locator("#fiche");
    await fiche.getByRole("button", { name: "Agenda" }).click();
    await expect(fiche.locator(".menu-agenda")).toContainText("ven. 11 déc. à 10h00");
    await expect(fiche.locator(".menu-agenda").getByRole("link", { name: "Google Agenda" }))
      .toHaveAttribute("href", /dates=20261211T100000%2F20261211T180000/);
  });
});

test.describe("Aide", () => {
  test("installer l'application et lire les créneaux", async ({ page }) => {
    await ouvrir(page);
    await page.getByRole("button", { name: "Aide" }).click();
    const aide = page.locator("#aide");
    await expect(aide).toBeVisible();
    await expect(aide).toContainText("Sur l'écran d'accueil"); // iPhone
    await expect(aide).toContainText("Installer l'application"); // Android
    await expect(aide).toContainText("Relevé du");
    await aide.getByRole("button", { name: "Fermer" }).click();
    await expect(aide).toBeHidden();
    // Depuis la légende du calendrier d'une fiche.
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    await page.locator("#fiche").getByRole("button", { name: "Comment lire les créneaux ?" }).click();
    await expect(aide).toBeVisible();
  });
});
