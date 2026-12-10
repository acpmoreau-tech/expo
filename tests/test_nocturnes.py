"""Nocturnes (soirs où un musée ferme après 19h) : liste vérifiée sur les sites des musées
(`config/nocturnes.json`) complétée par les horaires d'OpenStreetMap (`opening_hours`).

Aucun accès réseau : la réponse d'OpenStreetMap (Overpass) est simulée.
"""

from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest import mock

from expo_sync import http, nocturnes
from expo_sync.model import PARIS, Item

RACINE = Path(__file__).resolve().parent.parent
AUJOURDHUI = date(2026, 12, 10)  # un jeudi


def _expo(id_, lieu, **kw) -> Item:
    kw.setdefault("debut", date(2026, 9, 1))
    kw.setdefault("fin", date(2027, 3, 1))
    return Item(id=id_, titre=kw.pop("titre", f"Exposition {id_}"), type=kw.pop("type", "Exposition"), lieu=lieu, **kw)


def _ouv(d: date, debut: str, fin: str):
    h1, m1 = map(int, debut.split(":"))
    h2, m2 = map(int, fin.split(":"))
    return (datetime(d.year, d.month, d.day, h1, m1, tzinfo=PARIS), datetime(d.year, d.month, d.day, h2, m2, tzinfo=PARIS))


REGLES = {
    "sans_nocturne": ["12-24", "12-25", "12-31", "01-01", "05-01"],
    "lieux": [
        {"nom": "Musée d'Orsay", "lieu": "musee d'orsay", "soirs": [{"jour": "jeudi", "jusqu_a": "21:45"}],
         "source": "https://www.musee-orsay.fr/", "verifie": "2026-12-10"},
        {"nom": "Palais de Tokyo", "lieu": "palais de tokyo", "soirs": [{"jour": "jeudi", "jusqu_a": "24:00"}],
         "source": "https://palaisdetokyo.com/", "verifie": "2026-12-10"},
        {"nom": "Bourse de Commerce", "lieu": "bourse de commerce",
         "soirs": [{"jour": "vendredi", "jusqu_a": "21:00"}, {"jour": "samedi", "jusqu_a": "21:00", "rang": 1}],
         "source": "https://www.pinaultcollection.com/", "verifie": "2026-12-10"},
        {"nom": "Musée de la Chasse et de la Nature", "lieu": "chasse et de la nature",
         "soirs": [{"jour": "mercredi", "jusqu_a": "21:30", "sauf_mois": [1]}],
         "source": "https://www.chassenature.org/", "verifie": "2026-12-10"},
        {"nom": "Musée d'Art Moderne de Paris", "lieu": "musee d'art moderne de paris", "temporaires": True,
         "soirs": [{"jour": "jeudi", "jusqu_a": "21:30"}], "source": "https://www.mam.paris.fr/", "verifie": "2026-12-10"},
    ],
}


def soirs(it: Item) -> dict[str, str]:
    return {j: fin for j, fin, _ in it.soirs}


class LectureOpeningHours(unittest.TestCase):
    """Horaires OpenStreetMap → heure de fermeture des soirs après 19h, par jour (0 = lundi)."""

    def test_nocturne_du_jeudi(self):
        self.assertEqual(nocturnes.soirs_osm("Tu-Su 09:30-18:00; Th 09:30-21:45"), {3: "21:45"})

    def test_tous_les_jours(self):
        self.assertEqual(nocturnes.soirs_osm("Mo-Su 10:00-19:30"), {j: "19:30" for j in range(7)})

    def test_jours_qui_bouclent_et_minuit(self):
        self.assertEqual(nocturnes.soirs_osm("We-Mo 12:00-22:00; Th 12:00-24:00"),
                         {0: "22:00", 2: "22:00", 3: "24:00", 4: "22:00", 5: "22:00", 6: "22:00"})

    def test_apres_minuit(self):
        self.assertEqual(nocturnes.soirs_osm("Fr 18:00-01:00"), {4: "25:00"})

    def test_plusieurs_plages_et_listes(self):
        self.assertEqual(nocturnes.soirs_osm("Mo,We 10:00-12:00,14:00-20:00"), {0: "20:00", 2: "20:00"})

    def test_pas_de_nocturne_ou_jour_ferme(self):
        self.assertEqual(nocturnes.soirs_osm("Tu-Su 10:00-18:00; PH off"), {})
        self.assertEqual(nocturnes.soirs_osm("Mo-Su 10:00-21:00; Th off"), {j: "21:00" for j in (0, 1, 2, 4, 5, 6)})
        self.assertEqual(nocturnes.soirs_osm("24/7"), {})

    def test_regles_occasionnelles_ignorees(self):
        # « premier mercredi du mois » : pas une nocturne de chaque semaine.
        self.assertEqual(nocturnes.soirs_osm("Tu-Su 10:00-18:00; We[1] 10:00-22:00"), {})

    def test_horaires_saisonniers_ou_incompris_non_utilises(self):
        for texte in ("Apr-Sep Tu-Su 10:00-21:00", "Mo-Su 10:00-sunset", "2026 Dec 24 off", "", "fermé"):
            self.assertIsNone(nocturnes.soirs_osm(texte), texte)


class Calcul(unittest.TestCase):
    def calculer(self, items, lieux_osm=()):
        nocturnes.calculer(items, REGLES, list(lieux_osm), AUJOURDHUI)
        return items

    def test_nocturne_hebdomadaire_sauf_veilles_de_fete(self):
        it, = self.calculer([_expo("o", "Musée d'Orsay", fin=date(2027, 1, 20))])
        # Jeudis entre aujourd'hui et la fin de l'exposition, sauf 24 et 31 décembre.
        self.assertEqual(soirs(it), {"2026-12-10": "2026-12-10T21:45", "2026-12-17": "2026-12-17T21:45",
                                     "2027-01-07": "2027-01-07T21:45", "2027-01-14": "2027-01-14T21:45"})
        self.assertEqual({s for _, _, s in it.soirs}, {"musee"})

    def test_soixante_jours_au_plus_et_debut_de_l_exposition(self):
        it, = self.calculer([_expo("o", "Musée d'Orsay", debut=date(2026, 12, 15), fin=date(2027, 12, 31))])
        jours = sorted(soirs(it))
        self.assertEqual(jours[0], "2026-12-17")
        self.assertLessEqual(jours[-1], "2027-02-08")

    def test_minuit(self):
        it, = self.calculer([_expo("t", "Palais de Tokyo", fin=date(2026, 12, 12))])
        self.assertEqual(soirs(it), {"2026-12-10": "2026-12-11T00:00"})

    def test_premier_samedi_du_mois(self):
        it, = self.calculer([_expo("b", "Bourse de commerce - Pinault Collection", fin=date(2027, 1, 10))])
        self.assertEqual(sorted(soirs(it)), ["2026-12-11", "2026-12-18", "2027-01-02", "2027-01-08"])

    def test_mois_sans_nocturne(self):
        it, = self.calculer([_expo("c", "Musée de la Chasse et de la Nature", fin=date(2027, 1, 20))])
        self.assertEqual(sorted(soirs(it)), ["2026-12-16", "2026-12-23", "2026-12-30"])

    def test_jours_d_ouverture_de_l_open_data_respectes(self):
        # L'open data donne les jours d'ouverture de cette exposition : pas de nocturne un jour où elle est fermée.
        it, = self.calculer([_expo("o", "Musée d'Orsay", fin=date(2026, 12, 20),
                                   ouvertures=[_ouv(date(2026, 12, 10), "09:30", "18:00")])])
        self.assertEqual(soirs(it), {"2026-12-10": "2026-12-10T21:45"})

    def test_expositions_seulement(self):
        evenement, = self.calculer([_expo("e", "Musée d'Orsay", type="Événement")])
        atelier, = self.calculer([_expo("a", "Musée d'Orsay", type="Atelier enfants")])
        self.assertEqual((evenement.soirs, atelier.soirs), ([], []))

    def test_expositions_temporaires_seulement_si_le_musee_le_precise(self):
        collection, temporaire = self.calculer([
            _expo("p", "Musée d'Art Moderne de Paris", titre="Collection permanente"),
            _expo("x", "Musée d'Art Moderne de Paris", titre="Simone Fattal")])
        self.assertEqual(collection.soirs, [])
        self.assertTrue(temporaire.soirs)

    def test_openstreetmap_pour_les_lieux_hors_liste(self):
        osm = [{"nom": "Musée Marmottan Monet", "lat": 48.8594, "lon": 2.2676, "soirs": {"3": "21:00"}},
               {"nom": "Musée d'Orsay", "lat": 48.86, "lon": 2.3266, "soirs": {"1": "23:00"}}]
        marmottan, loin, orsay = self.calculer([
            _expo("m", "Musée Marmottan Monet", lat=48.8595, lon=2.2678, fin=date(2026, 12, 20)),
            _expo("l", "Musée Marmottan Monet", lat=48.87, lon=2.30, fin=date(2026, 12, 20)),  # à 3 km : un autre lieu
            _expo("o", "Musée d'Orsay", lat=48.86, lon=2.3266, fin=date(2026, 12, 20))], osm)
        self.assertEqual(soirs(marmottan), {"2026-12-10": "2026-12-10T21:00", "2026-12-17": "2026-12-17T21:00"})
        self.assertEqual({s for _, _, s in marmottan.soirs}, {"osm"})
        self.assertEqual(loin.soirs, [])
        # La liste vérifiée sur le site du musée l'emporte sur OpenStreetMap.
        self.assertEqual(sorted(soirs(orsay)), ["2026-12-10", "2026-12-17"])

    def test_openstreetmap_nom_different_tout_pres(self):
        osm = [{"nom": "Fondation Pernod", "lat": 48.8600, "lon": 2.3500, "soirs": {"4": "22:00"}}]
        voisin, meme_batiment = self.calculer([
            _expo("v", "Galerie Lumière", lat=48.8606, lon=2.3500, fin=date(2026, 12, 12)),  # 70 m, autre nom
            _expo("m", "Espace Ricard", lat=48.86002, lon=2.35002, fin=date(2026, 12, 12))], osm)
        self.assertEqual(voisin.soirs, [])
        self.assertEqual(soirs(meme_batiment), {"2026-12-11": "2026-12-11T22:00"})


class LectureOpenStreetMap(unittest.TestCase):
    def setUp(self):
        self.dossier = Path(tempfile.mkdtemp(prefix="osm-test-"))
        self.addCleanup(shutil.rmtree, self.dossier)
        self.cache = self.dossier / "osm_horaires.json"
        self.requetes = []

    def _repondre(self, url, **kw):
        self.requetes.append((url, kw))
        return json.dumps({"elements": [
            {"type": "node", "lat": 48.8594, "lon": 2.2676,
             "tags": {"name": "Musée Marmottan Monet", "tourism": "museum", "opening_hours": "Tu-Su 10:00-18:00; Th 10:00-21:00"}},
            {"type": "way", "center": {"lat": 48.85, "lon": 2.35},
             "tags": {"name": "Musée sans nocturne", "tourism": "museum", "opening_hours": "Tu-Su 10:00-18:00"}},
            {"type": "way", "center": {"lat": 48.84, "lon": 2.34},
             "tags": {"name": "Horaires saisonniers", "tourism": "museum", "opening_hours": "Apr-Sep Mo-Su 10:00-22:00"}},
            {"type": "relation", "center": {"lat": 48.83, "lon": 2.33},
             "tags": {"tourism": "gallery", "opening_hours": "Fr 10:00-22:00"}},
        ]}).encode()

    def test_lit_overpass_et_garde_les_lieux_a_nocturne(self):
        with mock.patch.object(http, "request", self._repondre):
            lieux, erreur = nocturnes.lire_osm({"url": "https://overpass.test/api/interpreter"}, self.cache, AUJOURDHUI)
        self.assertIsNone(erreur)
        self.assertEqual(lieux, [{"nom": "Musée Marmottan Monet", "lat": 48.8594, "lon": 2.2676, "soirs": {"3": "21:00"}},
                                 {"nom": "", "lat": 48.83, "lon": 2.33, "soirs": {"4": "22:00"}}])
        url, kw = self.requetes[0]
        self.assertEqual(url, "https://overpass.test/api/interpreter")
        self.assertIn("opening_hours", kw["params"]["data"])
        self.assertEqual(json.loads(self.cache.read_text())["lieux"], lieux)

    def test_overpass_indisponible_garde_la_derniere_lecture(self):
        self.cache.write_text(json.dumps({"lu": "2026-12-01", "lieux": [{"nom": "X", "lat": 1, "lon": 2, "soirs": {"0": "22:00"}}]}))
        with mock.patch.object(http, "request", side_effect=RuntimeError("HTTP 504")):
            lieux, erreur = nocturnes.lire_osm({"url": "https://overpass.test/api/interpreter"}, self.cache, AUJOURDHUI)
        self.assertEqual(lieux[0]["nom"], "X")
        self.assertIn("HTTP 504", erreur)

    def test_hors_ligne_lit_seulement_la_derniere_lecture(self):
        self.cache.write_text(json.dumps({"lu": "2026-12-01", "lieux": []}))
        with mock.patch.object(http, "request", side_effect=AssertionError("aucune requête attendue")):
            lieux, erreur = nocturnes.lire_osm({"url": "https://overpass.test/api/interpreter"}, self.cache, AUJOURDHUI,
                                               en_ligne=False)
        self.assertEqual((lieux, erreur), ([], None))


class ConfigurationNocturnes(unittest.TestCase):
    """La liste du dépôt : chaque lieu a une source officielle, une date de vérification et des soirs lisibles."""

    def test_liste_verifiee(self):
        config = json.loads((RACINE / "config" / "nocturnes.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(config["lieux"]), 20)
        for l in config["lieux"]:
            self.assertTrue(l["source"].startswith("https://"), l["nom"])
            date.fromisoformat(l["verifie"])
            self.assertEqual(l["lieu"], nocturnes.fold(l["lieu"]), l["nom"])  # motif en minuscules sans accents
            for s in l["soirs"]:
                self.assertIn(s["jour"], nocturnes.JOURS, l["nom"])
                self.assertRegex(s["jusqu_a"], r"^\d\d:\d\d$")
                self.assertGreater(s["jusqu_a"], nocturnes.SEUIL, l["nom"])
        self.assertTrue(config["osm"]["url"].startswith("https://"))

    def test_lecture_openstreetmap_memorisee_par_la_synchro(self):
        # La dernière lecture d'OpenStreetMap est commitée chaque jour, comme les notes de la presse.
        workflow = (RACINE / ".github" / "workflows" / "sync.yml").read_text(encoding="utf-8")
        self.assertRegex(workflow, r"git add [^\n]*data/osm_horaires\.json")


if __name__ == "__main__":
    unittest.main()
