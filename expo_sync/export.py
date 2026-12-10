"""Export JSON lu par l'application web (`site/data/expos.json`).

Fichier compact, sans aucun secret : uniquement des données publiques (open data, billetteries).
Les heures sont écrites en heure de Paris, sans décalage (« 2026-12-02T10:30 »).
"""

from __future__ import annotations

import json
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path

from .model import PARIS, Item, Slot

HORIZON_JOURS = 60  # ouvertures et créneaux exportés
REPRISE_JOURS = 3  # âge maximal d'un relevé repris quand une billetterie est indisponible


def _quand(value: datetime | date | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone(PARIS).strftime("%Y-%m-%dT%H:%M")
    return value.isoformat()


def _type(it: Item) -> str:
    """L'open data étiquette « Expo » des conférences, ateliers ou visites ponctuels liés à une expo :
    on les distingue (courte durée et peu de dates) pour ne garder que les vraies expositions."""
    if it.id.startswith("qfap:") and it.type == "Exposition" and it.debut and it.fin and (it.fin - it.debut).days < 21 and len(it.ouvertures) <= 4:
        return "Événement"
    return it.type


def _item(it: Item, limite: datetime) -> dict:
    ouvertures = [[_quand(a), _quand(b)] for a, b in it.ouvertures if a <= limite]
    data = {
        "id": it.id,
        "titre": it.titre,
        "type": _type(it),
        "lieu": it.lieu,
        "debut": _quand(it.debut),
        "fin": _quand(it.fin),
        "themes": it.themes,
        "prix": it.prix,
        "prixDetail": it.prix_detail,
        "reservation": it.reservation,
        "lienResa": it.lien_resa,
        "page": it.page,
        "enfants": it.enfants,
        "ageMin": it.age_min,
        "public": it.public,
        "arrondissement": it.arrondissement,
        "adresse": it.adresse,
        "lat": it.lat,
        "lon": it.lon,
        "description": it.description,
        "image": it.image,
        "credit": it.credit,
        "images": [it.image, *it.images] if it.image and it.images else None,  # galerie : seulement si plusieurs
        "tempsReel": it.creneaux_temps_reel,
        "billetterie": it.billetterie,
        "critiques": it.critiques,
        "ouvertures": ouvertures,
        "soirs": [s for s in it.soirs if s[0] <= limite.date().isoformat()],
    }
    # On retire les champs vides pour alléger le fichier.
    return {k: v for k, v in data.items() if v not in (None, "", [], False)}


def _slot(s: Slot) -> dict:
    data = {
        "item": s.item_id,
        "debut": _quand(s.debut),
        "dispo": s.disponibilite,
        "source": s.source,
        "lien": s.lien,
        "seances": s.seances,
        "places": s.places,
    }
    return {k: v for k, v in data.items() if v is not None}


def _hote(url: str | None) -> str:
    return urllib.parse.urlsplit(url or "").netloc


def _reprendre(precedent: dict, payload: dict, hotes: set[str], aujourd_hui: date) -> None:
    """Billetterie indisponible aujourd'hui (file d'attente, panne) : on garde ses créneaux du relevé précédent
    pour les jours qu'aucune source n'a donnés aujourd'hui, avec la date de ce relevé (« releve »)."""
    genere = precedent.get("genere") or ""

    def recent(releve: str) -> bool:  # lecture réelle de moins de REPRISE_JOURS jours
        try:
            return (aujourd_hui - date.fromisoformat(releve[:10])).days <= REPRISE_JOURS
        except ValueError:
            return False

    deja = {(c["item"], c["debut"][:10]) for c in payload["creneaux"]}
    # Un créneau déjà repris garde la date de sa lecture réelle (plusieurs jours de file d'attente de suite).
    repris = [dict(c, releve=c.get("releve", genere)) for c in precedent.get("creneaux", [])
              if _hote(c.get("lien")) in hotes and c["debut"][:10] >= aujourd_hui.isoformat()
              and (c["item"], c["debut"][:10]) not in deja and recent(c.get("releve", genere))]
    if not repris:
        return
    concernes = {c["item"] for c in repris}
    items = {i["id"]: i for i in payload["items"]}
    for i in precedent.get("items", []):
        if i["id"] in concernes and i["id"] not in items:
            payload["items"].append(i)
            items[i["id"]] = i
    for item_id in concernes:
        if item_id in items:
            items[item_id]["tempsReel"] = True
            items[item_id].pop("billetterie", None)
    payload["creneaux"] = sorted(payload["creneaux"] + [c for c in repris if c["item"] in items], key=lambda c: c["debut"])


def write(path: Path, items: list[Item], slots: list[Slot], erreurs: list[str],
          hotes_en_erreur: set[str] | None = None) -> int:
    """Écrit l'export et renvoie le nombre d'octets. Les créneaux des billetteries de `hotes_en_erreur`
    sont repris du précédent export (voir `_reprendre`)."""
    masques = {i.id for i in items if i.masque}
    items = [i for i in items if not i.masque]
    slots = [s for s in slots if s.item_id not in masques]
    now = datetime.now(PARIS)
    limite = now + timedelta(days=HORIZON_JOURS)
    aujourd_hui = now.date()

    def jour(s: Slot) -> date:
        return s.debut.date() if isinstance(s.debut, datetime) else s.debut

    # Un jour détaillé heure par heure n'a pas besoin de son résumé.
    detailles = {(s.item_id, jour(s)) for s in slots if isinstance(s.debut, datetime) and not s.notion}
    creneaux = sorted((s for s in slots if aujourd_hui <= jour(s) <= limite.date()
                       and not (not isinstance(s.debut, datetime) and (s.item_id, jour(s)) in detailles)),
                      key=lambda s: _quand(s.debut))
    payload = {
        "genere": now.strftime("%Y-%m-%dT%H:%M"),
        "items": [_item(i, limite) for i in sorted(items, key=lambda i: (i.fin or date.max, i.titre))],
        "creneaux": [_slot(s) for s in creneaux],
        "erreurs": erreurs,
    }
    if hotes_en_erreur and path.exists():
        try:
            precedent = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            precedent = {}
        _reprendre(precedent, payload, hotes_en_erreur, aujourd_hui)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))
