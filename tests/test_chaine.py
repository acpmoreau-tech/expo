"""Test de bout en bout de la collecte quotidienne (`python -m expo_sync`).

Toutes les sources sont simulées (aucun accès réseau) : open data « Que faire à Paris »,
billetteries SecuTix (créneaux par jour et heure par heure), Musée des Arts Décoratifs, Grand Palais,
API Notion (en mémoire) et envoi d'e-mail. On lance le vrai point d'entrée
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
FILE = "https://billetterie.test-file.fr"
MAD = "https://billetterie.test-mad.fr"
GP = "https://www.test-grandpalais.fr"
ORSAY = "https://billetterie.test-orsay.fr"
TELERAMA = "https://www.test-telerama.fr"
OVERPASS = "https://overpass.test/api/interpreter"
CRITIQUE_CEZANNE = f"{TELERAMA}/arts-expositions/au-grand-palais-cezanne_cri-7001.php"
CRITIQUE_LYON = f"{TELERAMA}/arts-expositions/a-lyon-une-expo_cri-7002.php"
CRITIQUE_BAL = f"{TELERAMA}/arts-expositions/au-bal-guido-guidi_cri-7003.php"
ACTU_TELERAMA = f"{TELERAMA}/arts-expositions/les-meilleures-expositions-du-mois-7004.php"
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
            # Images de la description : gardées (sans doublon de la couverture ni image sans adresse complète).
            "description": '<p>Texte.</p><img src="https://exemple.test/1001.jpg"><img alt="x" src="https://exemple.test/1001-salle.jpg" />'
                           '<img src="/relative.png"><img src="http://exemple.test/1001-detail.jpg">',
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
            "price_type": "payant", "access_type": "obligatoire", "access_link": "https://exemple.test/resa-modelage",
            "occurrences": ";".join(_occ(_jour(i), "14:00", "15:30") for i in (2, 9, 45)),
        },
        {  # Atelier dont le lien de réservation pointe vers un produit SecuTix : les créneaux réels s'y rattachent
            "id": "1006", "title": "Atelier en famille au Centre Pompidou", "qfap_tags": "Enfants;Atelier",
            "audience": "En famille, dès 5 ans", "address_name": "Centre Pompidou", "address_zipcode": "75004",
            "date_start": _utc(_jour(-10)), "date_end": _utc(_jour(40)), "price_type": "payant",
            "access_type": "obligatoire",
            "access_link": f"{POMPIDOU}/selection/timeslotpass?productId=502&gtmStepTracking=true",
        },
        {  # Exposition sans billet propre : le billet général du lieu (« billet_general ») lui donne ses créneaux
            "id": "1009", "title": "Le surréalisme", "qfap_tags": "Expo;Peinture",
            "address_name": "Centre Pompidou", "address_zipcode": "75004",
            "date_start": _utc(_jour(-30)), "date_end": _utc(_jour(60)), "price_type": "payant",
        },
        {  # Exposition du Musée des Arts Décoratifs : places restantes lues sur sa billetterie
            "id": "1007", "title": "Look ! 40 ans de mode au musée", "qfap_tags": "Expo;Mode",
            "address_name": "Musée des Arts décoratifs", "address_zipcode": "75001",
            "lat_lon": {"lat": 48.8631, "lon": 2.3331},
            "date_start": _utc(_jour(-30)), "date_end": _utc(_jour(90)), "price_type": "payant",
            "access_type": "conseillée", "url": "https://madparis.test/look", "cover_url": "https://exemple.test/1007.jpg",
        },
        {  # Exposition du Grand Palais : places restantes par jour
            "id": "1008", "title": "Cézanne et nous", "qfap_tags": "Expo;Peinture",
            "address_name": "Grand Palais", "address_zipcode": "75008",
            "date_start": _utc(_jour(-60)), "date_end": _utc(_jour(40)), "price_type": "payant",
            "access_type": "conseillée", "url": f"{GP}/fr/programme/cezanne-et-nous",
        },
        {  # Exposition d'Orsay sans billet propre : reçoit les créneaux de l'entrée horodatée (billet général)
            "id": "1010", "title": "Mary Cassatt, l'indépendante", "qfap_tags": "Expo;Peinture",
            "address_name": "Musée d'Orsay", "address_zipcode": "75007",
            "date_start": _utc(_jour(-60)), "date_end": _utc(_jour(50)), "price_type": "payant",
            "access_type": "conseillée", "url": "https://www.musee-orsay.test/cassatt",
        },
        {  # Atelier étiqueté « Expo » par l'open data (sans public enfants) : un événement, pas une exposition
            "id": "1011", "title": "Pull d'artiste : atelier textile autour de l'exposition « L’étoffe de l’artiste »",
            "qfap_tags": "Expo", "audience": "Public adultes.", "address_name": "Musée Bourdelle",
            "address_zipcode": "75015", "date_start": _utc(_jour(-10)), "date_end": _utc(_jour(40)),
            "price_type": "payant", "occurrences": ";".join(_occ(_jour(i), "14:00", "16:00") for i in range(1, 7)),
        },
        {  # Atelier en famille étiqueté « Expo » : rangé avec les activités enfants
            "id": "1012", "title": "Styliste en herbe : atelier textile en famille autour de l'exposition « L’étoffe de l’artiste »",
            "qfap_tags": "Expo", "audience": "Public enfants et adultes. À partir de 4 ans.",
            "address_name": "Musée Bourdelle", "address_zipcode": "75015", "date_start": _utc(_jour(-10)),
            "date_end": _utc(_jour(40)), "price_type": "payant",
        },
        {  # « art moderne » n'est pas de la mode ; sans mot-clé, le thème vient du lieu (Orsay : Peinture)
            "id": "1013", "title": "Le cirque, fabrique de l'art moderne", "qfap_tags": "Expo",
            "address_name": "Musée d'Orsay", "address_zipcode": "75007", "cover_credit": "© Musée d'Orsay",
            "date_start": _utc(_jour(-20)), "date_end": _utc(_jour(80)), "price_type": "payant",
        },
        {  # Code postal 75116 : c'est le 16e arrondissement
            "id": "1014", "title": "Toi et ta bande", "qfap_tags": "Expo", "address_name": "Palais de Tokyo",
            "address_zipcode": "75116", "date_start": _utc(_jour(-20)), "date_end": _utc(_jour(80)),
            "price_type": "payant",
        },
        {  # Même lieu écrit de deux façons (tiret simple, minuscule) : un seul nom dans l'application
            "id": "1015", "title": "Le monde selon Penn", "qfap_tags": "Expo",
            "address_name": "Bourse de commerce - Pinault Collection", "address_zipcode": "75001",
            "date_start": _utc(_jour(-20)), "date_end": _utc(_jour(80)), "price_type": "payant",
        },
        {  # Description avec une phrase publicitaire, retirée
            "id": "1016", "title": "Remember Me", "qfap_tags": "Expo",
            "address_name": "Bourse de Commerce — Pinault Collection", "address_zipcode": "75001",
            "date_start": _utc(_jour(-20)), "date_end": _utc(_jour(80)), "price_type": "payant",
            "lead_text": "Une exposition de photographies.<br>Devenez membre : avec la carte Membership (Solo 39€) "
                         "profitez d'un accès illimité !<br>Plein tarif 15€.",
        },
        {  # « Atelier des Lumières » est un lieu, pas un atelier : reste une exposition
            "id": "1017", "title": "Planète Océan, immersion à l'Atelier des Lumières", "qfap_tags": "Expo",
            "address_name": "Bourse de Commerce — Pinault Collection", "address_zipcode": "75001",
            "date_start": _utc(_jour(-20)), "date_end": _utc(_jour(80)), "price_type": "payant",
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


def horaires_secutix(jour: date, horaires: list[tuple[str, str]]) -> str:
    """Liste des créneaux d'une journée, comme sur une page SecuTix « timeslotpass »."""
    lignes = "".join(
        f'<li class="timeslot_pass timeslot_simple_container {etat}  " id="timeslot_pass_{i}" data-id="{i}">'
        f'<span class="simple_availability {etat} availability_ribbon"></span>'
        f'<div class="timeslot_time  ">\n\t\t{heure}\n\t</div></li>'
        for i, (heure, etat) in enumerate(horaires))
    return (f'<script>datePicker.selectedDateText = "{jour:%d.%m.%Y}";</script>'
            f'<div id="timeSlotsContainer"><ul class="semantic-no-styling">{lignes}</ul></div>')


def page_secutix(nom: str = "Kandinsky", jours=None, selection=None, horaires=None, lieu="Centre Pompidou",
                 images=("https://exemple.test/k.jpg",)) -> str:
    jours = jours or [(_jour(-1), "GOOD"), (_jour(0), "SOLD_OUT"), (_jour(2), "GOOD"), (_jour(4), "LOW"),
                      (_jour(20), "GOOD")]
    cal = ",".join(f"{{\n\t\tperformanceDate:'{d:%d.%m.%Y}',\n\t\tnumPerformances:{n + 3},\n\t\t"
                   f"availability:'{a}',\n\t\tadvantage:false}}" for n, (d, a) in enumerate(jours))
    evenement = {"@type": "Event", "name": nom, "location": {"name": lieu,
                 "address": "Place Georges-Pompidou, 75004 Paris"}, "image": list(images),
                 "description": "Rétrospective."}
    selection = selection or _jour(2)
    horaires = horaires or [("10:00", "available"), ("10:30", "limited"), ("11:00", "sold_out")]
    return (f"<html><head><title>Choix d'une date [Centre Pompidou | x | {nom}] - Boutique</title>"
            f'<script type="application/ld+json">{json.dumps(evenement)}</script></head>'
            f"<body><script>var calendarConfiguration = [{cal}];</script>"
            f"{horaires_secutix(selection, horaires)}</body></html>")


def page_mad(titre: str, activite: int) -> str:
    return (f'<html><head><meta property="og:title" content="{titre}" />'
            f'<meta property="og:description" content="Une exposition sur la mode." />'
            f'<meta property="og:image" content="http://billetterie.test-mad.fr/medias/{activite}.png" /></head>'
            f'<body><script type="x-text/javascript">ACTIVITE_ID = {activite} ;\n CAISSE_ID = 2\n'
            f'NB_JOURS_PREVENTE = "365"</script></body></html>')


def seance_mad(jour: date, heure: str, places: int) -> dict:
    return {"id": 1, "nom": "LOOK", "date_debut": f"{jour:%d/%m/%Y}", "heure_debut": heure,
            "places_disponibles": places, "overbooking_disponible": 0}


def page_seetickets(titre: str, evt: int, jours: dict) -> str:
    """Page d'un billet sur une billetterie See Tickets (« billetterie5 ») : jours en vente, jours complets."""
    tous = {str(d): 1800000000 for d in jours}
    complets = {str(d): 10 for d, etat in jours.items() if etat == "complet"}
    return (f'<html><head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1" />'
            f'<meta name="description" content="{titre} -&gt; PARIS - &agrave; partir du Dimanche 06 D&eacute;cembre 2026" />'
            f'<meta property="og:image" content="https://statics.test/{evt}.png"/></head><body><script>'
            f"var listeTimeStamps = {json.dumps(tous)};\nvar dateArrive = null;\n"
            f"var codeEtatTimestampsIndispos = {json.dumps(complets)};\nvar evenementId = {evt};\n"
            f"</script></body></html>")


def page_grand_palais_creneaux() -> str:
    jours = [{"id": 1, "eventId": "p168", "date": str(_jour(1)), "seats": 4000, "availability": 3969},
             {"id": 2, "eventId": "p168", "date": str(_jour(3)), "seats": 4000, "availability": 0},
             {"id": 3, "eventId": "p168", "date": str(_jour(5)), "seats": 4000, "availability": 40}]
    reglages = {"eventAvailability": [str(_jour(-60)), str(_jour(40))], "days": jours, "eventId": "p168"}
    return ('<html><body><script type="application/json" data-drupal-selector="drupal-settings-json">'
            f"{json.dumps(reglages)}</script></body></html>")


def liste_telerama(urls: list[str]) -> str:
    """Page de rubrique Télérama : la liste des articles est publiée en JSON-LD (ItemList)."""
    liste = {"@context": "https://schema.org", "@type": "ItemList",
             "itemListElement": [{"@type": "ListItem", "position": i, "url": u} for i, u in enumerate(urls, 1)]}
    return f'<html><head><script type="application/ld+json" data-tag="itemList">{json.dumps(liste)}</script></head></html>'


def critique_telerama(url: str, titre: str, lieu: str, debut: date, fin: date, note: int | None) -> str:
    """Article réservé aux abonnés ; seules les données publiques (JSON-LD) portent la note."""
    article = {"@context": "https://schema.org", "@type": "NewsArticle", "headline": titre, "isAccessibleForFree": False}
    blocs = [article]
    if note is not None:
        blocs.append({"@context": "https://schema.org", "@type": "TheaterEvent", "name": titre,
                      "startDate": str(debut), "endDate": str(fin),
                      "location": {"@type": "PerformingArtsTheater", "name": lieu, "address": "Paris"},
                      "workPerformed": {"@type": "CreativeWork", "url": url, "name": titre,
                                        "aggregateRating": {"@type": "AggregateRating", "ratingValue": note,
                                                            "ratingCount": 1, "worstRating": 1, "bestRating": 5}}})
    scripts = "".join(f'<script type="application/ld+json">{json.dumps(b)}</script>' for b in blocs)
    return f"<html><head>{scripts}</head><body><p>Article réservé aux abonnés.</p></body></html>"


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
            {"lieux": ["Musée d'Orsay", "Orangerie", "Musée Bourdelle", "Petit Palais", "Centre Pompidou", "Arts décoratifs",
                       "Grand Palais", "Palais de Tokyo", "Bourse de Commerce"],
             "themes": {"orsay": ["Peinture"], "palais de tokyo": ["Art contemporain"],
                        "bourse de commerce": ["Art contemporain"]}}), encoding="utf-8")
        (self.racine / "config" / "billetteries.json").write_text(json.dumps({"secutix": [
            {"nom": "Centre Pompidou", "base": POMPIDOU, "catalogue": "/list/otherProducts", "lieu": "Centre Pompidou",
             "actif": True, "billet_general": "Kandinsky", "exclure": ["anniversaire", "château de brest"]},
            {"nom": "Boutique désactivée", "base": "https://desactivee.test", "catalogue": "/x", "lieu": "?",
             "actif": False},
        ], "mad": {"nom": "Musée des Arts Décoratifs", "base": MAD, "catalogue": "/catalogue-billetterie",
                   "lieu": "Musée des Arts décoratifs", "actif": True},
            "grandpalais": {"nom": "Grand Palais", "base": GP, "actif": True},
            "seetickets": [{"nom": "Musée d'Orsay", "base": ORSAY, "site": "museeorsay", "lieu": "Musée d'Orsay",
                            "actif": True, "billet_general": "Entrée horodatée", "exclure": ["contremarque"]}],
            "sans_lecture": [
                {"nom": "Musée de l'Orangerie", "lieu": "orangerie", "raison": "protegee",
                 "url": "https://billetterie.test-orangerie.fr/"},
                {"nom": "Musée Bourdelle", "lieu": "bourdelle", "raison": "non_lue"},
                {"nom": "Centre Pompidou", "lieu": "pompidou", "raison": "non_lue"},
            ],
        }), encoding="utf-8")
        (self.racine / "config" / "critiques.json").write_text(json.dumps({"telerama": {
            "nom": "Télérama", "base": TELERAMA, "listes": ["/expositions/"], "pause": 10, "max_nouvelles": 40,
            "actif": True}}), encoding="utf-8")
        self.export = self.racine / "site" / "data" / "expos.json"
        self.notion = FausseNotion()
        self.opendata_en_panne = False
        self.favoris_app = {}
        self.pompidou_en_file = False
        self.pompidou_file_sur_detail = False
        self.emails: list[tuple[str, str, list[str]]] = []
        self.requetes: list[str] = []
        for cible, valeur in [
            ("ROOT", self.racine), ("ETAT", self.racine / "data" / "etat.json"), ("EXPORT_WEB", self.export),
        ]:
            p = mock.patch.object(principal, cible, valeur)
            p.start()
            self.addCleanup(p.stop)
        for p in (mock.patch.object(http, "request", self._reseau), mock.patch.object(alerts, "send", self._envoyer)):
            p.start()
            self.addCleanup(p.stop)
        attente = mock.patch("time.sleep")
        self.pauses = attente.start()  # pauses entre deux requêtes (vérifiées par certains tests)
        self.addCleanup(attente.stop)

    # --- Réseau simulé -------------------------------------------------------------------------
    def _reseau(self, url: str, *, method: str = "GET", params=None, headers=None, body=None, **kw):
        self.requetes.append(url)
        if url.startswith(NOTION_API):
            self.assertIn("Bearer jeton-de-test", headers["Authorization"])
            return json.dumps(self.notion.repondre(method, url[len(NOTION_API):], body)).encode()
        if url == "https://expo.exemple.test/api/favoris/tous":
            # Serveur des favoris de l'application, derrière Cloudflare Access (jeton de service du robot).
            self.assertEqual(headers["CF-Access-Client-Id"], "robot.access")
            self.assertEqual(headers["CF-Access-Client-Secret"], "secret-de-test")
            if self.favoris_app is None:
                raise RuntimeError("HTTP 503 sur expo.exemple.test")
            return json.dumps({"personnes": self.favoris_app}).encode()
        if url.startswith("https://opendata.paris.fr/"):
            if self.opendata_en_panne:
                raise RuntimeError("HTTP 503 sur opendata")
            return json.dumps(enregistrements_opendata()).encode()
        if self.pompidou_file_sur_detail and url.startswith(POMPIDOU) and "&date=" in url:
            # File d'attente qui arrive en cours de lecture, pendant le détail heure par heure.
            raise http.Redirection(url, "https://peak.test-secutix.com/pkpcontroller/selectqueue.do?q=1", "")
        if self.pompidou_en_file and url.startswith(POMPIDOU):
            raise http.Redirection(url, "https://peak.test-secutix.com/pkpcontroller/selectqueue.do?q=1", "")
        if url == f"{POMPIDOU}/robots.txt":
            return b"User-agent: *\nDisallow: /selection/timeslotpass?productId=999\n"
        if url == f"{POMPIDOU}/list/otherProducts":
            return (b'<a href="/selection/timeslotpass?productId=501">Kandinsky</a>'
                    b'<a href="/selection/timeslotpass?productId=502">Atelier</a>'
                    b'<a href="/selection/timeslotpass?productId=503">Kandinsky (autre p\xc3\xa9riode)</a>'
                    b'<a href="/selection/timeslotpass?productId=504">Anniversaire</a>'
                    b'<a href="/selection/timeslotpass?productId=505">Brest</a>'
                    b'<a href="/selection/timeslotpass?productId=999">Interdit par robots.txt</a>')
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=501":
            return page_secutix().encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=501&date={_jour(4):%d.%m.%Y}":
            return page_secutix(selection=_jour(4), horaires=[("14:00", "limited")]).encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=501&date={_jour(20):%d.%m.%Y}":
            return page_secutix(selection=_jour(20), horaires=[("16:00", "available")]).encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=503":  # même billet, autre période
            return page_secutix(jours=[(_jour(30), "GOOD")], selection=_jour(30), horaires=[("10:00", "available")],
                                images=["https://exemple.test/k.jpg", "https://exemple.test/k-salle.jpg"]).encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=504":  # exclu par la configuration (titre)
            return page_secutix("Anniversaire 6-12 ans - Les pirates", jours=[(_jour(2), "GOOD")]).encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=505":  # exclu par la configuration (lieu)
            return page_secutix("Billet d'entrée", jours=[(_jour(2), "GOOD")], lieu="Château de Brest").encode()
        if url == f"{POMPIDOU}/selection/timeslotpass?productId=502":
            return page_secutix("Atelier famille", jours=[(_jour(1), "GOOD")], selection=_jour(1),
                                horaires=[("15:00", "available")]).encode()
        if url.startswith(FILE):
            if url == f"{FILE}/robots.txt":
                return b""
            # File d'attente SecuTix (heures chargées) : redirection vers un autre serveur, jamais suivie.
            raise http.Redirection(url, "https://peak.test-secutix.com/pkpcontroller/selectqueue.do?q=1", "")
        if url == OVERPASS:  # horaires OpenStreetMap (nocturnes)
            return json.dumps({"elements": [{"type": "node", "lat": 48.86312, "lon": 2.33312, "tags": {
                "name": "Musée des Arts Décoratifs", "tourism": "museum",
                "opening_hours": "Tu-Su 11:00-18:00; Th 11:00-21:00"}}]}).encode()
        if url.startswith(ORSAY):
            return self._orsay(url, params or {})
        if url.startswith(TELERAMA):
            return self._telerama(url)
        if url.startswith(MAD):
            return self._mad(url, params or {})
        if url.startswith(GP):
            return self._grand_palais(url, headers or {}, kw)
        raise AssertionError(f"Requête réseau inattendue : {url}")

    def _mad(self, url: str, params: dict) -> bytes:
        if url == f"{MAD}/robots.txt":
            return b"User-Agent: *\nDisallow: /statics/\nDisallow: /medias/\n"
        if url == f"{MAD}/catalogue-billetterie":
            return (b'<a href="/detail-activite/look-40-ans-de-mode-au-musee">Look</a>'
                    b'<a href="/detail-activite/vg-look-40-ans-de-mode-au-musee">Visite</a>')
        if url == f"{MAD}/detail-activite/look-40-ans-de-mode-au-musee":
            return page_mad("LOOK ! 40 ANS DE MODE AU MUSÉE", 731).encode()
        if url == f"{MAD}/detail-activite/vg-look-40-ans-de-mode-au-musee":
            return page_mad("VISITE GUIDÉE 1H30 - LOOK ! 40 ANS DE MODE AU MUSÉE", 732).encode()
        activite = params.get("activite_id")
        if url == f"{MAD}/webservices/ws-dates-for-activite":
            if activite == 731:
                return json.dumps([386, False, str(_jour(1)), str(_jour(-2)), str(_jour(12)), str(_jour(40)),
                                   "2099-01-01"]).encode()
            return json.dumps([12, False, str(_jour(2))]).encode()
        if url == f"{MAD}/webservices/ws-seances-for-date":
            jour = date.fromisoformat(params["date-seance"].replace("/", "-"))
            if (activite, jour) == (731, _jour(1)):
                return json.dumps([seance_mad(jour, "11:00", 38), seance_mad(jour, "11:30", 3),
                                   seance_mad(jour, "12:00", 0)]).encode()
            return json.dumps([seance_mad(jour, "14:00", 15)]).encode()
        raise AssertionError(f"Requête MAD inattendue : {url} {params}")

    def _orsay(self, url: str, params: dict) -> bytes:
        accueil, rubrique, enfants = (f"{ORSAY}/index-css5-museeorsay-pg1.html",
                                      f"{ORSAY}/billets-css5-museeorsay-pg1-rg10.html",
                                      f"{ORSAY}/ateliers-enfants-css5-museeorsay-pg1-rg20.html")
        produit = lambda slug, ei: f"{ORSAY}/{slug}-css5-museeorsay-pg51-ei{ei}.html"
        if url == f"{ORSAY}/robots.txt":
            return b"User-agent: *\nAllow: /\nUser-agent: GPTBot\nDisallow: /\n"
        if url == accueil:
            return f'<a href="{rubrique}">Billets</a><a href="{ORSAY}/activites-css5-museeorsay-pg1-rg30.html">Enfants</a>'.encode()
        if url == f"{ORSAY}/activites-css5-museeorsay-pg1-rg30.html":  # rubrique qui ne contient que des sous-rubriques
            return f'<a href="{enfants}">Ateliers enfants</a><a href="{accueil}">Accueil</a>'.encode()
        if url == rubrique:
            return (f'<a href="{produit("entree-horodatee-au-musee-visite", 100)}">Entrée</a>'
                    f'<a href="{produit("contremarque-paris-museum-pass-visite", 200)}">Contremarque</a>'
                    f'<a href="{produit("les-chefs-d-oeuvre-visite", 400)}">Visite</a>').encode()
        if url == enfants:
            return f'<a href="{produit("atelier-peindre-en-plein-air-7-11-ans-atelier", 300)}">Atelier</a>'.encode()
        if url == produit("entree-horodatee-au-musee-visite", 100):
            return page_seetickets("Entr&eacute;e horodat&eacute;e au mus&eacute;e d&#039;Orsay", 100,
                                   {_jour(1): "complet", _jour(2): "", _jour(40): ""}).encode("latin-1")
        if url == produit("atelier-peindre-en-plein-air-7-11-ans-atelier", 300):
            return page_seetickets("Peindre en plein air (7-11 ans)", 300, {_jour(3): ""}).encode("latin-1")
        if url == produit("les-chefs-d-oeuvre-visite", 400):  # page en Windows-1252 (œ, tiret long)
            return page_seetickets("Les chefs-d’œuvre – le musée", 400, {_jour(40): ""}).encode("cp1252")
        if url == f"{ORSAY}/ext/billetterie5/index.php":
            jour = date(int(params["annee"]), int(params["mois"]), int(params["jour"]))
            self.assertEqual((params["site"], params["px"]), ("museeorsay", 11))
            horaires = {(100, _jour(2)): [("9:30", True), ("10:00", False)], (300, _jour(3)): [("14:30", True)]}
            liste = [{"lien": f"{ORSAY}/x-pg101-ri1.html", "horaire": h, "dispo": d}
                     for h, d in horaires[(params["idEvt"], jour)]]
            return json.dumps({"erreur": [], "liste": liste, "debut": "Jour"}).encode()
        raise AssertionError(f"Requête Orsay inattendue : {url} {params}")

    def _telerama(self, url: str) -> bytes:
        pages = {
            f"{TELERAMA}/robots.txt": "User-agent: ClaudeBot\nDisallow: /\n\nUser-agent: *\nCrawl-delay: 10\nDisallow: /search/\n",
            f"{TELERAMA}/expositions/": liste_telerama([CRITIQUE_CEZANNE, ACTU_TELERAMA, CRITIQUE_LYON, CRITIQUE_BAL]),
            # Même exposition que la fiche open data « Cézanne et nous » (accent près) : note 3/5.
            CRITIQUE_CEZANNE: critique_telerama(CRITIQUE_CEZANNE, "Cezanne et nous", "Grand Palais",
                                                _jour(-50), _jour(40), 3),
            # Critique hors Paris : pas de note publique.
            CRITIQUE_LYON: critique_telerama(CRITIQUE_LYON, "Une expo à Lyon", "Musée de Lyon", _jour(-5), _jour(50), None),
            # Lieu absent de la liste blanche : notée, mais rattachée à aucune fiche.
            CRITIQUE_BAL: critique_telerama(CRITIQUE_BAL, "Guido Guidi", "Le Bal", _jour(-20), _jour(30), 5),
        }
        if url not in pages:
            raise AssertionError(f"Page Télérama inattendue : {url}")
        return pages[url].encode()

    def _grand_palais(self, url: str, headers: dict, options: dict) -> bytes:
        if url == f"{GP}/robots.txt":
            return b"User-agent: *\nDisallow: /admin/\n"
        if url == f"{GP}/fr/programme/cezanne-et-nous":
            return (b'<a href="/fr/ticketing/start?eventId=p168&amp;offerTypeId=4&amp;purchasingPath=event">Tarif 4</a>'
                    b'<a href="/fr/ticketing/start?eventId=p168&amp;offerTypeId=1&amp;purchasingPath=event">Billet</a>')
        if url == f"{GP}/fr/ticketing/start?eventId=p168&offerTypeId=1&purchasingPath=event":
            self.assertFalse(options.get("redirect", True), "la redirection doit être lue, pas suivie")
            raise http.Redirection(url, f"{GP}/fr/billetterie/creneaux/p168/1", "SSESS=abc")
        if url == f"{GP}/fr/billetterie/creneaux/p168/1":
            self.assertEqual(headers.get("Cookie"), "SSESS=abc")
            return page_grand_palais_creneaux().encode()
        raise AssertionError(f"Requête Grand Palais inattendue : {url}")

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
        visite_mad = "mad:billetterie.test-mad.fr:732"
        # Le produit 502 et l'exposition « Look » du MAD sont rattachés aux fiches open data existantes.
        entree_orsay = "seetickets:billetterie.test-orsay.fr:100"
        atelier_orsay = "seetickets:billetterie.test-orsay.fr:300"
        visite_orsay = "seetickets:billetterie.test-orsay.fr:400"
        # Le billet général d'Orsay (« Entrée horodatée ») donne ses créneaux à l'exposition du lieu et n'est pas
        # affiché comme une exposition ; Kandinsky, billet général au titre d'exposition, reste une fiche.
        self.assertEqual(set(par_id), {"qfap:1001", "qfap:1002", "qfap:1003", "qfap:1006", "qfap:1007",
                                       "qfap:1008", "qfap:1009", "qfap:1010", "qfap:1011", "qfap:1012",
                                       "qfap:1013", "qfap:1014", "qfap:1015", "qfap:1016", "qfap:1017",
                                       kandinsky, visite_mad, atelier_orsay, visite_orsay})
        self.assertNotIn(entree_orsay, {c["item"] for c in d["creneaux"]})

        # Rangement : ateliers étiquetés « Expo » remis à leur place, « Atelier des Lumières » laissé en exposition.
        self.assertEqual(par_id["qfap:1011"]["type"], "Événement")
        self.assertEqual((par_id["qfap:1012"]["type"], par_id["qfap:1012"]["enfants"], par_id["qfap:1012"]["ageMin"]),
                         ("Atelier enfants", True, 4))
        self.assertEqual(par_id["qfap:1017"]["type"], "Exposition")
        # Thèmes : « art moderne » n'est pas « Mode » ; à défaut de mot-clé, thème du lieu.
        self.assertEqual(par_id["qfap:1013"]["themes"], ["Peinture"])
        self.assertEqual(par_id["qfap:1013"]["credit"], "© Musée d'Orsay")  # crédit photo
        self.assertEqual(par_id["qfap:1014"]["themes"], ["Art contemporain"])
        self.assertEqual(par_id["qfap:1007"]["themes"], ["Mode"])
        # Arrondissement : 75116 compté comme le 16e ; un seul nom pour un même lieu.
        self.assertEqual(par_id["qfap:1014"]["arrondissement"], "75016")
        self.assertEqual(par_id["qfap:1015"]["lieu"], par_id["qfap:1016"]["lieu"])
        # Phrase publicitaire retirée de la description, le reste gardé.
        self.assertEqual(par_id["qfap:1016"]["description"], "Une exposition de photographies.\nPlein tarif 15€.")

        expo = par_id["qfap:1001"]
        self.assertEqual(expo["titre"], "Les Nymphéas revisités")  # HTML retiré
        self.assertEqual(expo["type"], "Exposition")
        self.assertEqual(expo["themes"], ["Peinture"])
        self.assertEqual((expo["prix"], expo["reservation"]), ("Payant", "Conseillée"))
        self.assertEqual(expo["arrondissement"], "75001")
        self.assertEqual(expo["fin"], _jour(7).isoformat())
        self.assertEqual(expo["ouvertures"][-1], [f"{_jour(2)}T09:00", f"{_jour(2)}T18:00"])  # heure murale Paris
        self.assertNotIn("tempsReel", expo)
        # Billetterie qui ne peut pas être lue : lien direct vers ses créneaux, avec la raison.
        self.assertEqual(expo["billetterie"], {"url": "https://billetterie.test-orangerie.fr/", "raison": "protegee"})

        self.assertEqual(par_id["qfap:1002"]["type"], "Événement")
        atelier = par_id["qfap:1003"]
        self.assertEqual((atelier["type"], atelier["ageMin"], atelier["enfants"]), ("Atelier enfants", 6, True))
        # Sans adresse de billetterie configurée : le lien de réservation de la fiche.
        self.assertEqual(atelier["billetterie"], {"url": atelier["lienResa"], "raison": "non_lue"})

        k = par_id[kandinsky]
        self.assertTrue(k["tempsReel"])
        self.assertNotIn("billetterie", k)  # créneaux lus : pas de renvoi vers la billetterie
        self.assertNotIn("billetterie", par_id["qfap:1009"])
        self.assertEqual(k["image"], "https://exemple.test/k.jpg")
        # Plusieurs photos : celles de toutes les périodes d'un même billet, sans doublon.
        self.assertEqual(k["images"], ["https://exemple.test/k.jpg", "https://exemple.test/k-salle.jpg"])
        # Fiche open data : couverture puis images de la description (adresses complètes, en https).
        self.assertEqual(expo["image"], "https://exemple.test/1001.jpg")
        self.assertEqual(expo["images"], ["https://exemple.test/1001.jpg", "https://exemple.test/1001-salle.jpg",
                                          "https://exemple.test/1001-detail.jpg"])
        # Billet rattaché à une fiche open data : son visuel s'ajoute à la couverture de la fiche.
        self.assertEqual(par_id["qfap:1007"]["images"], ["https://exemple.test/1007.jpg",
                                                         "https://billetterie.test-mad.fr/medias/731.png"])
        # Le billet général d'un lieu ne donne pas sa photo aux expositions qui reçoivent ses créneaux.
        self.assertNotIn("images", par_id["qfap:1009"])
        self.assertNotIn("image", par_id["qfap:1009"])
        # Une seule photo : pas de liste.
        self.assertNotIn("images", par_id[visite_mad])
        self.assertEqual(k["lieu"], "Centre Pompidou")
        for rattachee in ("qfap:1006", "qfap:1007", "qfap:1008", "qfap:1009"):
            self.assertTrue(par_id[rattachee].get("tempsReel"), rattachee)
        visite = par_id[visite_mad]
        self.assertEqual((visite["type"], visite["lieu"]), ("Événement", "Musée des Arts décoratifs"))
        self.assertEqual((visite["lat"], visite["arrondissement"]), (48.8631, "75001"))  # repris de l'open data

        creneaux = [(c["item"], c["debut"], c["dispo"], c.get("places")) for c in d["creneaux"]]
        # SecuTix : jour complet sans détail ; dans les 30 jours, le détail heure par heure remplace le résumé du jour.
        self.assertIn((kandinsky, _jour(0).isoformat(), "Complet", None), creneaux)
        self.assertEqual([c[1:3] for c in creneaux if c[0] == kandinsky and c[1].startswith(str(_jour(2)))],
                         [(f"{_jour(2)}T10:00", "Disponible"), (f"{_jour(2)}T10:30", "Peu de places"),
                          (f"{_jour(2)}T11:00", "Complet")])
        self.assertIn((kandinsky, f"{_jour(4)}T14:00", "Peu de places", None), creneaux)
        self.assertNotIn((kandinsky, _jour(4).isoformat(), "Peu de places", None), creneaux)
        self.assertIn((kandinsky, f"{_jour(20)}T16:00", "Disponible", None), creneaux)
        self.assertNotIn((kandinsky, _jour(20).isoformat(), "Disponible", None), creneaux)
        # Même billet publié sous un autre numéro (autre période) : une seule fiche, dates prolongées.
        # Au-delà de 30 jours : résumé du jour seulement.
        self.assertIn((kandinsky, _jour(30).isoformat(), "Disponible", None), creneaux)
        self.assertNotIn(_jour(-1).isoformat(), [c[1] for c in creneaux])
        self.assertIn(("qfap:1006", f"{_jour(1)}T15:00", "Disponible", None), creneaux)
        # Billet général du lieu : mêmes créneaux pour l'exposition sans billet propre, pas pour l'atelier.
        self.assertIn(("qfap:1009", f"{_jour(2)}T10:30", "Peu de places", None), creneaux)
        self.assertIn(("qfap:1009", _jour(0).isoformat(), "Complet", None), creneaux)
        self.assertNotIn(("qfap:1006", f"{_jour(2)}T10:30", "Peu de places", None), creneaux)
        # MAD : places exactes par horaire dans les 30 jours ; dates plus lointaines sans détail.
        self.assertEqual([c[1:] for c in creneaux if c[0] == "qfap:1007"], [
            (f"{_jour(1)}T11:00", "Disponible", 38), (f"{_jour(1)}T11:30", "Peu de places", 3),
            (f"{_jour(1)}T12:00", "Complet", 0), (f"{_jour(12)}T14:00", "Disponible", 15),
            (_jour(40).isoformat(), "Inconnue", None)])
        self.assertIn((visite_mad, f"{_jour(2)}T14:00", "Disponible", 15), creneaux)
        # Grand Palais : places restantes par jour.
        self.assertEqual([c[1:] for c in creneaux if c[0] == "qfap:1008"], [
            (_jour(1).isoformat(), "Disponible", 3969), (_jour(3).isoformat(), "Complet", 0),
            (_jour(5).isoformat(), "Peu de places", 40)])
        # See Tickets (Orsay) : jours complets, heures des 30 prochains jours, résumé au-delà ;
        # billet général recopié sur l'exposition du lieu ; ateliers enfants trouvés dans une sous-rubrique.
        for cible in ("qfap:1010",):
            self.assertEqual([c[1:3] for c in creneaux if c[0] == cible], [
                (_jour(1).isoformat(), "Complet"), (f"{_jour(2)}T09:30", "Disponible"),
                (f"{_jour(2)}T10:00", "Complet"), (_jour(40).isoformat(), "Disponible")], cible)
        self.assertTrue(par_id["qfap:1010"]["tempsReel"])
        self.assertNotIn("billetterie", par_id["qfap:1010"])
        atelier_o = par_id[atelier_orsay]
        self.assertEqual((atelier_o["titre"], atelier_o["enfants"], atelier_o["ageMin"]), ("Peindre en plein air (7-11 ans)", True, 7))
        self.assertEqual([c[1:3] for c in creneaux if c[0] == atelier_orsay], [(f"{_jour(3)}T14:30", "Disponible")])
        self.assertFalse(any("ei200" in u for u in self.requetes))  # produit exclu (contremarque)
        # Visite guidée (catégorie « visite » de l'adresse) : un événement, pas une exposition ; accents conservés.
        self.assertEqual((par_id[visite_orsay]["titre"], par_id[visite_orsay]["type"]),
                         ("Les chefs-d’œuvre – le musée", "Événement"))
        # Séances de l'atelier dans les 30 jours (la séance à J+45 est au-delà).
        self.assertEqual([c[1] for c in creneaux if c[0] == "qfap:1003"],
                         [f"{_jour(2)}T14:00", f"{_jour(9)}T14:00"])
        self.assertEqual(creneaux, sorted(creneaux, key=lambda c: c[1]))
        # robots.txt respecté, boutique désactivée jamais appelée, pas d'appel Notion en aperçu.
        self.assertFalse(any("productId=999" in u or "desactivee" in u or "notion" in u for u in self.requetes))
        # Billets exclus par la configuration (titre ou lieu) : ni fiche, ni créneaux, ni détail horaire.
        self.assertFalse(any(i["id"].endswith((":504", ":505")) for i in d["items"]))
        self.assertFalse(any(c[0].endswith((":504", ":505")) for c in creneaux))
        self.assertFalse(any(re.search(r"productId=50[45]&", u) for u in self.requetes))
        # Pas de détail horaire demandé pour un jour complet, passé ou au-delà de 30 jours.
        for jour in (_jour(-1), _jour(0)):
            self.assertNotIn(f"productId=501&date={jour:%d.%m.%Y}", " ".join(self.requetes))

    def test_notes_telerama_rattachees_et_memorisees(self):
        self.lancer("--dry-run")
        d = self.lire_export()
        notes = {i["id"]: i["critiques"] for i in d["items"] if i.get("critiques")}
        self.assertEqual(notes, {"qfap:1008": [{"source": "Télérama", "note": 3, "sur": 5, "url": CRITIQUE_CEZANNE}]})
        # Seules les critiques (« _cri- ») sont ouvertes, pas les autres articles de la rubrique.
        self.assertNotIn(ACTU_TELERAMA, self.requetes)
        # Les critiques lues sont mémorisées (avec ou sans note) : une note ne change pas.
        memo = json.loads((self.racine / "data" / "critiques.json").read_text(encoding="utf-8"))
        self.assertEqual(memo[CRITIQUE_CEZANNE]["note"], 3)
        self.assertEqual(memo[CRITIQUE_BAL]["lieu"], "Le Bal")
        self.assertIsNone(memo[CRITIQUE_LYON]["note"])
        # Le lendemain : seule la liste est relue, pas les articles déjà vus ; la note reste affichée.
        self.requetes.clear()
        self.lancer("--dry-run")
        self.assertIn(f"{TELERAMA}/expositions/", self.requetes)
        self.assertFalse(any("_cri-" in u for u in self.requetes), self.requetes)
        self.assertEqual({i["id"] for i in self.lire_export()["items"] if i.get("critiques")}, {"qfap:1008"})

    def test_file_d_attente_signalee_sans_bloquer_les_autres_sources(self):
        config = json.loads((self.racine / "config" / "billetteries.json").read_text(encoding="utf-8"))
        config["secutix"].insert(0, {"nom": "Musées en file", "base": FILE, "catalogue": "/list/otherProducts",
                                     "lieu": "Paris Musées", "actif": True})
        (self.racine / "config" / "billetteries.json").write_text(json.dumps(config), encoding="utf-8")
        sortie = self.lancer("--dry-run")
        self.assertIn("! Musées en file : file d'attente active, boutique ignorée aujourd'hui", sortie)
        # Le journal dit vers quel serveur la billetterie a renvoyé le robot, et après combien de pages lues.
        self.assertIn("Musées en file : renvoi vers peak.test-secutix.com après 1 page(s) lue(s)", sortie)
        d = self.lire_export()
        self.assertEqual(len(d["erreurs"]), 1)
        self.assertIn("secutix:billetterie.test-pompidou.fr:501", {i["id"] for i in d["items"]})
        self.assertFalse(any("peak.test-secutix" in u for u in self.requetes))

    def regler_pompidou(self, **reglages):
        config = json.loads((self.racine / "config" / "billetteries.json").read_text(encoding="utf-8"))
        config["secutix"][0].update(reglages)
        (self.racine / "config" / "billetteries.json").write_text(json.dumps(config), encoding="utf-8")

    def test_billetterie_chargee_lue_avec_moderation(self):
        # Paris Musées déclenche sa file d'attente quand on lit trop de pages (575 la nuit du 2026-12-10) :
        # moins de jours détaillés heure par heure et des pauses plus longues pour cette boutique.
        self.regler_pompidou(jours_horaires=7, pause=3)
        self.lancer("--dry-run")
        demandes = " ".join(self.requetes)
        self.assertIn(f"productId=501&date={_jour(4):%d.%m.%Y}", demandes)
        self.assertNotIn(f"productId=501&date={_jour(20):%d.%m.%Y}", demandes)
        self.assertIn(mock.call(3.0), self.pauses.call_args_list)
        # Les jours au-delà gardent leur résumé du calendrier.
        kandinsky = "secutix:billetterie.test-pompidou.fr:501"
        creneaux = [c for c in self.lire_export()["creneaux"] if c["item"] == kandinsky]
        self.assertTrue(any(c["debut"].startswith(str(_jour(20))) for c in creneaux), creneaux)

    def test_file_d_attente_pendant_le_detail_garde_tous_les_calendriers(self):
        # Les calendriers de tous les billets sont lus d'abord, le détail heure par heure ensuite :
        # une file d'attente pendant le détail ne fait perdre aucun billet.
        self.pompidou_file_sur_detail = True
        sortie = self.lancer("--dry-run")
        self.assertIn("Centre Pompidou : renvoi vers peak.test-secutix.com", sortie)
        d = self.lire_export()
        ids = {c["item"] for c in d["creneaux"]}
        self.assertIn("secutix:billetterie.test-pompidou.fr:501", ids)
        # (le billet 502 « Atelier famille » porte ses créneaux sur la fiche open data qfap:1006)
        self.assertIn("qfap:1006", ids)
        self.assertEqual(len(d["erreurs"]), 1)
        # Une seule page de détail demandée : on s'arrête dès le renvoi.
        self.assertEqual(sum("&date=" in u for u in self.requetes), 1)

    def test_billetterie_indisponible_garde_le_releve_precedent(self):
        self.lancer("--dry-run")
        avant = self.lire_export()
        kandinsky = "secutix:billetterie.test-pompidou.fr:501"
        def pompidou(d):
            return sorted((c["item"], c["debut"], c["dispo"]) for c in d["creneaux"] if POMPIDOU in c.get("lien", ""))
        self.assertTrue(pompidou(avant))

        self.pompidou_en_file = True
        self.lancer("--dry-run")
        apres = self.lire_export()
        self.assertEqual(apres["erreurs"], ["Centre Pompidou : file d'attente active, boutique ignorée aujourd'hui"])
        # Les créneaux du relevé précédent sont gardés, datés de ce relevé ; la fiche propre à la billetterie aussi.
        self.assertEqual(pompidou(apres), pompidou(avant))
        self.assertTrue(all(c["releve"] == avant["genere"] for c in apres["creneaux"] if POMPIDOU in c.get("lien", "")))
        self.assertIn(kandinsky, {i["id"] for i in apres["items"]})
        self.assertTrue(next(i for i in apres["items"] if i["id"] == "qfap:1009")["tempsReel"])
        # Les sources lues normalement ne portent pas de date de relevé.
        self.assertFalse(any("releve" in c for c in apres["creneaux"] if "test-mad" in c.get("lien", "")))

        # Relevé précédent trop ancien (plus de 3 jours) : rien n'est repris.
        vieux = dict(avant, genere="2000-01-01T07:00")
        self.export.write_text(json.dumps(vieux), encoding="utf-8")
        self.lancer("--dry-run")
        self.assertEqual(pompidou(self.lire_export()), [])

    def test_journal_compte_les_fiches_a_plusieurs_photos(self):
        sortie = self.lancer("--dry-run")
        self.assertIn("Photos : 3 fiche(s) avec plusieurs photos", sortie)

    def test_releve_repris_expire_3_jours_apres_sa_lecture(self):
        # Une billetterie en file plusieurs jours de suite : les créneaux repris gardent la date de leur lecture
        # réelle et ne sont plus repris quand cette lecture date de plus de 3 jours.
        self.lancer("--dry-run")
        self.pompidou_en_file = True
        self.lancer("--dry-run")
        d = self.lire_export()
        self.assertTrue(any(POMPIDOU in c.get("lien", "") for c in d["creneaux"]))
        for c in d["creneaux"]:
            if "releve" in c:
                c["releve"] = "2000-01-01T07:00"
        self.export.write_text(json.dumps(d), encoding="utf-8")
        self.lancer("--dry-run")
        self.assertFalse(any(POMPIDOU in c.get("lien", "") for c in self.lire_export()["creneaux"]))

    def test_rattrapage_de_nuit_relit_seulement_les_billetteries_en_erreur(self):
        self.lancer("--dry-run")
        self.pompidou_en_file = True
        self.lancer("--dry-run")
        matin = self.lire_export()
        self.pompidou_en_file = False
        self.requetes.clear()
        self.emails.clear()
        sortie = self.lancer("--rattrapage")  # sans jeton Notion : le rattrapage ne touche ni Notion ni l'e-mail
        self.assertIn("Rattrapage : Centre Pompidou", sortie)
        nuit = self.lire_export()
        # Seuls l'open data (fiches) et la billetterie en erreur sont relus.
        self.assertTrue(any(u.startswith(POMPIDOU) for u in self.requetes))
        for autre in (MAD, ORSAY, GP, TELERAMA, NOTION_API):
            self.assertFalse(any(u.startswith(autre) for u in self.requetes), autre)
        self.assertEqual(self.emails, [])
        self.assertEqual(nuit["erreurs"], [])
        pompidou = [c for c in nuit["creneaux"] if POMPIDOU in c.get("lien", "")]
        self.assertTrue(pompidou)
        self.assertFalse(any("releve" in c for c in pompidou), "créneaux relus cette nuit")
        # Les autres billetteries gardent le relevé du matin, daté.
        mad_matin = sorted((c["item"], c["debut"]) for c in matin["creneaux"] if "test-mad" in c.get("lien", ""))
        mad_nuit = [c for c in nuit["creneaux"] if "test-mad" in c.get("lien", "")]
        self.assertEqual(sorted((c["item"], c["debut"]) for c in mad_nuit), mad_matin)
        self.assertTrue(all(c["releve"] == matin["genere"] for c in mad_nuit))
        # Fiches propres aux billetteries et notes de la presse conservées.
        self.assertTrue({i["id"] for i in matin["items"]} <= {i["id"] for i in nuit["items"]})
        self.assertEqual({i["id"] for i in nuit["items"] if i.get("critiques")}, {"qfap:1008"})

    def test_rattrapage_toujours_en_file_garde_le_releve(self):
        self.lancer("--dry-run")
        self.pompidou_en_file = True
        self.lancer("--dry-run")
        matin = self.lire_export()
        self.lancer("--rattrapage")
        nuit = self.lire_export()
        self.assertEqual(nuit["erreurs"], matin["erreurs"])
        def pompidou(d):
            return sorted((c["item"], c["debut"], c.get("releve")) for c in d["creneaux"] if POMPIDOU in c.get("lien", ""))
        self.assertEqual(pompidou(nuit), pompidou(matin))

    def test_nocturnes_liste_des_musees_et_openstreetmap(self):
        (self.racine / "config" / "nocturnes.json").write_text(json.dumps({
            "sans_nocturne": [], "osm": {"url": OVERPASS},
            "lieux": [{"nom": "Musée d'Orsay", "lieu": "musee d'orsay", "soirs": [{"jour": "jeudi", "jusqu_a": "21:45"}],
                       "source": "https://www.musee-orsay.test/", "verifie": "2026-12-10"}]}), encoding="utf-8")
        sortie = self.lancer("--dry-run")
        self.assertIn("Nocturnes :", sortie)
        items = {i["id"]: i for i in self.lire_export()["items"]}
        cassatt = items["qfap:1010"]["soirs"]  # liste vérifiée sur le site du musée
        self.assertTrue(cassatt)
        for jour, fin, source in cassatt:
            self.assertEqual(date.fromisoformat(jour).weekday(), 3)
            self.assertEqual((fin, source), (f"{jour}T21:45", "musee"))
        look = items["qfap:1007"]["soirs"]  # horaires OpenStreetMap du bâtiment
        self.assertTrue(look)
        self.assertEqual({(date.fromisoformat(j).weekday(), f[11:], s) for j, f, s in look}, {(3, "21:00", "osm")})
        self.assertNotIn("soirs", items["qfap:1008"])  # Grand Palais : ni dans la liste ni dans OpenStreetMap
        memo = json.loads((self.racine / "data" / "osm_horaires.json").read_text(encoding="utf-8"))
        self.assertEqual(memo["lieux"][0]["soirs"], {"3": "21:00"})
        # La tâche de nuit ne relit pas OpenStreetMap : elle reprend la lecture du matin.
        self.pompidou_en_file = True
        self.lancer("--dry-run")
        self.pompidou_en_file = False
        self.requetes.clear()
        self.lancer("--rattrapage")
        self.assertNotIn(OVERPASS, self.requetes)
        nuit = {i["id"]: i for i in self.lire_export()["items"]}
        self.assertEqual(nuit["qfap:1007"]["soirs"], look)

    def test_rattrapage_sans_erreur_ne_fait_rien(self):
        self.lancer("--dry-run")
        avant = self.export.read_text(encoding="utf-8")
        self.requetes.clear()
        sortie = self.lancer("--rattrapage")
        self.assertIn("Rien à rattraper", sortie)
        self.assertEqual(self.requetes, [])
        self.assertEqual(self.export.read_text(encoding="utf-8"), avant)

    def test_synchro_notion_complete_puis_idempotente(self):
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x"}
        sortie = self.lancer(env=env)
        self.assertIn("Notion expositions : 19 créées", sortie)
        expos = self.notion.actives(principal.DB_EXPOS)
        self.assertEqual(len(expos), 19)
        # Notion ne reçoit plus que les expositions (décision du 2026-12-07) : la base Créneaux n'est plus touchée.
        self.assertEqual(self.notion.actives(principal.DB_CRENEAUX), [])
        self.assertFalse(any(principal.DB_CRENEAUX in chemin for _, chemin, _ in self.notion.appels))
        # Le billet général masqué dans l'application n'est pas non plus envoyé à Notion.
        self.assertNotIn("seetickets:billetterie.test-orsay.fr:100", {id_source(p) for p in expos})
        etat = json.loads((self.racine / "data" / "etat.json").read_text(encoding="utf-8"))
        self.assertEqual(len(etat["expos"]), 19)
        # Premier passage : pas de liste de « nouveautés » envoyée par e-mail.
        self.assertFalse(any("Nouvelles" in texte for _, texte, _ in self.emails))

        # Deuxième passage identique : aucune écriture.
        self.notion.appels.clear()
        sortie = self.lancer(env=env)
        self.assertIn("0 créées, 0 mises à jour, 19 inchangées", sortie)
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
        # Base Créneaux laissée telle quelle : plus de mise à jour ni d'archivage.
        self.assertFalse(self.notion.pages[creneau_passe]["archived"])

        self.assertEqual(len(self.emails), 1)
        sujet, texte, dest = self.emails[0]
        self.assertTrue(sujet.startswith("Expos Paris – récapitulatif du"))
        self.assertEqual(dest, ["a@exemple.test", "b@exemple.test"])
        self.assertIn("Les Nymphéas revisités (Musée de l'Orangerie) : ferme dans 7 jour(s)", texte)
        self.assertIn("Créneaux disponibles sur vos favoris", texte)
        self.assertIn("Kandinsky", texte)
        self.assertNotIn("Complet", texte)

    def test_alertes_avec_les_favoris_de_l_application(self):
        # Favoris cochés dans l'application (synchronisés par Cloudflare) : les alertes e-mail les utilisent,
        # seulement ceux des destinataires des alertes.
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x",
               "ALERT_TO": "A@exemple.test", "APP_URL": "https://expo.exemple.test/",
               "ACCES_CLIENT_ID": "robot.access", "ACCES_CLIENT_SECRET": "secret-de-test"}
        self.favoris_app = {
            "a@exemple.test": {"qfap:1001": {"favori": True, "avoir": False, "t": 1},
                               "qfap:1002": {"favori": False, "avoir": False, "t": 2}},
            "c@exemple.test": {"secutix:billetterie.test-pompidou.fr:501": {"favori": True, "avoir": False, "t": 1}},
        }
        sortie = self.lancer(env=env)
        self.assertIn("Favoris de l'application : 1", sortie)
        sujet, texte, dest = self.emails[0]
        self.assertEqual(dest, ["A@exemple.test"])
        self.assertIn("Les Nymphéas revisités (Musée de l'Orangerie) : ferme dans 7 jour(s)", texte)
        self.assertNotIn("Kandinsky", texte)  # favori d'une autre personne

        # Serveur injoignable : la synchro continue avec les favoris de Notion, et le signale dans le journal.
        self.favoris_app = None
        self.emails.clear()
        sortie = self.lancer(env=env)
        self.assertIn("Favoris de l'application illisibles", sortie)
        self.assertNotIn("Nymphéas revisités (Musée de l'Orangerie) : ferme", self.emails[0][1] if self.emails else "")

    def test_source_en_panne_ne_vide_pas_l_application(self):
        self.lancer("--dry-run")
        avant = self.lire_export()
        self.opendata_en_panne = True
        # Toutes les sources en panne ou vides : l'export précédent est conservé.
        with mock.patch.object(principal.secutix, "collect", return_value=([], [], ["Centre Pompidou : HTTP 403"])), \
                mock.patch.object(principal.mad, "collect", return_value=([], [], [])), \
                mock.patch.object(principal.grandpalais, "collect", return_value=([], [], [])), \
                mock.patch.object(principal.seetickets, "collect", return_value=([], [], [])):
            sortie = self.lancer("--dry-run")
        self.assertIn("! Open data Paris : HTTP 503 sur opendata", sortie)
        self.assertEqual(self.lire_export(), avant)  # export précédent conservé

    def test_erreur_d_une_source_signalee_dans_l_export_et_l_e_mail(self):
        env = {"NOTION_TOKEN": "jeton-de-test", "GMAIL_USER": "moi@exemple.test", "GMAIL_APP_PASSWORD": "x"}
        self.opendata_en_panne = True
        self.lancer(env=env)
        d = self.lire_export()
        self.assertEqual(d["erreurs"], ["Open data Paris : HTTP 503 sur opendata"])
        self.assertEqual({i["lieu"] for i in d["items"]}, {"Centre Pompidou", "Musée des Arts décoratifs", "Musée d'Orsay"})
        self.assertIn("Sources en erreur aujourd'hui", self.emails[0][1])

    def test_sans_jeton_notion_la_synchro_s_arrete_proprement(self):
        with mock.patch.object(sys, "argv", ["expo_sync"]), mock.patch.dict("os.environ", {"NOTION_TOKEN": ""}), \
                redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
            self.assertEqual(principal.main(), 2)
        self.assertFalse(any("notion" in u for u in self.requetes))


if __name__ == "__main__":
    unittest.main()
