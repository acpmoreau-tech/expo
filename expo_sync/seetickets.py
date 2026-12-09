"""Créneaux des billetteries See Tickets « billetterie5 » (musée d'Orsay, musée de l'Orangerie…).

La page d'accueil d'une boutique (`/index-css5-{site}-pg1.html`) mène à des rubriques (`…-pg1-rgNNN.html`),
qui peuvent contenir des sous-rubriques, puis aux billets (`…-pg51-eiNNN.html`). La page d'un billet contient :
- `listeTimeStamps` : les jours en vente ;
- `codeEtatTimestampsIndispos` : les jours indisponibles (code 10 = complet) ;
- `evenementId`.
Les heures d'un jour sont données par le service public que la page appelle elle-même
(`/ext/billetterie5/index.php?site=…&p=11&px=11&idEvt=…&jour=…&mois=…&annee=…`) : liste {horaire, dispo}.

Les pages sont en ISO-8859-1. On respecte robots.txt (qui autorise tout le monde sauf les robots
d'entraînement d'IA), avec 1 s entre deux pages et une identité honnête. Ces boutiques refusent les accès
depuis certains serveurs (dont les sessions Claude Code) mais répondent depuis GitHub Actions.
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
from .model import PARIS, Item, Slot, ajouter_images, classer, completer_lieu, fold, rattacher
from .secutix import _partager_billet_general

JOURS_HORAIRES = 30
HORIZON_JOURS = 60
CATEGORIE_RE = re.compile(r"-(visite|atelier|spectacle|rencontre|conference|loisirs|expo)-css5-")
COMPLET = 10  # code « complet » de codeEtatTimestampsIndispos ; les autres codes (annulé, reporté) sont ignorés

JOURS_RE = re.compile(r"var listeTimeStamps = (\{.*?\});")
INDISPOS_RE = re.compile(r"var codeEtatTimestampsIndispos = (\{.*?\});")
EVT_RE = re.compile(r"var evenementId = (\d+);")
DESCRIPTION_RE = re.compile(r'<meta name="description" content="([^"]*)"')
IMAGE_RE = re.compile(r'<meta property="og:image" content="([^"]+)"')


def _get(url: str, **kw) -> str:
    brut = http.request(url, headers={"Accept-Language": "fr-FR,fr", **kw.pop("headers", {})}, **kw)
    try:
        return brut.decode("utf-8")
    except UnicodeDecodeError:
        return brut.decode("cp1252", errors="replace")  # pages annoncées ISO-8859-1, en fait Windows-1252 (œ, –)


def _liens(page: str, base: str, site: str, genre: str) -> list[str]:
    motif = re.compile(rf'href="({re.escape(base)}/[^"]*-css5-{re.escape(site)}-{genre}\d+\.html)"')
    vus: list[str] = []
    for lien in motif.findall(page):
        if lien not in vus:
            vus.append(lien)
    return vus


def parse_billet(page: str) -> tuple[int | None, str, str | None, dict[date, bool]]:
    """Identifiant, titre, image et jours d'un billet : {jour: complet ?}."""
    evt = EVT_RE.search(page)
    desc = DESCRIPTION_RE.search(page)
    titre = html.unescape(desc.group(1)).split(" -> ")[0].strip() if desc else ""
    image = IMAGE_RE.search(page)
    jours: dict[date, bool] = {}
    m = JOURS_RE.search(page)
    indispos = json.loads(INDISPOS_RE.search(page).group(1)) if INDISPOS_RE.search(page) else {}
    for j in list(json.loads(m.group(1)) if m else {}) + list(indispos):
        try:
            jour = date.fromisoformat(j)
        except ValueError:
            continue
        code = indispos.get(j)
        if code is None or code == COMPLET:
            jours[jour] = code == COMPLET
    return (int(evt.group(1)) if evt else None), titre, (image.group(1) if image else None), dict(sorted(jours.items()))


def collect(boutiques: list[dict] | None, existants: list[Item] | None = None, pause: float = 1.0,
            aujourd_hui: date | None = None) -> tuple[list[Item], list[Slot], list[str]]:
    existants = existants or []
    today = aujourd_hui or datetime.now(PARIS).date()
    items, slots, erreurs = [], [], []
    for b in boutiques or []:
        if not b.get("actif"):
            continue
        base, site = b["base"].rstrip("/"), b["site"]
        hote = urllib.parse.urlsplit(base).netloc
        exclure = [fold(x) for x in b.get("exclure", [])]
        generaux: list[Item] = []
        try:
            rp = urllib.robotparser.RobotFileParser()
            try:
                rp.parse(_get(f"{base}/robots.txt").splitlines())
            except RuntimeError:
                rp.parse([])
            # Rubriques et sous-rubriques, puis billets.
            a_lire, rubriques_vues, billets = [f"{base}/index-css5-{site}-pg1.html"], set(), []
            while a_lire:
                url = a_lire.pop(0)
                if url in rubriques_vues or not rp.can_fetch(http.USER_AGENT, url):
                    continue
                rubriques_vues.add(url)
                time.sleep(pause)
                page = _get(url)
                a_lire += [r for r in _liens(page, base, site, "pg1-rg") if r not in rubriques_vues]
                billets += [p for p in _liens(page, base, site, "pg51-ei") if p not in billets]
            for url in billets:
                slug = url.rsplit("/", 1)[-1]
                if any(x in fold(slug.replace("-", " ")) for x in exclure) or not rp.can_fetch(http.USER_AGENT, url):
                    continue
                time.sleep(pause)
                evt, titre, image, jours = parse_billet(_get(url))
                jours = {j: c for j, c in jours.items() if today <= j <= today + timedelta(days=HORIZON_JOURS)}
                if not evt or not titre or not jours:
                    continue
                item_id = f"seetickets:{hote}:{evt}"
                type_, enfants, age = classer(titre)
                categorie = CATEGORIE_RE.search(slug)
                general = bool(b.get("billet_general")) and fold(b["billet_general"]) in fold(titre)
                if type_ == "Exposition" and categorie and categorie.group(1) != "expo" and not general:
                    type_ = "Événement"  # visite guidée, spectacle, rencontre… classés d'après l'adresse du billet
                item = Item(id=item_id, titre=titre, type=type_, lieu=b["lieu"], debut=min(jours), fin=max(jours),
                            reservation="Obligatoire", lien_resa=url, page=url, image=image,
                            creneaux_temps_reel=True, themes=["Autre"], enfants=enfants, age_min=age)
                fiche = rattacher(titre, b["lieu"], None, existants)
                if fiche:
                    fiche.creneaux_temps_reel = True
                    if not general:  # le visuel du billet s'ajoute à celui de la fiche
                        ajouter_images(fiche, image)
                    cible = fiche
                else:
                    completer_lieu(item, existants)
                    items.append(item)
                    cible = item
                if general and cible not in generaux:
                    generaux.append(cible)
                for jour, complet in jours.items():
                    slots.append(Slot(id=f"{cible.id}@{jour:%Y%m%d}", item_id=cible.id,
                                      titre=f"{cible.titre} – {jour:%d/%m}", debut=jour,
                                      disponibilite="Complet" if complet else "Disponible", lieu=cible.lieu,
                                      source="Autre billetterie", lien=url))
                    if complet or jour >= today + timedelta(days=JOURS_HORAIRES):
                        continue
                    time.sleep(pause)
                    reponse = _get(f"{base}/ext/billetterie5/index.php",
                                   params={"site": site, "p": 11, "px": 11, "idEvt": evt,
                                           "jour": jour.day, "mois": jour.month, "annee": jour.year},
                                   headers={"X-Requested-With": "XMLHttpRequest"})
                    for h in json.loads(reponse).get("liste") or []:
                        m = re.fullmatch(r"(\d{1,2}):(\d{2})", str(h.get("horaire", "")).strip())
                        if not m:
                            continue
                        debut = datetime(jour.year, jour.month, jour.day, int(m.group(1)), int(m.group(2)), tzinfo=PARIS)
                        slots.append(Slot(id=f"{cible.id}@{debut:%Y%m%dT%H%M}", item_id=cible.id,
                                          titre=f"{cible.titre} – {debut:%d/%m %Hh%M}", debut=debut,
                                          disponibilite="Disponible" if h.get("dispo") else "Complet",
                                          lieu=cible.lieu, source="Autre billetterie", lien=url, notion=False))
        except (RuntimeError, ValueError) as err:
            erreurs.append(f"{b['nom']} : {err}")
        slots.extend(_partager_billet_general(generaux, slots, existants, today))
    return items, slots, erreurs
