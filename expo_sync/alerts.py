"""Préparation et envoi du récapitulatif d'alertes par e-mail (Gmail, mot de passe d'application)."""

from __future__ import annotations

import smtplib
import ssl
from datetime import date
from email.message import EmailMessage

from .model import Item, Slot


def build_digest(*, nouveaux: list[Item], fermetures: list[tuple[str, str, int, str | None]],
                 creneaux_favoris: list[Slot], erreurs: list[str]) -> tuple[str, str] | None:
    """Renvoie (sujet, texte) ou None s'il n'y a rien à signaler."""
    sections = []
    if fermetures:
        lignes = [f"- {titre} ({lieu}) : ferme dans {jours} jour(s)" + (f"\n  Réserver : {lien}" if lien else "")
                  for titre, lieu, jours, lien in fermetures]
        sections.append("⏳ Vos favoris qui ferment bientôt\n" + "\n".join(lignes))
    if creneaux_favoris:
        lignes = [f"- {s.titre} : {s.disponibilite}" + (f"\n  {s.lien}" if s.lien else "")
                  for s in creneaux_favoris[:30]]
        sections.append("🎟️ Créneaux disponibles sur vos favoris (7 prochains jours)\n" + "\n".join(lignes))
    if nouveaux:
        expos = [i for i in nouveaux if i.type == "Exposition"]
        enfants = [i for i in nouveaux if i.type != "Exposition"]
        if expos:
            sections.append("🖼️ Nouvelles expositions\n" + "\n".join(
                f"- {i.titre} ({i.lieu})" + (f", jusqu'au {i.fin:%d/%m/%Y}" if i.fin else "") for i in expos[:40]))
        if enfants:
            sections.append("🧒 Nouvelles activités enfants\n" + "\n".join(
                f"- {i.titre} ({i.lieu})" + (f", dès {i.age_min} ans" if i.age_min is not None else "")
                for i in enfants[:40]))
    if erreurs:
        sections.append("⚠️ Sources en erreur aujourd'hui\n" + "\n".join(f"- {e}" for e in erreurs))
    if not sections:
        return None
    sujet = f"Expos Paris – récapitulatif du {date.today():%d/%m/%Y}"
    texte = "\n\n".join(sections) + "\n\n—\nMis à jour automatiquement chaque jour dans Notion (App Expos Paris)."
    return sujet, texte


def send(sujet: str, texte: str, *, user: str, password: str, to: list[str]) -> None:
    msg = EmailMessage()
    msg["Subject"] = sujet
    msg["From"] = user
    msg["To"] = ", ".join(to)
    msg.set_content(texte)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context()) as smtp:
        smtp.login(user, password)
        smtp.send_message(msg)
