# Expos Paris

Application privée qui liste les expositions visitables à Paris et en petite couronne,
avec les créneaux disponibles et une section enfants. Interface V1 : **Notion**
(projet « App Expos Paris », bases *Expositions* et *Créneaux*).

## Fonctionnement

Chaque matin, GitHub Actions (`.github/workflows/sync.yml`) lance `python -m expo_sync` qui :

1. lit l'open data de la Ville de Paris « Que faire à Paris ? » (expositions et activités enfants),
   filtré sur la liste blanche de lieux `config/lieux.json` ;
2. lit les créneaux réels des billetteries SecuTix listées dans `config/billetteries.json` ;
3. met à jour les bases Notion (création, mise à jour si changement, archivage des créneaux passés
   et des expositions terminées depuis plus de 7 jours, sauf favoris) ;
4. envoie un récapitulatif par e-mail : favoris qui ferment dans 7 jours ou 1 jour, créneaux
   disponibles sur les favoris, nouveautés.

Les colonnes **Favori**, **À voir** et **Note perso** de Notion ne sont jamais modifiées par le script.
`data/etat.json` mémorise l'empreinte de chaque ligne pour n'écrire dans Notion que ce qui change.

Aucune dépendance externe : Python 3.11+ et sa bibliothèque standard.

## Mise en route (une fois)

1. **Intégration Notion** : sur https://www.notion.so/profile/integrations, créer une intégration
   interne, copier son jeton, puis sur la page Notion « App Expos Paris » : menu `•••` →
   *Connexions* → ajouter l'intégration.
2. **Mot de passe d'application Gmail** (validation en deux étapes requise) :
   https://myaccount.google.com/apppasswords.
3. **Secrets GitHub** (Settings → Secrets and variables → Actions) :
   `NOTION_TOKEN`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, et facultativement `ALERT_TO`
   (destinataires séparés par des virgules, par défaut `GMAIL_USER`).
4. Lancer le workflow à la main une première fois (onglet *Actions* → *Run workflow*).

## Développement

```bash
python -m expo_sync --dry-run   # collecte seule, écrit data/apercu.json
```
