"""Créneaux du Musée des Arts Décoratifs (billetterie.madparis.fr).

La boutique publie un catalogue d'activités (`/detail-activite/…`). La page d'une activité donne son
identifiant (`ACTIVITE_ID`, `CAISSE_ID`) ; deux services web publics, ceux qu'utilise la page elle-même,
donnent ensuite les dates ouvertes à la vente, puis les séances d'une date avec le nombre exact de places
restantes. On lit le détail des 30 prochains jours ; les dates suivantes sont notées « à vérifier ».
"""

from __future__ import annotations

import json
import re
import time
import urllib.robotparser
from datetime import date, datetime, timedelta

from . import http
from .model import PARIS, Item, Slot, ajouter_images, classer, completer_lieu, rattacher, strip_html

BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
JOURS_HORAIRES = 30
HORIZON_JOURS = 60
PEU_DE_PLACES = 5  # à partir de combien de places restantes on affiche « Peu de places »

ACTIVITE_RE = re.compile(r'href="(/detail-activite/[a-z0-9-]+)"')
ID_RE = {k: re.compile(rf"\b{k}\s*=\s*(\d+)") for k in ("ACTIVITE_ID", "CAISSE_ID")}
META_RE = re.compile(r'<meta property="og:(title|description|image)" content="([^"]*)"')


def dispo(places: int) -> str:
    return "Complet" if places <= 0 else "Peu de places" if places <= PEU_DE_PLACES else "Disponible"


def _get(url: str, params: dict | None = None) -> str:
    return http.get_text(url, params=params, headers={"User-Agent": BROWSER_UA, "Accept-Language": "fr-FR,fr",
                                                      "X-Requested-With": "XMLHttpRequest"})


def _robots(base: str) -> urllib.robotparser.RobotFileParser:
    rp = urllib.robotparser.RobotFileParser()
    try:
        rp.parse(_get(f"{base}/robots.txt").splitlines())
    except RuntimeError:
        rp.parse([])
    return rp


def collect(config: dict | None, existants: list[Item] | None = None, pause: float = 1.0,
            aujourd_hui: date | None = None) -> tuple[list[Item], list[Slot], list[str]]:
    if not config or not config.get("actif"):
        return [], [], []
    existants = existants or []
    today = aujourd_hui or datetime.now(PARIS).date()
    base = config["base"].rstrip("/")
    items, slots = [], []
    try:
        rp = _robots(base)
        catalogue = _get(base + config["catalogue"])
        for chemin in sorted(set(ACTIVITE_RE.findall(catalogue))):
            if not rp.can_fetch(BROWSER_UA, base + chemin):
                continue
            time.sleep(pause)
            page = _get(base + chemin)
            ids = {k: r.search(page) for k, r in ID_RE.items()}
            if not all(ids.values()):
                continue
            activite, caisse = int(ids["ACTIVITE_ID"].group(1)), int(ids["CAISSE_ID"].group(1))
            meta = {k: strip_html(v, 1900) for k, v in META_RE.findall(page)}
            titre = meta.get("title") or chemin.rsplit("/", 1)[-1]
            params = {"caisse_id": caisse, "activite_id": activite}
            time.sleep(pause)
            brut = json.loads(_get(f"{base}/webservices/ws-dates-for-activite", params))
            jours = sorted({d for d in (_jour(x) for x in brut) if d and today <= d <= today + timedelta(days=HORIZON_JOURS)})
            if not jours:
                continue
            lien = base + chemin
            item_id = f"mad:{base.split('//')[1]}:{activite}"
            type_, enfants, age = classer(titre, meta.get("description", ""))
            item = Item(id=item_id, titre=titre, type=type_, lieu=config["lieu"], debut=jours[0], fin=jours[-1],
                        reservation="Obligatoire", lien_resa=lien, page=lien, description=meta.get("description", ""),
                        image=(meta.get("image") or "").replace("http://", "https://") or None,
                        creneaux_temps_reel=True, themes=["Autre"], enfants=enfants, age_min=age)
            fiche = rattacher(titre, config["lieu"], None, existants)
            if fiche:
                fiche.creneaux_temps_reel = True
                ajouter_images(fiche, item.image)  # le visuel de la billetterie s'ajoute à celui de la fiche
                cible = fiche
            else:
                completer_lieu(item, existants)
                items.append(item)
                cible = item
            for jour in jours:
                base_id = f"{cible.id}@{jour:%Y%m%d}"
                if jour >= today + timedelta(days=JOURS_HORAIRES):
                    slots.append(Slot(id=base_id, item_id=cible.id, titre=f"{cible.titre} – {jour:%d/%m}", debut=jour,
                                      disponibilite="Inconnue", lieu=cible.lieu, source="Autre billetterie", lien=lien))
                    continue
                time.sleep(pause)
                seances = json.loads(_get(f"{base}/webservices/ws-seances-for-date",
                                          {**params, "date-seance": f"{jour:%Y/%m/%d}"}))
                places_jour = []
                for s in seances:
                    m = re.fullmatch(r"(\d{1,2}):(\d{2})", str(s.get("heure_debut", "")))
                    if not m:
                        continue
                    places = int(s.get("places_disponibles") or 0)
                    places_jour.append(places)
                    debut = datetime(jour.year, jour.month, jour.day, int(m.group(1)), int(m.group(2)), tzinfo=PARIS)
                    slots.append(Slot(id=f"{cible.id}@{debut:%Y%m%dT%H%M}", item_id=cible.id,
                                      titre=f"{cible.titre} – {debut:%d/%m %Hh%M}", debut=debut,
                                      disponibilite=dispo(places), lieu=cible.lieu, source="Autre billetterie",
                                      lien=lien, places=places, notion=False))
                if places_jour:  # résumé du jour, pour Notion et les alertes
                    slots.append(Slot(id=base_id, item_id=cible.id, titre=f"{cible.titre} – {jour:%d/%m}", debut=jour,
                                      disponibilite=dispo(max(places_jour)), lieu=cible.lieu,
                                      source="Autre billetterie", lien=lien, seances=len(places_jour),
                                      places=sum(places_jour)))
    except (RuntimeError, ValueError) as err:
        return items, slots, [f"{config['nom']} : {err}"]
    return items, slots, []


def _jour(valeur) -> date | None:
    if isinstance(valeur, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", valeur):
        return date.fromisoformat(valeur)
    return None
