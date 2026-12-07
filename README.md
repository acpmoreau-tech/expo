# Expos Paris

Application privée qui liste les expositions visitables à Paris et en petite couronne,
avec les créneaux disponibles et une section enfants. Deux interfaces :

- **application web** (`site/`) : installable sur téléphone, hébergée gratuitement sur Cloudflare Pages ;
- **Notion** (projet « App Expos Paris », base *Expositions*), qui sert aussi d'espace de pilotage.

## Fonctionnement

Chaque matin, GitHub Actions (`.github/workflows/sync.yml`) lance `python -m expo_sync` qui :

1. lit l'open data de la Ville de Paris « Que faire à Paris ? » (expositions et activités enfants),
   filtré sur la liste blanche de lieux `config/lieux.json` ;
2. lit les créneaux réels des billetteries listées dans `config/billetteries.json` et les rattache aux
   fiches open data qu'il reconnaît (même lien de réservation, ou même lieu et titre proche) :
   - SecuTix (Centre Pompidou, Paris Musées, Bourse de Commerce, Muséum, Musée de l'Homme, Picasso, Institut du Monde Arabe, Musée de la Marine) : disponibilité
     par jour, et heure par heure sur les 30 prochains jours ;
   - Musée des Arts Décoratifs : places restantes exactes par horaire sur 30 jours ;
   - Grand Palais : places restantes par jour ;
   puis ajoute les notes de la presse (`config/critiques.json`) : la note publique des critiques de Télérama
   (jamais le texte des articles), mémorisée dans `data/critiques.json` ;
   enfin range les fiches (`expo_sync/rangement.py`) : ateliers, visites et conférences publiés comme
   « exposition » requalifiés (activité enfants ou « Événement »), nom de lieu unifié, arrondissement
   corrigé (75116 → 75016), thème par défaut du lieu (`config/lieux.json`, rubrique `themes`) quand aucun
   thème n'est reconnu, lignes publicitaires retirées des descriptions ;
3. met à jour la base Notion *Expositions* (création, mise à jour si changement, archivage des expositions
   terminées depuis plus de 7 jours, sauf favoris) ;
4. écrit `site/data/expos.json`, lu par l'application web (le workflow le commite, ce qui redéploie le site) ;
5. envoie un récapitulatif par e-mail : favoris qui ferment dans 7 jours ou 1 jour, créneaux
   disponibles sur les favoris, nouveautés.

Depuis le 2026-12-07, Notion ne reçoit plus que les expositions : les créneaux ne vont que dans l'application
web (l'ancienne base *Créneaux* n'est plus modifiée).

Les colonnes **Favori**, **À voir** et **Note perso** de Notion ne sont jamais modifiées par le script.
`data/etat.json` mémorise l'empreinte de chaque ligne pour n'écrire dans Notion que ce qui change.

Aucune dépendance externe : Python 3.11+ et sa bibliothèque standard.

## Application web (`site/`)

Site statique sans étape de construction : `index.html`, `style.css`, `app.js`, Leaflet copié dans
`site/vendor/leaflet/` (carte OpenStreetMap), service worker (`sw.js`) pour l'ouverture hors connexion.

- Onglets : **Expos**, **Enfants** (filtre par âge), **Carte**, **Agenda** (21 jours : séances, créneaux,
  ouvertures, derniers jours), **Favoris**.
- Filtres : recherche, aujourd'hui / 48 h, gratuit, ferme bientôt (≤ 14 j), créneaux libres, adapté aux enfants,
  thème, arrondissement, âge ; tri. Les filtres sont mémorisés.
- Les fiches « Exposition » de moins de 3 semaines avec ≤ 4 dates (conférences, visites guidées…) sont
  exportées avec le type « Événement » et masquées par défaut dans l'onglet Expos.
- Vue compacte (par défaut sur téléphone) ou grandes cartes ; mode sombre automatique.
- Fiche : l'essentiel d'abord, créneaux en calendrier du mois (un jour touché montre ses horaires), boutons
  Partager (lien direct `#f=…` vers la fiche) et Agenda (fichier `.ics` ou Google Agenda), aide intégrée (« ? »).
- Favoris et « à voir » : enregistrés **dans le navigateur** de chaque appareil (pas encore reliés à Notion).

Hébergement : Cloudflare Pages relié au dépôt GitHub (aucune commande de build, dossier de sortie `site`),
protégé par Cloudflare Access (liste d'adresses e-mail autorisées).

Tester en local : `python -m http.server -d site 8000` puis http://localhost:8000.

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
python -m expo_sync --dry-run   # collecte seule, écrit data/apercu.json et site/data/expos.json
```

Tests de bout en bout (collecte simulée + application web dans un navigateur) : voir `tests/README.md`.
Ils tournent automatiquement sur chaque demande de fusion, qui ne peut être fusionnée que s'ils passent.
