# Tests de bout en bout

Deux suites, lancées automatiquement par GitHub (`.github/workflows/tests.yml`) sur chaque demande de
fusion et chaque envoi sur `main`. Une demande de fusion ne peut pas être fusionnée si elles échouent.
La synchro quotidienne (`.github/workflows/sync.yml`) lance aussi les deux suites sur son commit de données
avant de le publier sur `main`.

| Suite | Fichier | Ce qui est vérifié |
|---|---|---|
| Configuration Cloudflare | `tests/test_configuration.py` | `wrangler.jsonc` publie bien `site/` et contient le bloc `previews` exigé par les prévisualisations Cloudflare ; billetteries, critiques et thèmes par lieu (`config/`) cohérents avec la liste blanche. |
| Synchro quotidienne | `tests/test_workflow_sync.py` | L'étape « Publier les données sur main » de `sync.yml` (lancée avec de faux `gh`/`git`) réessaie l'envoi refusé par GitHub, ne supprime la branche de passage qu'après publication et ne publie rien si les tests sont rouges ; la tâche de nuit lance le rattrapage (`--rattrapage`), celle du matin et le lancement manuel la synchro complète. |
| Collecte quotidienne | `tests/test_chaine.py` | `python -m expo_sync` de bout en bout avec des sources simulées (open data, SecuTix avec détail heure par heure et file d'attente, Musée des Arts Décoratifs, Grand Palais, API Notion en mémoire, e-mail) : rattachement des créneaux aux fiches open data, rangement (requalification des ateliers, lieux, thèmes par défaut, publicité retirée), export de l'application web, écritures Notion (expositions seulement, sans jamais toucher Favori / À voir / Note perso), archivage, alertes, pannes de source, photos multiples (description open data, billets rattachés), reprise du relevé précédent (expiré 3 jours après la vraie lecture), rattrapage de nuit des seules billetteries en erreur, nocturnes (liste des musées et OpenStreetMap, gardées au rattrapage). |
| Nocturnes | `tests/test_nocturnes.py` | Lecture des horaires OpenStreetMap (`opening_hours` : jours qui bouclent, minuit, plusieurs plages, jours fermés, règles occasionnelles ignorées, horaires saisonniers non utilisés), calcul des soirs de chaque exposition (liste vérifiée des musées : chaque semaine, 1er samedi du mois, mois sans nocturne, veilles de fête, expositions temporaires seulement, jours d'ouverture de l'open data ; OpenStreetMap pour les lieux hors liste, à proximité), lecture Overpass simulée et reprise de la dernière lecture, cohérence de `config/nocturnes.json`. |
| Application web | `tests/e2e/application.spec.js` | L'application (`site/`) dans Chromium, format ordinateur et téléphone, avec des données fictives (`tests/e2e/donnees/expos.json`) et une horloge figée au jeudi 10 décembre 2026 à 10 h : sections en haut, questions de filtre (panneaux de choix), ordre, affichage liste / carte / agenda, recherche (mots incomplets, ordre libre, fautes de frappe, titre avant description), fiche (horaires et places restantes), favoris, agenda « programme du jour » (bande des jours, horaires libres à toucher, complets repliés), carte, erreur de chargement, alerte « sources non lues », page « À propos », description repliée et crédit photo, galerie de photos, vue compacte, calendrier des créneaux, partage, ajout à l'agenda (.ics et Google Agenda), lien direct vers une fiche, aide, mode sombre, horaires en langage courant, prix sur les cartes, bouton « Réserver » toujours visible, accueil « Idées », nocturnes (page de la semaine, badges), partage de la liste de favoris et synchronisation entre appareils (serveur simulé). |
| Serveur des favoris | `tests/e2e/serveur.spec.js` | `worker/index.mjs` sans navigateur : jetons Cloudflare Access de test (signature, équipe, application, expiration), fusion des favoris de deux appareils, synchronisation désactivée tant qu'elle n'est pas réglée, lecture réservée au robot des alertes. |

Aucun test n'appelle les vraies sources ni Notion : pas de secret nécessaire.

## Lancer les tests sur un ordinateur

```bash
python -m unittest discover -s tests -t . -v
```

```bash
npm ci
```

```bash
npx playwright install chromium
```

```bash
npm run test:e2e
```

## Règle

Toute modification du code (`expo_sync/`, `site/`, `config/`) commence par la mise à jour ou l'ajout des
tests qui décrivent le comportement voulu. Si le format de `site/data/expos.json` change, mettre à jour à la
fois `tests/test_chaine.py` et `tests/e2e/donnees/expos.json`.
