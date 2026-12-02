"""Test de bout en bout de la collecte quotidienne (`python -m expo_sync`).

Toutes les sources sont simulées (aucun accès réseau) : open data « Que faire à Paris »,
billetterie SecuTix, API Notion (en mémoire) et envoi d'e-mail. On lance le vrai point d'entrée
et on vérifie l'export de l'application web, les écritures Notion et le récapitulatif e-mail.

Lancement : python -m unittest discover -s tests -v
"""

from __future__ import annotations

import io
import json
import re
import shutil
import sys
import tempfile
import unittest
import uuid
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock

import expo_sync.__main__ as principal
from expo_sync import alerts, http
from expo_sync.model import PARIS

POMPIDOU = "https://billetterie.test-pompidou.fr"
NOTION_API = "https://api.notion.com/v1"
CHAMPS_PERSO = {"Favori", "À voir", "Note perso"}


def _jour(n: int) -> date:
    return datetime.now(PARIS).date() + timedelta(days=n)


def _utc(d: date) -> str:
    """Date open data : minuit à Paris, exprimé en UTC."""
    return datetime(d.year, d.month, d.day, tzinfo=PARIS).astimezone().isoformat()


def _occ(d: date, debut: str, fin: str) -> str:
    return f"{d}T{debut}:00+01:00_{d}T{fin}:00+01:00"


def enregistrements_opendata() -> list[dict]:
    """Quelques fiches « Que faire à Paris », datées par rapport à aujourd'hui."""
    return [
        {  # Exposition longue dans un lieu suivi
            "id": "1001", "title": "Les Nymphéas <b>revisités</b>", "qfap_tags": "Expo;Peinture",
            "address_name": "Musée de l'Orangerie", "address_street": "Jardin des Tuileries",
            "address_zipcode": "75001", "address_city": "Paris", "lat_lon": {"lat": 48.8638, "lon": 2.3226},
            "date_start": _utc(_jour(-60)), "date_end": _utc(_jour(7)), "price_type": "payant",
            "price_detail": "Plein tarif : 12,50 €", "access_type": "conseillée",
            "access_link": "https://exemple.test/resa", "url": "https://exemple.test/1001",
            "lead_text": "Un parcours <i>immersif</i>.", "cover_url": "https://exemple.test/1001.jpg",
            "occurrences": ";".join(_occ(_jour(i), "09:00", "18:00") for i in range(0, 3)),
        },
        {  # Conférence étiquetée « Expo » : courte et peu de dates → « Événement »
            "id": "1002", "title": "Conférence sur les Nymphéas", "qfap_tags": "Expo",
            "address_name": "Musée de l'Orangerie", "address_zipcode": "75001",
            "date_start": _utc(_jour(3)), "date_end": _utc(_jour(3)), "price_type": "gratuit",
            "occurrences": _occ(_jour(3), "18:00", "19:30"),
        },
        {  # Atelier enfants : ses séances deviennent des créneaux « Inconnue »
            "id": "1003", "title": "Atelier modelage", "qfap_tags": "Enfants;Atelier",
            "audience": "Public enfants. À partir de 6 ans.", "address_name": "Musée Bourdelle",
            "address_zipcode": "75015", "date_start": _utc(_jour(-10)), "date_end": _utc(_jour(40)),
            "price_type": "payant", "access_type": "obligatoire",
            "occurrences": ";".join(_occ(_jour(i), "14:00", "15:30") for i in (2, 9, 45)),
        },
        {  # Lieu hors liste blanche : ignoré
            "id": "1004", "title": "Expo d'une galerie inconnue", "qfap_tags": "Expo",
            "address_name": "Galerie du coin", "date_start": _utc(_jour(-5)), "date_end": _utc(_jour(30)),
        },
        {  # Lieu suivi, mais ni exposition ni activité enfants : ignoré
            "id": "1005", "title": "Concert", "qfap_tags": "Concert", "address_name": "Petit Palais",
            "date_start": _utc(_jour(1)), "date_end": _utc(_jour(1)),
        },
    ]


def page_secutix() -> str:
    jours = [(_jour(-1), "GOOD"), (_jour(0), "SOLD_OUT"), (_jour(2), "GOOD"), (_jour(4), "LOW")]
    cal = ",".join(f"{{performanceDate:'{d:%d.%m.%Y}', numPerformances:{n + 3}, availability:'{a}'}}"
                   for n, (d, a) in enumerate(jours))
    evenement = {"@type": "Event", "name": "Kandinsky", "location": {"name": "Centre Pompidou",
                 "address": "Place Georges-Pompidou, 75004 Paris"}, "image": ["https://exemple.test/k.jpg"],
                 "description": "Rétrospective."}
    return (f"<html><head><title>Choix d'une date [Centre Pompidou | x | Kandinsky] - Boutique</title>"
            f'<script type="application/ld+json">{json.dumps(evenement)}</script></head>'
            f"<body><script>var calendarConfiguration = [{cal}];</script></body></html>")


class FausseNotion:
    """API Notion en mémoire : bases, pages, requêtes paginées, mises à jour, archivage."""

    def __init__(self):
        self.pages: dict[str, dict] = {}
        self.appels: list[tuple[str, str, dict | None]] = []

    def ajouter(self, base: str, proprietes: dict) -> str:
        pid = str(uuid.uuid4())
        self.pages[pid] = {"id": pid, "base": base, "archived": False, "properties": proprietes}
        return pid

    @staticmethod
    def _lecture(props: dict) -> dict:
        """Ajoute « plain_text » comme le fait l'API en lecture."""
        out = {}
        for nom, val in props.items():
            val = json.loads(json.dumps(val))
            for cle in ("title", "rich_text"):
                for t in val.get(cle) or []:
                    t["plain_text"] = t["text"]["content"]
            out[nom] = val
        return out

    def repondre(self, methode: str, chemin: str, corps: dict | None) -> dict:
        self.appels.append((methode, chemin, corps))
        if m := re.fullmatch(r"/databases/(\w+)/query", chemin):
            pages = [p for p in self.pages.values() if p["base"] == m.group(1) and not p["archived"]]
            debut = int(corps.get("start_cursor") or 0)
            lot = pages[debut:debut + corps["page_size"]]
            suite = debut + len(lot) < len(pages)
            return {"results": [{"id": p["id"], "properties": self._lecture(p["properties"])} for p in lot],
                    "has_more": suite, "next_cursor": str(debut + len(lot)) if suite else None}
        if methode == "POST" and chemin == "/pages":
            return {"id": self.ajouter(corps["parent"]["database_id"], corps["properties"])}
        if m := re.fullmatch(r"/pages/([\w-]+)", chemin):
            page = self.pages[m.group(1)]
            if corps.get("archived"):
                page["archived"] = True
            page["properties"].update(corps.get("properties", {}))
            return {"id": page["id"]}
        raise AssertionError(f"Appel Notion inattendu : {methode} {chemin}")

    def actives(self, base: str) -> list[dict]:
        return [p for p in self.pages.values() if p["base"] == base and not p["archived"]]


def id_source(page: dict) -> str:
    return "".join(t["text"]["content"] for t in page["properties"]["ID source"]["rich_text"])


class ChaineComplete(unittest.TestCase):
    def setUp(self):
        self.racine = Path(tempfile.mkdtemp(prefix="expo-test-"))
        self.addCleanup(shutil.rmtree, self.racine)
        (self.racine / "config").mkdir()
        (self.racine / "data").mkdir()  # comme dans le dépôt
        (self.racine / "config" / "lieux.json").write_text(json.dumps(
            {"lieux": ["Orangerie", "Musée Bourdelle", "Petit Palais", "Centre Pompidou"]}), encoding="utf-8")
        (self.racine / "config" / "billetteries.json").write_text(json.dumps({"secutix": [
            {"nom": "Centre Pompidou", "base": POMPIDOU, "catalogue": "/list/otherProducts", "lieu": "Centre Pompidou",
             "actif": True},
            {"nom": "Boutique désactivée", "base": "https://desactivee.test", "catalogue": "/x", "lieu": "?",
             "actif": False},
        ]}), encoding="utf-8")
        self.export = self.racine / "site" / "data" / "expos.json"
        self.notion = FausseNotion()
        self.opendata_en_panne = False
        self.emails: list[tuple[str, str, list[str]]] = []
        self.requetes: list[str] = []
        for cible, valeur in [
            ("ROOT", self.racine), ("ETAT", self.racine / "data" / "etat.json"), ("EXPORT_WEB", self.export),
        ]:
            p = mock.patch.object(principal, cible, valeur)
            p.start()
            self.addCleanup(p.stop)
        for p in (mock.patch.object(http, "request", self._reseau), mock.patch("time.sleep"),
                  mock.patch.object(alerts, "send", self._envoyer)):
            p.start()
            self.addCleanup(p.stop)

    # --- Réseau simulé -------------------------------------------------------------------------
    def _reseau(self, url: str, *, method: str = "GET", params=None, headers=None, body=None, **_):
        self.requetes.append(url)
        if url.startswith(NOTION_API):
            self.assertIn("Bearer jeton-de-test", headers["Authorization"])
            return json.dumps(self.notion.repondre(method, url[len(NOTION_API):], body)).encode()
        if url.startswith("https://opendata.paris.fr/"):
            if self.opendata_en_panne:
                raise RuntimeError("HTTP 503 sur opendata")
            return json.dumps(enregistrements_opendata()).encode()
        if url == f"{POMPIDOU}/robots.txt":
            return b"User-agent: *\nDisallow: /selection/timeslotpass?productId=999\n"
        if url == f"{POMPIDOU}/list/otherProducts":
            return (b'<a href="/selection/timeslotpass?productId=501">Kandinsky</a>'
                    b'<a href="/selection/timeslotpass?productId=999">Interdit par robots.txt</a>')
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=501":
            return page_secutix().encode()
        raise AssertionError(f"Requête réseau inattendue : {url}")

    def _envoyer(self, sujet, texte, *, user, password, to):
        self.emails.append((sujet, texte, to))

    def lancer(self, *arguments: str, env: dict | None = None) -> str:
        sortie = io.StringIO()
        with mock.patch.object(sys, "argv", ["expo_sync", *arguments]), \
                mock.patch.dict("os.environ", env or {}, clear=False), redirect_stdout(sortie):
            code = principal.main()
        self.assertEqual(code, 0, sortie.getvalue())
        return sortie.getvalue()

    def lire_export(self) -> dict:
        return json.loads(self.export.read_text(encoding="utf-8"))

    # --- Tests ---------------------------------------------------------------------------------
    def test_apercu_produit_l_export_de_l_application_web(self):
        self.lancer("--dry-run")
        self.assertTrue((self.racine / "data" / "apercu.json").exists())
        d = self.lire_export()
        self.assertRegex(d["genere"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
        self.assertEqual(d["erreurs"], [])
        par_id = {i["id"]: i for i in d["items"]}
        kandinsky = f"secutix:billetterie.test-pompidou.fr:501"
        self.assertEqual(set(par_id), {"qfap:1001", "qfap:1002", "qfap:1003", kandinsky})

        expo = par_id["qfap:1001"]
        self.assertEqual(expo["titre"], "Les Nymphéas revisités")  # HTML retiré
        self.assertEqual(expo["type"], "Exposition")
        self.assertEqual(expo["themes"], ["Peinture"])
        self.assertEqual((expo["prix"], expo["reservation"]), ("Payant", "Conseillée"))
        self.assertEqual(expo["arrondissement"], "75001")
        self.assertEqual(expo["fin"], _jour(7).isoformat())
        self.assertEqual(expo["ouvertures"][-1], [f"{_jour(2)}T09:00", f"{_jour(2)}T18:00"])  # heure murale Paris

        self.assertEqual(par_id["qfap:1002"]["type"], "Événement")
        atelier = par_id["qfap:1003"]
        self.assertEqual((atelier["type"], atelier["ageMin"], atelier["enfants"]), ("Atelier enfants", 6, True))

        k = par_id[kandinsky]
        self.assertTrue(k["tempsReel"])
        self.assertEqual(k["image"], "https://exemple.test/k.jpg")
        self.assertEqual(k["lieu"], "Centre Pompidou")

        creneaux = [(c["item"], c["debut"], c["dispo"]) for c in d["creneaux"]]
        # Créneaux passés retirés, disponibilités SecuTix traduites.
        self.assertIn((kandinsky, _jour(0).isoformat(), "Complet"), creneaux)
        self.assertIn((kandinsky, _jour(2).isoformat(), "Disponible"), creneaux)
        self.assertIn((kandinsky, _jour(4).isoformat(), "Peu de places"), creneaux)
        self.assertNotIn(_jour(-1).isoformat(), [c[1] for c in creneaux])
        # Séances de l'atelier dans les 30 jours (la séance à J+45 est au-delà).
        self.assertEqual([c[1] for c in creneaux if c[0] == "qfap:1003"],
                         [f"{_jour(2)}T14:00", f"{_jour(9)}T14:00"])
        self.assertEqual(creneaux, sorted(creneaux, key=lambda c: c[1]))
        # robots.txt respecté, boutique désactivée jamais appelée, pas d'appel Notion en aperçu.
        self.assertFalse(any("productId=999" in u or "desactivee" in u or "notion" in u for u in self.requetes))

    def test_synchro_notion_complete_puis_idempotente(self):
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x"}
        sortie = self.lancer(env=env)
        self.assertIn("Notion expositions : 4 créées", sortie)
        expos = self.notion.actives(principal.DB_EXPOS)
        creneaux = self.notion.actives(principal.DB_CRENEAUX)
        self.assertEqual(len(expos), 4)
        # Créneaux reliés à leur exposition ; le créneau d'hier n'est pas envoyé.
        page_par_rid = {id_source(p): p["id"] for p in expos}
        for c in creneaux:
            rid_expo = id_source(c).split("@")[0]
            self.assertEqual(c["properties"]["Exposition"]["relation"], [{"id": page_par_rid[rid_expo]}])
        self.assertNotIn(f"{_jour(-1):%Y%m%d}", " ".join(id_source(c) for c in creneaux))
        etat = json.loads((self.racine / "data" / "etat.json").read_text(encoding="utf-8"))
        self.assertEqual(len(etat["expos"]), 4)
        # Premier passage : pas de liste de « nouveautés » envoyée par e-mail.
        self.assertFalse(any("Nouvelles" in texte for _, texte, _ in self.emails))

        # Deuxième passage identique : aucune écriture.
        self.notion.appels.clear()
        sortie = self.lancer(env=env)
        self.assertIn("0 créées, 0 mises à jour, 4 inchangées", sortie)
        self.assertEqual([a for a in self.notion.appels if not a[1].endswith("/query")], [])

    def test_champs_personnels_jamais_modifies_et_alertes(self):
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x",
               "ALERT_TO": "a@exemple.test, b@exemple.test"}
        self.lancer(env=env)
        # L'utilisateur coche « Favori » et écrit une note dans Notion sur l'exposition qui ferme dans 7 jours.
        expo = next(p for p in self.notion.actives(principal.DB_EXPOS) if id_source(p) == "qfap:1001")
        expo["properties"].update({"Favori": {"checkbox": True}, "Note perso": {"rich_text": [
            {"type": "text", "text": {"content": "Y aller avec Léa"}}]}})
        kandinsky = next(p for p in self.notion.actives(principal.DB_EXPOS) if id_source(p).startswith("secutix:"))
        kandinsky["properties"]["À voir"] = {"checkbox": True}
        # Une ancienne exposition terminée depuis 10 jours, et une favorite terminée : seule la première est archivée.
        ancienne = self.notion.ajouter(principal.DB_EXPOS, {
            "ID source": {"rich_text": [{"type": "text", "text": {"content": "qfap:ancienne"}}]},
            "Dates": {"date": {"start": str(_jour(-40)), "end": str(_jour(-10))}}})
        gardee = self.notion.ajouter(principal.DB_EXPOS, {
            "ID source": {"rich_text": [{"type": "text", "text": {"content": "qfap:gardee"}}]},
            "Dates": {"date": {"start": str(_jour(-40)), "end": str(_jour(-10))}},
            "Favori": {"checkbox": True}})
        creneau_passe = self.notion.ajouter(principal.DB_CRENEAUX, {
            "ID source": {"rich_text": [{"type": "text", "text": {"content": "qfap:1003@20000101T1400"}}]},
            "Début": {"date": {"start": str(_jour(-3))}}})
        # La description change à la source : l'exposition doit être mise à jour.
        origine = enregistrements_opendata
        def modifies():
            recs = origine()
            recs[0]["lead_text"] = "Nouveau texte."
            return recs
        self.notion.appels.clear()
        self.emails.clear()
        with mock.patch(f"{__name__}.enregistrements_opendata", modifies):
            sortie = self.lancer(env=env)

        self.assertIn("1 mises à jour", sortie)
        for methode, chemin, corps in self.notion.appels:
            touches = set((corps or {}).get("properties", {})) & CHAMPS_PERSO
            self.assertFalse(touches, f"{methode} {chemin} modifie {touches}")
        self.assertTrue(expo["properties"]["Favori"]["checkbox"])
        self.assertEqual(expo["properties"]["Description"]["rich_text"][0]["text"]["content"], "Nouveau texte.")
        self.assertTrue(self.notion.pages[ancienne]["archived"])
        self.assertFalse(self.notion.pages[gardee]["archived"])
        self.assertTrue(self.notion.pages[creneau_passe]["archived"])

        self.assertEqual(len(self.emails), 1)
        sujet, texte, dest = self.emails[0]
        self.assertTrue(sujet.startswith("Expos Paris – récapitulatif du"))
        self.assertEqual(dest, ["a@exemple.test", "b@exemple.test"])
        self.assertIn("Les Nymphéas revisités (Musée de l'Orangerie) : ferme dans 7 jour(s)", texte)
        self.assertIn("Créneaux disponibles sur vos favoris", texte)
        self.assertIn("Kandinsky", texte)
        self.assertNotIn("Complet", texte)

    def test_source_en_panne_ne_vide_pas_l_application(self):
        self.lancer("--dry-run")
        avant = self.lire_export()
        self.opendata_en_panne = True
        with mock.patch.object(principal.secutix, "collect", return_value=([], [], ["Centre Pompidou : HTTP 403"])):
            sortie = self.lancer("--dry-run")
        self.assertIn("! Open data Paris : HTTP 503 sur opendata", sortie)
        self.assertEqual(self.lire_export(), avant)  # export précédent conservé

    def test_erreur_d_une_source_signalee_dans_l_export_et_l_e_mail(self):
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x"}
        self.opendata_en_panne = True
        self.lancer(env=env)
        d = self.lire_export()
        self.assertEqual(d["erreurs"], ["Open data Paris : HTTP 503 sur opendata"])
        self.assertEqual([i["lieu"] for i in d["items"]], ["Centre Pompidou"])
        self.assertIn("Sources en erreur aujourd'hui", self.emails[0][1])

    def test_sans_jeton_notion_la_synchro_s_arrete_proprement(self):
        with mock.patch.object(sys, "argv", ["expo_sync"]), mock.patch.dict("os.environ", {"NOTION_TOKEN": ""}), \
                redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
            self.assertEqual(principal.main(), 2)
        self.assertFalse(any("notion" in u for u in self.requetes))


if __name__ == "__main__":
    unittest.main()
