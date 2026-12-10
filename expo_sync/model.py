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
    billetterie: dict | None = None  # {"url", "raison"} quand les créneaux ne peuvent pas être lus
    critiques: list[dict] = field(default_factory=list)  # notes de la presse : {"source", "note", "sur", "url"}
    credit: str = ""  # crédit de la photo
    images: list[str] = field(default_factory=list)  # autres photos (description, billetteries rattachées)
    soirs: list[list[str]] = field(default_factory=list)  # nocturnes : [jour, fin, "musee" | "osm"] (nocturnes.py)
    masque: bool = False  # billet général du lieu, déjà recopié sur ses expositions : pas de fiche à part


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
    places: int | None = None  # places restantes, quand la billetterie les donne
    notion: bool = True  # False : détail heure par heure, réservé à l'application web


MAX_PHOTOS = 8
IMG_SRC_RE = re.compile(r"""<img\b[^>]*?\bsrc=["']([^"']+)["']""", re.I)


def images_html(texte: str | None) -> list[str]:
    """Adresses des images d'un texte HTML (description open data)."""
    return IMG_SRC_RE.findall(texte or "")


def ajouter_images(item: "Item", urls) -> None:
    """Ajoute des photos à une fiche : adresses complètes seulement, en https, sans doublon ; la première devient
    l'image principale si la fiche n'en a pas."""
    if isinstance(urls, str):
        urls = [urls]
    for u in urls or []:
        if not isinstance(u, str):
            continue
        u = html.unescape(u.strip())
        if u.startswith("http://"):
            u = "https://" + u[len("http://"):]
        if not u.startswith("https://") or u == item.image or u in item.images:
            continue
        if not item.image:
            item.image = u
        elif len(item.images) < MAX_PHOTOS - 1:
            item.images.append(u)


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


# --- Rapprochement d'un produit de billetterie avec une fiche open data ---------------------------------

MOTS_VIDES = {
    "les", "des", "une", "aux", "par", "pour", "avec", "dans", "sur", "du", "de", "la", "le", "et", "en", "au",
    "the", "and", "of", "exposition", "expo", "focus", "musee", "museum", "cabinet", "billet", "entree",
}
# Mots qui désignent une activité (visite, atelier…) plutôt qu'une exposition.
MOTS_ACTIVITE = {
    "visite", "atelier", "conference", "conte", "guidee", "vg", "va", "workshop", "nocturne", "lecture",
    "rencontre", "balade", "tournoi", "sieste", "meditation", "animation", "soiree", "parcours", "stage",
}
MOTS_ENFANTS = re.compile(r"\b(famille|enfants?|baby|bebe|tout-petits|junior|kids?|family)\b")
AGE = re.compile(r"(?:des|a partir de|dès|dés)\s*(\d{1,2})\s*ans|\(?(\d{1,2})\s*(?:[-/a]|à)\s*\d{1,2}\s*ans|\((\d{1,2})\s*ans\)")
# Mots trop courants pour reconnaître un lieu.
MOTS_LIEU_GENERIQUES = MOTS_VIDES | {
    "paris", "maison", "galerie", "grande", "petite", "espace", "visits", "activities", "visites", "activites",
    "jardin", "plantes", "nationale", "national", "collection", "salle", "fondation", "palais", "beaux", "arts",
}


def _singulier(mot: str) -> str:
    return mot[:-1] if len(mot) > 3 and mot.endswith(("s", "x")) else mot


def mots(texte: str) -> set[str]:
    """Mots significatifs d'un titre, sans accents ni pluriel."""
    return {_singulier(m) for m in re.findall(r"[a-z0-9]+", fold(texte))
            if (len(m) >= 3 or m in MOTS_ACTIVITE) and m not in MOTS_VIDES}


def titres_proches(a: str, b: str) -> bool:
    """Même exposition ? Le titre le plus court est presque entièrement contenu dans l'autre, et les deux
    sont du même genre (une « visite guidée de l'expo X » n'est pas l'expo X)."""
    ma, mb = mots(a), mots(b)
    if bool(ma & MOTS_ACTIVITE) != bool(mb & MOTS_ACTIVITE):
        return False
    court = min(ma, mb, key=len)
    return len(court) >= 2 and len(ma & mb) >= 0.8 * len(court)


def marquer_billetteries(items: list[Item], regles: list[dict]) -> None:
    """Fiches d'un lieu dont la billetterie ne peut pas être lue (protégée contre les robots, ou format non
    pris en charge) : on garde le lien direct vers ses créneaux, pour un bouton « Voir les créneaux »."""
    for it in items:
        if it.creneaux_temps_reel:
            continue
        for r in regles:
            if fold(r["lieu"]) in fold(it.lieu):
                url = r.get("url") or it.lien_resa or it.page
                if url:
                    it.billetterie = {"url": url, "raison": r["raison"]}
                break


def lieu_proche(a: str, b: str) -> bool:
    """Deux noms désignent le même lieu s'ils partagent un mot distinctif (« Cernuschi », « Commerce »…)."""
    ma = {m for m in mots(a) if m not in MOTS_LIEU_GENERIQUES and len(m) >= 5}
    mb = {m for m in mots(b) if m not in MOTS_LIEU_GENERIQUES and len(m) >= 5}
    return bool(ma & mb)


def classer(titre: str, texte: str = "") -> tuple[str, bool, int | None]:
    """Type, public enfants et âge minimum d'un produit de billetterie, d'après son titre."""
    t = fold(titre)
    enfants = bool(MOTS_ENFANTS.search(t)) or bool(AGE.search(t))
    m = AGE.search(t) or AGE.search(fold(texte))
    age = next((int(g) for g in m.groups() if g), None) if m else None
    activite = bool(mots(titre) & MOTS_ACTIVITE)
    if enfants:
        if "atelier" in t or "workshop" in t:
            return "Atelier enfants", True, age
        if "visite" in t or "conte" in t or "balade" in t:
            return "Visite enfants", True, age
        return "Activité famille", True, age
    return ("Événement" if activite else "Exposition"), False, None


def rattacher(titre: str, lieu: str, lien: str | None, fiches: list[Item]) -> Item | None:
    """Fiche open data correspondant à un produit de billetterie : même lien de réservation,
    sinon même lieu et titre proche."""
    if lien:
        motif = re.compile(re.escape(lien) + r"(?![0-9A-Za-z])")
        for it in fiches:
            if it.lien_resa and motif.search(it.lien_resa):
                return it
    for it in fiches:
        if lieu_proche(lieu, it.lieu) and titres_proches(titre, it.titre):
            return it
    return None


def lieu_connu(lieu: str, fiches: list[Item]) -> Item | None:
    """Une fiche open data du même lieu, pour reprendre adresse, arrondissement et coordonnées."""
    return next((it for it in fiches if it.lat is not None and lieu_proche(lieu, it.lieu)), None)


def completer_lieu(item: Item, fiches: list[Item]) -> None:
    modele = lieu_connu(item.lieu, fiches)
    if modele:
        item.lieu, item.adresse = modele.lieu, modele.adresse or item.adresse
        item.arrondissement, item.lat, item.lon = modele.arrondissement, modele.lat, modele.lon
