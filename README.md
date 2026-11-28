# Service d'e-mailing universitaire

Application de messagerie interne destinée aux membres d'une université. Les utilisateurs se connectent avec leur compte applicatif, échangent des messages avec les autres comptes autorisés et retrouvent dans l'application les messages envoyés et reçus par le service. Les copies destinataires sont acheminées de manière asynchrone par SMTP.

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Architecture](#architecture)
- [Prérequis](#prérequis)
- [Installation locale avec Docker](#installation-locale-avec-docker)
- [Configuration des e-mails](#configuration-des-e-mails)
- [Comptes de démonstration](#comptes-de-démonstration)
- [Documentation de l'API](#documentation-de-lapi)
- [Commandes de développement et tests](#commandes-de-développement-et-tests)
- [Sécurité](#sécurité)
- [Intégration continue](#intégration-continue)
- [Dépannage](#dépannage)

## Fonctionnalités

- Authentification, invitations, activation de compte et gestion des rôles.
- Annuaire interne, groupes et résolution des destinataires TO/CC/BCC.
- Boîte de réception, messages envoyés, fils de discussion, réponses et brouillons.
- Pièces jointes, dossiers, favoris et corbeille.
- Filtrage automatique et file de validation des messages des élèves.
- Quotas par rôle et par utilisateur, plafond global et bannissements.
- Notifications persistées et temps réel.
- Envoi asynchrone avec BullMQ, Redis et Nodemailer.
- Envoi de groupe, annonces officielles, profil et signature.
- Administration : statistiques, paramètres, journal d'audit et lecture administrative journalisée.

L'application est conçue pour un déploiement local avec Docker Compose. La réception de courriels externes, l'envoi vers des adresses externes et le déploiement public ne font pas partie de la version actuelle.

## Architecture

| Composant | Technologie | Rôle |
|---|---|---|
| Frontend | React, Vite, TypeScript, Mantine, TanStack Query | Interface web française |
| API | Node.js, Express, TypeScript | API REST et Socket.IO |
| Données | PostgreSQL, Prisma | Persistance et migrations |
| Tâches | Redis, BullMQ | File d'envoi et tâches asynchrones |
| E-mails locaux | Mailpit | Réception fictive des e-mails de développement |
| E-mails réels | Nodemailer, Gmail SMTP | Acheminement des copies en mode Gmail |
| Tests | Jest, Supertest, Vitest, Testing Library | Tests backend et frontend |
| CI | GitHub Actions | Tests, compilations et constructions Docker |

Docker Compose démarre les services `db`, `redis`, `migrate`, `api`, `worker` et `web`. Mailpit est disponible avec le profil `dev` ; la base temporaire `db-test` est disponible avec le profil `test`.

## Prérequis

- Windows 10/11, Linux ou macOS.
- Docker Desktop récent (Docker Engine et plugin Compose v2) avec au moins 4 Go de mémoire disponibles pour les conteneurs.
- Git (facultatif pour un lancement depuis une archive).
- Node.js LTS et npm uniquement pour le développement hors Docker.

## Installation locale avec Docker

1. Récupérer le dépôt puis se placer à sa racine :

   ```powershell
   cd D:\mailing-service
   ```

2. Créer le fichier de configuration local. Ne jamais publier `.env` :

   ```powershell
   Copy-Item .env.example .env
   ```

3. Générer deux secrets JWT différents. Dans PowerShell :

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

   Exécuter la commande deux fois, puis remplacer `JWT_ACCESS_SECRET` et `JWT_REFRESH_SECRET` dans `.env`. Remplacer également `DB_PASSWORD` et `ADMIN_PASSWORD` par des valeurs propres à l'environnement.

4. Démarrer l'application :

   ```powershell
   docker compose up -d --build
   ```

5. Vérifier les services et les journaux :

   ```powershell
   docker compose ps
   docker compose logs --tail=100 api worker migrate
   ```

6. Ouvrir l'application :

   - Application : http://localhost:8080
   - Santé API : http://localhost:8080/api/health
   - Swagger UI : http://localhost:8080/api/docs
   - Spécification OpenAPI JSON : http://localhost:8080/api/docs/openapi.json

Le service `migrate` applique les migrations Prisma puis exécute le seed. Ne supprimez pas les volumes Docker pour résoudre un problème de démarrage : `docker compose down -v` efface les données persistées de PostgreSQL et les fichiers téléversés.

### Arrêter ou redémarrer

```powershell
docker compose stop
docker compose start
```

Pour arrêter et supprimer les conteneurs sans effacer les données :

```powershell
docker compose down
```

## Configuration des e-mails

### Mode développement (recommandé)

Dans `.env` :

```dotenv
MAIL_PROVIDER=mailpit
```

Démarrer Mailpit :

```powershell
docker compose --profile dev up -d mailpit
```

Interface Mailpit : http://localhost:8025. Les e-mails y sont capturés et ne sont pas transmis à de vraies boîtes.

### Mode Gmail (envoi réel)

Créer un mot de passe d'application depuis le compte Google technique (la validation en deux étapes Google doit être activée), puis renseigner dans `.env` :

```dotenv
MAIL_PROVIDER=gmail
SMTP_USER=compte.technique@gmail.com
SMTP_PASS=mot-de-passe-application
```

Ne jamais committer le compte technique, le mot de passe d'application ou le fichier `.env`. L'application utilise le compte technique pour l'envoi SMTP ; `Reply-To` permet d'identifier l'expéditeur applicatif réel.

## Comptes de démonstration

Le seed crée le premier administrateur à partir de `ADMIN_EMAIL` et `ADMIN_PASSWORD`. En mode développement, `SEED_SAMPLE_DATA=true` ajoute des comptes et données d'exemple ; `SEED_SAMPLE_PASSWORD` définit leur mot de passe commun. Pour une instance sans données de démonstration, utiliser `SEED_SAMPLE_DATA=false` avant le premier seed.

Ne conservez jamais les mots de passe d'exemple en environnement réel. Les mots de passe doivent être changés avant toute utilisation partagée.

## Documentation de l'API

La documentation OpenAPI est exposée par l'API :

- Interface interactive : `/api/docs`
- Document machine-readable : `/api/docs/openapi.json`

La plupart des routes fonctionnelles nécessitent une session applicative via cookie httpOnly. Les rôles autorisés sont vérifiés côté serveur ; masquer une page dans le frontend ne remplace jamais cette vérification. Les routes d'administration et de validation ont des permissions spécifiques.

## Commandes de développement et tests

### Backend

```powershell
cd D:\mailing-service\backend
npm install
$env:DATABASE_URL = "postgresql://build:build@localhost:5432/build"
npx prisma generate
npm test
npm run build
```

Tests d'intégration nécessitant PostgreSQL :

```powershell
cd D:\mailing-service
docker compose --profile test up -d db-test
cd backend
$env:DATABASE_URL = "postgresql://test:test@localhost:55432/test"
npm run test:db
```

Tests d'infrastructure (Redis + serveur SMTP local simulé) :

```powershell
cd D:\mailing-service
docker compose --profile test up -d redis-test
cd backend
$env:REDIS_URL = "redis://localhost:56379"
npm run test:infra
```

Audit des dépendances (les avertissements doivent être examinés et corrigés avant un déploiement) :

```powershell
npm audit --omit=dev
```

### Frontend

```powershell
cd D:\mailing-service\frontend
npm install
npm audit
npm test
npm run build
```

### Développement avec Docker

Pour conserver les mêmes services et variables que l'application, le mode recommandé reste Docker Compose :

```powershell
cd D:\mailing-service
docker compose up -d --build
docker compose logs -f api worker
```

Les scripts `dev` et `dev:worker` peuvent être utilisés si PostgreSQL et Redis sont accessibles depuis l'environnement Node.js et si toutes les variables requises de `.env` sont exportées dans le terminal. Le réseau interne Docker n'est pas directement accessible depuis un processus Node lancé sur l'hôte.

## Sécurité

- `.env`, les secrets, les mots de passe et les données locales ne doivent jamais être versionnés.
- Les secrets JWT doivent être longs, aléatoires et différents.
- Le cookie de rafraîchissement est httpOnly ; activer `COOKIE_SECURE=true` uniquement lorsque l'application est servie en HTTPS.
- Les entrées sont validées par Zod ; le HTML des messages est assaini côté serveur.
- Helmet ajoute les en-têtes HTTP de sécurité ; les routes sensibles utilisent des limites de débit.
- Les rôles sont contrôlés côté backend.
- Les pièces jointes sont stockées dans le volume `uploads`.
- Les lectures administratives de messages tiers doivent rester journalisées.
- Les sauvegardes de PostgreSQL et du volume `uploads` doivent être protégées et testées séparément.

Avant toute mise en production, effectuer une revue de configuration, remplacer tous les secrets d'exemple, activer HTTPS, restreindre les accès réseau et vérifier les règles de sauvegarde et de conservation des données.

## Intégration continue

Le workflow `.github/workflows/ci.yml` s'exécute sur les pushs et pull requests. Il installe les dépendances, génère Prisma Client, lance les tests backend et frontend, compile les deux applications et construit les images Docker. Les secrets ne sont pas nécessaires pour les tests unitaires et la compilation.

## Dépannage

### `docker compose` ne répond plus ou retourne une erreur BuildKit / EOF

Redémarrer Docker Desktop, vérifier `docker info`, puis construire les services séparément :

```powershell
docker compose build migrate
docker compose build api
docker compose build worker
docker compose build web
docker compose up -d
```

### L'API ne démarre pas

```powershell
docker compose logs --tail=150 api migrate db redis
```

Vérifier les variables de `.env`, la disponibilité de PostgreSQL/Redis et le résultat du conteneur `migrate`.

### L'envoi de mails ne fonctionne pas

En développement, vérifier que Mailpit est démarré avec `--profile dev` et que `MAIL_PROVIDER=mailpit`. En mode Gmail, vérifier le compte technique, le mot de passe d'application et l'accès SMTP.

### Réinitialiser les conteneurs sans perdre les données

```powershell
docker compose down
docker compose up -d --build
```

N'utiliser `docker compose down -v` que si la suppression volontaire de la base et des fichiers téléversés est souhaitée.
