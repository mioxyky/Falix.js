<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="Falix.js" height="72">
  </picture>
</p>

<p align="center">Un panneau web pour héberger vos bots Discord sur votre propre machine.</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/fichiers-dark.png">
  <img src="docs/fichiers-light.png" alt="Le gestionnaire de fichiers d'un bot, avec l'arborescence à gauche et l'éditeur à droite">
</picture>

Falix.js lance des bots JavaScript et Python, affiche leur console et permet de modifier leurs fichiers depuis le navigateur. Il tient dans un seul conteneur, sans base de données.

- **Import** d'un dossier local ou d'un dépôt GitHub public, avec installation des dépendances npm ou pip.
- **Console** en direct, avec envoi de lignes au bot.
- **Fichiers** : éditeur avec coloration, glisser-déposer, renommage, téléchargement.
- **Variables** dans le `.env` du bot, masquées à l'écran. Celles que le code utilise sont suggérées.
- **Démarrage automatique** avec le panel, et mises à jour depuis GitHub.
- **Thèmes** : clair, sombre, Océan, Prune et Papier. Océan reprend les couleurs de [Vira Theme](https://vira.build).

## Installation

Il faut Docker et Docker Compose.

```sh
git clone https://github.com/mioxyky/Falix.js.git
cd Falix.js
docker compose up -d --build
```

Le panel est sur <http://localhost:3000>, accessible uniquement depuis cette machine.

> [!WARNING]
> Falix.js n'a pas de mot de passe. Toute personne qui atteint le port peut exécuter du code et lire vos jetons Discord. Ne l'exposez pas sur Internet : pour y accéder à distance, utilisez un tunnel SSH (`ssh -L 3000:localhost:3000 serveur`) ou un VPN.

## Ajouter un bot

1. Cliquez sur **Ajouter un bot**, puis déposez son dossier ou collez le lien de son dépôt.
2. Complétez ses **Variables**, par exemple `DISCORD_TOKEN`.
3. Cliquez sur **Démarrer**.

Les dépendances viennent de `package.json` ou de `requirements.txt`. Deux bots prêts à importer se trouvent dans [`examples/`](examples).

Un envoi accepte 1 000 fichiers de 20 Mo chacun. `node_modules`, `.venv` et `.git` sont ignorés.

## Gestionnaire de fichiers

Chaque bot a son onglet **Fichiers**. Déposez des fichiers sur un dossier pour les y ranger ; le menu `⋯` permet de renommer, déplacer, télécharger ou supprimer.

- L'éditeur ouvre les fichiers texte jusqu'à 1 Mo. `Ctrl+S` enregistre, `Tab` et `Maj+Tab` indentent.
- Si un fichier a changé depuis son ouverture, par exemple parce que le bot y a écrit, le panel demande avant de l'écraser.
- Un bot en ligne doit être redémarré pour prendre en compte une modification.

## Mises à jour depuis GitHub

Falix.js vérifie chaque heure les dépôts des bots importés depuis GitHub. Une version est proposée quand son dernier commit est connu depuis une heure, puis installée d'un clic ou automatiquement selon les réglages du bot.

| Fichiers | Pendant la mise à jour |
| --- | --- |
| Présents dans le dépôt | Remplacés, y compris si vous les avez modifiés |
| `.env` et fichiers que vous ou le bot avez ajoutés | Conservés |
| Dépendances | Réinstallées |

Si l'installation échoue, la version précédente est restaurée.

## Configuration

| Variable | Par défaut | Rôle |
| --- | --- | --- |
| `PORT` | `3000` | Port du panel |
| `HOST` | `127.0.0.1`, ou `0.0.0.0` dans Docker | Adresse d'écoute |
| `DATA_DIR` | `./data` | Dossier des données |
| `PYTHON_BIN` | `python3` | Commande Python |
| `FALIX_ALLOWED_HOSTS` | | Noms de domaine acceptés, séparés par des virgules. Les adresses IP et les noms locaux le sont toujours |
| `FALIX_REPOSITORY` | `mioxyky/Falix.js` avec Compose, vide sinon | Dépôt depuis lequel le panel se met à jour lui-même. Vide, cette mise à jour est désactivée |
| `FALIX_REVISION` | | Commit installé, si le panel ne peut pas le déterminer |
| `FALIX_AUTO_UPDATE` | `true` | Installe seul les nouvelles versions du panel. `false` affiche un bouton à la place |
| `FALIX_UPDATE_INTERVAL_MINUTES` | `5` | Temps entre deux vérifications du panel |
| `FALIX_UPDATE_DELAY_MINUTES` | `0` | Ancienneté minimale d'un commit avant de l'installer |
| `FALIX_DATA_VOLUME` | `botnest_botnest-data` | Nom du volume Docker |

Avec Compose, `FALIX_REPOSITORY`, `FALIX_AUTO_UPDATE`, `FALIX_ALLOWED_HOSTS` et `FALIX_DATA_VOLUME` se placent dans un fichier `.env` à côté de `compose.yaml`. Les autres s'ajoutent à la section `environment`.

## Mises à jour du panel

Avec Docker Compose, le panel installe seul les nouvelles versions de `main`. Il vérifie toutes les 5 minutes et attend que les tests GitHub du commit soient passés. Les bots en ligne sont arrêtés le temps du redémarrage, puis relancés. Si la nouvelle version ne démarre pas, la précédente reprend sa place.

Pour choisir vous-même le moment, mettez `FALIX_AUTO_UPDATE=false` : un bouton apparaît alors dans le panel.

Les changements du `Dockerfile`, de `compose.yaml` ou de `src/supervisor.js` demandent une mise à jour à la main :

```sh
git pull --ff-only
docker compose up -d --build
```

## Données

Tout est dans le volume Docker, ou dans `data/` hors Docker. `docker compose down` le conserve, `docker compose down -v` efface aussi les bots.

Les variables y sont enregistrées en clair. Les consoles restent en mémoire et repartent de zéro à chaque redémarrage du panel. Les bots partagent le même conteneur : n'importez que du code de confiance.

Depuis la version 1, les données sont converties au premier démarrage. L'ancien `bots.json` est gardé sous le nom `bots.json.v1` ; il contient vos jetons, supprimez-le une fois la migration vérifiée.

## Développement

Node.js 22 ou plus est nécessaire, ainsi que Python 3 avec `venv` pour les bots Python.

```sh
npm ci
npm run dev
npm test
```

Le serveur utilise Express. L'interface est en HTML, CSS et JavaScript natifs, sans étape de compilation.

```
src/
  server.js       point d'entrée du panel
  supervisor.js   lance le panel et applique ses mises à jour
  bots/           cycle de vie, fichiers, mises à jour GitHub
  routes/         API HTTP
  lib/            chemins, .env, GitHub, journaux
public/           interface
test/             tests
```

Les icônes utilisées sont regroupées dans `public/icons.svg`. Pour en ajouter une, complétez la liste de [`scripts/icons.js`](scripts/icons.js) puis lancez `npm run icons`.

Pour ajouter un thème, copiez un bloc de [`themes.css`](public/css/themes.css) et déclarez son nom dans [`themes.js`](public/js/themes.js).

## Licence

[MIT](LICENSE). Les icônes viennent de [Phosphor](https://phosphoricons.com), sous licence MIT. Les polices [Schibsted Grotesk](public/fonts/OFL-schibsted-grotesk.txt) et [JetBrains Mono](public/fonts/OFL-jetbrains-mono.txt) sont sous licence OFL.
