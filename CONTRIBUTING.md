# Contribuer à OpenVigieFeu

Merci de votre intérêt pour OpenVigieFeu ! Toutes les contributions sont les bienvenues :
signalement de bug, idée d'amélioration, correction, nouvel outil, documentation…

> La documentation détaillée du projet sera publiée plus tard sur le site, dans la page
> `documentation/index.html`. En attendant, le [README](README.md) décrit l'installation
> et l'organisation du code.

## Signaler un bug

Ouvrez une [issue](https://github.com/VigieFeu/open-vigie-feu/issues) en précisant :

- ce que vous avez fait (étapes pour reproduire le problème)
- ce que vous attendiez, et ce qui s'est passé
- votre navigateur et sa version
- si possible, une capture d'écran et les erreurs de la console du navigateur (touche F12)

Pensez à vérifier d'abord qu'une issue similaire n'existe pas déjà !

## Proposer une amélioration

Ouvrez une issue pour décrire votre idée **avant** de commencer à coder, surtout pour un
nouvel outil ou un changement important : cela permet d'en discuter et d'éviter un travail
qui ne serait pas retenu.

## Proposer une modification du code

1. Forkez le dépôt et créez une branche à partir de `main`, avec un nom explicite
   (par exemple `correction-geocodeur` ou `outil-vent`).
2. Lancez le site en local (voir le [README](README.md#démarrage-rapide)) : `make watchDev`,
   puis <http://localhost:9000>.
3. Faites vos modifications, en suivant les conventions ci-dessous.
4. Vérifiez votre travail avec la [liste de vérification](#avant-douvrir-une-pull-request).
5. Ouvrez une pull request vers `main`, en expliquant ce qui change et pourquoi, et en
   citant l'issue concernée (par exemple « Corrige #12 »).

Préférez des pull requests courtes, centrées sur un seul sujet : elles sont plus faciles
à relire.

## Conventions

### Technique

- **HTML, CSS et JavaScript natifs**, sans framework ni étape de build. Le code JavaScript
  est organisé en modules ES (`import` / `export`).
- **Pas de nouvelle dépendance sans discussion préalable.** Les bibliothèques externes
  (comme MapLibre GL JS) sont chargées depuis un CDN, avec une **version figée**.
- **Couleurs et espacements** : utilisez les variables CSS définies en tête de
  `front/src/css/style.css` plutôt que des valeurs en dur.
- **Mise en page** : le site n'est pas prévu pour le mobile, mais il doit rester utilisable
  à partir de **1024 px** de large, sans défilement horizontal.

### Langue

- Les textes affichés à l'utilisateur et les commentaires du code sont en **français**.
- Les noms de variables, fonctions et fichiers sont en **anglais**.

### Services et données externes

OpenVigieFeu repose uniquement sur des données et services **ouverts**. Un nouveau service
doit, de préférence :

- être gratuit et utilisable sans clé d'API ;
- autoriser les appels depuis le navigateur (CORS) ;
- publier ses données sous une licence ouverte, dont la mention (attribution) doit être
  affichée sur la carte.

Signalez dans votre pull request les limites d'usage du service (quotas, couverture
géographique, serveur de démonstration…).

Pour ajouter des couches sur la carte, attendez que le style soit chargé avec la promesse
`mapReady` exportée par `map.js`. Les calculs communs sont déjà disponibles dans
`geo.js` (distances, surfaces), `dem.js` (altitudes) et `projections.js` (Lambert, DFCI).

## Avant d'ouvrir une pull request

- [ ] Le site fonctionne avec `make watchDev`, sans erreur dans la console du navigateur.
- [ ] La fonctionnalité a été testée dans au moins deux navigateurs (par exemple Firefox
      et Chrome).
- [ ] La mise en page tient à 1024 px de large.
- [ ] Les autres outils fonctionnent toujours, y compris quand ils sont activés à la suite.
- [ ] Les éléments interactifs sont utilisables au clavier.
- [ ] Le README est à jour si l'installation, l'organisation du code ou les services
      utilisés ont changé.

## Licence

OpenVigieFeu est distribué sous licence [GNU GPL v3](LICENSE). En proposant une
contribution, vous acceptez qu'elle soit publiée sous cette même licence.
