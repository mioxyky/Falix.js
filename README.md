# Falix.js

Panel web léger pour lancer des bots Discord.js et discord.py dans un conteneur Docker. Le serveur utilise Node.js, Express et une interface HTML/CSS/JavaScript sans compilation.

## Installation sur Debian

Prérequis de déploiement · Docker Engine et Docker Compose disponibles sur la machine.

Depuis le dossier du projet :

~~~sh
docker compose up -d --build
~~~

Ouvrez **http://localhost:3000** sur la machine qui héberge Docker. Le fichier Compose publie le port sur l’interface locale de cette machine.

~~~sh
docker compose logs -f
docker compose down
~~~

Les données restent dans le volume après un arrêt normal. Pour conserver les données d’une ancienne installation, Compose réutilise par défaut le volume historique `botnest_botnest-data`. La variable `FALIX_DATA_VOLUME` permet de choisir un autre nom de volume. La commande `docker compose down -v` supprime aussi ce volume et les bots.

## Utilisation

1. Cliquez sur **Ajouter un bot**, choisissez JavaScript ou Python et sélectionnez le dossier du bot.
2. Indiquez le fichier de démarrage, par exemple `index.js` ou `main.py`, relativement au dossier importé.
3. Le fichier `.env` à la racine est importé automatiquement avec le dossier. Vous pouvez aussi renseigner les **Variables** après coup. Le bot doit lire les variables d’environnement, par exemple `DISCORD_TOKEN`.
4. Après l’import, la page du bot s’ouvre. Les dépendances sont installées automatiquement si le dossier contient `package.json` pour JavaScript ou `requirements.txt` pour Python.
5. Consultez la **Console** pendant l’installation, puis cliquez sur **Démarrer**. **Arrêter** termine le processus. La console permet aussi d’envoyer une ligne à l’entrée standard d’un bot actif. Une nouvelle installation est disponible dans les commandes du bot.

Les dossiers `examples/discord-js` et `examples/discord-py` fournissent deux modèles importables. Configurez un jeton de bot Discord dans les variables avant de les démarrer. Les fichiers `node_modules` et `.venv` sont créés dans le conteneur lors de l’installation des dépendances.

## Données et limites

Le volume contient les fichiers, les variables et la configuration des bots. Les consoles conservent les 500 derniers fragments de sortie en mémoire. Après un redémarrage du panel, les bots sont arrêtés et les consoles sont vides. Les variables sont stockées dans le volume en clair. Le panel ne comporte pas de compte utilisateur et doit rester réservé à un usage local de confiance. Les bots partagent le même conteneur et ses ressources. Importez uniquement des bots et dépendances de confiance.

L’import accepte jusqu’à 1 000 fichiers de 20 Mo chacun. La sélection de dossier nécessite un navigateur compatible avec la sélection de répertoires.

## Développement

Node.js 22 ou version ultérieure et Python 3 sont nécessaires pour exécuter les deux types de bots hors Docker.

~~~sh
npm ci
npm start
npm test
~~~

Par défaut, les données locales sont dans `data/`. Les variables `PORT` et `DATA_DIR` permettent de changer le port et le dossier de données. Le serveur de développement écoute sur toutes les interfaces réseau.

## Organisation

- `src/` · API et gestion des processus
- `public/` · interface web
- `examples/` · modèles de bots
- `test/` · tests automatisés
- `Dockerfile` et `compose.yaml` · installation Docker
