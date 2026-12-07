"""Rangement des fiches avant l'export : type, thèmes, nom du lieu, arrondissement, description.

Corrige ce que les sources décrivent mal :
- l'open data étiquette « Expo » des ateliers, visites guidées ou billets liés à une exposition : on les
  reconnaît à leur titre et on les range en activité enfants (public enfants) ou en « Événement » ;
- près d'une fiche sur deux n'avait aucun thème reconnu : thème par défaut du lieu (config/lieux.json, « themes ») ;
- un même lieu écrit de plusieurs façons (« Bourse de Commerce — … » / « Bourse de commerce - … ») : un seul nom ;
- le code postal 75116 est le 16e arrondissement ;
- les phrases publicitaires (adhésion, carte de membre…) sont retirées des descriptions.
"""

from __future__ import annotations

import re
from collections import Counter

from .model import MOTS_ENFANTS, Item, fold

# Titre d'une activité plutôt que d'une exposition (texte sans accents). « Atelier des Lumières » est un lieu.
ACTIVITE = re.compile(
    r"\bateliers?\b(?! des lumieres)|\bvisites?\b|\bconferences?\b|\btournois?\b|\bnocturnes?\b"
    r"|\bstages?\b|^billets?\b|\bdecrochez des billets\b")
PUBLICITE = re.compile(r"devenez membre|membership|adhesion|abonnez-vous|newsletter|boutique en ligne|suivez-nous")


def _type(it: Item) -> None:
    titre = fold(it.titre)
    if it.type != "Exposition" or not ACTIVITE.search(titre):
        return
    if it.enfants or MOTS_ENFANTS.search(titre):
        it.enfants = True
        it.type = ("Atelier enfants" if re.search(r"\bateliers?\b", titre)
                   else "Visite enfants" if re.search(r"\bvisites?\b", titre) else "Activité famille")
    else:
        it.type = "Événement"


def _cle_lieu(lieu: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", fold(lieu)))


def _description(texte: str) -> str:
    return "\n".join(l for l in texte.split("\n") if not PUBLICITE.search(fold(l))).strip()


def ranger(items: list[Item], themes_par_lieu: dict[str, list[str]] | None = None) -> None:
    themes_par_lieu = {fold(k): v for k, v in (themes_par_lieu or {}).items() if not k.startswith("_")}
    # Nom du lieu : l'écriture la plus fréquente (à égalité, la première rencontrée).
    ecritures = Counter(it.lieu for it in items)
    choix: dict[str, str] = {}
    for lieu, _ in ecritures.most_common():
        choix.setdefault(_cle_lieu(lieu), lieu)
    for it in items:
        it.lieu = choix.get(_cle_lieu(it.lieu), it.lieu)
        if it.arrondissement and re.fullmatch(r"751\d\d", it.arrondissement):
            it.arrondissement = "750" + it.arrondissement[3:]
        _type(it)
        if it.themes in ([], ["Autre"]):
            lieu = fold(it.lieu)
            it.themes = next((list(v) for motif, v in themes_par_lieu.items() if motif in lieu), it.themes or ["Autre"])
        it.description = _description(it.description)
