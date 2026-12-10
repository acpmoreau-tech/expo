"""Lecture des créneaux sur les billetteries SecuTix (Centre Pompidou, Paris Musées, Bourse de Commerce…).

La page d'un produit « timeslotpass » contient :
- un calendrier JavaScript (`calendarConfiguration`) : pour chaque date, le nombre de séances et un niveau
  de disponibilité ;
- la liste des horaires d'une journée (première date disponible, ou celle demandée avec `&date=JJ.MM.AAAA`),
  chacun marqué disponible (`available`), peu de places (`limited`) ou complet (`sold_out`).

On lit le calendrier, puis le détail heure par heure des 30 prochains jours (hors jours complets).
Option `exclure` d'une boutique : mots qui écartent un billet d'après son titre, son lieu ou son adresse (ex. sites hors
Paris du Musée de la Marine, anniversaires).
On ne lit que des pages publiques, une fois par jour, en respectant robots.txt, avec 1 s entre deux pages.
Aux heures chargées, certaines boutiques renvoient vers une file d'attente SecuTix (autre serveur) :
on ne la contourne pas, la boutique est ignorée pour la journée et signalée.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
from dataclasses import replace
import urllib.robotparser
from datetime import date, datetime, timedelta

from . import http
from .model import PARIS, Item, Slot, ajouter_images, classer, completer_lieu, fold, lieu_proche, rattacher, strip_html

BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
JOURS_HORAIRES = 30  # détail heure par heure sur les 30 prochains jours (une page par jour non complet)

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
DISPO_HORAIRE = {"available": "Disponible", "limited": "Peu de places", "sold_out": "Complet",
                 "soldout": "Complet", "unavailable": "Complet"}

PRODUCT_RE = re.compile(r'href="(/selection/timeslotpass\?productId=(\d+))"')
CAL_RE = re.compile(
    r"performanceDate:'(\d{2})\.(\d{2})\.(\d{4})',\s*numPerformances:(\d+),\s*availability:'([A-Z_]+)'"
)
SELECTION_RE = re.compile(r'selectedDateText\s*=\s*"(\d{2})\.(\d{2})\.(\d{4})"')
HORAIRE_RE = re.compile(r'timeslot_simple_container ([a-z_]+).*?timeslot_time[^>]*>\s*(\d{1,2}):(\d{2})', re.S)
JSONLD_RE = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)
TITLE_RE = re.compile(r"<title>(.*?)</title>", re.S)


class FileAttente(RuntimeError):
    def __init__(self, message: str, hote: str = ""):
        super().__init__(message)
        self.hote = hote  # serveur vers lequel la billetterie renvoie (file d'attente)


def _robots(base: str, lire=None) -> urllib.robotparser.RobotFileParser:
    rp = urllib.robotparser.RobotFileParser()
    try:
        rp.parse((lire or _get)(f"{base}/robots.txt").splitlines())
    except FileAttente:
        raise
    except RuntimeError:
        rp.parse([])  # pas de robots.txt lisible : tout est autorisé
    return rp


def _get(url: str) -> str:
    """Page de la boutique ; les redirections internes sont suivies, une redirection vers un autre serveur
    (file d'attente) arrête la lecture de la boutique."""
    for _ in range(4):
        try:
            return http.get_text(url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "fr-FR,fr"},
                                 redirect=False)
        except http.Redirection as r:
            if urllib.parse.urlsplit(r.location).netloc != urllib.parse.urlsplit(url).netloc:
                raise FileAttente("file d'attente active, boutique ignorée aujourd'hui",
                                  urllib.parse.urlsplit(r.location).netloc) from r
            url = r.location
    raise RuntimeError(f"trop de redirections sur {url}")


def _event_jsonld(page: str) -> dict:
    for block in JSONLD_RE.findall(page):
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict) and data.get("@type") == "Event":
            return data
    return {}


def _date(value) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def horaires(page: str) -> tuple[date | None, list[tuple[str, str]]]:
    """Journée affichée par la page et ses horaires [(« 10:00 », disponibilité)]."""
    m = SELECTION_RE.search(page)
    jour = date(int(m.group(3)), int(m.group(2)), int(m.group(1))) if m else None
    return jour, [(f"{int(h):02d}:{mn}", DISPO_HORAIRE.get(etat, "Inconnue")) for etat, h, mn in HORAIRE_RE.findall(page)]


def parse_product(page: str, *, base: str, product_id: str, lieu_defaut: str) -> tuple[Item, list[Slot]]:
    """Fiche et créneaux par jour d'un produit (le détail heure par heure est lu par `collect`)."""
    event = _event_jsonld(page)
    title_tag = strip_html((TITLE_RE.search(page) or [None, ""])[1], 300)
    # Titre de page : « Choix d'une date [Lieu | date | Nom du produit] - Boutique »
    inner = re.search(r"\[(.*)\]", title_tag)
    parts = [p.strip() for p in inner.group(1).split("|")] if inner else []
    titre = strip_html(event.get("name"), 200) or (parts[-1] if parts else title_tag)
    location = event.get("location") or {}
    lieu = location.get("name") or (parts[0] if len(parts) > 1 else lieu_defaut)
    url = f"{base}/selection/timeslotpass?productId={product_id}"
    item_id = f"secutix:{base.split('//')[1]}:{product_id}"
    images = event.get("image")
    images = images if isinstance(images, list) else [images]
    description = strip_html(event.get("description"))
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
    type_, enfants, age = classer(titre, description)
    item = Item(
        id=item_id,
        titre=titre,
        type=type_,
        lieu=lieu,
        debut=_date(event.get("startDate")) or (dates[0] if dates else None),
        fin=_date(event.get("endDate")) or (dates[-1] if dates else None),
        reservation="Obligatoire",
        lien_resa=url,
        page=url,
        adresse=location.get("address") or "",
        description=description,
        creneaux_temps_reel=True,
        themes=["Autre"],
        enfants=enfants,
        age_min=age,
    )
    ajouter_images(item, images)
    return item, slots


def _slots_horaires(item: Item, jour: date, liste: list[tuple[str, str]], lien: str) -> list[Slot]:
    out = []
    for heure, dispo in liste:
        h, m = map(int, heure.split(":"))
        debut = datetime(jour.year, jour.month, jour.day, h, m, tzinfo=PARIS)
        out.append(Slot(id=f"{item.id}@{debut:%Y%m%dT%H%M}", item_id=item.id, titre=f"{item.titre} – {debut:%d/%m %Hh%M}",
                        debut=debut, disponibilite=dispo, lieu=item.lieu, source="SecuTix", lien=lien, notion=False))
    return out


def collect(boutiques: list[dict], existants: list[Item] | None = None, pause: float = 1.0,
            aujourd_hui: date | None = None) -> tuple[list[Item], list[Slot], list[str]]:
    """Renvoie les nouvelles fiches, tous les créneaux et les erreurs. Un produit qui correspond à une fiche
    open data (même lien de réservation, ou même lieu et titre proche) y rattache ses créneaux."""
    existants = existants or []
    today = aujourd_hui or datetime.now(PARIS).date()
    items, slots, erreurs = [], [], []
    deja: dict[tuple[str, str], Item] = {}  # même billet publié sous plusieurs numéros (une période chacun)
    for b in boutiques:
        if not b.get("actif"):
            continue
        base = b["base"].rstrip("/")
        generaux: list[Item] = []  # billet unique donnant accès à toutes les expositions du lieu
        exclure = [fold(m) for m in b.get("exclure", [])]  # billets hors sujet (autre ville, anniversaires…)
        lues = [0]  # pages lues avant une éventuelle file d'attente (indiqué dans le journal)
        # Boutique sensible au volume (Paris Musées) : moins de jours détaillés, pauses plus longues.
        attente = float(b.get("pause", pause))
        fin_detail = today + timedelta(days=int(b.get("jours_horaires", JOURS_HORAIRES)))
        a_detailler: list[tuple[Item, str, list[Slot], set]] = []

        def lire(url: str) -> str:
            page = _get(url)
            lues[0] += 1
            return page

        try:
            rp = _robots(base, lire)
            catalogue = lire(base + b["catalogue"])
            products = sorted(set(PRODUCT_RE.findall(catalogue)))
            for path, pid in products:
                if not rp.can_fetch(BROWSER_UA, base + path):
                    continue
                time.sleep(attente)
                page = lire(base + path)
                item, jours = parse_product(page, base=base, product_id=pid, lieu_defaut=b["lieu"])
                if not jours or any(m in fold(f"{item.titre} {item.lieu} {item.adresse}") for m in exclure):
                    continue
                fiche = rattacher(item.titre, item.lieu, f"productId={pid}", existants)
                general = bool(b.get("billet_general")) and fold(b["billet_general"]) in fold(item.titre)
                if fiche:  # créneaux portés par la fiche open data
                    fiche.creneaux_temps_reel = True
                    if not general:  # le visuel du billet s'ajoute à celui de la fiche
                        ajouter_images(fiche, [item.image, *item.images])
                    for s in jours:
                        s.item_id, s.id, s.lieu = fiche.id, s.id.replace(item.id, fiche.id), fiche.lieu
                    cible = fiche
                elif (fold(item.titre), fold(item.lieu)) in deja:
                    cible = deja[(fold(item.titre), fold(item.lieu))]
                    ajouter_images(cible, [item.image, *item.images])  # même billet, autre période
                    for s in jours:
                        s.item_id, s.id = cible.id, s.id.replace(item.id, cible.id)
                    cible.debut = min(d for d in (cible.debut, item.debut) if d) if (cible.debut or item.debut) else None
                    cible.fin = max(d for d in (cible.fin, item.fin) if d) if (cible.fin or item.fin) else None
                else:
                    deja[(fold(item.titre), fold(item.lieu))] = item
                    completer_lieu(item, existants)
                    items.append(item)
                    cible = item
                if b.get("billet_general") and fold(b["billet_general"]) in fold(item.titre) and cible not in generaux:
                    generaux.append(cible)
                slots.extend(jours)
                # Détail heure par heure : jour affiché par la page, puis les autres jours proches non complets.
                lien = base + path
                vus = set()
                jour, liste = horaires(page)
                if jour and today <= jour < fin_detail and liste:
                    slots.extend(_slots_horaires(cible, jour, liste, lien))
                    vus.add(jour)
                a_detailler.append((cible, lien, jours, vus))
            # Tous les calendriers sont lus avant le détail : une file d'attente qui arrive pendant le détail
            # ne fait perdre aucun billet (leurs jours gardent le résumé du calendrier).
            for cible, lien, jours, vus in a_detailler:
                for s in jours:
                    if s.debut in vus or not (today <= s.debut < fin_detail) or s.disponibilite == "Complet":
                        continue
                    url = f"{lien}&date={s.debut:%d.%m.%Y}"
                    if not rp.can_fetch(BROWSER_UA, url):
                        continue
                    time.sleep(attente)
                    jour, liste = horaires(lire(url))
                    if jour == s.debut and liste:
                        slots.extend(_slots_horaires(cible, jour, liste, lien))
        except RuntimeError as err:
            erreurs.append(f"{b['nom']} : {err}")
            if isinstance(err, FileAttente):
                print(f"  {b['nom']} : renvoi vers {err.hote or '?'} après {lues[0]} page(s) lue(s)")
        slots.extend(_partager_billet_general(generaux, slots, existants, today))
    return items, slots, erreurs


def _partager_billet_general(generaux: list[Item], slots: list[Slot], existants: list[Item],
                             today: date) -> list[Slot]:
    """Les expositions du lieu sans billet propre reçoivent les créneaux du billet général
    (ex. « Billet expositions » de la Bourse de Commerce, valable pour toutes ses expositions)."""
    copies = []
    for g in generaux:
        siens = [s for s in slots if s.item_id == g.id]
        n = len(copies)
        for e in existants:
            if (e is g or e.type != "Exposition" or e.creneaux_temps_reel or not lieu_proche(e.lieu, g.lieu)
                    or (e.fin and e.fin < today)):
                continue
            e.creneaux_temps_reel = True
            copies.extend(replace(s, id=s.id.replace(g.id, e.id, 1), item_id=e.id, lieu=e.lieu,
                                  titre=s.titre.replace(g.titre, e.titre, 1)) for s in siens)
        # Un simple billet d'entrée (« Billet expositions », « Entrée horodatée »…) dont les créneaux sont repris
        # par les expositions du lieu n'a pas besoin de sa propre fiche ; un billet au titre d'exposition la garde.
        if len(copies) > n and re.search(r"\b(billets?|entree)\b", fold(g.titre)):
            g.masque = True
    return copies
