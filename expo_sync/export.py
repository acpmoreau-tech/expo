"""Export JSON lu par l'application web (`site/data/expos.json`).

Fichier compact, sans aucun secret : uniquement des données publiques (open data, billetteries).
Les heures sont écrites en heure de Paris, sans décalage (« 2026-12-02T10:30 »).
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path

from .model import PARIS, Item, Slot

HORIZON_JOURS = 60  # ouvertures et créneaux exportés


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
        "tempsReel": it.creneaux_temps_reel,
        "billetterie": it.billetterie,
        "ouvertures": ouvertures,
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


def write(path: Path, items: list[Item], slots: list[Slot], erreurs: list[str]) -> int:
    """Écrit l'export et renvoie le nombre d'octets."""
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
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))
