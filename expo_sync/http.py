"""Petit client HTTP (bibliothèque standard uniquement) avec reprises."""

from __future__ import annotations

import gzip
import json
import time
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = "expo-sync/0.1 (usage prive, collecte quotidienne)"


def request(url: str, *, method: str = "GET", params: dict | None = None,
            headers: dict | None = None, body: dict | None = None,
            retries: int = 4, timeout: int = 60) -> bytes:
    if params:
        url = f"{url}{'&' if '?' in url else '?'}{urllib.parse.urlencode(params)}"
    data = json.dumps(body).encode() if body is not None else None
    hdrs = {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"}
    if data is not None:
        hdrs["Content-Type"] = "application/json"
    hdrs.update(headers or {})
    last: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                if resp.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return raw
        except urllib.error.HTTPError as err:
            last = err
            # 429 / 5xx : on réessaie ; autres erreurs : on remonte tout de suite.
            if err.code == 429 or err.code >= 500:
                wait = float(err.headers.get("Retry-After") or 2 ** attempt)
                time.sleep(wait)
                continue
            detail = err.read().decode(errors="replace")[:500]
            raise RuntimeError(f"HTTP {err.code} sur {url} : {detail}") from err
        except (urllib.error.URLError, TimeoutError, ConnectionError) as err:
            last = err
            time.sleep(2 ** attempt)
    raise RuntimeError(f"Échec après {retries} essais sur {url} : {last}")


def get_json(url: str, **kw):
    return json.loads(request(url, **kw))


def get_text(url: str, **kw) -> str:
    return request(url, **kw).decode("utf-8", errors="replace")
