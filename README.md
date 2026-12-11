# ShogTEC — Carte des bus TEC en temps réel

ShogTEC est une carte web légère qui affiche les bus TEC en circulation en Wallonie. Elle utilise des données de transport TEC/LETEC provenant du [portail Open Data de Belgian Mobility](https://data.belgianmobility.io/), sous licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Fonctionnalités

- Affichage des positions des bus sur une carte, avec leur ligne, leur destination, leur prochain arrêt et, lorsque disponible, leur vitesse.
- Au clic sur un bus, consultation de son horaire théorique aux prochains arrêts et de son retard ou de son avance en temps réel. Les alertes concernant sa ligne sont également accessibles depuis la fiche du bus.
- Ajout de lignes aux favoris, activation ou désactivation de leur affichage, et suppression des favoris. Jusqu'à 20 lignes peuvent être mémorisées. Un double-clic sur un bus ajoute sa ligne aux favoris. Les tracés des lignes favorites sont affichés lorsque les données nécessaires sont disponibles.
- Option d'affichage des directions pour les lignes favorites actives.
- Choix du fond de carte et affichage d'une aide contenant la légende des couleurs.

Il n'y a pas de planificateur d'itinéraires ni de champ de recherche par nom d'arrêt. Le champ en haut de la carte sert à ajouter un favori de ligne, par exemple `58`.

### Couleurs des bus

Le code couleur utilise le délai GTFS-Realtime, arrondi à la minute :

| Couleur | Signification |
|---|---|
| Gris | Course pas encore démarrée (`stopSequence` inférieur ou égal à 1) |
| Rouge | Plus d'une minute d'avance (délai inférieur à −1 min) |
| Vert | Entre −1 et +3 min inclus |
| Orange | Plus de 3 min de retard (délai supérieur à +3 min) |

Les horaires statiques servent à afficher les heures théoriques aux arrêts ; ils ne sont pas utilisés pour recalculer le retard affiché sur le marqueur.

## Provenance et fonctionnement des données

Les données d'arrêts, de lignes, d'horaires, de positions, de retards et d'alertes proviennent du portail Open Data de Belgian Mobility pour TEC/LETEC.

- Les données GTFS statiques sont téléchargées puis transformées en fichiers JavaScript locaux utilisés par la carte.
- Les données temps réel sont récupérées par les URL configurées dans `config.js`. La configuration du navigateur attend les positions au format JSON, les retards au format JSON et les alertes brutes au format Protobuf.
- Le dépôt inclut un serveur proxy/cache facultatif dans `server/`. Il récupère les flux de Belgian Mobility avec une clé d'abonnement conservée côté serveur ; la clé ne doit jamais être placée dans le code ou la configuration du navigateur.

Avec la configuration actuelle, l'application interroge les positions toutes les 10 secondes et les retards toutes les 30 secondes. Les alertes sont chargées à l'ouverture de la page et ne sont pas réinterrogées automatiquement pendant cette session. Le proxy fourni actualise les positions toutes les 10 secondes par défaut et les retards et alertes toutes les 30 secondes.

## Préparer les données GTFS statiques

Un nouveau clone peut ne pas contenir les fichiers générés du dossier `data/`. Pour les produire, il faut Python 3, une connexion réseau et une clé Belgian Mobility (`BMC_PARTNER_KEY`).

Depuis la racine du dépôt :

```sh
python3 -m pip install -r requirements.txt
python3 scripts/update_gtfs.py
```

Le script lit la clé depuis la variable d'environnement `BMC_PARTNER_KEY` ou, par défaut, depuis `server/.env`. Pour utiliser un fichier d'environnement privé situé ailleurs :

```sh
python3 scripts/update_gtfs.py --env-file /chemin/prive/.env
```

Il est aussi possible de définir le chemin dans `scripts/update_gtfs.config.json`, à partir de `scripts/update_gtfs.config.example.json`. Ce fichier de configuration local est ignoré par Git. Le script télécharge le flux GTFS TEC, valide et extrait les fichiers nécessaires, puis génère les arrêts, lignes, horaires régionaux et tracés de lignes dans `data/`.

## Flux temps réel et serveur proxy

Les URL utilisées par le navigateur sont définies dans `config.js` :

| Constante | Données attendues |
|---|---|
| `RT_VEHICLE_API_URL` | Positions des véhicules au format JSON |
| `RT_UPDATE_API_URL` | Retards par course au format JSON |
| `RT_ALERT_API_URL` | Flux d'alertes GTFS-Realtime au format Protobuf |

Le serveur inclus dans `server/` est une façon de fournir ces endpoints à l'application. Pour l'exécuter, créez `server/.env` à partir de `server/.env.example`, renseignez `BMC_PARTNER_KEY`, puis lancez :

```sh
cd server
npm install
npm start
```

Le serveur écoute sur le port `3000` par défaut. Pour en choisir un autre, définissez `PORT` dans l'environnement du processus (la valeur `PORT` placée dans `server/.env` n'est pas prise en compte au démarrage). La version Node.js documentée comme testée pour le serveur est `24.13.1`.

Si le serveur est déployé à une autre adresse, adaptez les trois URL `RT_*` dans `config.js` pour qu'elles pointent vers ses endpoints publics. Le navigateur n'envoie jamais la clé Belgian Mobility. Le serveur expose également `/api/alerts` et `/status` ; ce dernier indique l'état du serveur, les intervalles de rafraîchissement et les heures des dernières mises à jour.

## Lancer l'application localement

Après avoir généré les fichiers GTFS et configuré des URL temps réel accessibles, servez la racine du dépôt en HTTP :

```sh
python3 -m http.server 8000
```

Ouvrez ensuite [http://localhost:8000/tecmap.html](http://localhost:8000/tecmap.html). Aucun outil de compilation frontend n'est nécessaire.

Le fond de carte sélectionné par défaut dépend de `TILE_API_KEY` dans `config.js` : Thunderforest Transport si une clé est renseignée, ÖPNVkarte sinon. D'autres fonds sont proposés dans l'application, notamment OpenStreetMap, OpenStreetMap HOT et CyclOSM. Les conditions et attributions des fournisseurs de fonds de carte s'appliquent.

L'application utilise un service worker pour mettre en cache l'interface et certaines ressources de même origine. Les flux temps réel et les fonds de carte externes nécessitent une connexion réseau. L'interface affiche la version et une estimation approximative du stockage local ; le bouton « Vider le cache » supprime le cache hors ligne de ShogTEC, pas le cache général du navigateur ni les préférences enregistrées.

## Tests

Les tests Python peuvent être lancés depuis la racine du dépôt :

```sh
python3 -m unittest discover -s tests
```

## Crédits

ShogTEC est un fork du projet [tecmap](https://github.com/rmaree/tecmap), créé par Raphaël Marée. Ce dépôt reprend et adapte son code. Le projet est distribué sous licence [Apache 2.0](./LICENSE).

Les données de transport sont fournies par LETEC (TEC) via le [portail Open Data de Belgian Mobility](https://data.belgianmobility.io/), sous licence CC BY 4.0. Les fonds de carte et la bibliothèque [Leaflet](https://leafletjs.com/) sont crédités dans l'application.

ShogTEC est un projet personnel, non officiel, et ne constitue pas un outil de LETEC.
