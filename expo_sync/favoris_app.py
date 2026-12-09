"""Favoris cochés dans l'application web, synchronisés par le petit serveur Cloudflare (worker/index.mjs).

Le site est protégé par Cloudflare Access : le robot s'y présente avec un « jeton de service » (secrets GitHub
ACCES_CLIENT_ID et ACCES_CLIENT_SECRET), et l'adresse du site est dans APP_URL. Sans ces réglages, rien n'est lu :
les alertes utilisent seulement les favoris de Notion, comme avant.
"""

from __future__ import annotations

import json
import os

from . import http


def lire(destinataires: list[str]) -> set[str]:
    """Identifiants des fiches en favori ou « à voir » pour ces adresses e-mail. Lève une erreur si le serveur ne répond pas."""
    url = (os.environ.get("APP_URL") or "").rstrip("/")
    client, secret = os.environ.get("ACCES_CLIENT_ID"), os.environ.get("ACCES_CLIENT_SECRET")
    if not (url and client and secret):
        return set()
    brut = http.request(f"{url}/api/favoris/tous", retries=2, timeout=30,
                        headers={"CF-Access-Client-Id": client, "CF-Access-Client-Secret": secret, "Accept": "application/json"})
    personnes = json.loads(brut).get("personnes") or {}
    voulues = {d.strip().lower() for d in destinataires}
    return {rid for email, entrees in personnes.items() if email.lower() in voulues
            for rid, e in (entrees or {}).items() if e.get("favori") or e.get("avoir")}
