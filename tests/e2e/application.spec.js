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
// En haut : ce qu'on cherche (sections), puis des questions simples (filtres), puis la façon d'afficher.
const section = (page, nom) => page.locator(`.sections button[data-section="${nom}"]`);
const affichage = (page, nom) => page.locator(`.affichages button[data-affichage="${nom}"]`);
const question = (page, nom) => page.locator(`.questions button[data-q="${nom}"]`);
const feuille = (page) => page.locator("#feuille");
// Ouvre une question, coche un choix et referme le panneau avec son grand bouton.
async function choisir(page, q, ...choix) {
  await question(page, q).click();
  await expect(feuille(page)).toBeVisible();
  for (const c of choix) await feuille(page).getByLabel(c, { exact: true }).check();
  await feuille(page).locator(".feuille-voir").click();
  await expect(feuille(page)).toBeHidden();
}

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
    await expect(pompidou.locator(".statut")).toHaveText("Demain à 14h00");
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

  test("recherche : mots incomplets, plusieurs mots dans n'importe quel ordre", async ({ page }) => {
    await ouvrir(page);
    const titres = cartes(page).locator("h2");
    await page.locator("#q").fill("nymph");
    await expect(titres).toHaveText(["Monet, les Nymphéas"]);
    await page.locator("#q").fill("orangerie monet");
    await expect(titres).toHaveText(["Monet, les Nymphéas"]);
    await page.locator("#q").fill("musée de l'orangerie");
    await expect(titres).toHaveText(["Monet, les Nymphéas"]);
    // Le thème, le lieu et l'arrondissement comptent aussi.
    await page.locator("#q").fill("photo 4e");
    await expect(titres).toHaveText(["Photographies du Nord"]);
    await expect(page.locator("#note-recherche")).toBeHidden();
  });

  test("recherche : fautes de frappe corrigées", async ({ page }) => {
    await ouvrir(page);
    const titres = cartes(page).locator("h2");
    const note = page.locator("#note-recherche");
    // Orthographes qui se prononcent pareil (ph/f, y/i, k/c, lettres doublées) : trouvées directement.
    for (const [tape, titre] of [["kandinski", "Kandinsky en temps réel"], ["nimfeas", "Monet, les Nymphéas"],
      ["monnet", "Monet, les Nymphéas"]]) {
      await page.locator("#q").fill(tape);
      await expect(titres).toHaveText([titre]);
      await expect(note).toBeHidden();
    }
    // Faute de frappe (lettre remplacée, lettres inversées) : les résultats les plus proches, en le disant.
    await page.locator("#q").fill("pompidpu");
    await expect(titres).toHaveText(["Kandinsky en temps réel"]);
    await expect(note).toHaveText("Aucun résultat exact pour « pompidpu » : voici les plus proches.");
    await page.locator("#q").fill("voyaeg");
    await expect(titres).toHaveText(["Voyage immersif"]);
    await expect(note).toBeVisible();
    // Trop éloigné de tout : aucun résultat.
    await page.locator("#q").fill("zzqwx");
    await expect(page.locator("#vide")).toBeVisible();
    await expect(note).toBeHidden();
  });

  test("recherche : le titre et le lieu passent avant la description", async ({ page }) => {
    await ouvrir(page);
    // « Nord » : dans le titre de « Photographies du Nord », seulement dans la description de Kandinsky
    // (qui ferme plus tôt, donc passerait sinon en premier).
    await page.locator("#q").fill("nord");
    await expect(cartes(page).locator("h2")).toHaveText(["Photographies du Nord", "Kandinsky en temps réel"]);
  });

  test("pas de barre d'onglets en bas : sections en haut, affichage à côté du nombre de résultats", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator(".onglets")).toHaveCount(0);
    await expect(section(page, "expos")).toHaveAttribute("aria-pressed", "true");
    await expect(section(page, "expos")).toHaveText("Expositions");
    await expect(section(page, "enfants")).toHaveText("Enfants");
    await expect(section(page, "favoris")).toHaveText("Mes favoris");
    await expect(affichage(page, "liste")).toHaveAttribute("aria-pressed", "true");
    for (const nom of ["expos", "enfants", "favoris"]) await expect(section(page, nom)).toBeInViewport();
    for (const nom of ["quand", "prix", "ou"]) await expect(question(page, nom)).toBeInViewport({ ratio: 1 });
  });

  const QUAND = [
    ["Aujourd'hui", ["Monet, les Nymphéas"]],
    ["Demain", ["Monet, les Nymphéas", "Kandinsky en temps réel", "Photographies du Nord"]],
    ["Ce week-end", ["Voyage immersif", "Kandinsky en temps réel"]],
  ];
  for (const [nom, attendus] of QUAND) {
    test(`« Quand ? » : ${nom}`, async ({ page }) => {
      await ouvrir(page);
      await choisir(page, "quand", nom);
      await expect(cartes(page).locator("h2")).toHaveText(attendus);
      // La question montre le choix ; la croix l'enlève.
      await expect(question(page, "quand")).toHaveClass(/\bon\b/);
      await expect(question(page, "quand")).toContainText(nom);
      await page.getByRole("button", { name: "Retirer : quand" }).click();
      await expect(resume(page)).toHaveText("4 expositions");
      await expect(question(page, "quand")).not.toHaveClass(/\bon\b/);
    });
  }

  test("« Quand ? » : une date précise, et seulement s'il reste des places", async ({ page }) => {
    await ouvrir(page);
    await question(page, "quand").click();
    await feuille(page).getByLabel("Choisir une date").fill("2026-12-13");
    await expect(feuille(page).locator(".feuille-voir")).toHaveText("Voir 1 exposition");
    await feuille(page).locator(".feuille-voir").click();
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif"]);
    await expect(question(page, "quand")).toContainText("dim. 13 déc.");

    await choisir(page, "quand", "Ce week-end", "Seulement s'il reste des places");
    await expect(cartes(page).locator("h2")).toHaveText(["Kandinsky en temps réel"]);
    // Sans date : les expositions avec des créneaux libres.
    await choisir(page, "quand", "Peu importe");
    await expect(cartes(page).locator("h2")).toHaveText(["Kandinsky en temps réel"]);
  });

  test("le panneau annonce le nombre de résultats et « Effacer » remet la question à zéro", async ({ page }) => {
    await ouvrir(page);
    await question(page, "prix").click();
    await expect(feuille(page).getByRole("heading")).toHaveText("Combien voulez-vous dépenser ?");
    await feuille(page).getByLabel("Gratuit seulement").check();
    await expect(feuille(page).locator(".feuille-voir")).toHaveText("Voir 1 exposition");
    await feuille(page).getByRole("button", { name: "Effacer" }).click();
    await expect(feuille(page).locator(".feuille-voir")).toHaveText("Voir 4 expositions");
    await expect(feuille(page).getByLabel("Peu importe")).toBeChecked();
  });

  test("Prix, Où ?, Thème, puis « Tout effacer »", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "prix", "Gratuit seulement");
    await expect(cartes(page).locator("h2")).toHaveText(["Photographies du Nord"]);
    await expect(question(page, "prix")).toContainText("Gratuit");
    await page.getByRole("button", { name: "Retirer : prix" }).click();

    await choisir(page, "ou", "Paris 4e");
    await expect(cartes(page).locator("h2")).toHaveText(["Kandinsky en temps réel", "Photographies du Nord"]);
    await expect(question(page, "ou")).toContainText("Paris 4e");
    await choisir(page, "theme", "Photo");
    await expect(cartes(page).locator("h2")).toHaveText(["Photographies du Nord"]);
    await page.getByRole("button", { name: "Tout effacer" }).click();
    await expect(resume(page)).toHaveText("4 expositions");
    await expect(page.getByRole("button", { name: "Tout effacer" })).toBeHidden();
  });

  test("« Plus » : ferme bientôt, adapté aux enfants, rencontres et visites", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "plus", "Ferme dans moins de 2 semaines");
    await expect(cartes(page).locator("h2")).toHaveText(["Monet, les Nymphéas"]);
    await expect(question(page, "plus")).toHaveText(/Plus · 1/);
    await question(page, "plus").click();
    await feuille(page).getByLabel("Ferme dans moins de 2 semaines").uncheck();
    await feuille(page).getByLabel("Adaptées aux enfants").check();
    await feuille(page).locator(".feuille-voir").click();
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif"]);
    await page.getByRole("button", { name: "Tout effacer" }).click();
    await choisir(page, "plus", "Inclure les rencontres et visites guidées");
    await expect(resume(page)).toHaveText("5 fiches");
    await expect(carteNommee(page, "Conférence sur Monet")).toBeVisible();
  });

  test("tri : on touche l'ordre affiché à côté du nombre de résultats", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator("#btn-tri")).toHaveText("Ferment bientôt d'abord");
    await page.locator("#btn-tri").click();
    await feuille(page).getByLabel("Ordre alphabétique").check();
    await feuille(page).locator(".feuille-voir").click();
    await expect(page.locator("#btn-tri")).toHaveText("Ordre alphabétique");
    await expect(cartes(page).locator("h2")).toHaveText([
      "Kandinsky en temps réel", "Monet, les Nymphéas", "Photographies du Nord", "Voyage immersif",
    ]);
  });

  test("les filtres et l'affichage sont mémorisés après rechargement", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "prix", "Gratuit seulement");
    await expect(resume(page)).toHaveText("1 exposition");
    await page.reload();
    await expect(resume(page)).toHaveText("1 exposition");
    await expect(question(page, "prix")).toHaveClass(/\bon\b/);
  });

  test("anciens réglages (onglet Carte mémorisé) : section Expositions, affichage Carte", async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("fait")) {
        localStorage.setItem("filtres", JSON.stringify({ onglet: "carte", quand: "48h" }));
        sessionStorage.setItem("fait", "1");
      }
    });
    await ouvrir(page);
    await expect(section(page, "expos")).toHaveAttribute("aria-pressed", "true");
    await expect(affichage(page, "carte")).toHaveAttribute("aria-pressed", "true");
    await expect(question(page, "quand")).not.toHaveClass(/\bon\b/);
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
    await expect(fiche.locator(".essentiel")).toContainText("Prochain créneau libre : demain à 14h00");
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
    await page.locator("#btn-tri").click();
    await feuille(page).getByLabel("Mieux notées par la presse").check();
    await feuille(page).locator(".feuille-voir").click();
    await expect(cartes(page).locator("h2")).toHaveText([
      "Photographies du Nord", "Voyage immersif", "Monet, les Nymphéas", "Kandinsky en temps réel",
    ]);
  });
});

test.describe("Favoris", () => {
  test("ajout depuis une carte, liste Favoris, conservation après rechargement, retrait", async ({ page }) => {
    await ouvrir(page);
    await section(page, "favoris").click();
    await expect(resume(page)).toContainText("0 favori");

    await section(page, "expos").click();
    const bouton = carteNommee(page, "Photographies du Nord").getByRole("button", { name: "Favori" });
    await bouton.click();
    await expect(bouton).toHaveAttribute("aria-pressed", "true");

    await section(page, "favoris").click();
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
    await section(page, "enfants").click();
    await expect(resume(page)).toHaveText("3 activités");
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif", "Atelier modelage", "Éveil des tout-petits"]);
    await expect(carteNommee(page, "Atelier modelage").locator(".badges")).toContainText("Dès 6 ans");
    // Une question « Quel âge ? » à la place de « Prix ».
    await expect(question(page, "prix")).toHaveCount(0);
    await choisir(page, "age", "3 ans");
    await expect(cartes(page).locator("h2")).toHaveText(["Voyage immersif", "Éveil des tout-petits"]);
    await expect(question(page, "age")).toContainText("3 ans");
    // Retour aux expositions : l'âge ne s'y applique pas.
    await section(page, "expos").click();
    await expect(resume(page)).toHaveText("4 expositions");
  });
});

test.describe("Onglet Agenda : le programme du jour", () => {
  const jours = (page) => page.locator("#vue-agenda .bande-jours button");
  const seance = (page, titre) => page.locator("#vue-agenda .prog .seance", { hasText: titre });
  const heures = (carte) => carte.locator(".heures .puce-h");

  test("on choisit le jour ; chaque fiche montre ses horaires libres, comme au cinéma", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "plus", "Inclure les rencontres et visites guidées");
    await affichage(page, "agenda").click();
    // Bande des 60 prochains jours (tous les créneaux exportés), aujourd'hui choisi ; plus de colonne « Billets » ni « N horaires ».
    await expect(jours(page)).toHaveCount(60);
    await expect(jours(page).first()).toHaveAttribute("aria-pressed", "true");
    await expect(jours(page).first()).toContainText("Auj.");
    await expect(jours(page).nth(1)).toContainText("Dem.");
    // Le mois est écrit sur le premier jour et sur chaque 1er du mois.
    await expect(jours(page).first().locator(".mois")).toHaveText("déc.");
    await expect(jours(page).nth(1).locator(".mois")).toHaveCount(0);
    await expect(jours(page).nth(22)).toContainText("1");
    await expect(jours(page).nth(22).locator(".mois")).toHaveText("janv.");
    await expect(jours(page).nth(22)).toHaveAttribute("title", "vendredi 1 janv.");
    await expect(page.locator("#vue-agenda .quand")).toHaveCount(0);
    await expect(resume(page)).toHaveText("Jeudi 10 déc. : aucune fiche avec des places");
    // Complet aujourd'hui : rangé en bas, replié, avec son badge d'ouverture.
    const complets = page.locator("#vue-agenda details.complets");
    await expect(complets.locator("summary")).toHaveText("Complet ce jour-là (1)");
    await expect(complets).not.toHaveAttribute("open", "");
    await expect(complets.locator(".seance", { hasText: "Kandinsky en temps réel" })).toContainText("Ouvre aujourd'hui");

    // Demain : les horaires libres en boutons (le complet de 16h00 n'apparaît pas), « peu de places » en orange.
    await jours(page).nth(1).click();
    await expect(jours(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(resume(page)).toHaveText("Vendredi 11 déc. : 1 fiche avec des places");
    const kandinsky = seance(page, "Kandinsky en temps réel");
    await expect(heures(kandinsky)).toHaveText(["14h00", "15h00"]);
    await expect(heures(kandinsky).nth(1)).toHaveClass(/peu/);
    await expect(kandinsky.locator(".ou")).toHaveText("Centre Pompidou · 4e");

    // Samedi : billet à la journée (pas d'horaires) et rencontre d'un seul jour.
    await jours(page).nth(2).click();
    await expect(seance(page, "Kandinsky en temps réel").locator(".journee")).toContainText("Places disponibles");
    await expect(seance(page, "Conférence sur Monet")).toContainText("Ce jour seulement");
    // Lundi : tous les horaires libres, à faire défiler ; mardi : dernier jour de Monet.
    await jours(page).nth(4).click();
    await expect(heures(seance(page, "Kandinsky"))).toHaveCount(10);
    await jours(page).nth(5).click();
    await expect(seance(page, "Monet, les Nymphéas")).toContainText("Dernier jour");
  });

  test("toucher un horaire ouvre la fiche avec cet horaire choisi", async ({ page }) => {
    await ouvrir(page);
    await affichage(page, "agenda").click();
    await jours(page).nth(1).click();
    await heures(seance(page, "Kandinsky en temps réel")).filter({ hasText: "15h00" }).click();
    const fiche = page.locator("#fiche");
    await expect(fiche.getByRole("heading", { name: "Kandinsky en temps réel" })).toBeVisible();
    await expect(fiche.locator(".detail-jour .heure.choisie")).toHaveText("15h00");
    await expect(fiche.locator(".detail-titre")).toHaveText("vendredi 11 déc.");
  });

  test("activités enfants, favoris et « Seulement s'il reste des places »", async ({ page }) => {
    await ouvrir(page);
    await section(page, "enfants").click();
    await carteNommee(page, "Atelier modelage").getByRole("button", { name: "Favori" }).click();
    await affichage(page, "agenda").click();
    // Dimanche : horaire annoncé par l'agenda officiel, places à vérifier.
    await jours(page).nth(3).click();
    const atelier = seance(page, "Atelier modelage");
    await expect(heures(atelier)).toHaveText(["14h00"]);
    await expect(heures(atelier).first()).toHaveClass(/inc/);
    await expect(atelier).toContainText("Places à vérifier sur la billetterie");
    await page.getByLabel("Mes favoris seulement").check();
    await expect(page.locator("#vue-agenda .seance")).toHaveText([/Atelier modelage/]);
    await page.getByLabel("Mes favoris seulement").uncheck();
    await atelier.locator("h3").click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Atelier modelage" })).toBeVisible();
    await page.keyboard.press("Escape");

    // L'affichage Agenda est gardé quand on change de section ; sans places, ni complets ni « à vérifier ».
    await section(page, "expos").click();
    await expect(affichage(page, "agenda")).toHaveAttribute("aria-pressed", "true");
    await choisir(page, "quand", "Seulement s'il reste des places");
    await expect(page.locator("#vue-agenda details.complets")).toHaveCount(0);
  });

  test("le jour choisi dans « Quand ? » est celui de l'agenda", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "quand", "Demain");
    await affichage(page, "agenda").click();
    await expect(jours(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(seance(page, "Kandinsky en temps réel")).toBeVisible();
  });
});

test.describe("Nocturnes", () => {
  test("page « Nocturnes de la semaine » : jour par jour, les lieux ouverts après 19h", async ({ page }) => {
    await ouvrir(page);
    await page.getByRole("button", { name: "Nocturnes" }).click();
    const dlg = page.locator("#nocturnes");
    await expect(dlg.getByRole("heading", { name: "Nocturnes de la semaine" })).toBeVisible();
    const jours = dlg.locator(".jour-nocturne");
    await expect(jours).toHaveCount(7);
    await expect(jours.first().locator("h3")).toHaveText("Ce soir · jeudi 10 déc.");
    // Liste vérifiée sur le site du musée (champ « soirs » de l'export) : minuit écrit en toutes lettres.
    await expect(jours.first().locator(".lieu-nocturne")).toHaveText([/Centre Pompidou · 4e\s*jusqu'à minuit/]);
    const vendredi = jours.nth(1);
    await expect(vendredi.locator("h3")).toHaveText("Demain · vendredi 11 déc.");
    await expect(vendredi.locator(".lieu-nocturne")).toHaveText([/Maison européenne de la photographie · 4e\s*jusqu'à 21h30/]);
    // Fermeture à 19h00 tout juste : pas une nocturne. Rencontres et ateliers non plus.
    await expect(jours.nth(3)).not.toContainText("Grand Palais Immersif");
    // Horaires OpenStreetMap du lieu (« soirs ») : le samedi jusqu'à 22h.
    await expect(jours.nth(2).locator(".lieu-nocturne")).toHaveText([/Grand Palais Immersif · 12e\s*jusqu'à 22h00/]);
    await expect(dlg).not.toContainText("Conférence sur Monet");
    await expect(jours.nth(5)).toContainText("Musée de l'Orangerie");
    await expect(dlg).toContainText("sites des musées");
    await expect(dlg).toContainText("OpenStreetMap");
    // Un musée par ligne ; ses expositions apparaissent quand on le touche.
    await expect(vendredi.getByRole("button", { name: "Photographies du Nord" })).toBeHidden();
    await vendredi.locator(".lieu-nocturne").click();
    await vendredi.getByRole("button", { name: "Photographies du Nord" }).click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Photographies du Nord" })).toBeVisible();
  });

  test("badge « Nocturne » sur les cartes, dans l'agenda et dans la fiche", async ({ page }) => {
    await ouvrir(page);
    await expect(carteNommee(page, "Photographies du Nord").locator(".badge-nocturne")).toHaveText("Nocturne demain jusqu'à 21h30");
    await expect(carteNommee(page, "Monet, les Nymphéas").locator(".badge-nocturne")).toHaveText("Nocturne mar. jusqu'à 21h00");
    await expect(carteNommee(page, "Voyage immersif").locator(".badge-nocturne")).toHaveText("Nocturne sam. jusqu'à 22h00");
    await expect(carteNommee(page, "Kandinsky en temps réel").locator(".badge-nocturne")).toHaveText("Nocturne ce soir jusqu'à minuit");
    await affichage(page, "agenda").click();
    await page.locator("#vue-agenda .bande-jours button").nth(5).click();
    await expect(page.locator("#vue-agenda .seance", { hasText: "Monet" }).locator(".badge-nocturne")).toHaveText("Nocturne jusqu'à 21h00");
    await page.locator("#vue-agenda .seance", { hasText: "Monet" }).locator("h3").click();
    await expect(page.locator("#fiche .essentiel")).toContainText("Nocturne mardi 15 déc. jusqu'à 21h00");
  });
});

test.describe("Onglet Carte", () => {
  test("regroupe les fiches par lieu et ouvre une fiche depuis une bulle", async ({ page }) => {
    await ouvrir(page);
    await choisir(page, "plus", "Inclure les rencontres et visites guidées");
    await affichage(page, "carte").click();
    await expect(resume(page)).toHaveText("4 lieux · 5 fiches");
    await expect(page.locator("#btn-tri")).toBeHidden(); // pas d'ordre sur une carte
    const marqueurs = page.locator(".marqueur");
    await expect(marqueurs).toHaveCount(4);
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

test("aucune erreur JavaScript pendant un tour des sections, affichages et questions", async ({ page }) => {
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await ouvrir(page);
  for (const s of ["enfants", "favoris", "expos"]) {
    await section(page, s).click();
    await expect(section(page, s)).toHaveAttribute("aria-pressed", "true");
    for (const a of ["carte", "agenda", "liste"]) {
      await affichage(page, a).click();
      await expect(affichage(page, a)).toHaveAttribute("aria-pressed", "true");
    }
  }
  for (const q of ["quand", "prix", "ou", "theme", "plus"]) {
    await question(page, q).click();
    await expect(feuille(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(feuille(page)).toBeHidden();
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
      // Au moins 4 fiches visibles d'un coup, une fois arrivé à la liste (sous les idées).
      await page.locator("#titre-liste").evaluate((t) => window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY));
      for (let i = 0; i < 4; i++) await expect(cartes(page).nth(i)).toBeInViewport();
    } else {
      await expect(liste).not.toHaveClass(/compacte/);
    }
    await bouton.click();
    await expect(liste).toHaveClass(telephone ? /^(?!.*compacte)/ : /compacte/);
    await page.reload();
    await expect(liste).toHaveClass(telephone ? /^(?!.*compacte)/ : /compacte/);
  });

  test("icônes dessinées : pas d'emoji dans les questions", async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator(".questions svg").first()).toBeVisible();
    const texte = await page.locator(".questions").innerText();
    expect(texte).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  test("style « Musée » : en-tête clair, titres à empattements, touches bordeaux", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await ouvrir(page);
    const style = (sel, prop) => page.locator(sel).first().evaluate((e, p) => getComputedStyle(e)[p], prop);
    expect(await style(".entete", "backgroundColor")).toBe("rgb(250, 247, 242)");
    expect(await style("h1", "color")).toBe("rgb(91, 26, 38)");
    await expect(page.locator("h1 em")).toHaveText("Paris");
    for (const sel of ["h1", "#vue-liste .carte h2", ".rangee h2", "#titre-liste"]) expect(await style(sel, "fontFamily")).toMatch(/serif/);
    expect(await style("body", "fontFamily")).not.toMatch(/Georgia/);
    expect(await style('.sections button[aria-pressed="true"]', "borderBottomColor")).toBe("rgb(122, 31, 46)");
    await question(page, "prix").click();
    await feuille(page).getByLabel("Gratuit seulement", { exact: true }).check();
    await feuille(page).locator(".feuille-voir").click();
    expect(await style(".q.on", "backgroundColor")).toBe("rgb(122, 31, 46)");
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#faf7f2");
  });

  test("icône « Cadre doré » : cadre or, fond bordeaux, sur crème", async ({ page }) => {
    await ouvrir(page);
    // L'icône adaptative d'Android est réduite (marge de 12 %) pour tenir dans le rond.
    for (const [nom, cadre, dedans] of [["apple-touch-icon.png", 0.165, 0.3], ["icon-512.png", 0.165, 0.3], ["icon-maskable-512.png", 0.242, 0.33]]) {
      const pixels = await page.evaluate(async ([src, cadre, dedans]) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0);
        const lire = (x, y) => Array.from(ctx.getImageData(Math.round(x * img.width), Math.round(y * img.height), 1, 1).data).slice(0, 3);
        return { coin: lire(0.5, 0.06), cadre: lire(0.5, cadre), dedans: lire(dedans, dedans) };
      }, ["icons/" + nom, cadre, dedans]);
      const proche = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 12);
      expect(proche(pixels.coin, [250, 247, 242]), nom + " fond crème").toBe(true);
      expect(proche(pixels.cadre, [201, 162, 74]), nom + " cadre doré").toBe(true);
      expect(proche(pixels.dedans, [122, 31, 46]), nom + " centre bordeaux").toBe(true);
    }
  });

  test("toujours le fond crème, même si le téléphone est en mode sombre", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await ouvrir(page);
    const fond = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(fond).toBe("rgb(250, 247, 242)");
    expect(await page.locator(".entete").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(250, 247, 242)");
    expect(await cartes(page).first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(255, 255, 255)");
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#faf7f2");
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
      .toHaveAttribute("href", /dates=20261211T100000%2F20261211T213000/);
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

test.describe("Lisibilité : horaires, prix, bouton Réserver", () => {
  test("horaires en langage courant : aujourd'hui, demain, jour de la semaine, puis date", async ({ page }) => {
    await ouvrir(page);
    await expect(carteNommee(page, "Kandinsky en temps réel").locator(".statut")).toHaveText("Demain à 14h00");
    await expect(carteNommee(page, "Voyage immersif").locator(".statut")).toHaveText("Dimanche à 10h00");
    const textes = await page.evaluate(() => {
      const now = "2026-12-10T10:00";
      return ["2026-12-10T10:40", "2026-12-10T15:30", "2026-12-11T09:00", "2026-12-16T10:30", "2026-12-17T10:30"]
        .map((d) => quandTexte(d, now));
    });
    expect(textes).toEqual(["dans 40 min (10h40)", "aujourd'hui à 15h30", "demain à 09h00", "mercredi à 10h30", "jeu. 17 déc. à 10h30"]);
  });

  test("prix sur les cartes : plein tarif, fourchette, gratuit", async ({ page }) => {
    await ouvrir(page);
    await expect(carteNommee(page, "Monet, les Nymphéas").locator(".prix-carte")).toHaveText("12,50 €");
    await expect(carteNommee(page, "Voyage immersif").locator(".prix-carte")).toHaveText("10 à 13 €");
    await expect(carteNommee(page, "Kandinsky en temps réel").locator(".prix-carte")).toHaveCount(0);
    const prix = await page.evaluate(() => [
      "De 0 à 14 euros.", "De 0 à 12,50 euros.", "Plein tarif adulte : 7 €\nTarif réduit adulte : 5 €", "Tarif plein: 7€\nTarif réduit: 5€",
      "15 € | 12 €", "Jusqu’à 13 euros", "Billet d'entrée + 7€ par participant", "Billetterie bientôt disponible.", "",
    ].map((t) => prixCourt({ prixDetail: t })));
    expect(prix).toEqual(["14 €", "12,50 €", "7 €", "7 €", "15 €", "13 €", null, null, null]);
  });

  test("fiche : le bouton Réserver reste visible en bas pendant qu'on fait défiler", async ({ page }) => {
    await ouvrir(page);
    await carteNommee(page, "Kandinsky en temps réel").locator("h2").click();
    const fiche = page.locator("#fiche");
    const barre = fiche.locator(".barre-reserver");
    await expect(barre.getByRole("link", { name: "Réserver" })).toBeInViewport();
    await fiche.locator(".infos-pratiques").scrollIntoViewIfNeeded();
    await expect(barre.getByRole("link", { name: "Réserver" })).toBeInViewport();
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    await expect(fiche.locator(".barre-reserver")).toContainText("12,50 €");
  });
});

test.describe("Accueil « Idées »", () => {
  const idees = (page) => page.locator("#idees");
  const rangee = (page, titre) => idees(page).locator(".rangee").filter({ has: page.getByRole("heading", { name: titre }) });

  test("sans filtre : des rangées d'idées au-dessus de la liste complète", async ({ page }) => {
    await ouvrir(page);
    await expect(idees(page)).toBeVisible();
    await expect(idees(page).locator(".rangee h2")).toHaveText([
      "Ferment bientôt", "Des places ce week-end", "Gratuites", "Les mieux notées", "Viennent d'ouvrir"]);
    await expect(rangee(page, "Ferment bientôt").locator(".mini h3")).toHaveText(["Monet, les Nymphéas"]);
    await expect(rangee(page, "Ferment bientôt").locator(".mini .mini-info")).toHaveText(["Ferme dans 5 j"]);
    await expect(rangee(page, "Des places ce week-end").locator(".mini h3")).toHaveText(["Kandinsky en temps réel"]);
    await expect(rangee(page, "Gratuites").locator(".mini h3")).toHaveText(["Photographies du Nord"]);
    await expect(rangee(page, "Les mieux notées").locator(".mini .mini-info")).toHaveText(["Télérama ★★★★☆"]);
    await expect(rangee(page, "Viennent d'ouvrir").locator(".mini h3")).toHaveText(["Kandinsky en temps réel"]);
    await expect(page.locator("#titre-liste")).toHaveText("Toutes les expositions");
    await expect(resume(page)).toHaveText("4 expositions");

    // Une idée touchée ouvre sa fiche.
    await rangee(page, "Gratuites").locator(".mini").click();
    await expect(page.locator("#fiche").getByRole("heading", { name: "Photographies du Nord" })).toBeVisible();
  });

  test("« Tout voir » applique le filtre correspondant ; les idées disparaissent pendant une recherche", async ({ page }) => {
    await ouvrir(page);
    await rangee(page, "Des places ce week-end").getByRole("button", { name: "Tout voir" }).click();
    await expect(idees(page)).toBeHidden();
    await expect(question(page, "quand")).toContainText("Ce week-end · places libres");
    await expect(cartes(page).locator("h2")).toHaveText(["Kandinsky en temps réel"]);
    await page.getByRole("button", { name: "Tout effacer" }).click();
    await expect(idees(page)).toBeVisible();

    await rangee(page, "Gratuites").getByRole("button", { name: "Tout voir" }).click();
    await expect(question(page, "prix")).toContainText("Gratuit");
    await page.getByRole("button", { name: "Tout effacer" }).click();

    await rangee(page, "Les mieux notées").getByRole("button", { name: "Tout voir" }).click();
    await expect(page.locator("#btn-tri")).toHaveText("Mieux notées par la presse");
    await expect(cartes(page).first().locator("h2")).toHaveText("Photographies du Nord");

    await page.locator("#q").fill("monet");
    await expect(idees(page)).toBeHidden();
    await expect(page.locator("#titre-liste")).toBeHidden();
  });

  test("section Enfants : ses propres idées ; pas d'idées dans Mes favoris ni sur la carte", async ({ page }) => {
    await ouvrir(page);
    await section(page, "enfants").click();
    await expect(idees(page).locator(".rangee h2")).toHaveText(["Ce week-end", "Gratuites"]);
    await expect(rangee(page, "Ce week-end").locator(".mini h3")).toHaveText(["Voyage immersif", "Atelier modelage"]);
    await expect(page.locator("#titre-liste")).toHaveText("Toutes les activités");
    await affichage(page, "carte").click();
    await expect(idees(page)).toBeHidden();
    await affichage(page, "liste").click();
    await section(page, "favoris").click();
    await expect(idees(page)).toBeHidden();
  });
});

test.describe("Favoris : partager sa liste et la retrouver sur tous ses appareils", () => {
  test("« Partager ma liste » : le lien ouvre la liste reçue, qu'on peut ajouter à ses favoris", async ({ page, browser }) => {
    await ouvrir(page);
    await carteNommee(page, "Photographies du Nord").getByRole("button", { name: "Favori" }).click();
    await carteNommee(page, "Monet, les Nymphéas").getByRole("button", { name: "À voir" }).click();
    await section(page, "favoris").click();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      navigator.clipboard.writeText = async (t) => { window.copie = t; };
    });
    await page.getByRole("button", { name: "Partager ma liste" }).click();
    await expect(page.locator("#message")).toHaveText("Lien de votre liste copié : collez-le dans un message.");
    const lien = await page.evaluate(() => window.copie.split("\n").pop());
    expect(lien).toMatch(/#liste=/);

    // Quelqu'un d'autre ouvre le lien.
    const autre = await browser.newPage();
    await autre.clock.setFixedTime(MAINTENANT);
    await autre.route("**/data/expos.json*", (route) => route.fulfill({ path: DONNEES }));
    await autre.goto(lien.replace(/^https?:\/\/[^/]+/, ""));
    await expect(autre.locator("#bandeau-liste")).toContainText("Liste partagée : 2 expositions");
    await expect(autre.locator("#vue-liste .carte h2")).toHaveText(["Monet, les Nymphéas", "Photographies du Nord"]);
    await autre.getByRole("button", { name: "Tout ajouter à mes favoris" }).click();
    await expect(autre.locator("#bandeau-liste")).toBeHidden();
    await expect(autre.locator("#resume")).toHaveText("2 favoris");
    await autre.close();
  });

  test("synchronisation : un favori ajouté sur le téléphone apparaît sur l'ordinateur", async ({ browser }) => {
    // Serveur des favoris simulé, commun aux deux appareils (même personne connectée).
    let serveur = {};
    const appareil = async () => {
      const ctx = await browser.newContext({ serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" });
      const page = await ctx.newPage();
      await page.route("**/api/favoris", async (route) => {
        const req = route.request();
        if (req.method() === "PUT") {
          for (const [id, e] of Object.entries(req.postDataJSON().entrees)) if (!serveur[id] || e.t > serveur[id].t) serveur[id] = e;
        }
        await route.fulfill({ json: { entrees: serveur } });
      });
      await ouvrir(page);
      return { ctx, page };
    };
    const telephone = await appareil();
    await section(telephone.page, "favoris").click();
    await expect(telephone.page.locator("#etat-synchro")).toHaveText("Synchronisés sur tous vos appareils");
    await section(telephone.page, "expos").click();
    await carteNommee(telephone.page, "Photographies du Nord").getByRole("button", { name: "Favori" }).click();
    await expect.poll(() => serveur["t:photo"]?.favori).toBe(true);

    const ordinateur = await appareil();
    await section(ordinateur.page, "favoris").click();
    await expect(ordinateur.page.locator("#resume")).toHaveText("1 favori");
    // Retiré sur l'ordinateur : retiré aussi sur le téléphone à son retour dans l'application.
    await ordinateur.page.locator("#vue-liste .carte").getByRole("button", { name: "Favori" }).click();
    await expect.poll(() => serveur["t:photo"]?.favori).toBe(false);
    await telephone.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await section(telephone.page, "favoris").click();
    await expect(telephone.page.locator("#resume")).toContainText("0 favori");
    await telephone.ctx.close();
    await ordinateur.ctx.close();
  });

  test("sans serveur de synchronisation : favoris gardés sur l'appareil", async ({ page }) => {
    await ouvrir(page);
    await section(page, "favoris").click();
    await expect(page.locator("#etat-synchro")).toHaveText("Gardés sur cet appareil");
  });
});

test.describe("Mises à jour", () => {
  test("application restée ouverte en arrière-plan : rechargée au retour si elle date de plus d'une heure", async ({ page }) => {
    await ouvrir(page);
    await page.evaluate(() => { window.__ancienne = true; });
    const retour = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    // Retour au bout de 20 minutes : rien ne change.
    await page.clock.setFixedTime(new Date(MAINTENANT.getTime() + 20 * 60000));
    await retour();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__ancienne)).toBe(true);
    // Fiche ouverte : on ne recharge pas sous les yeux de la personne.
    await page.clock.setFixedTime(new Date(MAINTENANT.getTime() + 3 * 3600000));
    await carteNommee(page, "Monet, les Nymphéas").locator("h2").click();
    await retour();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__ancienne)).toBe(true);
    await page.locator("#fiche").getByRole("button", { name: "Fermer" }).click();
    // Retour 3 heures plus tard : nouvelle version du site et données du jour rechargées.
    await Promise.all([page.waitForEvent("load"), retour()]);
    expect(await page.evaluate(() => window.__ancienne)).toBeUndefined();
    await expect(resume(page)).toHaveText("4 expositions");
  });
});
