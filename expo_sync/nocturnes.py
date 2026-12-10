"""Nocturnes : soirs où une exposition reste ouverte après 19h.

Deux sources, en plus des horaires de l'open data (lus par l'application) :
1. `config/nocturnes.json` : nocturnes régulières des grands musées, relevées à la main sur leur site officiel
   (source et date de vérification pour chaque lieu) ;
2. OpenStreetMap (`opening_hours` des musées et galeries, API Overpass, une requête par jour) pour les lieux
   absents de cette liste. Dernière lecture gardée dans `data/osm_horaires.json` (Overpass indisponible, rattrapage
   de nuit).

Résultat : `Item.soirs` = [[jour, fin, source]] (« 2026-12-10 », « 2026-12-10T21:45 », « musee » ou « osm »)
pour les 60 prochains jours, exporté pour l'application.
"""

from __future__ import annotations

import json
import math
import re
from datetime import date, timedelta
from pathlib import Path

from . import http
from .model import Item, fold, lieu_proche

SEUIL = "19:00"  # « ferme après 19h » (choix de l'utilisateur, 2026-12-10)
HORIZON_JOURS = 60
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
OSM_JOURS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
DISTANCE_MEME_NOM = 150  # mètres : lieu OpenStreetMap de même nom
DISTANCE_MEME_BATIMENT = 40  # mètres : même bâtiment, quel que soit le nom
COLLECTION = re.compile(r"\b(collections? permanentes?|parcours permanent)\b")

# Musées, galeries et centres d'art de Paris et de la petite couronne qui publient leurs horaires.
REQUETE_OSM = """[out:json][timeout:60];
(nwr["tourism"~"^(museum|gallery)$"]["opening_hours"](48.75,2.15,48.97,2.56);
 nwr["amenity"="arts_centre"]["opening_hours"](48.75,2.15,48.97,2.56););
out center tags;"""


# --- Lecture des horaires OpenStreetMap ----------------------------------------------------------------

_PLAGE_JOURS = re.compile(r"^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$")
_HEURES = re.compile(r"^(\d\d):(\d\d)-(\d\d):(\d\d)$")


def _jours(selecteur: str) -> list[int] | None:
    jours: list[int] = []
    for morceau in selecteur.split(","):
        m = _PLAGE_JOURS.match(morceau.strip())
        if not m:
            return None
        a = OSM_JOURS.index(m.group(1))
        b = OSM_JOURS.index(m.group(2)) if m.group(2) else a
        jours += [(a + i) % 7 for i in range((b - a) % 7 + 1)]
    return jours


def soirs_osm(texte: str | None) -> dict[int, str] | None:
    """Heure de fermeture des soirs après 19h, par jour de la semaine (0 = lundi), d'après un `opening_hours`
    OpenStreetMap. Formes courantes seulement (« Tu-Su 10:00-18:00; Th 10:00-21:00 ») ; horaires saisonniers
    ou incompris → None (pas utilisés). Les règles occasionnelles (« We[1] » : premier mercredi du mois) et les
    jours fériés (« PH ») sont ignorés. « 24:00 » = minuit, « 25:00 » = 1 h du matin."""
    texte = re.sub(r'"[^"]*"', "", texte or "").strip()
    if texte == "24/7":
        return {}
    if not texte:
        return None
    fermeture: dict[int, str | None] = {}
    for regle in re.split(r";|\|\|", texte):
        regle = regle.strip()
        if not regle:
            continue
        m = re.match(r"^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)\s+(.+)$", regle)
        if re.match(r"^(PH|SH)\b", regle) or re.match(r"^(Mo|Tu|We|Th|Fr|Sa|Su)\[", regle):
            continue
        if m:
            jours, horaires = _jours(m.group(1).replace(" ", "")), m.group(2).strip()
        else:
            jours, horaires = list(range(7)), regle
        if jours is None:
            return None
        horaires = re.sub(r"\s+open$", "", horaires)
        if horaires in ("off", "closed"):
            fin = None
        else:
            fins = []
            for plage in horaires.split(","):
                h = _HEURES.match(plage.strip())
                if not h:
                    return None
                debut, f = f"{h.group(1)}:{h.group(2)}", f"{h.group(3)}:{h.group(4)}"
                fins.append(f if f > debut else f"{int(h.group(3)) + 24:02d}:{h.group(4)}")  # après minuit
            fin = max(fins)
        for j in jours:  # une règle plus loin remplace les précédentes pour ses jours (sens d'OpenStreetMap)
            fermeture[j] = fin
    return {j: f for j, f in sorted(fermeture.items()) if f and f > SEUIL}


def lire_osm(config: dict, cache: Path, aujourd_hui: date, en_ligne: bool = True) -> tuple[list[dict], str | None]:
    """Lieux OpenStreetMap ouverts après 19h au moins un soir : [{nom, lat, lon, soirs: {"3": "21:00"}}].
    En cas d'échec (ou hors ligne), la dernière lecture mémorisée ; renvoie aussi le message d'erreur."""
    memo = json.loads(cache.read_text(encoding="utf-8")) if cache.exists() else {"lieux": []}
    if not en_ligne:
        return memo["lieux"], None
    try:
        reponse = json.loads(http.request(config["url"], params={"data": REQUETE_OSM}, timeout=120, retries=2))
    except (RuntimeError, ValueError) as err:
        return memo["lieux"], f"OpenStreetMap : {err}"
    lieux = []
    for el in reponse.get("elements", []):
        tags = el.get("tags", {})
        soirs = soirs_osm(tags.get("opening_hours"))
        position = el if "lat" in el else el.get("center") or {}
        if soirs and "lat" in position:
            lieux.append({"nom": tags.get("name", ""), "lat": position["lat"], "lon": position["lon"],
                          "soirs": {str(j): f for j, f in soirs.items()}})
    cache.write_text(json.dumps({"lu": aujourd_hui.isoformat(), "lieux": lieux}, ensure_ascii=False, indent=1) + "\n",
                     encoding="utf-8")
    return lieux, None


# --- Calcul des soirs de chaque exposition --------------------------------------------------------------

def _distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance approximative en mètres (suffisante à l'échelle de Paris)."""
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    return 6_371_000 * math.hypot(x, math.radians(lat2 - lat1))


def _lieu_osm(it: Item, lieux_osm: list[dict]) -> dict | None:
    if it.lat is None or it.lon is None:
        return None
    meilleur, d_min = None, None
    for l in lieux_osm:
        d = _distance(it.lat, it.lon, l["lat"], l["lon"])
        if d <= DISTANCE_MEME_BATIMENT or (d <= DISTANCE_MEME_NOM and lieu_proche(l["nom"], it.lieu)):
            if d_min is None or d < d_min:
                meilleur, d_min = l, d
    return meilleur


def _fin(jour: date, heure: str) -> str:
    h, m = map(int, heure.split(":"))
    lendemain = h >= 24
    return f"{(jour + timedelta(days=1)) if lendemain else jour}T{h % 24:02d}:{m:02d}"


def _soir_regle(soir: dict, jour: date) -> bool:
    if JOURS.index(soir["jour"]) != jour.weekday() or jour.month in soir.get("sauf_mois", []):
        return False
    return "rang" not in soir or (jour.day - 1) // 7 + 1 == soir["rang"]


def calculer(items: list[Item], regles: dict, lieux_osm: list[dict], aujourd_hui: date) -> int:
    """Remplit `Item.soirs` des expositions ; renvoie le nombre d'expositions concernées."""
    from .export import _type  # même requalification que l'export (conférences courtes → Événement)

    sans = set(regles.get("sans_nocturne", []))
    jours = [aujourd_hui + timedelta(days=i) for i in range(HORIZON_JOURS + 1)]
    n = 0
    for it in items:
        it.soirs = []
        if _type(it) != "Exposition":
            continue
        regle = next((r for r in regles.get("lieux", []) if r["lieu"] in fold(it.lieu)), None)
        if regle and regle.get("temporaires") and COLLECTION.search(fold(it.titre)):
            continue
        osm = None if regle else _lieu_osm(it, lieux_osm)
        if not regle and not osm:
            continue
        ouverts = {a.date() for a, _ in it.ouvertures}
        for jour in jours:
            if ((it.debut and jour < it.debut) or (it.fin and jour > it.fin) or f"{jour:%m-%d}" in sans
                    or (ouverts and jour not in ouverts)):
                continue
            if regle:
                heures = [s["jusqu_a"] for s in regle["soirs"] if _soir_regle(s, jour)]
            else:
                heures = [osm["soirs"][str(jour.weekday())]] if str(jour.weekday()) in osm["soirs"] else []
            if heures:
                it.soirs.append([jour.isoformat(), _fin(jour, max(heures)), "musee" if regle else "osm"])
        n += bool(it.soirs)
    return n
