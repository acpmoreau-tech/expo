"""Collecte depuis l'open data de la Ville de Paris (« Que faire à Paris ? »)."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from . import http
from .model import PARIS, Item, Slot, ajouter_images, fold, images_html, strip_html

DATASET = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-"

WHERE = (
    'date_end >= now() and ('
    'search(qfap_tags, "Expo") or search(qfap_tags, "Enfants") or childrens is not null'
    ')'
)

# Thèmes reconnus dans les étiquettes et le titre (expressions rationnelles, sur un texte sans accents ;
# « mode » en mot entier pour ne pas prendre « art moderne » pour de la mode).
THEMES = [
    ("Art contemporain", [r"art contemporain"]),
    ("Photo", [r"\bphoto"]),
    ("Peinture", [r"\bpeinture", r"beaux-arts", r"\bpeintre"]),
    ("Sculpture", [r"\bsculpt"]),
    ("Histoire", [r"\bhistoire", r"\bpatrimoine", r"\barcheolog"]),
    ("Sciences", [r"\bscience", r"\bnature", r"\btechnolog"]),
    ("Design", [r"\bdesign", r"arts decoratifs"]),
    ("Mode", [r"\bmode\b", r"\bcouture"]),
    ("Architecture", [r"\barchitecture", r"\burbanisme"]),
    ("Immersif", [r"\bimmersi", r"\bnumerique"]),
    ("Street-art", [r"\bstreet", r"\bgraffiti"]),
]

RESERVATION = {"obligatoire": "Obligatoire", "conseillée": "Conseillée", "non": "Sans réservation"}
PRIX = {"gratuit": "Gratuit", "payant": "Payant", "gratuit sous condition": "Gratuit sous condition"}


def fetch_raw() -> list[dict]:
    return http.get_json(f"{DATASET}/exports/json", params={"where": WHERE})


def _parse_local(value: str) -> datetime | None:
    """Les occurrences portent un décalage horaire peu fiable : on garde l'heure murale, à Paris."""
    try:
        return datetime.fromisoformat(value[:19]).replace(tzinfo=PARIS)
    except ValueError:
        return None


def _parse_utc_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value).astimezone(PARIS).date()
    except ValueError:
        return None


def _occurrences(raw: str | None) -> list[tuple[datetime, datetime]]:
    out = []
    for chunk in (raw or "").split(";"):
        if "_" not in chunk:
            continue
        start_s, end_s = chunk.split("_", 1)
        start, end = _parse_local(start_s), _parse_local(end_s)
        if start:
            out.append((start, end if end and end >= start else start))
    return sorted(out)


def _age_min(text: str) -> int | None:
    m = re.search(r"(?:à|a) partir de (\d{1,2}) ?(ans|mois)", fold(text))
    if not m:
        m = re.search(r"\b(\d{1,2})\s*(?:-|à|a)\s*\d{1,2} ans\b", fold(text))
        return int(m.group(1)) if m else None
    return 0 if m.group(2) == "mois" else int(m.group(1))


def _themes(tags: str, title: str) -> list[str]:
    hay = fold(f"{tags} {title}")
    found = [name for name, motifs in THEMES if any(re.search(m, hay) for m in motifs)]
    return found or ["Autre"]


def _type(tags: str, enfants: bool) -> str:
    t = fold(tags)
    if "expo" in t:
        return "Exposition"
    if "atelier" in t:
        return "Atelier enfants" if enfants else "Activité famille"
    if "visite" in t or "balade" in t:
        return "Visite enfants" if enfants else "Activité famille"
    return "Activité famille"


def normalise(rec: dict, lieux: list[str]) -> Item | None:
    lieu = rec.get("address_name") or ""
    lieu_f = fold(lieu)
    if not any(fold(p) in lieu_f for p in lieux):
        return None
    tags = rec.get("qfap_tags") or ""
    audience = rec.get("audience") or ""
    enfants = "enfant" in fold(audience) or "enfants" in fold(tags)
    item_type = _type(tags, enfants)
    if item_type != "Exposition" and not enfants:
        return None  # hors périmètre : ni exposition ni activité pour enfants
    debut = _parse_utc_date(rec.get("date_start"))
    fin = _parse_utc_date(rec.get("date_end"))
    if debut and fin and fin < debut:
        fin = debut
    latlon = rec.get("lat_lon") or {}
    zipcode = (rec.get("address_zipcode") or "").strip()
    item = Item(
        id=f"qfap:{rec.get('id') or rec.get('event_id')}",
        titre=strip_html(rec.get("title"), 200) or "(sans titre)",
        type=item_type,
        lieu=lieu,
        debut=debut,
        fin=fin,
        themes=_themes(tags, rec.get("title") or ""),
        prix=PRIX.get((rec.get("price_type") or "").lower()),
        prix_detail=strip_html(rec.get("price_detail"), 500),
        reservation=RESERVATION.get((rec.get("access_type") or "").lower()),
        lien_resa=rec.get("access_link") or None,
        page=rec.get("url") or None,
        ouvertures=[o for o in _occurrences(rec.get("occurrences"))
                    if o[1] >= datetime.now(PARIS) - timedelta(hours=1)],
        enfants=enfants,
        age_min=_age_min(audience),
        public=strip_html(audience, 300),
        arrondissement=zipcode if re.fullmatch(r"\d{5}", zipcode) else None,
        adresse=", ".join(x for x in [rec.get("address_street"), zipcode, rec.get("address_city")] if x),
        lat=latlon.get("lat"),
        lon=latlon.get("lon"),
        description=strip_html(rec.get("lead_text") or rec.get("description")),
        image=rec.get("cover_url") or None,
        credit=strip_html(rec.get("cover_credit"), 120),
    )
    ajouter_images(item, images_html(rec.get("description")))
    return item


def collect(lieux: list[str], horizon_jours: int = 30) -> tuple[list[Item], list[Slot]]:
    items: dict[str, Item] = {}
    for rec in fetch_raw():
        item = normalise(rec, lieux)
        if item:
            items[item.id] = item
    # Les séances des activités enfants deviennent des créneaux (disponibilité inconnue).
    limite = datetime.now(PARIS) + timedelta(days=horizon_jours)
    slots = []
    for item in items.values():
        if item.type == "Exposition":
            continue
        for start, _end in item.ouvertures:
            if start > limite:
                break
            slots.append(Slot(
                id=f"{item.id}@{start:%Y%m%dT%H%M}",
                item_id=item.id,
                titre=f"{item.titre} – {start:%d/%m %Hh%M}",
                debut=start,
                disponibilite="Inconnue",
                lieu=item.lieu,
                source="Open data",
                lien=item.lien_resa,
            ))
    return list(items.values()), slots
