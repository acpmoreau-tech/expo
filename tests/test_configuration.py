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


if __name__ == "__main__":
    unittest.main()
