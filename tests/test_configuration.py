"""Configuration Cloudflare (wrangler.jsonc) : le site publié est bien le dossier site/,
et les constructions de prévisualisation (`wrangler preview`, lancées par Cloudflare sur les branches
autres que main) disposent du bloc `previews` qu'elles exigent."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent


def lire_jsonc(chemin: Path) -> dict:
    texte = chemin.read_text(encoding="utf-8")
    texte = re.sub(r"^\s*//.*$", "", texte, flags=re.M)  # commentaires sur leur propre ligne
    return json.loads(texte)


class ConfigurationCloudflare(unittest.TestCase):
    def setUp(self):
        self.config = lire_jsonc(RACINE / "wrangler.jsonc")

    def test_publie_le_dossier_site(self):
        self.assertEqual(self.config["name"], "expo")
        self.assertEqual(self.config["assets"]["directory"], "./site")
        self.assertTrue((RACINE / "site" / "index.html").exists())

    def test_previsualisations_autorisees(self):
        self.assertIn("previews", self.config)
        self.assertIsInstance(self.config["previews"], dict)

    def test_serveur_des_favoris(self):
        # Seules les adresses /api/… passent par le petit serveur (worker/index.mjs) ; le reste est servi tel quel.
        self.assertEqual(self.config["main"], "worker/index.mjs")
        self.assertTrue((RACINE / "worker" / "index.mjs").exists())
        self.assertEqual(self.config["assets"]["binding"], "ASSETS")
        self.assertEqual(self.config["assets"]["run_worker_first"], ["/api/*"])
        # Stockage gratuit créé au déploiement (Durable Object SQLite) : aucun identifiant à créer à la main.
        liaison = self.config["durable_objects"]["bindings"][0]
        self.assertEqual((liaison["name"], liaison["class_name"]), ("FAVORIS", "Favoris"))
        self.assertIn("Favoris", self.config["migrations"][0]["new_sqlite_classes"])
        # Réglages Cloudflare Access (non secrets) : vides tant que la synchronisation n'est pas activée.
        for cle in ("ACCESS_EQUIPE", "ACCESS_AUD", "ACCESS_SERVICE"):
            self.assertIn(cle, self.config["vars"])
        self.assertNotIn("keep_vars", self.config)



class ConfigurationBilletteries(unittest.TestCase):
    """Chaque boutique See Tickets a les champs dont le lecteur a besoin, et vise un lieu de la liste blanche."""

    def test_boutiques_see_tickets(self):
        config = json.loads((RACINE / "config" / "billetteries.json").read_text(encoding="utf-8"))
        lieux = [l.lower() for l in json.loads((RACINE / "config" / "lieux.json").read_text(encoding="utf-8"))["lieux"]]
        noms = set()
        for b in config["seetickets"]:
            for champ in ("nom", "base", "site", "lieu", "actif"):
                self.assertIn(champ, b, b.get("nom"))
            self.assertTrue(b["base"].startswith("https://"), b["nom"])
            self.assertTrue(any(l in b["lieu"].lower() for l in lieux), b["lieu"])
            noms.add(b["nom"])
        self.assertTrue({"Musée d'Orsay", "Musée de l'Orangerie", "Musée de l'Air et de l'Espace"} <= noms)

    def test_boutiques_secutix(self):
        config = json.loads((RACINE / "config" / "billetteries.json").read_text(encoding="utf-8"))
        noms = set()
        for b in config["secutix"]:
            for champ in ("nom", "base", "catalogue", "lieu", "actif"):
                self.assertIn(champ, b, b.get("nom"))
            self.assertTrue(b["base"].startswith("https://"), b["nom"])
            self.assertIsInstance(b.get("exclure", []), list, b["nom"])
            noms.add(b["nom"])
        self.assertTrue({"Musée Picasso", "Institut du Monde Arabe", "Musée de la Marine"} <= noms)
        marine = next(b for b in config["secutix"] if b["nom"] == "Musée de la Marine")
        # Les sites hors Paris du musée (Brest, Port-Louis, Toulon, Rochefort) sont écartés.
        for ville in ("Brest", "Port-Louis", "Toulon", "Rochefort"):
            self.assertTrue(any(ville.lower() in m.lower() for m in marine["exclure"]), ville)

    def test_billetteries_tickeasy_avec_bouton(self):
        # Tickeasy n'affiche les dates qu'après mise au panier : pas de lecture, bouton « Voir les créneaux ».
        config = json.loads((RACINE / "config" / "billetteries.json").read_text(encoding="utf-8"))
        lieux = {r["lieu"] for r in config["sans_lecture"]}
        for lieu in ("musee rodin", "chasse et de la nature", "musee de montmartre", "egouts"):
            self.assertIn(lieu, lieux)

class ConfigurationCritiques(unittest.TestCase):
    def test_telerama(self):
        config = json.loads((RACINE / "config" / "critiques.json").read_text(encoding="utf-8"))
        t = config["telerama"]
        self.assertTrue(t["actif"])
        self.assertEqual(t["base"], "https://www.telerama.fr")
        self.assertGreaterEqual(t["pause"], 10)  # délai demandé par le robots.txt de Télérama
        self.assertTrue(t["listes"])

    def test_memo_suivi_par_la_synchro(self):
        # La synchro quotidienne commite la mémoire des critiques lues, sinon elles seraient relues chaque jour.
        self.assertIn("data/critiques.json", (RACINE / ".github" / "workflows" / "sync.yml").read_text(encoding="utf-8"))
        self.assertIsInstance(json.loads((RACINE / "data" / "critiques.json").read_text(encoding="utf-8")), dict)

if __name__ == "__main__":
    unittest.main()


class ConfigurationLieux(unittest.TestCase):
    """Thème par défaut des lieux (fiches sans thème reconnu) : chaque motif vise un lieu de la liste blanche
    et ne donne que des thèmes connus de l'application."""

    THEMES = {"Art contemporain", "Photo", "Peinture", "Sculpture", "Histoire", "Sciences", "Design", "Mode",
              "Architecture", "Immersif", "Street-art", "Musique", "Arts du monde"}

    def test_themes_par_lieu(self):
        from expo_sync.model import fold
        config = json.loads((RACINE / "config" / "lieux.json").read_text(encoding="utf-8"))
        lieux = [fold(l) for l in config["lieux"]]
        themes = {k: v for k, v in config["themes"].items() if not k.startswith("_")}
        for lieu in ("orsay", "orangerie", "bourdelle", "zadkine", "philharmonie", "arts decoratifs", "air et de l'espace",
                     "museum", "monde arabe", "bourse de commerce", "palais de tokyo", "jeu de paume", "carnavalet"):
            self.assertIn(lieu, themes, lieu)
        for motif, valeurs in themes.items():
            self.assertEqual(motif, fold(motif), "motif en minuscules sans accents")
            self.assertTrue(any(motif in l or l in motif for l in lieux), f"{motif} : aucun lieu de la liste blanche")
            self.assertTrue(valeurs and set(valeurs) <= self.THEMES, motif)
