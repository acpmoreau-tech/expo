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

if __name__ == "__main__":
    unittest.main()
