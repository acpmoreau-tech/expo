"""Synchronisation vers les bases Notion « Expositions » et « Créneaux » (API publique Notion)."""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from datetime import date, datetime

from . import http
from .model import Item, Slot, format_ouvertures

API = "https://api.notion.com/v1"
VERSION = "2022-06-28"
# Champs personnels : jamais écrits par le script.
CHAMPS_PERSO = ("Favori", "À voir", "Note perso")


def _txt(value: str | None) -> dict:
    value = (value or "")[:2000]
    return {"rich_text": [{"type": "text", "text": {"content": value}}] if value else []}


def _sel(value: str | None) -> dict:
    return {"select": {"name": value} if value else None}


def _url(value: str | None) -> dict:
    return {"url": value or None}


def _num(value) -> dict:
    return {"number": value}


def _date(start: date | datetime | None, end: date | datetime | None = None) -> dict:
    if not start:
        return {"date": None}
    d = {"start": start.isoformat()}
    if end and end != start:
        d["end"] = end.isoformat()
    return {"date": d}


def item_properties(it: Item) -> dict:
    plan = (f"https://www.google.com/maps/search/?api=1&query={it.lat},{it.lon}"
            if it.lat is not None and it.lon is not None else None)
    return {
        "Titre": {"title": [{"type": "text", "text": {"content": it.titre[:2000]}}]},
        "Type": _sel(it.type),
        "Lieu": _txt(it.lieu),
        "Dates": _date(it.debut, it.fin),
        "Thèmes": {"multi_select": [{"name": t} for t in it.themes]},
        "Prix": _sel(it.prix),
        "Détail prix": _txt(it.prix_detail),
        "Réservation": _sel(it.reservation),
        "Lien réservation": _url(it.lien_resa),
        "Page officielle": _url(it.page),
        "Prochaines ouvertures": _txt(format_ouvertures(it.ouvertures)),
        "Créneaux temps réel": {"checkbox": it.creneaux_temps_reel},
        "Enfants": {"checkbox": it.enfants},
        "Âge minimum": _num(it.age_min),
        "Public": _txt(it.public),
        "Arrondissement": _sel(it.arrondissement),
        "Adresse": _txt(it.adresse),
        "Plan": _url(plan),
        "Latitude": _num(it.lat),
        "Longitude": _num(it.lon),
        "Description": _txt(it.description),
        "ID source": _txt(it.id),
    }


def slot_properties(s: Slot, expo_page_id: str | None) -> dict:
    return {
        "Créneau": {"title": [{"type": "text", "text": {"content": s.titre[:2000]}}]},
        "Exposition": {"relation": [{"id": expo_page_id}] if expo_page_id else []},
        "Début": _date(s.debut),
        "Disponibilité": _sel(s.disponibilite),
        "Séances ce jour": _num(s.seances),
        "Lien réservation": _url(s.lien),
        "Lieu": _txt(s.lieu),
        "Source": _sel(s.source),
        "ID source": _txt(s.id),
    }


def fingerprint(props: dict, cover: str | None = None) -> str:
    blob = json.dumps([props, cover], sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha1(blob.encode()).hexdigest()[:16]


@dataclass
class Row:
    page_id: str
    favori: bool = False
    a_voir: bool = False
    fin: str | None = None
    titre: str = ""
    lieu: str = ""
    lien: str | None = None


@dataclass
class Stats:
    crees: list[str] = field(default_factory=list)
    maj: int = 0
    inchanges: int = 0
    archives: int = 0


class Notion:
    def __init__(self, token: str, pause: float = 0.35):
        self.headers = {"Authorization": f"Bearer {token}", "Notion-Version": VERSION}
        self.pause = pause  # l'API Notion accepte environ 3 requêtes par seconde

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        time.sleep(self.pause)
        return json.loads(http.request(f"{API}{path}", method=method, headers=self.headers, body=body))

    def query_all(self, database_id: str) -> list[dict]:
        pages, cursor = [], None
        while True:
            body = {"page_size": 100}
            if cursor:
                body["start_cursor"] = cursor
            res = self._call("POST", f"/databases/{database_id}/query", body)
            pages.extend(res["results"])
            if not res.get("has_more"):
                return pages
            cursor = res["next_cursor"]

    def index(self, database_id: str) -> dict[str, Row]:
        rows = {}
        for p in self.query_all(database_id):
            props = p["properties"]
            rid = "".join(t["plain_text"] for t in props.get("ID source", {}).get("rich_text", []))
            if not rid:
                continue
            dates = (props.get("Dates") or props.get("Début") or {}).get("date") or {}
            title_prop = props.get("Titre") or props.get("Créneau") or {}
            rows[rid] = Row(
                page_id=p["id"],
                favori=bool((props.get("Favori") or {}).get("checkbox")),
                a_voir=bool((props.get("À voir") or {}).get("checkbox")),
                fin=dates.get("end") or dates.get("start"),
                titre="".join(t["plain_text"] for t in title_prop.get("title", [])),
                lieu="".join(t["plain_text"] for t in (props.get("Lieu") or {}).get("rich_text", [])),
                lien=(props.get("Lien réservation") or {}).get("url"),
            )
        return rows

    def upsert(self, database_id: str, rid: str, props: dict, existing: dict[str, Row],
               state: dict[str, str], stats: Stats, cover: str | None = None) -> str:
        fp = fingerprint(props, cover)
        body: dict = {"properties": props}
        if cover:
            body["cover"] = {"type": "external", "external": {"url": cover}}
        row = existing.get(rid)
        if row is None:
            body["parent"] = {"database_id": database_id}
            page = self._call("POST", "/pages", body)
            existing[rid] = Row(page_id=page["id"])
            stats.crees.append(rid)
        elif state.get(rid) != fp:
            self._call("PATCH", f"/pages/{row.page_id}", body)
            stats.maj += 1
        else:
            stats.inchanges += 1
        state[rid] = fp
        return existing[rid].page_id

    def archive(self, page_id: str) -> None:
        self._call("PATCH", f"/pages/{page_id}", {"archived": True})
