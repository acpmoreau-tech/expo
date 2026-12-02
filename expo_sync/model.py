"""Structures communes et utilitaires de normalisation."""

from __future__ import annotations

import html
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")


@dataclass
class Item:
    """Une exposition ou une activité (une ligne de la base Notion « Expositions »)."""

    id: str
    titre: str
    type: str  # Exposition | Atelier enfants | Visite enfants | Activité famille
    lieu: str
    debut: date | None = None
    fin: date | None = None
    themes: list[str] = field(default_factory=list)
    prix: str | None = None  # Gratuit | Payant | Gratuit sous condition
    prix_detail: str = ""
    reservation: str | None = None  # Obligatoire | Conseillée | Sans réservation
    lien_resa: str | None = None
    page: str | None = None
    ouvertures: list[tuple[datetime, datetime]] = field(default_factory=list)
    enfants: bool = False
    age_min: int | None = None
    public: str = ""
    arrondissement: str | None = None
    adresse: str = ""
    lat: float | None = None
    lon: float | None = None
    description: str = ""
    image: str | None = None
    creneaux_temps_reel: bool = False


@dataclass
class Slot:
    """Un créneau (une ligne de la base Notion « Créneaux »)."""

    id: str
    item_id: str
    titre: str
    debut: datetime | date
    disponibilite: str  # Disponible | Peu de places | Complet | Inconnue
    lieu: str
    source: str  # SecuTix | Open data | Autre billetterie
    lien: str | None = None
    seances: int | None = None


def strip_html(text: str | None, limit: int = 1900) -> str:
    if not text:
        return ""
    text = re.sub(r"<br\s*/?>|</p>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t\xa0]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def fold(text: str) -> str:
    """Minuscules sans accents, pour comparer des noms de lieux."""
    norm = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in norm if not unicodedata.combining(c)).lower().replace("’", "'")


def format_ouvertures(ouvertures: list[tuple[datetime, datetime]], n: int = 6) -> str:
    jours = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
    parts = []
    for start, end in ouvertures[:n]:
        heure_fin = f"–{end:%Hh%M}" if end and end.date() == start.date() and end > start else ""
        parts.append(f"{jours[start.weekday()]} {start:%d/%m} {start:%Hh%M}{heure_fin}")
    reste = len(ouvertures) - n
    if reste > 0:
        parts.append(f"(+{reste} autres)")
    return " · ".join(parts)
