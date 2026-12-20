# Falix.js

Panel web léger pour lancer des bots Discord.js et discord.py dans un conteneur Docker. Le serveur utilise Node.js, Express et une interface HTML/CSS/JavaScript sans compilation.

## Installation sur Debian

Prérequis de déploiement · Docker Engine et Docker Compose disponibles sur la machine.

L’image Docker contient déjà Node.js 22, npm, Python 3 et venv. Vous n’avez donc pas à les installer sur Debian pour utiliser les bots JavaScript et Python dans le conteneur.

Récupérez le projet depuis GitHub, puis entrez dans son dossier.

~~~sh
git clone https://github.com/mioxyky/Falix.js.git
cd Falix.js
~~~

Depuis le dossier du projet, construisez et démarrez le conteneur.

~~~sh
docker compose up -d --build
~~~

Ouvrez **http://localhost:3000** sur la machine qui héberge Docker. Le fichier Compose publie le port sur l’interface locale de cette machine.

~~~sh
docker compose logs -f
docker compose down
~~~

Les données restent dans le volume après un arrêt normal. Pour conserver les données d’une ancienne installation, Compose réutilise par défaut le volume historique `botnest_botnest-data`. La variable `FALIX_DATA_VOLUME` permet de choisir un autre nom de volume. La commande `docker compose down -v` supprime aussi ce volume et les bots.

## Mises à jour

Falix.js consulte la branche par défaut du dépôt [mioxyky/Falix.js](https://github.com/mioxyky/Falix.js) une fois par heure. Aucun paquet GitHub ni release n’est nécessaire. Un commit doit être poussé sur GitHub pour être visible.

Le délai commence lorsque le panel détecte un nouveau commit. Le bouton orange **Mise à jour** apparaît à la première vérification après 60 minutes sans nouveau commit détecté. Chaque nouveau commit détecté relance le délai. Les vérifications reprennent après un redémarrage grâce à l’état conservé dans le volume.

En cliquant sur le bouton et en confirmant, le panel télécharge la version, installe ses dépendances et redémarre. Les bots actifs sont arrêtés lors du redémarrage. Leurs fichiers et variables restent dans le volume. Les bots peuvent ensuite être redémarrés depuis leurs pages.

Le téléchargement concerne l’application et ses dépendances. Pour appliquer une modification de `Dockerfile`, de l’image Node ou des paquets Debian, récupérez les fichiers du projet et reconstruisez le conteneur avec `docker compose up -d --build`.

Au premier démarrage Docker, en l’absence de `FALIX_REVISION`, le commit GitHub courant est considéré comme la version installée. Pour une image construite depuis un commit précis, vous pouvez définir `FALIX_REVISION` avec son SHA complet dans l’environnement du conteneur. Hors Docker, le commit Git local est utilisé si disponible.

Vous pouvez régler le délai avec `FALIX_UPDATE_DELAY_MINUTES` et le dépôt public avec `FALIX_REPOSITORY` au format `propriétaire/dépôt`. Dans Compose, ajoutez ces variables à la section `environment` du service. Le réglage par défaut convient au dépôt officiel.

## Installer une nouvelle image manuellement

Si une mise à jour touche Docker lui-même, depuis le dossier cloné

~~~sh
git pull --ff-only
docker compose up -d --build
~~~

## Utilisation

1. Cliquez sur **Ajouter un bot**, choisissez JavaScript ou Python et sélectionnez le dossier du bot.
2. Indiquez le fichier de démarrage, par exemple `index.js` ou `main.py`, relativement au dossier importé.
3. Le fichier `.env` à la racine est importé automatiquement avec le dossier. Vous pouvez aussi renseigner les **Variables** après coup. Le bot doit lire les variables d’environnement, par exemple `DISCORD_TOKEN`.
4. Après l’import, la page du bot s’ouvre. Les dépendances sont installées automatiquement si le dossier contient `package.json` pour JavaScript ou `requirements.txt` pour Python.
5. Consultez la **Console** pendant l’installation, puis cliquez sur **Démarrer**. **Arrêter** termine le processus. La console permet aussi d’envoyer une ligne à l’entrée standard d’un bot actif. Une nouvelle installation est disponible dans les commandes du bot.

### Import depuis GitHub

Dans **Ajouter un bot**, choisissez **Dépôt GitHub** et collez le lien HTTPS d’un dépôt public. Renseignez le langage et le fichier de démarrage. Les fichiers de la branche par défaut sont téléchargés. Les dossiers `node_modules`, `.venv` et `.git` sont ignorés.

Si le dépôt ne contient pas de `.env` à sa racine, la page du bot propose d’importer un fichier ou de saisir les variables. Les noms suggérés proviennent des exemples `.env` et des références courantes dans le code. Vérifiez-les avant d’enregistrer.

### Mises à jour des bots GitHub

Le curseur **Mises à jour automatiques** est disponible à l’import et sur la page du bot. Falix.js vérifie GitHub chaque heure. Un nouveau commit doit rester le dernier commit détecté pendant 60 minutes avant d’être proposé.

- Curseur activé · la mise à jour se lance automatiquement.
- Curseur désactivé · le bouton **Mettre à jour** apparaît sur la page du bot.

La mise à jour télécharge les fichiers, conserve le `.env` et les variables enregistrées, puis réinstalle les dépendances. Un bot actif est arrêté et redémarré après la mise à jour. Un bot déjà arrêté reste arrêté. En cas d’échec de l’installation, la version précédente est restaurée. Les autres modifications locales du dossier sont remplacées par les fichiers GitHub.

### Démarrage automatique

Sur la page d’un bot, activez **Démarrage automatique** pour le lancer à chaque démarrage de Falix.js, y compris après un redémarrage du conteneur. Le réglage est conservé dans le volume. Désactivez-le pour empêcher le prochain démarrage automatique.

Avec `restart: unless-stopped` dans Compose, Docker relance le conteneur après le redémarrage du Pi si le service Docker démarre avec Debian. Un bot arrêté manuellement reste arrêté jusqu’au prochain démarrage de Falix.js si son réglage est activé. Ce réglage ne relance pas un bot qui plante pendant que le panel tourne.

Les dossiers `examples/discord-js` et `examples/discord-py` fournissent deux modèles importables. Configurez un jeton de bot Discord dans les variables avant de les démarrer. Les fichiers `node_modules` et `.venv` sont créés dans le conteneur lors de l’installation des dépendances.

## Données et limites

Le volume contient les fichiers, les variables et la configuration des bots. Les consoles conservent les 500 derniers fragments de sortie en mémoire. Après un redémarrage du panel, les bots sont arrêtés et les consoles sont vides. Les variables sont stockées dans le volume en clair. Le panel ne comporte pas de compte utilisateur et doit rester réservé à un usage local de confiance. Les bots partagent le même conteneur et ses ressources. Importez uniquement des bots et dépendances de confiance.

L’import accepte jusqu’à 1 000 fichiers de 20 Mo chacun. La sélection de dossier nécessite un navigateur compatible avec la sélection de répertoires.

## Développement

Node.js 22 ou version ultérieure et Python 3 sont nécessaires pour exécuter les deux types de bots hors Docker.

Pour une installation locale sans Docker, installez Node.js 22 ou supérieur avec npm. Node.js est aussi nécessaire pour démarrer le panel lui-même. Pour les bots Python, installez Python 3 avec venv. Sur Debian, les paquets Python sont disponibles avec

~~~sh
sudo apt update
sudo apt install python3 python3-venv
~~~

Les distributions Node.js sont disponibles sur [nodejs.org](https://nodejs.org/). Sur Windows, Python est disponible sur [python.org](https://www.python.org/).

À l’ouverture du tableau de bord, Falix.js indique les prérequis manquants et propose les instructions d’installation. Le panel doit déjà fonctionner pour afficher cette indication. Après une installation locale, redémarrez Falix.js pour refaire la vérification.

~~~sh
npm ci
npm start
npm test
~~~

Par défaut, les données locales sont dans `data/`. Les variables `PORT` et `DATA_DIR` permettent de changer le port et le dossier de données. Le serveur de développement écoute sur toutes les interfaces réseau.

## Organisation

- `src/` · API et gestion des processus
- `src/supervisor.js` · démarrage et mises à jour de l’application
- `public/` · interface web
- `examples/` · modèles de bots
- `test/` · tests automatisés
- `Dockerfile` et `compose.yaml` · installation Docker
