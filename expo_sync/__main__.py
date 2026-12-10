"""Point d'entrée : python -m expo_sync [--dry-run | --rattrapage]

Collecte les expositions et créneaux, écrit l'export de l'application web (site/data/expos.json),
met à jour la base Notion « Expositions », puis envoie le récapitulatif par e-mail.
--rattrapage (tâche de nuit) : relit seulement les billetteries en erreur dans l'export précédent (file
d'attente, panne) et met à jour l'export, sans toucher à Notion ni envoyer d'e-mail.
Variables d'environnement (secrets GitHub) :
  NOTION_TOKEN          jeton de l'intégration Notion (obligatoire hors --dry-run)
  NOTION_DB_EXPOS       ID de la base Expositions (valeur par défaut fournie)
  GMAIL_USER, GMAIL_APP_PASSWORD, ALERT_TO   pour les alertes e-mail (facultatif)
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
from dataclasses import asdict
from datetime import date, datetime, timedelta
from pathlib import Path

from . import alerts, critiques, export, favoris_app, grandpalais, mad, nocturnes, opendata, rangement, secutix, seetickets
from .model import PARIS, marquer_billetteries

ROOT = Path(__file__).resolve().parent.parent
ETAT = ROOT / "data" / "etat.json"
EXPORT_WEB = ROOT / "site" / "data" / "expos.json"
DB_EXPOS = "42a1d4dc5222811680d0f1dc8a37b262"
DB_CRENEAUX = "42a1d4dc522281e89a33d0662bd55cab"  # base Créneaux : plus alimentée depuis le 2026-12-07
JOURS_ALERTE_FERMETURE = (7, 1)


def load_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _sources(billetteries: dict) -> list[dict]:
    """Billetteries lues (SecuTix, See Tickets, Arts Décoratifs, Grand Palais)."""
    sources = (list(billetteries.get("secutix", [])) + list(billetteries.get("seetickets", []))
               + [billetteries.get(k) for k in ("mad", "grandpalais")])
    return [b for b in sources if isinstance(b, dict) and b.get("nom") and b.get("base")]


def _hote(b: dict) -> str:
    return urllib.parse.urlsplit(b["base"]).netloc


def en_erreur(billetteries: dict, erreurs: list[str]) -> list[dict]:
    """Billetteries qui n'ont pas pu être lues (d'après le nom en tête de l'erreur)."""
    return [b for b in _sources(billetteries) if any(e.startswith(b["nom"]) for e in erreurs)]


def hotes_en_erreur(billetteries: dict, erreurs: list[str]) -> set[str]:
    """Serveurs des billetteries qui n'ont pas pu être lues aujourd'hui (d'après le nom en tête de l'erreur)."""
    return {_hote(b) for b in en_erreur(billetteries, erreurs)}


def seulement(billetteries: dict, noms: set[str]) -> dict:
    """Configuration réduite aux billetteries nommées (les boutiques « sans_lecture » restent signalées)."""
    out = dict(billetteries)
    for cle in ("secutix", "seetickets"):
        out[cle] = [b for b in billetteries.get(cle, []) if b.get("nom") in noms]
    for cle in ("mad", "grandpalais"):
        b = billetteries.get(cle)
        out[cle] = b if isinstance(b, dict) and b.get("nom") in noms else None
    return out


def collect(billetteries: dict | None = None, critiques_en_ligne: bool = True):
    config_lieux = load_json(ROOT / "config" / "lieux.json", {})
    lieux = config_lieux["lieux"]
    if billetteries is None:
        billetteries = load_json(ROOT / "config" / "billetteries.json", {})
    erreurs = []
    try:
        items, slots = opendata.collect(lieux)
    except RuntimeError as err:
        items, slots = [], []
        erreurs.append(f"Open data Paris : {err}")
    # Les billetteries rattachent leurs créneaux aux fiches open data quand elles les reconnaissent.
    for source, config in ((secutix, billetteries.get("secutix", [])), (mad, billetteries.get("mad")),
                           (grandpalais, billetteries.get("grandpalais")),
                           (seetickets, billetteries.get("seetickets", []))):
        s_items, s_slots, s_err = source.collect(config, items)
        items, slots, erreurs = items + s_items, slots + s_slots, erreurs + s_err
    marquer_billetteries(items, billetteries.get("sans_lecture", []))
    rangement.ranger(items, config_lieux.get("themes"))
    # Nocturnes : liste vérifiée sur les sites des musées, complétée par OpenStreetMap (relu le matin seulement).
    regles = load_json(ROOT / "config" / "nocturnes.json", None)
    if regles:
        lieux_osm, err = ([], None) if not regles.get("osm") else nocturnes.lire_osm(
            regles["osm"], ROOT / "data" / "osm_horaires.json", datetime.now(PARIS).date(), en_ligne=critiques_en_ligne)
        if err:
            print(f"  ! {err} (dernière lecture gardée)")
        n = nocturnes.calculer(items, regles, lieux_osm, datetime.now(PARIS).date())
        print(f"Nocturnes : {n} exposition(s) ouvertes après 19h au moins un soir")
    # Notes de la presse (données publiques des critiques), mémorisées d'un jour à l'autre.
    chemin_memo = ROOT / "data" / "critiques.json"
    memo = load_json(chemin_memo, {})
    config_critiques = load_json(ROOT / "config" / "critiques.json", {})
    if not critiques_en_ligne:  # notes déjà mémorisées seulement, aucune page lue
        critiques.noter(config_critiques, items, memo)
        return items, slots, erreurs
    erreurs += critiques.collect(config_critiques, items, memo)
    chemin_memo.write_text(json.dumps(memo, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return items, slots, erreurs


def main() -> int:
    parser = argparse.ArgumentParser(description="Synchronise les expositions parisiennes vers Notion.")
    parser.add_argument("--dry-run", action="store_true", help="collecte seulement, écrit data/apercu.json")
    parser.add_argument("--rattrapage", action="store_true",
                        help="relit seulement les billetteries en erreur dans l'export précédent (tâche de nuit)")
    args = parser.parse_args()
    if args.rattrapage:
        return rattrapage()

    items, slots, erreurs = collect()
    print(f"Collecte : {len(items)} expositions/activités, {len(slots)} créneaux, {len(erreurs)} erreur(s)")
    for e in erreurs:
        print(f"  ! {e}")
    print(f"Photos : {sum(1 for i in items if i.images and not i.masque)} fiche(s) avec plusieurs photos")

    if items:  # on ne remplace pas les données de l'application par un export vide
        hotes = hotes_en_erreur(load_json(ROOT / "config" / "billetteries.json", {}), erreurs)
        taille = export.write(EXPORT_WEB, items, slots, erreurs, hotes)
        print(f"Export application web : {EXPORT_WEB.relative_to(ROOT)} ({taille // 1024} Ko)")

    if args.dry_run:
        out = ROOT / "data" / "apercu.json"
        out.write_text(json.dumps({"items": [asdict(i) for i in items], "slots": [asdict(s) for s in slots],
                                   "erreurs": erreurs}, ensure_ascii=False, indent=1, default=str),
                       encoding="utf-8")
        print(f"Aperçu écrit dans {out.relative_to(ROOT)}")
        return 0

    from .notion import Notion, Stats, item_properties

    token = os.environ.get("NOTION_TOKEN")
    if not token:
        print("NOTION_TOKEN manquant.", file=sys.stderr)
        return 2
    db_expos = os.environ.get("NOTION_DB_EXPOS") or DB_EXPOS
    notion = Notion(token)
    etat = load_json(ETAT, {"expos": {}, "creneaux": {}})
    premier_passage = not etat["expos"]
    today = datetime.now(PARIS).date()

    # 1. Expositions
    expos_idx = notion.index(db_expos)
    st_expos = Stats()
    for it in (i for i in items if not i.masque):
        notion.upsert(db_expos, it.id, item_properties(it), expos_idx, etat["expos"], st_expos, cover=it.image)

    # 2. Nettoyage : expositions terminées depuis plus de 7 jours (sauf favoris).
    # Les créneaux ne sont plus envoyés à Notion (décision du 2026-12-07) : la base Créneaux n'est plus touchée.
    courants = {i.id for i in items}
    for rid, row in list(expos_idx.items()):
        fin = row.fin[:10] if row.fin else None
        if (rid not in courants and fin and date.fromisoformat(fin) < today - timedelta(days=7)
                and not (row.favori or row.a_voir)):
            notion.archive(row.page_id)
            etat["expos"].pop(rid, None)
            st_expos.archives += 1

    ETAT.parent.mkdir(exist_ok=True)
    ETAT.write_text(json.dumps(etat, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    print(f"Notion expositions : {len(st_expos.crees)} créées, {st_expos.maj} mises à jour, "
          f"{st_expos.inchanges} inchangées, {st_expos.archives} archivées")

    # 3. Alertes e-mail : favoris de Notion et favoris cochés dans l'application par les destinataires.
    user, pwd = os.environ.get("GMAIL_USER"), os.environ.get("GMAIL_APP_PASSWORD")
    dest = [a.strip() for a in (os.environ.get("ALERT_TO") or user or "").split(",") if a.strip()]
    favoris = {rid: row for rid, row in expos_idx.items() if row.favori or row.a_voir}
    fermetures = []
    for rid, row in favoris.items():
        if row.fin:
            jours = (date.fromisoformat(row.fin[:10]) - today).days
            if jours in JOURS_ALERTE_FERMETURE:
                fermetures.append((row.titre, row.lieu, jours, row.lien))
    try:
        de_l_app = favoris_app.lire(dest)
    except Exception as err:  # serveur injoignable : on continue avec les favoris de Notion
        de_l_app = set()
        print(f"Favoris de l'application illisibles : {err}")
    else:
        if os.environ.get("APP_URL"):
            print(f"Favoris de l'application : {len(de_l_app)}")
    for it in items:
        if it.id in de_l_app and it.id not in favoris:
            favoris[it.id] = it
            jours = (it.fin - today).days if it.fin else None
            if jours in JOURS_ALERTE_FERMETURE:
                fermetures.append((it.titre, it.lieu, jours, it.lien_resa or it.page))
    semaine = today + timedelta(days=7)
    cren_fav = sorted(
        (s for s in slots if s.notion and s.item_id in favoris and s.disponibilite in ("Disponible", "Peu de places")
         and today <= (s.debut.date() if isinstance(s.debut, datetime) else s.debut) <= semaine),
        key=lambda s: str(s.debut))
    nouveaux = [] if premier_passage else [i for i in items if i.id in set(st_expos.crees)]
    digest = alerts.build_digest(nouveaux=nouveaux, fermetures=fermetures,
                                 creneaux_favoris=cren_fav, erreurs=erreurs)
    if digest and user and pwd:
        alerts.send(*digest, user=user, password=pwd, to=dest)
        print(f"E-mail envoyé à {len(dest)} destinataire(s).")
    elif digest:
        print("Récapitulatif prêt, mais identifiants Gmail absents : pas d'envoi.\n" + digest[1])
    else:
        print("Rien à signaler aujourd'hui.")
    return 0


def rattrapage() -> int:
    """Tâche de nuit : les billetteries restées en erreur le matin (file d'attente aux heures chargées, panne)
    sont relues quand personne n'achète de billets. Les autres gardent leur relevé du matin (daté)."""
    precedent = load_json(EXPORT_WEB, {})
    billetteries = load_json(ROOT / "config" / "billetteries.json", {})
    a_relire = en_erreur(billetteries, precedent.get("erreurs", []))
    if not a_relire:
        print("Rien à rattraper : toutes les billetteries ont été lues lors de la dernière synchro.")
        return 0
    noms = {b["nom"] for b in a_relire}
    print("Rattrapage : " + ", ".join(sorted(noms)))
    items, slots, erreurs = collect(seulement(billetteries, noms), critiques_en_ligne=False)
    for e in erreurs:
        print(f"  ! {e}")
    if not items or any(e.startswith("Open data") for e in erreurs):
        print("Open data indisponible : l'export précédent est gardé tel quel.")
        return 0
    # Billetteries non relues cette nuit : leurs créneaux viennent du relevé précédent ; leurs erreurs
    # (critiques…) restent signalées.
    hotes = {_hote(b) for b in _sources(billetteries) if b["nom"] not in noms} | hotes_en_erreur(billetteries, erreurs)
    erreurs += [e for e in precedent.get("erreurs", [])
                if not e.startswith("Open data") and not any(e.startswith(n) for n in noms)]
    taille = export.write(EXPORT_WEB, items, slots, erreurs, hotes)
    print(f"Collecte : {len(items)} expositions/activités, {len(slots)} créneaux, {len(erreurs)} erreur(s)")
    print(f"Export application web : {EXPORT_WEB.relative_to(ROOT)} ({taille // 1024} Ko)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
