# Version autonome — une seule page HTML

`index.html` est l'application **complète en un seul fichier** : aucune installation,
aucun serveur, aucun Docker. Il suffit d'ouvrir le fichier dans un navigateur
(double-clic, ou `file://`… ou hébergé n'importe où, même sur un simple serveur statique).

## Fonctionnement

- **Persistance** : `localStorage` du navigateur (clé `workflowApp.v1.db`).
  Les données restent sur le poste ; pour repartir à zéro, vider le localStorage
  du site ou supprimer la clé via les outils de développement (F12 → Application).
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

- `index.html` — le fichier unique généré (ne pas éditer à la main).
- `localapi.js` — couche qui remplace l'API serveur (mêmes routes/règles, en localStorage).
- `../assemble_standalone.py` — script qui régénère `index.html` à partir de
  `public/` + `localapi.js` + `../standalone_seed.json` :
  `python3 assemble_standalone.py`
