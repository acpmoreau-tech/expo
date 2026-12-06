"""Point d'entrée : python -m expo_sync [--dry-run]

Collecte les expositions et créneaux, écrit l'export de l'application web (site/data/expos.json),
met à jour Notion, puis envoie le récapitulatif par e-mail.
Variables d'environnement (secrets GitHub) :
  NOTION_TOKEN          jeton de l'intégration Notion (obligatoire hors --dry-run)
  NOTION_DB_EXPOS       ID de la base Expositions (valeur par défaut fournie)
  NOTION_DB_CRENEAUX    ID de la base Créneaux (valeur par défaut fournie)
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

from . import alerts, critiques, export, grandpalais, mad, opendata, secutix, seetickets
from .model import PARIS, marquer_billetteries

ROOT = Path(__file__).resolve().parent.parent
ETAT = ROOT / "data" / "etat.json"
EXPORT_WEB = ROOT / "site" / "data" / "expos.json"
DB_EXPOS = "42a1d4dc5222811680d0f1dc8a37b262"
DB_CRENEAUX = "42a1d4dc522281e89a33d0662bd55cab"
JOURS_ALERTE_FERMETURE = (7, 1)
NOTION_JOURS_CRENEAUX = 14  # Notion reçoit le résumé par jour des 14 prochains jours


def load_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def hotes_en_erreur(billetteries: dict, erreurs: list[str]) -> set[str]:
    """Serveurs des billetteries qui n'ont pas pu être lues aujourd'hui (d'après le nom en tête de l'erreur)."""
    sources = (list(billetteries.get("secutix", [])) + list(billetteries.get("seetickets", []))
               + [billetteries.get(k) for k in ("mad", "grandpalais")])
    hotes = set()
    for b in sources:
        if isinstance(b, dict) and b.get("nom") and b.get("base") and any(e.startswith(b["nom"]) for e in erreurs):
            hotes.add(urllib.parse.urlsplit(b["base"]).netloc)
    return hotes


def collect():
    lieux = load_json(ROOT / "config" / "lieux.json", {})["lieux"]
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
    # Notes de la presse (données publiques des critiques), mémorisées d'un jour à l'autre.
    chemin_memo = ROOT / "data" / "critiques.json"
    memo = load_json(chemin_memo, {})
    erreurs += critiques.collect(load_json(ROOT / "config" / "critiques.json", {}), items, memo)
    chemin_memo.write_text(json.dumps(memo, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return items, slots, erreurs


def main() -> int:
    parser = argparse.ArgumentParser(description="Synchronise les expositions parisiennes vers Notion.")
    parser.add_argument("--dry-run", action="store_true", help="collecte seulement, écrit data/apercu.json")
    args = parser.parse_args()

    items, slots, erreurs = collect()
    print(f"Collecte : {len(items)} expositions/activités, {len(slots)} créneaux, {len(erreurs)} erreur(s)")
    for e in erreurs:
        print(f"  ! {e}")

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

    from .notion import Notion, Stats, item_properties, slot_properties

    token = os.environ.get("NOTION_TOKEN")
    if not token:
        print("NOTION_TOKEN manquant.", file=sys.stderr)
        return 2
    db_expos = os.environ.get("NOTION_DB_EXPOS") or DB_EXPOS
    db_creneaux = os.environ.get("NOTION_DB_CRENEAUX") or DB_CRENEAUX
    notion = Notion(token)
    etat = load_json(ETAT, {"expos": {}, "creneaux": {}})
    premier_passage = not etat["expos"]
    today = datetime.now(PARIS).date()

    # 1. Expositions
    expos_idx = notion.index(db_expos)
    st_expos = Stats()
    for it in items:
        notion.upsert(db_expos, it.id, item_properties(it), expos_idx, etat["expos"], st_expos, cover=it.image)

    # 2. Créneaux (reliés à leur exposition)
    cren_idx = notion.index(db_creneaux)
    st_cren = Stats()
    actifs = set()
    for s in slots:
        jour = s.debut.date() if isinstance(s.debut, datetime) else s.debut
        if not s.notion or not (today <= jour < today + timedelta(days=NOTION_JOURS_CRENEAUX)):
            continue
        expo = expos_idx.get(s.item_id)
        notion.upsert(db_creneaux, s.id, slot_properties(s, expo.page_id if expo else None),
                      cren_idx, etat["creneaux"], st_cren)
        actifs.add(s.id)

    # 3. Nettoyage : créneaux passés, expositions terminées depuis plus de 7 jours (sauf favoris).
    for rid, row in list(cren_idx.items()):
        fin = row.fin[:10] if row.fin else None
        if rid not in actifs and fin and date.fromisoformat(fin) < today:
            notion.archive(row.page_id)
            etat["creneaux"].pop(rid, None)
            st_cren.archives += 1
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
    print(f"Notion créneaux : {len(st_cren.crees)} créés, {st_cren.maj} mis à jour, "
          f"{st_cren.inchanges} inchangés, {st_cren.archives} archivés")

    # 4. Alertes e-mail
    favoris = {rid: row for rid, row in expos_idx.items() if row.favori or row.a_voir}
    fermetures = []
    for rid, row in favoris.items():
        if row.fin:
            jours = (date.fromisoformat(row.fin[:10]) - today).days
            if jours in JOURS_ALERTE_FERMETURE:
                fermetures.append((row.titre, row.lieu, jours, row.lien))
    semaine = today + timedelta(days=7)
    cren_fav = sorted(
        (s for s in slots if s.notion and s.item_id in favoris and s.disponibilite in ("Disponible", "Peu de places")
         and today <= (s.debut.date() if isinstance(s.debut, datetime) else s.debut) <= semaine),
        key=lambda s: str(s.debut))
    nouveaux = [] if premier_passage else [i for i in items if i.id in set(st_expos.crees)]
    digest = alerts.build_digest(nouveaux=nouveaux, fermetures=fermetures,
                                 creneaux_favoris=cren_fav, erreurs=erreurs)
    user, pwd = os.environ.get("GMAIL_USER"), os.environ.get("GMAIL_APP_PASSWORD")
    if digest and user and pwd:
        dest = [a.strip() for a in (os.environ.get("ALERT_TO") or user).split(",") if a.strip()]
        alerts.send(*digest, user=user, password=pwd, to=dest)
        print(f"E-mail envoyé à {len(dest)} destinataire(s).")
    elif digest:
        print("Récapitulatif prêt, mais identifiants Gmail absents : pas d'envoi.\n" + digest[1])
    else:
        print("Rien à signaler aujourd'hui.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
