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
    await expect(fiche.getByRole("link", { name: "Réserver" })).toHaveAttribute("href", "https://exemple.test/pompidou");
    // Une seule ligne par jour, quel que soit le nombre d'horaires.
    const creneaux = fiche.locator(".liste-creneaux > li");
    await expect(creneaux).toHaveCount(4);
    await expect(creneaux.nth(0)).toContainText("jeu. 10 déc.");
    await expect(creneaux.nth(0)).toContainText("Complet");
    // 3 horaires libres ou moins : affichés sur la ligne, places restantes additionnées.
    await expect(creneaux.nth(1).locator(".jour-texte")).toHaveText("ven. 11 déc. · 14h00 · 15h00");
    await expect(creneaux.nth(1).locator(".dispo").first()).toHaveText("Disponible · 13 places");
    await expect(creneaux.nth(1).locator(".grille-heures")).toHaveCount(0);
    await expect(creneaux.nth(2)).toContainText("sam. 12 déc. · 6 séances");
    await expect(creneaux.nth(2)).toContainText("Disponible");
    // Billetterie indisponible lors de la dernière synchro : disponibilité du relevé précédent, datée.
    await expect(creneaux.nth(2).locator(".releve")).toHaveText("Relevé du mer. 9 déc. à 06h30");
    await expect(creneaux.nth(1).locator(".releve")).toHaveCount(0);
    // Plus de 3 horaires libres : résumé, puis grille des heures au toucher.
    const lundi = creneaux.nth(3);
    await expect(lundi.locator(".jour-texte")).toHaveText("lun. 14 déc. · 10 horaires libres, de 13h00 à 17h30");
    await expect(lundi.locator(".dispo").first()).toHaveText("Disponible");
    const grille = lundi.locator(".grille-heures");
    await expect(grille).toBeHidden();
    await lundi.locator("summary").click();
    await expect(grille).toBeVisible();
    await expect(grille.locator(".heure")).toHaveCount(16);
    await expect(grille.locator(".heure.ko")).toHaveCount(6);
    await expect(grille.locator(".heure").first()).toHaveText("10h00");
    await expect(grille.locator(".heure.ok").first()).toHaveText("13h00");
    await lundi.locator("summary").click();
    await expect(grille).toBeHidden();
    await expect(fiche).toContainText("Disponibilités relevées ce matin sur la billetterie officielle.");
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
    await page.locator("#fiche").getByRole("button", { name: /Marquer « à voir »/ }).click();
    await expect(page.locator("#fiche").getByRole("button", { name: /À voir/ })).toBeVisible();
    await page.locator("#fiche").getByRole("button", { name: /♥ Favori/ }).click();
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
  test("regroupe par jour créneaux, ouvertures et derniers jours", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "agenda").click();
    const agenda = page.locator("#vue-agenda");
    await expect(agenda.locator("h3").first()).toHaveText("Aujourd'hui");
    const jour = (titre) => agenda.locator(`h3:text-is("${titre}") + ul`);
    await expect(jour("Aujourd'hui")).toContainText("Kandinsky en temps réel");
    await expect(jour("Aujourd'hui")).toContainText("Complet");
    // Une ligne par fiche et par jour, avec les horaires libres.
    const kandinskyDemain = jour("Demain").locator("li", { hasText: "Kandinsky en temps réel" });
    await expect(kandinskyDemain).toHaveCount(1);
    await expect(kandinskyDemain.locator(".quand")).toHaveText("14h00 · 15h00");
    await expect(kandinskyDemain.locator(".dispo")).toHaveText("Disponible · 13 places");
    await expect(jour("lundi 14 déc.").locator("li", { hasText: "Kandinsky" }).locator(".quand")).toHaveText("10 horaires");
    await expect(jour("samedi 12 déc.")).toContainText("Disponible");
    await expect(jour("samedi 12 déc.")).toContainText("Conférence sur Monet");
    await expect(jour("dimanche 13 déc.")).toContainText("14h00");
    await expect(jour("dimanche 13 déc.")).toContainText("Voir billetterie");
    await expect(jour("mardi 15 déc.").locator("li", { hasText: "Monet, les Nymphéas" })).toContainText("Dernier jour");

    await agenda.locator("li", { hasText: "Atelier modelage" }).click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Atelier modelage" })).toBeVisible();
  });

  test("« Créneaux libres » masque les jours complets", async ({ page }) => {
    await ouvrir(page);
    await onglet(page, "agenda").click();
    await puce(page, "Créneaux libres").click();
    const agenda = page.locator("#vue-agenda");
    await expect(agenda.locator(`h3:text-is("Aujourd'hui") + ul`)).not.toContainText("séances");
    await expect(agenda.locator(".dispo", { hasText: "Complet" })).toHaveCount(0);
    await expect(agenda.locator(`h3:text-is("Demain") + ul`)).toContainText("Kandinsky en temps réel");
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
