# OpenVigieFeu

Version libre, gratuite et Open Source de [VigieFeu](https://vigie-feu.fr) : une carte web
pour la prévention et la surveillance des feux de forêt, construite uniquement avec des
données et des logiciels ouverts.

> 📖 **Documentation complète** : une documentation détaillée (utilisation des outils,
> architecture, contribution) sera publiée sur le site, dans la page
> `documentation/index.html`. Ce README n'en donne que l'essentiel.

## Fonctionnalités

**Carte**

- Fond **Plan** OpenStreetMap en tuiles vectorielles, avec ombrage du relief
- Fond **Photo aérienne** (orthophotos IGN)
- Vue **3D** du relief

**Outils** (menu sous l'entête)

| Outil | Description |
|---|---|
| Géocodeur | Recherche d'une adresse ou d'un lieu, puis centrage de la carte |
| Calcul d'itinéraire | Itinéraire en voiture entre deux points cliqués sur la carte |
| Profil altimétrique | Profil d'altitude le long d'une ligne tracée ou d'un itinéraire |
| Calcul de distance/superfiicie | Mesure d'une distance ou d'une surface tracée sur la carte |
| Coordonnées et carroyage DFCI | Code DFCI, coordonnées GPS et altitude d'un point ; affichage du carroyage DFCI |

## Démarrage rapide

Prérequis : [Docker](https://docs.docker.com/get-docker/) avec Docker Compose, et `make`.

```bash
git clone https://github.com/VigieFeu/open-vigie-feu.git
cd open-vigie-feu
make watchDev
```

Le site est alors disponible sur <http://localhost:9000>.

| Commande | Effet |
|---|---|
| `make watchDev` | Lance le site en développement, au premier plan (port 9000) |
| `make startDev` | Idem, en arrière-plan |
| `make cleanDev` | Arrête le site de développement et nettoie les images et volumes Docker inutilisés |
| `make watch` / `make start` / `make clean` | Mêmes commandes pour la production (voir plus bas) |

> ⚠️ Les commandes `clean` et `cleanDev` lancent `docker image prune` et
> `docker volume prune`, qui suppriment **toutes** les images et volumes inutilisés
> de la machine, pas seulement ceux du projet.

### Sans Docker

Le site est statique : il suffit de servir le dossier `front/src/` avec n'importe quel
serveur HTTP, par exemple :

```bash
cd front/src
python3 -m http.server 8000
```

Le site est alors disponible sur <http://localhost:8000>.

Ouvrir directement `index.html` dans le navigateur (adresse en `file://`) **ne fonctionne
pas** : les modules JavaScript ne peuvent pas être chargés ainsi.

## Organisation du code

Le site est en HTML, CSS et JavaScript (modules ES) natifs, **sans étape de build ni
dépendance à installer**. La bibliothèque cartographique [MapLibre GL JS](https://maplibre.org/)
est chargée depuis un CDN.

```
front/
├── Dockerfile          # Image nginx servant front/src/
└── src/
    ├── index.html      # Page unique : entête, menu d'outils, carte, panneaux, footer
    ├── css/style.css   # Styles (variables de couleurs en tête de fichier)
    ├── img/            # Vignettes du sélecteur de fond de carte
    ├── documentation/  # Pages de documentation (accueil, manuel, guide de développement)
    └── js/
        ├── map.js          # Carte, fonds Plan / Photo, relief, vue 3D
        ├── tools.js        # Menu d'outils (activation, exclusivité)
        ├── geocoder.js     # Outil Géocodeur
        ├── routing.js      # Outil Calcul d'itinéraire
        ├── profile.js      # Outil Profil altimétrique
        ├── measure.js      # Outil Calcul de distance/superfiicie
        ├── dfci.js         # Outil Coordonnées et carroyage DFCI
        ├── geo.js          # Calculs de distance, surface, mise en forme des unités
        ├── dem.js          # Lecture des altitudes (tuiles Mapterhorn)
        └── projections.js  # Lambert 93, Lambert II étendu, calcul du code DFCI
```

Chaque outil est un module indépendant qui écoute l'événement `tool-toggle` émis par
le menu. Les outils qui utilisent les clics sur la carte (attribut `data-map-click`)
s'excluent mutuellement.

## Services et données utilisés

| Usage | Service | Remarque |
|---|---|---|
| Fond Plan (vectoriel) | [OpenFreeMap](https://openfreemap.org), données [OpenStreetMap](https://www.openstreetmap.org/copyright) | Gratuit, sans clé |
| Fond Photo aérienne | [Géoplateforme IGN](https://geoservices.ign.fr/) (orthophotos) | Gratuit, sans clé ; France uniquement |
| Relief, 3D, altitudes | [Mapterhorn](https://mapterhorn.com) | Gratuit, sans clé |
| Géocodage | [Géoplateforme IGN](https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage) | Gratuit, sans clé ; France uniquement |
| Itinéraires | [OSRM](https://project-osrm.org) (serveur de démonstration) | Voiture uniquement, usage limité : **à remplacer par une instance hébergée pour la production** |
| Carroyage DFCI | Calculé dans le navigateur | Algorithme vérifié sur le [carroyage officiel](https://www.data.gouv.fr/datasets/carroyage-dfci-2-km) |

Le site appelle ces services directement depuis le navigateur : il faut donc une
connexion Internet.

## Déploiement

En production (`make start`), le conteneur est exposé par un reverse proxy
[Traefik](https://traefik.io/) déjà en place sur le serveur :

- réseau Docker externe `gateway_ingress` ;
- nom de domaine `open.vigie-feu.fr`, en HTTPS (certificat Let's Encrypt).

Voir `docker-compose.yml` pour adapter ces paramètres.

## Contribuer

Les signalements de bugs et propositions d'amélioration sont les bienvenus dans les
[issues GitHub](https://github.com/VigieFeu/open-vigie-feu/issues) du projet.

Pour proposer du code (conventions, ajout d'un outil, vérifications avant une pull
request), consultez le guide [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

OpenVigieFeu est distribué sous licence [GNU GPL v3](LICENSE).

Les données cartographiques restent soumises à leurs propres licences
(© contributeurs OpenStreetMap, © IGN, © Mapterhorn, © OpenMapTiles), rappelées sur la carte.
