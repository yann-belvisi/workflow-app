# Version autonome — une page HTML + un fichier JSON

Deux fichiers suffisent : **`index.html`** (l'application complète, HTML+CSS+JS inline)
et **`data.json`** (la base de données, placée à côté de la page).
Aucune installation, aucun serveur, aucun Docker.

## Utilisation

- **Mode simple** : servir le dossier par un mini serveur statique, ex.
  `python3 -m http.server 8000` dans `standalone/`, puis ouvrir
  **http://localhost:8000/index.html** → la page charge automatiquement `data.json`.
- **Mode double-clic** (`file://`) : la page fonctionne aussi, avec un repli sur le
  `localStorage` du navigateur ; utiliser alors les boutons **📂 Ouvrir JSON** /
  **⬇ Exporter** de la barre du haut pour échanger le fichier `data.json`.
- **Écriture directe dans le fichier** : sur Chrome/Edge, le bouton **💾 data.json**
  ("Enregistrer sous…") ouvre le fichier en écriture : chaque modification est alors
  aussitôt réécrite dans `data.json` sur le disque. Sur les autres navigateurs,
  utiliser **⬇ Exporter** (télécharge `data.json`) pour sauvegarder.

## Fonctionnement

- **Source de données** : le fichier **`data.json`** (structure : `users`, `groups`,
  `workflow`, `fiches`, `tasks`, `comments`, `notifications`, `sessions`).
  Au chargement, la page lit ce fichier s'il est accessible ; sinon elle repart du
  `localStorage`, et à défaut des données de démo. Un `data.json` est fourni avec
  l'application (comptes de démo uniquement, aucune fiche).
- **Comptes de démo** (créés au premier lancement) :
  `admin / admin123` (groupe admin), `claire / claire123` (Correspondant),
  `marc / marc123` (Comité Sélection).
- **Même modèle que la version serveur** : workflow CAL centralisé (7 étapes, 56 champs,
  8 sections), groupes d'habilitation (admin, Correspondant, Référent, Sponsor,
  Comité Sélection), fiches avec propriétaire transférable, tâches assignées,
  commentaires, historique, intérêt 🙋, notifications en cloche, profil utilisateur
  (nom, e-mail, préférences de notification), administration complète
  (utilisateurs, groupes, définition du workflow avec transitions).
- **Différences** : pas d'envoi d'e-mails (les notifications restent dans l'interface,
  cloche 🔔 en haut à droite) et le hash de mot de passe est simplifié — c'est une
  version de démo 100 % locale, les données ne quittent pas le navigateur.
- Le Kanban fonctionne en **glisser-déposer** comme la version serveur.

## Fichiers sources

- `index.html` — la page générée (ne pas éditer à la main).
- `data.json` — la base de données JSON (fournie avec les comptes de démo).
- `localapi.js` — couche qui remplace l'API serveur (mêmes routes/règles, persistance JSON).
- `jsonfile.js` — gestion du fichier `data.json` (ouvrir/enregistrer/exporter).
- `../assemble_standalone.py` — script qui régénère `index.html` **et** `data.json` à
  partir de `public/` + `localapi.js` + `jsonfile.js` + `../standalone_seed.json` :
  `python3 assemble_standalone.py`
