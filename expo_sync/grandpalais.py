"""Places restantes par jour au Grand Palais (billetterie intégrée à www.grandpalais.fr).

Pour chaque fiche open data dont la page est sur le site du Grand Palais, on lit la page de l'exposition
pour trouver son identifiant de billetterie (`/fr/ticketing/start?eventId=p168&offerTypeId=1`). Ce lien
ouvre une session (cookie) et redirige vers la page « créneaux », qui contient pour chaque jour le nombre
de places restantes (`days` dans les réglages Drupal de la page). Le détail heure par heure n'est pas lu.
"""

from __future__ import annotations

import html
import json
import re
import time
import urllib.parse
import urllib.robotparser
from datetime import date, datetime, timedelta

from . import http
from .model import PARIS, Item, Slot

BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
HORIZON_JOURS = 60
PEU_DE_PLACES = 100

BILLET_RE = re.compile(r'/fr/ticketing/start\?eventId=(p\d+)&(?:amp;)?offerTypeId=(\d+)')
REGLAGES_RE = re.compile(r'<script type="application/json" data-drupal-selector="drupal-settings-json">(.*?)</script>', re.S)


def dispo(places: int) -> str:
    return "Complet" if places <= 0 else "Peu de places" if places < PEU_DE_PLACES else "Disponible"


def _get(url: str, **kw) -> str:
    headers = {"User-Agent": BROWSER_UA, "Accept-Language": "fr-FR,fr", **kw.pop("headers", {})}
    return http.get_text(url, headers=headers, **kw)


def collect(config: dict | None, existants: list[Item], pause: float = 1.0,
            aujourd_hui: date | None = None) -> tuple[list[Item], list[Slot], list[str]]:
    if not config or not config.get("actif"):
        return [], [], []
    today = aujourd_hui or datetime.now(PARIS).date()
    base = config["base"].rstrip("/")
    hote = urllib.parse.urlsplit(base).netloc
    fiches = [it for it in existants if any(urllib.parse.urlsplit(u or "").netloc == hote for u in (it.page, it.lien_resa))]
    if not fiches:
        return [], [], []
    slots, erreurs = [], []
    rp = urllib.robotparser.RobotFileParser()
    try:
        rp.parse(_get(f"{base}/robots.txt").splitlines())
    except RuntimeError:
        rp.parse([])
    for it in fiches:
        page_url = next(u for u in (it.page, it.lien_resa) if urllib.parse.urlsplit(u or "").netloc == hote)
        try:
            if not rp.can_fetch(BROWSER_UA, page_url):
                continue
            time.sleep(pause)
            billets = BILLET_RE.findall(html.unescape(_get(page_url)))
            if not billets:
                continue
            evenement, offre = min(billets, key=lambda b: int(b[1]))  # billet d'entrée simple (offre n° 1)
            depart = f"{base}/fr/ticketing/start?eventId={evenement}&offerTypeId={offre}&purchasingPath=event"
            time.sleep(pause)
            try:
                _get(depart, redirect=False)
                continue  # pas de redirection : pas de page de créneaux
            except http.Redirection as r:
                cible, cookie = r.location, r.cookie
            if urllib.parse.urlsplit(cible).netloc != hote:
                raise RuntimeError("billetterie indisponible (redirection vers un autre serveur)")
            time.sleep(pause)
            page = _get(cible, headers={"Cookie": cookie} if cookie else {})
            m = REGLAGES_RE.search(page)
            if not m:
                raise RuntimeError("page des créneaux sans calendrier")
            jours = json.loads(m.group(1)).get("days") or []
            if isinstance(jours, dict):  # plusieurs offres : on garde celle du billet choisi
                jours = jours.get(offre) or next(iter(jours.values()), [])
            ajoutes = 0
            for j in jours:
                jour = date.fromisoformat(str(j.get("date"))[:10])
                if not (today <= jour <= today + timedelta(days=HORIZON_JOURS)):
                    continue
                places = int(j.get("availability") or 0)
                slots.append(Slot(id=f"{it.id}@{jour:%Y%m%d}", item_id=it.id, titre=f"{it.titre} – {jour:%d/%m}",
                                  debut=jour, disponibilite=dispo(places), lieu=it.lieu, source="Autre billetterie",
                                  lien=depart, places=places))
                ajoutes += 1
            if ajoutes:
                it.creneaux_temps_reel = True
        except (RuntimeError, ValueError) as err:
            erreurs.append(f"{config['nom']} ({it.titre}) : {err}")
    return [], slots, erreurs
