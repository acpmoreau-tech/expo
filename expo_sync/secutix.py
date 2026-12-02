"""Lecture des créneaux sur les billetteries SecuTix (Centre Pompidou, Paris Musées…).

La page d'un produit « timeslotpass » contient un calendrier JavaScript
(`calendarConfiguration`) qui donne, pour chaque date, le nombre de séances et un
niveau de disponibilité. On lit uniquement ces pages publiques, une fois par jour,
en respectant robots.txt.
"""

from __future__ import annotations

import json
import re
import time
import urllib.robotparser
from datetime import datetime

from . import http
from .model import PARIS, Item, Slot, strip_html

BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

DISPO = {
    "GOOD": "Disponible",
    "MEDIUM": "Peu de places",
    "LOW": "Peu de places",
    "BAD": "Peu de places",
    "FEW": "Peu de places",
    "SOLD_OUT": "Complet",
    "SOLDOUT": "Complet",
    "NONE": "Complet",
    "FULL": "Complet",
    "UNAVAILABLE": "Complet",
}

PRODUCT_RE = re.compile(r'href="(/selection/timeslotpass\?productId=(\d+))"')
CAL_RE = re.compile(
    r"performanceDate:'(\d{2})\.(\d{2})\.(\d{4})',\s*numPerformances:(\d+),\s*availability:'([A-Z_]+)'"
)
JSONLD_RE = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)
TITLE_RE = re.compile(r"<title>(.*?)</title>", re.S)


def _robots(base: str) -> urllib.robotparser.RobotFileParser:
    rp = urllib.robotparser.RobotFileParser()
    try:
        rp.parse(http.get_text(f"{base}/robots.txt", headers={"User-Agent": BROWSER_UA}).splitlines())
    except RuntimeError:
        rp.parse([])  # pas de robots.txt lisible : tout est autorisé
    return rp


def _get(url: str) -> str:
    return http.get_text(url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "fr-FR,fr"})


def _event_jsonld(page: str) -> dict:
    for block in JSONLD_RE.findall(page):
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict) and data.get("@type") == "Event":
            return data
    return {}


def parse_product(page: str, *, base: str, product_id: str, lieu_defaut: str) -> tuple[Item, list[Slot]]:
    event = _event_jsonld(page)
    title_tag = strip_html((TITLE_RE.search(page) or [None, ""])[1], 300)
    # Titre de page : « Choix d'une date [Lieu | date | Nom du produit] - Boutique »
    inner = re.search(r"\[(.*)\]", title_tag)
    parts = [p.strip() for p in inner.group(1).split("|")] if inner else []
    titre = strip_html(event.get("name"), 200) or (parts[-1] if parts else title_tag)
    location = event.get("location") or {}
    lieu = location.get("name") or (parts[0] if parts else lieu_defaut)
    url = f"{base}/selection/timeslotpass?productId={product_id}"
    item_id = f"secutix:{base.split('//')[1]}:{product_id}"
    image = event.get("image")
    if isinstance(image, list):
        image = image[0] if image else None
    slots = []
    for dd, mm, yyyy, nb, avail in CAL_RE.findall(page):
        jour = datetime(int(yyyy), int(mm), int(dd), tzinfo=PARIS).date()
        slots.append(Slot(
            id=f"{item_id}@{jour:%Y%m%d}",
            item_id=item_id,
            titre=f"{titre} – {jour:%d/%m}",
            debut=jour,
            disponibilite=DISPO.get(avail, "Inconnue"),
            lieu=lieu,
            source="SecuTix",
            lien=url,
            seances=int(nb),
        ))
    dates = sorted(s.debut for s in slots)
    item = Item(
        id=item_id,
        titre=titre,
        type="Exposition",
        lieu=lieu,
        debut=dates[0] if dates else None,
        fin=dates[-1] if dates else None,
        reservation="Obligatoire",
        lien_resa=url,
        page=url,
        adresse=location.get("address") or "",
        description=strip_html(event.get("description")),
        image=image if isinstance(image, str) else None,
        creneaux_temps_reel=True,
        themes=["Autre"],
    )
    return item, slots


def collect(boutiques: list[dict], pause: float = 1.0) -> tuple[list[Item], list[Slot], list[str]]:
    items, slots, erreurs = [], [], []
    for b in boutiques:
        if not b.get("actif"):
            continue
        base = b["base"].rstrip("/")
        try:
            rp = _robots(base)
            catalogue = _get(base + b["catalogue"])
            products = sorted(set(PRODUCT_RE.findall(catalogue)))
            for path, pid in products:
                if not rp.can_fetch(BROWSER_UA, base + path):
                    continue
                time.sleep(pause)
                page = _get(base + path)
                item, s = parse_product(page, base=base, product_id=pid, lieu_defaut=b["lieu"])
                if s:
                    items.append(item)
                    slots.extend(s)
        except RuntimeError as err:
            erreurs.append(f"{b['nom']} : {err}")
    return items, slots, erreurs
