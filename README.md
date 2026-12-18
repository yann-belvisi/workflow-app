# Application de workflow de fiches

Application web complète (100 % Python bibliothèque standard, **aucune dépendance externe**) permettant de faire
évoluer des **fiches** entre différentes **étapes**, avec gestion multi-utilisateurs et habilitations par rôle.

## Lancer l'application

```bash
cd workflow-app
python3 server.py
```

Puis ouvrir **http://localhost:3000** dans le navigateur.

Les données sont persistées dans un **fichier JSON** : `data/db.json` (source de vérité, créé automatiquement
au premier lancement ; écriture atomique — fichier temporaire puis renommage). Une éventuelle ancienne base
SQLite `data/app.db` est importée une seule fois puis renommée `app.db.imported-*`.

## Comptes de démonstration

| Identifiant | Mot de passe | Rôle | Peut |
|---|---|---|---|
| `admin` | `admin123` | Administrateur | tout faire, gérer utilisateurs/rôles/workflow |
| `claire` | `claire123` | Rédactrice | créer des fiches, modifier les champs « rédacteur », gérer tâches, commenter — **pas** changer le statut |
| `marc` | `marc123` | Validateur | **changer le statut** (drag & drop), modifier le champ « Avis de validation », commenter — **pas** créer de fiche |

## Fonctionnalités

- **Définition centralisée de la fiche** : étapes, transitions autorisées et champs (type, requis, options,
  `editableBy` = rôles autorisés à modifier chaque champ, `section` = titre de groupe) sont définis dans le
  *workflow*, modifiable par l'admin dans l'interface (onglet *Administration → Définition du workflow*).
  Toute modification s'applique à toutes les fiches.
  - La fiche par défaut est le formulaire **« Déclaration du besoin par l'entité »** (voir `default_workflow()` dans
    `server.py`), organisé en sections : *Identification* (nom de la demande, ID de la demande, ID de la CAL,
    confidentiel OUI/NON, code équipe Transverse), *Description du besoin ou de la problématique* (texte + référents,
    champ réservé à l'admin), *Process actuel*, *Documents, fichiers, informations en entrée* (+ volumes/périmètres
    actuels), *Attendu cible* (+ volumes/périmètres cibles), *Impact* (personnes concernées, questionnaire RIA,
    catégorie, plan stratégique, impact compétences — ces 4 derniers réservés au rôle validateur),
    *Objectifs d'amélioration* (3 lignes : levier de bénéfice, indicateur de succès, valeur de référence actuelle
    et cible). Les étapes par défaut suivent le processus CAL : Entrée, Comité Sélection, Comité CAL, Comité CAL Plus,
    Comex, Validé, Non.
  - Une seconde section, **« Approche technique : analyse CAL »**, est réservée aux groupes Référent / Sponsor /
    Comité Sélection / admin : typologie de projet + commentaire, combinaison d'assistants (nb, taille tee-shirt,
    impact MoE, participation métier/MoA), gains qualitatifs/quantitatifs, solution sur étagère + potentiel de
    démultiplication + coût d'exploitation/RUN + équipe CF/OCRF, estimation ROI + avis ROI de la CAL, 1er avis
    technique MOE / CF-OCRF / Métier (complexité, capacité d'engagement, vu par, équipe/domaine), et l'avis de la CAL.
  - Transitions : `next` d'une étape = liste des étapes cibles autorisées ; **`next` absent/`null` = toutes les transitions
    autorisées**, liste vide `[]` = aucune. Dans l'interface, une étape ajoutée reçoit **par défaut toutes les autres
    étapes comme transitions cochées** (et est proposée comme cible cochée dans les étapes existantes) — à décocher selon vos besoins.
- **Board Kanban avec drag & drop** : glissez-déposez une carte d'une colonne (étape) à l'autre avec la souris.
  Le serveur vérifie l'habilitation `canChangeStatus` **et** les transitions autorisées par le workflow.
- **Groupes d'utilisateurs obligatoires** : chaque utilisateur est rattaché à un groupe — **Correspondant**,
  **Référent**, **Sponsor**, **Comité Sélection**, **admin**. Chaque groupe déclare ses permissions
  (`canCreateFiche`, `canChangeStatus`, `canManageTasks`, `canComment`, `canDeleteFiche`, `canManageUsers`,
  `canEditWorkflow`) ; chaque champ déclare en plus quels **groupes** peuvent le modifier (`editableBy`).
  - *Correspondant* : crée des fiches, remplit la partie « Déclaration du besoin » (champs existants).
  - *Référent / Sponsor / Comité Sélection* : peuvent en outre remplir la partie « Approche technique : analyse CAL »
    et changer le statut des fiches.
  - *admin* : tous les droits (gestion utilisateurs/groupes/workflow comprise).
  Toutes les écritures sont contrôlées **côté serveur** (HTTP 403 sinon).
- **Propriétaire de fiche** : chaque fiche a un propriétaire (`ownerId`, = créateur par défaut), affiché sur la
  carte et modifiable dans la fiche (liste des utilisateurs) par l'**admin** ou le **propriétaire actuel**
  (`PATCH /api/fiches/:id` avec `{"ownerId": "..."}` ; tracé dans l'historique).
- **Tâches** par fiche : titre, assignation à un utilisateur, échéance, statut todo/done. L'assigné peut cocher
  sa propre tâche ; la gestion complète nécessite `canManageTasks`.
- **Commentaires** par fiche, avec auteur et date ; supprimables par leur auteur ou un admin.
- **Historique** de chaque fiche (création, déplacements, modifications de champs, transferts de propriétaire,
  intérêts).
- **Intérêts** : tout utilisateur connecté peut signifier son intérêt pour une fiche (bouton 🙋 dans la fiche ;
  badge 🙋 + compteur sur la carte ; liste des personnes intéressées dans la fiche). API :
  `POST /api/fiches/:id/interest {"interested": true|false}`.
- **Charte graphique** inspirée de l'identité **CIC CIB** (bleu Torea Bay `#0F228B` primaire, rouge logo
  `#DA291C` en accent, teal `#007A7A`, ardoise `#364A55`) — voir `public/style.css`.
- **Fiche utilisateur (profil)** : chaque utilisateur modifie lui-même son **nom d'utilisateur**, son **e-mail** et ses
  **préférences de notifications** (bouton « 👤 Profil » en haut à droite) — validations côté serveur (e-mail valide,
  nom d'utilisateur unique).
- **Notifications** : chaque utilisateur voit ses notifications via la cloche 🔔 (badge de non lus, panneau déroulant,
  clic → ouvre la fiche, « tout marquer comme lu »). Événements notifiés : 💬 **nouveau commentaire** sur une fiche dont
  il est partie (créateur ou assigné d'une tâche), ✅ **tâche assignée** (création ou réassignation),
  🔀 **changement de statut** de la fiche. L'auteur de l'action ne se notifie pas lui-même.
- **Notifications par e-mail** : si l'utilisateur a coché « recevoir par e-mail » et renseigné une adresse, un mail est
  envoyé à chaque notification. Envoi **SMTP** via variables d'environnement (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
  `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_USE_TLS`, `BASE_URL`) ; **sans SMTP configuré**, les mails sont écrits dans
  `data/outbox/*.eml` (mode démo, testable sans serveur de mail). Voir `.env.example`.

## Architecture

```
workflow-app/
├── server.py          # point d'entrée (démarrage du serveur HTTP)
├── app/               # backend découplé en modules à responsabilité unique
│   ├── config.py      # chemins, port, constantes (cookie, TTL, limites)
│   ├── state.py       # état global en mémoire (DB) + verrou + horloge
│   ├── errors.py      # ApiError (statut HTTP + message)
│   ├── database.py    # persistance JSON (data/db.json) : sauvegarde atomique, chargement, migrations
│   ├── security.py    # hash scrypt des mots de passe, sessions (cookie HttpOnly)
│   ├── models.py      # accès données + règles de droits (groupes, champs, fiches, tâches…)
│   ├── seed.py        # données de démo + workflow CAL par défaut + groupes officiels
│   ├── notify.py      # notifications en base + envoi d'e-mails (SMTP ou outbox)
│   ├── api.py         # routes et handlers de l'API REST
│   └── web.py         # serveur HTTP : dispatch API, fichiers statiques, démarrage
├── public/
│   ├── index.html     # structure (login, board, modales, admin) + ordre de chargement des scripts
│   ├── style.css      # charte graphique (inspirée CIC CIB)
│   └── js/            # front découplé en modules (scripts classiques, ordre = préfixe numérique)
│       ├── 10-core.js     # état global, utilitaires DOM, client API, toasts, droits
│       ├── 20-auth.js     # login, barre supérieure, modales
│       ├── 30-board.js    # Kanban : rendu, drag & drop
│       ├── 40-fiche.js    # modale fiche (sections, tâches, commentaires, intérêt), création
│       ├── 50-admin.js    # administration (utilisateurs, groupes, workflow)
│       ├── 60-notifs.js   # panneau de notifications
│       ├── 70-profile.js  # profil utilisateur (nom, e-mail, préférences de notifications)
│       └── 90-main.js     # démarrage
├── data/db.json       # base de données JSON (source de vérité, générée au 1er lancement)
└── README.md
```

## API REST (résumé)

| Méthode | Route | Description | Habilitation |
|---|---|---|---|
| POST | `/api/login` | connexion (cookie de session) | — |
| GET | `/api/me` | profil (incl. e-mail + préférences de notifications), permissions, workflow, utilisateurs | authentifié |
| PATCH | `/api/profile` | modifier **son** profil : `username`, `email`, `notifications` | authentifié (soi-même) |
| GET | `/api/notifications` | liste des notifications + compteur de non lus | authentifié |
| POST | `/api/notifications/read` | marquer comme lu (`{id}` ou tout si vide) | authentifié |
| GET/POST | `/api/fiches` | lister / créer une fiche | `canCreateFiche` (création) |
| GET/PATCH/DELETE | `/api/fiches/:id` | détail / modifier champs (+ `ownerId` pour transférer la fiche) / supprimer | champs selon `editableBy` (groupes), propriétaire ou admin pour `ownerId`, `canDeleteFiche` pour supprimer |
| POST | `/api/fiches/:id/move` | changer d'étape `{stageId}` | `canChangeStatus` + transition autorisée |
| POST | `/api/fiches/:id/interest` | signifier/retirer son intérêt `{"interested": bool}` | authentifié |
| POST | `/api/fiches/:id/tasks`, PATCH/DELETE `/api/tasks/:id` | tâches | `canManageTasks` (assuré: statut seul) |
| POST | `/api/fiches/:id/comments`, DELETE `/api/comments/:id` | commentaires | `canComment` / auteur ou admin |
| GET/POST/PATCH/DELETE | `/api/admin/users`, `/api/admin/groups` (alias `/api/admin/roles`) | utilisateurs & **groupes** (groupe obligatoire) | `canManageUsers` |
| GET/PUT | `/api/admin/workflow` | définition centralisée | `canEditWorkflow` |

## Déploiement Docker sur un VPS

Fichiers prêts : `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`, `Caddyfile`, `deploy.sh`, `backup.sh`.

### 1. Installer Docker sur le VPS (Debian/Ubuntu)

```bash
curl -fsSL https://get.docker.com | sudo sh          # docker-ce + plugin compose
sudo usermod -aG docker "$USER"                        # puis se reconnecter (ou newgrp docker)
docker --version && docker compose version
```

### 2. Transférer l'application sur le VPS

Depuis votre PC (remplacez `user@vps` et le chemin) :

```bash
rsync -avz --exclude data --exclude .env --exclude server.log \
  workflow-app/ user@vps:/opt/workflow-app/
# ou via git : git init/commit/push puis clone sur le VPS
```

### 3. Configurer et déployer

```bash
ssh user@vps
cd /opt/workflow-app
cp .env.example .env        # puis éditer .env :
#   ADMIN_PASSWORD=<mot de passe fort>   (obligatoire en prod)
#   SEED_DEMO=0                          (base vierge, seul l'admin est créé)
#   HOST_PORT=3000                       (port exposé sur le VPS)
chmod +x deploy.sh backup.sh
./deploy.sh                 # build l'image + démarre le conteneur (docker compose up -d)
docker compose ps           # vérifier : status "Up (healthy)"
```

L'application répond alors sur `http://<IP_DU_VPS>:3000`.

### 4. Pare-feu

```bash
sudo ufw allow 22/tcp       # SSH (déjà ouvert normalement)
sudo ufw allow 80/tcp       # HTTP (Let's Encrypt / Caddy)
sudo ufw allow 443/tcp      # HTTPS
sudo ufw enable
```

### 5. HTTPS avec nom de domaine (recommandé) — Caddy

1. Faites pointer un nom de domaine (ex. `workflow.exemple.com`) sur l'IP du VPS (DNS A record).
2. Éditez `Caddyfile` : remplacez `workflow.exemple.com` par votre domaine.
3. Lancez Caddy (HTTPS automatique via Let's Encrypt) :

```bash
docker run -d --name caddy --restart unless-stopped --network host \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile" -v caddy-data:/data -v caddy-config:/config \
  caddy:2-alpine
```

4. Activez le cookie sécurisé : dans `.env`, `COOKIE_SECURE=1`, puis `./deploy.sh`.

L'application est alors servie sur **https://workflow.exemple.com** (le port 3000 n'a plus besoin d'être exposé publiquement ; retirez-le de `HOST_PORT` ou bloquez-le dans le pare-feu).

### 6. Exploitation courante

```bash
cd /opt/workflow-app
docker compose logs -f workflow     # logs en direct
docker compose ps                   # état + healthcheck
./backup.sh                         # sauvegarde du fichier JSON (data/db.json) vers ./backups/
# cron nightly :  0 3 * * * /opt/workflow-app/backup.sh
# mise à jour du code : rsync/git pull puis ./deploy.sh (rebuild + recreate)
# restauration : copier une sauvegarde dans le volume :
#   docker compose stop workflow
#   docker cp backups/app-YYYYMMDD_HHMM.json workflow:/app/data/db.json
#   docker compose up -d
```

### Variables d'environnement (conteneur)

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `3000` | port d'écoute dans le conteneur |
| `ADMIN_USERNAME` | `admin` | login du compte admin créé au premier démarrage |
| `ADMIN_PASSWORD` | `admin123` | **à changer impérativement** (sinon un avertissement est affiché au démarrage) |
| `SEED_DEMO` | `1` | `0` = pas de comptes/fiches de démo (prod) |
| `COOKIE_SECURE` | `0` | `1` = cookie de session `Secure` (à activer derrière HTTPS) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` / `SMTP_USE_TLS` | vide | si `SMTP_HOST` est défini, les notifications e-mail partent par SMTP ; sinon elles sont écrites dans `/app/data/outbox/*.eml` |
| `BASE_URL` | `http://localhost:3000` | URL publique de l'app, incluse dans le corps des e-mails |

### Notes de sécurité

- Image `python:3.12-slim`, utilisateur non-root (`appuser`, uid 1000), healthcheck intégré.
- Données persistées dans le **volume Docker** `workflow-data` (`/app/data/db.json`) : elles survivent à la recréation du conteneur.
- Mots de passe hashés en scrypt ; sessions en cookie `HttpOnly` + `SameSite=Lax` (+ `Secure` si `COOKIE_SECURE=1`).
- Toutes les habilitations sont revérifiées côté serveur à chaque requête.
- Pour aller plus loin : limitez l'accès au port 3000 au seul reverse proxy (pare-feu/réseau Docker), et programmez `backup.sh` en cron.
