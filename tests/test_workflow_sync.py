"""Workflow de synchro quotidienne (.github/workflows/sync.yml), étape « Publier les données sur main ».

Le 2026-12-06, GitHub a refusé l'envoi sur main (« Required status check … is expected ») alors que le
contrôle venait d'être publié au vert 4 s plus tôt : le contrôle n'était pas encore pris en compte.
L'étape doit donc réessayer l'envoi après une attente, et ne supprimer la branche de passage
qu'une fois les données publiées (pour pouvoir les republier à la main si besoin).

Le script de l'étape est extrait du fichier et lancé avec de faux `gh`, `git` et `sleep`."""

from __future__ import annotations

import os
import re
import stat
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
NOM_ETAPE = "Publier les données sur main"


def script_etape(nom: str) -> str:
    lignes = (RACINE / ".github" / "workflows" / "sync.yml").read_text(encoding="utf-8").splitlines()
    debut = next(i for i, l in enumerate(lignes) if l.strip() == f"- name: {nom}")
    indent_etape = len(lignes[debut]) - len(lignes[debut].lstrip())
    i = debut + 1
    while not re.match(r"\s*run: \|\s*$", lignes[i]):
        i += 1
    indent_run = len(lignes[i]) - len(lignes[i].lstrip())
    corps = []
    for l in lignes[i + 1:]:
        if l.strip() and (len(l) - len(l.lstrip())) <= indent_run:
            break
        corps.append(l)
    assert indent_run > indent_etape
    return textwrap.dedent("\n".join(corps))


FAUX = {
    "gh": 'echo "gh $*" >> "$JOURNAL"\n',
    "sleep": 'echo "sleep $*" >> "$JOURNAL"\n',
    "git": textwrap.dedent("""\
        echo "git $*" >> "$JOURNAL"
        case "$*" in
          *refs/heads/main*)
            n=$(cat "$COMPTEUR" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$COMPTEUR"
            if [ "$n" -le "$ECHECS_MAIN" ]; then
              echo "remote: - Required status check \\"Tests de bout en bout\\" is expected." >&2; exit 1
            fi;;
        esac
        """),
}


class PublicationSurMain(unittest.TestCase):
    def lancer(self, echecs_main: int, resultat: str = "success"):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            for nom, corps in FAUX.items():
                f = tmp / nom
                f.write_text("#!/usr/bin/env bash\n" + corps)
                f.chmod(f.stat().st_mode | stat.S_IEXEC)
            env = dict(os.environ, PATH=f"{tmp}:{os.environ['PATH']}", JOURNAL=str(tmp / "journal"),
                       COMPTEUR=str(tmp / "compteur"), ECHECS_MAIN=str(echecs_main), SHA="abc123",
                       RESULTAT=resultat, GITHUB_REPOSITORY="moi/expo", GH_TOKEN="faux")
            r = subprocess.run(["bash", "-e", "-c", script_etape(NOM_ETAPE)], env=env,
                               capture_output=True, text=True, timeout=60)
            journal = (tmp / "journal").read_text().splitlines() if (tmp / "journal").exists() else []
            return r.returncode, journal

    @staticmethod
    def envois_main(journal):
        return [l for l in journal if l.startswith("git push") and "refs/heads/main" in l]

    def test_publie_du_premier_coup(self):
        code, journal = self.lancer(echecs_main=0)
        self.assertEqual(code, 0)
        self.assertEqual(len(self.envois_main(journal)), 1)
        self.assertTrue(any("check-runs" in l and "conclusion=success" in l for l in journal))
        self.assertIn("git push origin --delete robot/synchro-donnees", journal)

    def test_reessaie_apres_un_refus_passager(self):
        code, journal = self.lancer(echecs_main=2)
        self.assertEqual(code, 0)
        self.assertEqual(len(self.envois_main(journal)), 3)
        self.assertTrue(any(l.startswith("sleep") for l in journal), "attente entre deux essais")
        # la branche de passage n'est supprimée qu'après la publication réussie
        suppression = journal.index("git push origin --delete robot/synchro-donnees")
        self.assertGreater(suppression, journal.index(self.envois_main(journal)[-1]))

    def test_abandonne_apres_plusieurs_refus_et_garde_la_branche(self):
        code, journal = self.lancer(echecs_main=99)
        self.assertNotEqual(code, 0)
        self.assertGreaterEqual(len(self.envois_main(journal)), 3)
        self.assertLessEqual(len(self.envois_main(journal)), 10)
        self.assertNotIn("git push origin --delete robot/synchro-donnees", journal)

    def test_tests_rouges_rien_n_est_publie(self):
        code, journal = self.lancer(echecs_main=0, resultat="failure")
        self.assertNotEqual(code, 0)
        self.assertEqual(self.envois_main(journal), [])
        self.assertTrue(any("check-runs" in l and "conclusion=failure" in l for l in journal))


class RattrapageDeNuit(unittest.TestCase):
    """Le 2026-12-09 : Paris Musées en file d'attente trois matins de suite. Une seconde tâche, la nuit,
    relit seulement les billetteries restées en erreur (python -m expo_sync --rattrapage)."""

    def lancer(self, planification: str) -> str:
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            f = tmp / "python"
            f.write_text('#!/usr/bin/env bash\necho "python $*" >> "$JOURNAL"\n')
            f.chmod(f.stat().st_mode | stat.S_IEXEC)
            env = dict(os.environ, PATH=f"{tmp}:{os.environ['PATH']}", JOURNAL=str(tmp / "journal"),
                       PLANIFICATION=planification)
            r = subprocess.run(["bash", "-e", "-c", script_etape("Collecte et mise à jour de Notion")], env=env,
                               capture_output=True, text=True, timeout=60)
            self.assertEqual(r.returncode, 0, r.stderr)
            return (tmp / "journal").read_text().strip()

    def crons(self) -> list[str]:
        texte = (RACINE / ".github" / "workflows" / "sync.yml").read_text(encoding="utf-8")
        return re.findall(r'-\s*cron:\s*"([^"]+)"', texte)

    def test_deux_planifications(self):
        self.assertEqual(len(self.crons()), 2)

    def test_la_nuit_rattrapage_le_matin_synchro_complete(self):
        matin, nuit = sorted(self.crons(), key=lambda c: int(c.split()[1]), reverse=True)
        self.assertLess(int(nuit.split()[1]), 4, "rattrapage en pleine nuit (heure UTC)")
        self.assertEqual(self.lancer(nuit), "python -m expo_sync --rattrapage")
        self.assertEqual(self.lancer(matin), "python -m expo_sync")
        self.assertEqual(self.lancer(""), "python -m expo_sync")  # lancement manuel


if __name__ == "__main__":
    unittest.main()
