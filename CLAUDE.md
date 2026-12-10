# CLAUDE.md – Expos Paris

Contexte du projet pour les sessions Claude Code. Langue de travail : **français** (réponses, commentaires,
messages de commit, textes de l'interface).

## Objectif

Application **privée** (cercle familial et amical, pas de public) qui liste les expositions visitables à Paris
et en petite couronne, aide à en choisir une et montre les **créneaux disponibles** (dans quelques heures,
jours ou semaines). Une **section enfants** liste les ateliers et visites pour enfants, avec leurs créneaux.

## Contraintes (validées par l'utilisateur le 2026-12-02)

- **Strictement 0 €** : services gratuits uniquement (pas d'API payante, pas de carte bancaire, pas de domaine payant).
- Accessible à distance sur ordinateur et téléphone.
- Accès limité à un cercle privé ; V1 pour l'utilisateur seul, gestion des droits plus tard (connexion Google envisagée).
- Comptes disponibles : GitHub, Notion, Google. Cloudflare (gratuit) accepté pour l'hébergement web.
- L'utilisateur ne développe pas : Claude fait évoluer l'application et explique les manipulations pas à pas,
  sans jargon, en donnant les clics exacts.

## Périmètre fonctionnel souhaité

- Lieux : grands musées, musées de la Ville de Paris, lieux immersifs, Paris + petite couronne ; expositions
  temporaires et permanentes ; **sélection resserrée mais fiable** (liste blanche `config/lieux.json`).
- Infos par exposition : description, image, lieu, dates, horaires, créneaux, prix (pas de gestion des cartes
  d'abonnement), temps de visite, note (non disponible gratuitement pour l'instant).
- Filtres : thématique, prix/gratuit, dernière minute (aujourd'hui / 48 h), arrondissement, ferme bientôt,
  adapté aux enfants, âge.
- Section enfants : tous âges (filtre par âge), toutes activités, à tout moment ; pas de calendrier des
  vacances scolaires.
- Favoris / « à voir », alertes (fermeture proche, créneaux libres, nouveautés). Pas de gestion de groupe.
- Vues souhaitées (brainstorm initial) : cartes (vue principale), carte de Paris, calendrier.
- Données mises à jour **une fois par jour** pour commencer.

## Décisions prises (2026-12-02)

1. **Données** : stratégie hybride à 3 niveaux
   - socle **open data Ville de Paris « Que faire à Paris ? »** (API OpenDataSoft, sans clé) ;
   - **créneaux réels** lus sur les billetteries accessibles (SecuTix d'abord) ;
   - **repli** : lien « Réserver » + mention réservation obligatoire/conseillée pour les lieux protégés.
2. **Interface V1 : Notion** (fait). **Étape suivante : application web** (nouvelle conversation).
3. **Hébergement web : Cloudflare** gratuit (Pages + Access avec connexion Google, ≤ 50 utilisateurs gratuits).
4. **Alertes : e-mail** (Gmail SMTP, mot de passe d'application) pour commencer ; ntfy / Telegram possibles plus tard.

## Ce qui existe (état au 2026-12-02, fin de journée)

### Code (`expo_sync/`, Python 3.11+, bibliothèque standard uniquement)

- `opendata.py` : collecte « Que faire à Paris » (tags `Expo`, `Enfants`, champ `childrens`), filtre sur la
  liste blanche, normalise (type, thèmes, prix, réservation, âge minimum extrait du texte « À partir de N ans »,
  ouvertures, coordonnées, image). Les séances des activités enfants (30 jours) deviennent des créneaux
  à disponibilité « Inconnue ».
  ⚠️ Les `occurrences` ont un décalage horaire faux : on garde l'heure murale en Europe/Paris.
- `secutix.py` : lit les pages produit `/selection/timeslotpass?productId=…` des boutiques SecuTix ; le HTML
  contient `calendarConfiguration` (par date : `numPerformances`, `availability` GOOD/…), un JSON-LD Event et
  la liste des horaires d'une journée (`timeslot_simple_container available|limited|sold_out`). Le détail
  heure par heure des 30 prochains jours est lu avec `&date=JJ.MM.AAAA` (jours non complets seulement ;
  7 jours avant le 2026-12-06).
  Redirection vers un autre serveur = file d'attente SecuTix (`peak34-2.secutix.com`, Paris Musées aux heures
  chargées) : jamais suivie, boutique ignorée pour la journée et signalée. Respecte robots.txt, 1 s entre requêtes.
  Boutiques dans `config/billetteries.json` (Pompidou, Paris Musées, Bourse de Commerce, Muséum, Musée de l'Homme ;
  Picasso, Institut du Monde Arabe, Musée de la Marine ajoutés le 2026-12-06). Option `exclure` : mots qui écartent
  un billet d'après son titre ou son lieu (sites hors Paris de la Marine, anniversaires).
  Un même titre publié sous plusieurs `productId` (une période chacun) = une seule fiche. Option `billet_general`
  (Bourse de Commerce, Musée de l'Homme) : les créneaux du billet unique sont recopiés sur les expositions
  open data du même lieu qui n'ont pas de billet propre.
  Billetterie en file d'attente ou en panne (2026-12-06) : `export._reprendre()` garde ses créneaux du précédent
  `site/data/expos.json` (≤ 3 jours, jours qu'aucune source n'a donnés) avec le champ `releve` (date du relevé),
  affiché « Relevé du … » dans la fiche. Serveurs concernés : `__main__.hotes_en_erreur()` (nom de la source en
  tête du message d'erreur). Éviter de relancer la synchro en journée : files d'attente SecuTix fréquentes.
  Constat du 2026-12-09 : Paris Musées en file d'attente 3 matins de suite (6/12 relance de 10 h 30, 8/12, 9/12 ;
  le 7/12, 503 sur toutes les boutiques SecuTix), la file arrivant **en cours de lecture** (~20 billets lus sur ~120) :
  le volume de pages lues la déclenche peut-être. Depuis : le journal indique le serveur de renvoi et le nombre de
  pages lues (« renvoi vers … après N page(s) lue(s) ») ; un créneau repris garde la date de sa lecture réelle
  (`releve`) et expire 3 jours après elle, même repris plusieurs fois ; **rattrapage de nuit**
  (`python -m expo_sync --rattrapage`, cron `17 0 * * *` dans `sync.yml`) : relit seulement l'open data et les
  billetteries en erreur dans l'export précédent, garde le relevé du matin (daté) des autres et les notes déjà
  mémorisées, ne touche ni Notion ni l'e-mail ; rien si aucune billetterie n'était en erreur. Nuit du 2026-12-10 : rattrapage en file après **575 pages lues** (le volume la déclenche) → réglages par boutique `jours_horaires` (Paris Musées : 7) et `pause` (2 s), et **calendriers de tous les billets lus avant le détail heure par heure** (une file pendant le détail ne fait perdre aucun billet). Essai réel du 2026-12-05 (soir, Paris Musées en file
  d'attente) : 6 min, 204 fiches, 2 323 créneaux.
- `mad.py` (2026-12-05) : Musée des Arts Décoratifs. Catalogue `/catalogue-billetterie` → `/detail-activite/…`
  (`ACTIVITE_ID`, `CAISSE_ID`, balises og:) → services web publics `ws-dates-for-activite` et
  `ws-seances-for-date` (places exactes par horaire, 30 jours ; dates suivantes « Inconnue »).
- `grandpalais.py` (2026-12-05) : pour les fiches open data dont la page est sur grandpalais.fr, lien
  `/fr/ticketing/start?eventId=pNNN&offerTypeId=1` (redirection lue sans être suivie, cookie de session) →
  `/fr/billetterie/creneaux/pNNN/1`, réglages Drupal `days` (places par jour). Peut répondre 503 aux heures chargées.
- `seetickets.py` (2026-12-06) : billetteries See Tickets « billetterie5 » d'Orsay et de l'Orangerie (config `seetickets`).
  Accueil `/index-css5-{site}-pg1.html` → rubriques et sous-rubriques `…-pg1-rgNNN.html` → billets `…-pg51-eiNNN.html`
  (variables JS `listeTimeStamps`, `codeEtatTimestampsIndispos` (10 = complet), `evenementId`, titre dans la
  meta description avant « -> ») ; heures d'un jour : `/ext/billetterie5/index.php?site=…&p=11&px=11&idEvt=…&jour=…&mois=…&annee=…`
  (JSON `liste` {horaire, dispo}). Pages en Windows-1252. Catégorie dans l'adresse (`-visite-`, `-spectacle-`…) →
  « Événement ». Identité honnête (`http.USER_AGENT`), robots.txt `Allow: /`. **Refusé depuis les sessions cloud,
  lisible depuis GitHub Actions** : essai réel du 2026-12-06 = 26 billets Orsay (dont 20 activités enfants/familles),
  9 Orangerie. Musée de l'Air et de l'Espace ajouté le 2026-12-06 (site `velmuseeairespace`, 7 billets dont visites et ateliers famille). Même plateforme : Lafayette
  Anticipations.
- `model.py` : `rattacher()` relie un produit de billetterie à une fiche open data (même `productId` dans le
  lien de réservation, sinon lieu proche + titre proche ; une « visite de l'expo X » n'est pas l'expo X),
  `completer_lieu()` reprend adresse et coordonnées de l'open data, `classer()` devine type, public enfants et âge.
  `Slot.places` (places restantes) et `Slot.notion` (False pour le détail heure par heure).
- Billetteries illisibles (2026-12-06) : section `sans_lecture` de `config/billetteries.json` (morceau du nom de lieu,
  raison `protegee` = anti-robots à ne pas contourner, ou `non_lue` = format pas pris en charge, `url` facultative).
  `model.marquer_billetteries()` ajoute à ces fiches (hors créneaux lus) `billetterie: {url, raison}` dans l'export ;
  l'application affiche le badge « Créneaux sur la billetterie » et, dans la fiche, le bouton « Voir les créneaux sur
  la billetterie officielle ».
- `critiques.py` (2026-12-06) : notes de la presse, config `config/critiques.json` (Télérama). Pages de la rubrique
  `/expositions/`, `/expositions/page-2`… (liste des articles en JSON-LD `ItemList`) → critiques `…_cri-NNN.php` pas
  encore vues (au plus `max_nouvelles` par jour, 10 s entre deux pages, Crawl-delay de robots.txt). Articles réservés
  aux abonnés, mais leur JSON-LD public (`TheaterEvent` : `name`, `location`, `startDate`/`endDate`,
  `workPerformed.aggregateRating` 1 à 5) porte la note pour les expos de Paris et sa région (hors Paris : pas de note).
  **On ne lit que ces données, jamais le texte ; pas de compte abonné** (décision du 2026-12-06 avec l'utilisateur).
  Mémoire `data/critiques.json` (commitée par le workflow) : une critique n'est lue qu'une fois. Rattachement : lieu
  proche + titre proche (ou mêmes mots) + périodes qui se recouvrent → `Item.critiques` [{source, note, sur, url}],
  exporté `critiques`. L'application affiche le badge « Télérama ★★★★☆ », la note dans la fiche avec le lien
  « Lire la critique sur Télérama », et le tri « Mieux notées (presse) ». Pas envoyé à Notion.
- `rangement.py` (2026-12-07, vague 1 du bilan) : après la collecte, `ranger()` requalifie les fiches
  « Exposition » dont le titre est une activité (atelier, visite, conférence, nocturne, stage, « Billet… ») en
  Atelier/Visite enfants ou Activité famille (si public enfants) sinon « Événement » (sauf « Atelier des Lumières »),
  unifie l'orthographe des lieux (la plus fréquente), corrige `751xx` → `750xx`, donne le thème par défaut du lieu
  (`config/lieux.json`, rubrique `themes`, motifs en minuscules sans accents) aux fiches sans thème ou « Autre »,
  retire les lignes publicitaires des descriptions. Thèmes open data reconnus par expressions régulières à mots
  entiers (« art moderne » n'est plus « Mode »). `Item.credit` = crédit photo open data (`cover_credit`).
  `Item.masque` : billet général (titre « Billet… »/« Entrée… ») déjà recopié sur les expos du lieu → pas exporté.
- Photos (2026-12-09) : l'open data ne donne qu'une couverture (`cover_url`). `model.ajouter_images()` ajoute
  `Item.images` (https seulement, sans doublon, 8 au plus) : images `<img>` de la `description` open data, visuels
  des billets rattachés à une fiche (SecuTix : toutes les images du JSON-LD et des autres périodes d'un même billet ;
  MAD et See Tickets : og:image), jamais celui d'un billet général. Export `images` (toutes, principale en tête)
  seulement s'il y en a plusieurs ; journal « Photos : N fiche(s) avec plusieurs photos ». Pas de photos prises
  sur les sites des musées (formats variés, pas de licence libre). Application : `.galerie` dans la fiche (bande
  `scroll-snap`, flèches « Photo précédente/suivante », compteur « 1 / N », photo introuvable retirée).
- `notion.py` : synchro vers Notion (API `Notion-Version: 2022-06-28`, ~3 req/s). Upsert par la colonne
  « ID source » ; n'écrit que ce qui change (empreintes dans `data/etat.json`, commité par le workflow).
  **Ne modifie jamais** les champs personnels « Favori », « À voir », « Note perso ».
  Archive les expositions terminées depuis > 7 jours (sauf favoris). **Depuis le 2026-12-07, seules les
  expositions vont dans Notion** (décision de l'utilisateur) : la base Créneaux n'est plus touchée (ni écrite ni
  archivée) ; ne pas la supprimer sans accord.
- `alerts.py` : récapitulatif e-mail (favoris qui ferment à J-7 et J-1, créneaux libres sur favoris à 7 jours,
  nouveautés — sauf au tout premier passage, sources en erreur).
- `export.py` : écrit `site/data/expos.json` (export compact pour l'application web, heures murales Paris
  « AAAA-MM-JJTHH:MM », ouvertures et créneaux sur 60 jours, champ `places` facultatif). Un jour détaillé
  heure par heure n'exporte pas son résumé. Requalifie en « Événement » les fiches open data « Exposition »
  courtes (< 21 j et ≤ 4 dates : conférences, visites guidées…). N'écrase pas l'export si la collecte est vide.
- `__main__.py` : `python -m expo_sync` (synchro réelle) ou `python -m expo_sync --dry-run`
  (collecte seule → `data/apercu.json`, ignoré par git). Les deux écrivent l'export web.

### Application web (`site/`, ajoutée le 2026-12-02)

- Statique, sans build ni dépendance : `index.html`, `style.css`, `app.js` (JS natif), `sw.js` (hors connexion,
  réseau d'abord), `manifest.webmanifest` + `icons/` (PWA installable), Leaflet 1.9.4 copié dans `vendor/leaflet/`,
  `_headers` (noindex, pas de cache sur `data/`).
- Navigation (2026-12-09, demandée par l'utilisateur : barre d'onglets du bas et pastilles de filtres jugées peu
  intuitives) : **sections en haut** « Expositions · Enfants · Mes favoris » (`etat.section`) ; sous la recherche, une
  rangée de **questions** (`#questions`) : Quand ? (Aujourd'hui / Demain / Ce week-end / autre date + « Seulement s'il
  reste des places »), Prix (Quel âge ? dans Enfants), Où ? (arrondissement), Thème, Plus (ferme bientôt, adaptées aux
  enfants, rencontres et visites ; gratuites dans Enfants). Chaque question ouvre un panneau `#feuille` (en bas sur
  téléphone) à choix en toutes lettres, avec « Effacer » et « Voir N expositions » ; une question active montre sa
  valeur et une croix « Retirer : … » ; « Tout effacer ». Ordre (`#btn-tri`) à côté du nombre de résultats ; affichage
  **Liste · Carte · Agenda** (`etat.affichage`) dans la section en cours (l'agenda d'Expositions ne montre plus les
  activités enfants). Anciens réglages `onglet` repris (`chargerFiltres`). Filtres mémorisés dans `localStorage`.
  Maquette validée par l'utilisateur ; « on continuera peut-être à modifier après ».
- Recherche (2026-12-09, demandée par l'utilisateur) : `rechercher()` dans `app.js`. Mots dans n'importe quel ordre,
  chacun présent en entier ou en début de mot dans titre, lieu, thèmes, type, arrondissement (« 4e », « 75004 ») ou
  description ; mots vides (« de », « l' »…) ignorés ; formes simplifiées des deux côtés (`simplifier` : ph/f, th/t,
  qu/k/c, y/i, w/v, lettres doublées, s/x final) ; sans résultat exact, une faute par mot (deux dès 8 lettres,
  distance de Damerau-Levenshtein, aussi sur le début d'un mot) tolérée dans titre/lieu/thème, avec le message
  `#note-recherche` « Aucun résultat exact pour « … » : voici les plus proches. ». Pendant une recherche, ce qui est
  trouvé dans le titre, le lieu ou le thème passe avant ce qui n'est que dans la description (puis l'ordre choisi).
- Vague 1 (2026-12-07) : bandeau « N sources n'ont pas pu être lues ce matin » (champ `erreurs` de l'export) avec
  « Détails » → fenêtre « À propos » (bouton ⓘ de l'en-tête : heure de mise à jour, état des sources, licences
  ODbL/OSM, crédits photo) ; descriptions longues repliées (« Lire la suite ») ; crédit photo dans la fiche ;
  puces de filtre sur plusieurs lignes ; en-tête non collant sur téléphone ; puce « + Rencontres, visites ».
- Vague 2 (2026-12-07) : vue compacte (`#btn-vue`, `localStorage.vue`, compacte par défaut sous 600 px) ; fiche
  « l'essentiel d'abord » (`.essentiel` : dates, état ou prochain créneau libre, prix ; rangée d'actions Favori /
  À voir / Partager / Agenda / Itinéraire ; un seul grand « Réserver » ; créneaux avant description et
  `.infos-pratiques`) ; créneaux en **calendrier du mois** (`.jour-cal` colorés, jour touché → `.detail-jour` avec
  la grille des horaires, horaire touché = créneau choisi) ; « Agenda » : fichier `.ics` (TZID Europe/Paris, 90 min
  si fin inconnue) et lien Google Agenda ; « Partager » : `navigator.share`, sinon lien copié ; lien direct
  `#f=<id>` ouvre la fiche ; agenda (remplacé le 2026-12-10 par le programme du jour) ; aide `#aide` (bouton « ? » : installer l'application, lire les
  créneaux) ; icônes SVG dessinées (plus d'emoji dans la barre d'onglets) ; mode sombre automatique
  (retiré le 2026-12-09 : style « Musée » toujours clair).
- Créneaux (fiche et agenda, 2026-12-06) : une ligne par jour ; ≤ 3 horaires libres affichés sur la ligne, sinon
  résumé « N horaires libres, de … à … » qui déplie une grille des heures. « Créneaux libres » masque les jours
  complets dans l'agenda ; une ouverture de l'agenda officiel n'est pas proposée un jour complet en billetterie.
- Style « Musée » (choisi par l'utilisateur le 2026-12-09 parmi 3 pistes : Musée, Affiche, Nuit au musée) : fond crème
  `#faf7f2`, en-tête clair (`--entete-fond`, titre « Expos *Paris* » bordeaux `#5b1a26`), accent bordeaux `#7a1f2e`, titres à
  empattements (`--serif`, polices du système, pas de police téléchargée), texte courant dans la police du téléphone ;
  **toujours clair**, même si le téléphone est en mode sombre (choix de l'utilisateur le 2026-12-09 ; plus de variables
  `prefers-color-scheme: dark`). Icône « Cadre doré » (choisie le 2026-12-09 parmi 8 propositions : « P » italique crème sur carré bordeaux, cadre or, fond crème ; version adaptative Android réduite de 12 % pour tenir dans le rond), `theme-color` crème.
- Mises à jour (2026-12-09) : application installée restée en arrière-plan → au retour (`visibilitychange`), si la page a
  plus d'une heure (`RECHARGER_APRES`) et qu'aucune fenêtre (`dialog`) n'est ouverte, elle est rechargée (nouvelle version
  du site et données du jour) ; sinon les favoris sont resynchronisés. Cloudflare redéploie ~2 min après chaque fusion.
- Agenda « programme du jour » (2026-12-10, choisi par l'utilisateur parmi 3 maquettes : programme du jour, planning de la
  semaine, frise de la journée ; l'ancienne 1re colonne « Billets » / « 34 horaires » était jugée peu claire) : bande des
  60 prochains jours (`.bande-jours`, tous les créneaux exportés ; mois écrit sur le 1er jour et chaque 1er du mois ; point vert = des places ce jour-là ; jour choisi `etat.agendaJour`, non mémorisé, sinon
  le jour de « Quand ? », sinon aujourd'hui) ; pour ce jour, une carte par fiche (`.seance` : photo, titre, lieu ·
  arrondissement, badge Dernier jour / Ouvre aujourd'hui / Ce jour seulement) avec **tous ses horaires libres en boutons**
  à faire défiler (`.puce-h`, orange = peu de places, gris = à vérifier) — toucher un horaire ouvre la fiche avec cet horaire
  choisi (`ouvrirSeance`) — ou l'état de la journée (« Places disponibles · ouvert de … à … », « Plus que N places » sous
  50) ; du plus tôt au plus tard ; complets rangés en bas, repliés (« Complet ce jour-là (N) »). Plus de « Afficher les
  jours complets » ni « Aller au ». Résumé : « Jeudi 10 déc. : N expositions avec des places ».
- Nocturnes (2026-12-10, demandées par l'utilisateur ; seuil choisi : **ferme après 19h**, `SEUIL_NOCTURNE`) : d'après les
  `ouvertures` de l'open data (expositions seulement, pas les rencontres ni ateliers). Bouton « Nocturnes » (lune) dans
  l'en-tête → fenêtre `#nocturnes` « Nocturnes de la semaine » : 7 jours à partir de ce soir, un musée par ligne (heure de
  fermeture la plus tardive, expositions repliées dessous → fiche), lien vers la liste de la Ville de Paris ; badge
  « Nocturne ce soir / demain / ven. jusqu'à 21h30 » sur les cartes (7 jours), « Nocturne jusqu'à … » dans l'agenda du
  jour, ligne « Nocturne mardi 15 déc. jusqu'à 21h00 » dans la fiche. Le Grand Palais (19h30 tous les jours) apparaît chaque
  soir avec ce seuil. **Compléments (2026-12-10, « solution 2 complétée par la 1 »)** : `expo_sync/nocturnes.py` calcule
  `Item.soirs` (export `soirs` : [jour, fin, "musee"|"osm"], 60 jours ; fin « …T00:00 » du lendemain = « minuit ») ;
  l'application prend la plus tardive des deux sources (`nocturneLe`). (2) `config/nocturnes.json` : nocturnes régulières de
  23 grands lieux relevées sur leurs sites officiels (source et date `verifie` par lieu ; options `rang` = 1er jour du mois,
  `sauf_mois`, `temporaires` = pas les collections permanentes ; `sans_nocturne` = 24/12, 25/12, 31/12, 1/1, 1/5) ; non
  retenus faute de source à jour : Fondation Louis Vuitton, Picasso (1er mercredi), Lafayette Anticipations, Philharmonie.
  (1) Lieux absents de la liste : `opening_hours` OpenStreetMap (une requête Overpass par jour, `overpass-api.de`, refusée
  depuis la session cloud, lisible depuis GitHub Actions), formes simples seulement (horaires saisonniers ignorés), lieu à
  ≤ 150 m de même nom ou ≤ 40 m ; dernière lecture dans `data/osm_horaires.json` (commité, reprise si Overpass est en
  panne et au rattrapage de nuit). Une exposition dont l'open data donne les jours d'ouverture n'a pas de nocturne un
  jour où elle est fermée. À revérifier de temps en temps.
- Lisibilité (2026-12-09, demandée par l'utilisateur) : horaires en langage courant (`quandTexte` : « Demain à 14h00 »,
  « Samedi à 10h00 », date au-delà de 6 jours) ; prix court sur les cartes (`prixCourt`, d'après `prixDetail` : plein tarif,
  « 10 à 13 € », sinon tarif le plus élevé) ; dans la fiche, barre `.barre-reserver` collée en bas (prix + « Réserver »).
- Accueil « Idées » (2026-12-09) : sans recherche ni question choisie (vue Liste, sections Expositions et Enfants),
  rangées à faire défiler (`#idees` : Ferment bientôt, Des places ce week-end, Gratuites, Les mieux notées, Viennent
  d'ouvrir ; Enfants : Ce week-end, Gratuites, Ferment bientôt), « Tout voir » applique le filtre ou l'ordre ; puis
  « Toutes les expositions » (`#titre-liste`).
- Favoris (2026-12-09) : journal `localStorage.journalFavoris` {id: {favori, avoir, t}} ; « Partager ma liste » (lien
  `#liste=id1,id2`, la personne qui l'ouvre voit la liste et peut « Tout ajouter à mes favoris »). **Synchronisation entre
  appareils** : petit serveur `worker/index.mjs` (Worker Cloudflare ; seules les adresses `/api/*` y passent,
  `run_worker_first`), stockage Durable Object SQLite `Favoris` (gratuit, créé au déploiement, une clé `u:<email>`),
  identité = jeton Cloudflare Access vérifié (RS256, réglages `ACCESS_EQUIPE` et `ACCESS_AUD` dans `vars` de
  `wrangler.jsonc`, vides = désactivé → favoris gardés sur l'appareil, « Gardés sur cet appareil »). `GET /api/moi` montre
  l'équipe et l'AUD du jeton de la personne connectée (aide au réglage). Le plus récent l'emporte, fiche par fiche.
  Alertes e-mail : `favoris_app.lire()` ajoute aux favoris Notion ceux que les destinataires (`ALERT_TO`) ont cochés
  dans l'application, via `GET /api/favoris/tous` avec un jeton de service Access (secrets GitHub `APP_URL`,
  `ACCES_CLIENT_ID`, `ACCES_CLIENT_SECRET` ; identifiant du jeton = var `ACCESS_SERVICE`). Sans ces réglages : favoris
  Notion seuls, comme avant. Activation à faire par l'utilisateur (valeurs non secrètes à recopier dans `wrangler.jsonc`).
- Déploiement : projet Cloudflare **Workers** « expo » (assets statiques, créé par l'utilisateur via Workers & Pages)
  relié au dépôt ; commande de déploiement `npx wrangler deploy`, config `wrangler.jsonc` (assets = `./site`).
  Branche de production = `main` ; le commit quotidien du workflow redéploie le site. Les autres branches
  lancent `wrangler preview`, qui exige le bloc `"previews": {}` dans `wrangler.jsonc` (son absence faisait
  échouer toutes les constructions « Workers Builds: expo » jusqu'au 2026-12-02, corrigé par la PR #4).
  Le journal de construction n'est visible que dans le tableau de bord Cloudflare (demander une capture).
  Protection : Cloudflare Access (code par e-mail ; Google possible ensuite).

### Automatisation

- `.github/workflows/tests.yml` : contrôle « Tests de bout en bout » sur chaque demande de fusion et chaque envoi
  sur `main`.
- Règle du dépôt **« Tests obligatoires »** (Settings → Rules → Rulesets, active depuis le 2026-12-02, créée par
  l'utilisateur par import JSON) sur la branche par défaut : contrôle « Tests de bout en bout » obligatoire,
  suppression et envoi forcé interdits, **aucune exception** (GitHub refuse « GitHub Actions » comme exception :
  erreur « invalid actor »). Pas d'obligation de demande de fusion, mais tout commit de `main` doit porter le
  contrôle au vert. Claude ne peut pas modifier les réglages du dépôt (refus du relais) : préparer un JSON à
  importer ou donner les clics. Claude peut en revanche ouvrir et fusionner une demande de fusion via `gh api`
  quand l'utilisateur le demande.
- `.github/workflows/sync.yml` : tous les jours à 05:17 UTC + lancement manuel ; rattrapage des billetteries en
  erreur à 00:17 UTC (`--rattrapage`, choisi d'après `github.event.schedule`). Le commit de données passe par
  la branche `robot/synchro-donnees`, les deux suites y sont lancées, le résultat est publié comme contrôle
  « Tests de bout en bout » sur ce commit, puis il est envoyé sur `main` seulement s'il est vert. Le 2026-12-06, GitHub a refusé cet envoi
  (contrôle publié 4 s plus tôt pas encore pris en compte) : l'envoi est désormais réessayé 5 fois (attentes de 15 à
  75 s) et la branche de passage n'est supprimée qu'après publication. En cas d'échec, les données restent sur
  `robot/synchro-donnees` et peuvent être envoyées sur `main` à la main (leur contrôle est vert). Secrets GitHub :
  `NOTION_TOKEN`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ALERT_TO` (facultatif). Premier passage réussi le
  2026-12-02 : 152 fiches (132 expositions, 20 activités enfants), 90 créneaux (2 temps réel Pompidou).
- La branche par défaut du dépôt est `main` (renommée le 2026-12-02 depuis `claude/sharp-cori-s458z4`) ;
  les tâches programmées GitHub ne tournent que sur la branche par défaut.
- Le dépôt `acpmoreau-tech/expo` est **public** (aucun secret dedans). Le rendre privé reste une option.
- Si GitHub n'affiche pas un workflow ajouté au premier envoi : pousser un petit commit qui touche le fichier.

### Notion (espace « Espace de Alexandre Moreau »)

- Fiche projet **App Expos Paris** (base Projets) : https://app.notion.com/p/42a1d4dc522281b399a2e0a77f930134
  — décisions et état du projet ; documents liés : « Paris Exhibition App – Brainstorm Summary » et
  « Expos Paris – Exploration données & visualisation » (rapport comparatif des sources et des interfaces).
- Base **Expositions** : database `42a1d4dc5222811680d0f1dc8a37b262`, data source
  `collection://42a1d4dc-5222-8118-bf43-000b49f239d5`. Vues : Expositions (galerie), Enfants, Calendrier, Mes favoris.
- Base **Créneaux** : database `42a1d4dc522281e89a33d0662bd55cab`, data source
  `collection://42a1d4dc-5222-81de-9328-000b570a0553`, relation « Exposition » ↔ « Créneaux ».
  Vues : Prochains créneaux, Calendrier des créneaux.
- Connexion Notion interne « Expos Paris » (jeton = secret GitHub `NOTION_TOKEN`) avec accès à la page projet.
- Préférences de l'utilisateur : Notion sert de mémoire partagée (documents, décisions, état) ; le code et
  la doc technique restent dans le dépôt. Demander avant de créer de nouvelles bases ou de réorganiser.

## Règle de travail : tests de bout en bout (demandée par l'utilisateur le 2026-12-02)

- **Avant chaque modification** du code (`expo_sync/`, `site/`, `config/`) : mettre à jour ou ajouter d'abord
  les tests qui décrivent le comportement voulu, vérifier qu'ils échouent si besoin, puis modifier le code.
- **Avant chaque fusion** : les deux suites doivent passer en local, puis sur la demande de fusion (contrôle
  GitHub « Tests de bout en bout », obligatoire sur `main` via la règle du dépôt « Tests obligatoires » : tout
  commit qui arrive sur `main` doit porter ce contrôle au vert). Le robot de synchro quotidienne n'a pas
  d'exception (GitHub refuse GitHub Actions comme exception) : `sync.yml` envoie son commit de données sur la
  branche de passage `robot/synchro-donnees`, y lance les deux suites, publie le résultat comme contrôle
  « Tests de bout en bout » sur ce commit, puis l'envoie sur `main` seulement s'il est vert.
  Ne jamais désactiver ni contourner un test pour obtenir du vert.
- Suites (détail dans `tests/README.md`) :
  - `python -m unittest discover -s tests -t . -v` : collecte complète avec sources, Notion et e-mail simulés
    (`tests/test_chaine.py`) et configuration Cloudflare (`tests/test_configuration.py`) ;
  - `npm ci && npm run test:e2e` : application web dans Chromium (ordinateur + téléphone) et serveur des favoris
    (`tests/e2e/serveur.spec.js`, sans navigateur, jetons Access de test), données fictives
    `tests/e2e/donnees/expos.json`, horloge figée au 2026-12-10 10:00 Paris. En session cloud, Chromium est
    préinstallé : ne pas lancer `playwright install` (`@playwright/test` est épinglé sur la version présente).
- Si le format de `site/data/expos.json` change : mettre à jour `tests/test_chaine.py` **et** les données
  fictives de l'application.

## Enseignements de l'exploration des données

| Source | Résultat |
|---|---|
| Open data « Que faire à Paris » | ✅ ~394 expos en cours/à venir, MAJ quotidienne, GPS, prix, lien de réservation, public/âge en texte libre. Pas de disponibilité temps réel. Centre Pompidou absent (bâtiment fermé pour travaux). |
| SecuTix – Centre Pompidou | ✅ lisible en HTTP simple (calendrier par date). |
| SecuTix – Paris Musées | ✅ (2026-12-05) lisible hors heures chargées ; file d'attente `peak34-2.secutix.com` sinon (non contournée). 184 produits à créneaux. |
| SecuTix – Bourse de Commerce, Muséum (Jardin des Plantes), Musée de l'Homme | ✅ (2026-12-05) même lecteur. |
| Musée des Arts Décoratifs | ✅ (2026-12-05) services web JSON publics, places exactes (pas besoin de Playwright). |
| Grand Palais | ✅ (2026-12-05) places par jour ; horaires non trouvés ; 503 intermittents. |
| Louvre (`ticket.louvre.fr`), Fondation Louis Vuitton | 🔴 403 aussi depuis GitHub Actions (essai honnête du 2026-12-06 : défi Cloudflare pour le Louvre, Akamai « Access Denied » pour la FLV) : ne pas contourner, bouton « Voir les créneaux ». |
| Orsay, Orangerie (`billetterie.musee-orsay.fr`, `billetterie.musee-orangerie.fr`) | 🟡 bloqués depuis la session cloud mais **lisibles depuis GitHub Actions** (2026-12-06) ; robots.txt `Allow: /` pour `*` (interdits seulement aux robots d'entraînement d'IA). Plateforme « billetterie5 » (`/ext/billetterie5/index.php?site=museeorsay&p=…`, SeeTickets). Lecteur à écrire. |
| Atelier des Lumières (`tickets.atelier-lumieres.com`), Billetweb | 🔴 captcha : ne pas contourner. |
| Vivaticket / Tickeasy (Cité des sciences, Égouts, Montmartre, Palais de Tokyo, Guimet), Digitick (Lafayette Anticipations), Quai Branly (application JS) | 🟡 non lus (2026-12-05) : point d'accès des créneaux non trouvé. |
| Tickeasy (Rodin, Montmartre, Chasse et Nature, Égouts, musée de l'Armée) | 🔴 (2026-12-06, essai depuis GitHub) : la date et la séance ne s'affichent qu'**après mise au panier** (étape 2 du tunnel). Un robot ne doit pas remplir de panier (places bloquées) : bouton « Voir les créneaux ». |
| SecuTix – Picasso, Institut du Monde Arabe, Musée de la Marine | ✅ (2026-12-06) lecteur SecuTix ; billets hors Paris de la Marine écartés (`exclure`). |
| Revendeurs affiliés (Tiqets, Viator) | 🟡 piste pour les lieux bloqués : API affiliés gratuite avec disponibilités (Tiqets), inscription à faire par l'utilisateur. Détail : rapport Notion, section F. |
| Télérama (notes) | ✅ (2026-12-06, essai depuis GitHub) : note publique (JSON-LD) des critiques d'expos de Paris ; robots.txt n'interdit que les robots d'IA (ClaudeBot…), Crawl-delay 10. |
| L'Officiel des spectacles (offi.fr) | 🟡 (2026-12-06) robots.txt permissif, mais pages renvoyées **vides** à un robot (200, 0 octet) : non lu. |
| OpenAgenda | ⏸️ API gratuite avec clé, non testée. |
| Notes Google Places | ❌ compte de facturation requis (contraire au 0 €). |

## Application web : choix initiaux (validés le 2026-12-02, mis en œuvre dans `site/`)

- Application web statique installable (PWA) : vues cartes, carte OpenStreetMap (Leaflet), calendrier,
  section enfants, filtres combinés, « disponible dans X h ».
- Hébergement Cloudflare Pages (déploiement depuis ce dépôt) + Cloudflare Access (connexion Google, liste
  blanche d'e-mails). GitHub Pages exigerait un dépôt public sans vraie protection.
- Source de données : faire produire par `expo_sync` un export JSON (ex. `data/expos.json`, `data/creneaux.json`)
  lu par l'application, plutôt que d'appeler Notion depuis le navigateur (le jeton Notion ne doit jamais être
  exposé côté client). Les favoris vivent aujourd'hui dans Notion : décider s'ils restent dans Notion
  (écriture via une fonction Cloudflare côté serveur) ou passent dans l'application.
- Garder Notion comme espace de pilotage (et éventuellement comme interface secondaire).

## Environnement Claude Code

- Environnement cloud personnel **« expo »** : réseau limité aux sites open data et billetteries des musées
  (opendata.paris.fr, api.openagenda.com, billetteries Pompidou, Orsay, Paris Musées, Louvre, MAD…).
  Ajouter un hôte si une nouvelle source est nécessaire. api.notion.com n'y est pas : la synchro réelle tourne
  dans GitHub Actions ; en session, utiliser le connecteur Notion.
- Ne jamais demander à l'utilisateur de coller un jeton ou un mot de passe dans la conversation.
