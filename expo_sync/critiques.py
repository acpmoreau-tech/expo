"""Notes de la presse sur les expositions (Télérama pour commencer).

Les critiques de Télérama sont réservées aux abonnés, mais chaque page publie pour les moteurs de recherche des
données structurées (JSON-LD) : titre de l'exposition, lieu, dates et note de la rédaction (1 à 5). Seules les
expositions de Paris et de sa région en portent une. On ne lit que ces données publiques, jamais le texte de
l'article : l'application affiche la note et renvoie vers la critique (lisible avec un abonnement).

Chaque matin : la ou les pages de la rubrique (liste des articles en JSON-LD « ItemList »), puis seulement les
critiques (« _cri- ») pas encore vues, à l'intervalle demandé par robots.txt (10 s). Une note ne change pas :
les critiques lues sont mémorisées dans data/critiques.json (commité par le workflow).
"""

from __future__ import annotations

import json
import re
import time
import urllib.robotparser
from datetime import date, timedelta

from . import http
from .model import Item, lieu_proche, mots, titres_proches

LD_RE = re.compile(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
OUBLI_SANS_NOTE = 180  # jours avant d'oublier une critique sans note (elle a quitté la liste depuis longtemps)
OUBLI_TERMINEE = 30  # jours après la fin de l'exposition


def _blocs(page: str) -> list:
    out = []
    for b in LD_RE.findall(page):
        try:
            d = json.loads(b)
        except json.JSONDecodeError:
            continue
        out.extend(d if isinstance(d, list) else [d])
    return [d for d in out if isinstance(d, dict)]


def liens_critiques(page: str) -> list[str]:
    """Adresses des critiques listées par une page de rubrique (les autres articles sont ignorés)."""
    urls = [e.get("url", "") for d in _blocs(page) if d.get("@type") == "ItemList"
            for e in d.get("itemListElement", []) if isinstance(e, dict)]
    return [u for u in urls if "_cri-" in u]


def _date(v) -> str | None:
    try:
        return date.fromisoformat(str(v)[:10]).isoformat()
    except ValueError:
        return None


def lire_critique(page: str) -> dict:
    """Données publiques d'une critique : {titre, lieu, debut, fin, note, sur} (note None si absente)."""
    for d in _blocs(page):
        oeuvre = d.get("workPerformed") if isinstance(d.get("workPerformed"), dict) else {}
        note = oeuvre.get("aggregateRating") or {}
        if note.get("ratingValue") is None:
            continue
        lieu = d.get("location") if isinstance(d.get("location"), dict) else {}
        return {"titre": d.get("name") or oeuvre.get("name") or "", "lieu": lieu.get("name") or "",
                "debut": _date(d.get("startDate")), "fin": _date(d.get("endDate")),
                "note": round(float(note["ratingValue"])), "sur": int(note.get("bestRating") or 5)}
    return {"note": None}


def _correspond(c: dict, it: Item) -> bool:
    if not (c.get("lieu") and lieu_proche(c["lieu"], it.lieu)):
        return False
    if not (titres_proches(c["titre"], it.titre) or (mots(c["titre"]) and mots(c["titre"]) == mots(it.titre))):
        return False
    # Les périodes se recouvrent (une même exposition peut revenir des années plus tard).
    debut, fin = (date.fromisoformat(x) if x else None for x in (c.get("debut"), c.get("fin")))
    return not ((fin and it.debut and fin < it.debut) or (debut and it.fin and debut > it.fin))


def rattacher_notes(items: list[Item], memo: dict, source: str) -> int:
    n = 0
    for url, c in memo.items():
        if c.get("note") is None:
            continue
        for it in items:
            if _correspond(c, it) and not any(x["url"] == url for x in it.critiques):
                it.critiques.append({"source": source, "note": c["note"], "sur": c.get("sur", 5), "url": url})
                n += 1
    return n


def _oublier(memo: dict, today: date) -> None:
    for url in list(memo):
        c = memo[url]
        fin, vu = c.get("fin"), c.get("vu")
        if (c.get("note") is not None and fin and date.fromisoformat(fin) < today - timedelta(days=OUBLI_TERMINEE)) or \
                (c.get("note") is None and vu and date.fromisoformat(vu) < today - timedelta(days=OUBLI_SANS_NOTE)):
            del memo[url]


def noter(config: dict, items: list[Item], memo: dict) -> None:
    """Ajoute aux fiches les notes déjà mémorisées, sans rien lire en ligne (rattrapage de nuit)."""
    for cle, src in (config or {}).items():
        if isinstance(src, dict) and src.get("actif"):
            base = src["base"].rstrip("/")
            rattacher_notes(items, {u: c for u, c in memo.items() if u.startswith(base)}, src.get("nom", cle))


def collect(config: dict, items: list[Item], memo: dict, aujourd_hui: date | None = None) -> list[str]:
    """Met à jour `memo` (critiques lues) et ajoute les notes aux fiches. Renvoie les erreurs."""
    today = aujourd_hui or date.today()
    erreurs = []
    for cle, src in (config or {}).items():
        if not isinstance(src, dict) or not src.get("actif"):
            continue
        base = src["base"].rstrip("/")
        pause = float(src.get("pause", 10))
        try:
            rp = urllib.robotparser.RobotFileParser()
            try:
                rp.parse(http.get_text(base + "/robots.txt").splitlines())
            except RuntimeError:
                rp.parse([])
            pause = max(pause, float(rp.crawl_delay(http.USER_AGENT) or 0))
            nouvelles = []
            for chemin in src.get("listes", []):
                if not rp.can_fetch(http.USER_AGENT, base + chemin):
                    continue
                time.sleep(pause)
                for u in liens_critiques(http.get_text(base + chemin)):
                    if u not in memo and u not in nouvelles and rp.can_fetch(http.USER_AGENT, u):
                        nouvelles.append(u)
            for u in nouvelles[: int(src.get("max_nouvelles", 40))]:
                time.sleep(pause)
                memo[u] = {**lire_critique(http.get_text(u)), "vu": today.isoformat()}
        except RuntimeError as err:
            erreurs.append(f"{src.get('nom', cle)} : {err}")
        rattacher_notes(items, {u: c for u, c in memo.items() if u.startswith(base)}, src.get("nom", cle))
    _oublier(memo, today)
    return erreurs
