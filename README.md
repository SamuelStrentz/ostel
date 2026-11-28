# Ostel

PWA de gestion du budget du foyer : entrées d'argent, sorties, et répartition des virements par compte.

- **Accueil** : solde du mois (entrées − sorties), une vignette par personne (à virer, entrées, reste), détail par compte. La languette au-dessus de la barre du bas ouvre l'historique des salaires.
- **Postes** (swipe vers la gauche) : onglets Entrées / Sorties. Pastille bleue = personne 1, rouge = personne 2, les deux = commun. Une entrée marquée « Salaire mensuel » repart à zéro chaque début de mois et alimente l'historique.
- **Profil** (swipe vers la droite) : prénoms, comptes, répartition en %, sorties rattachées à chaque compte, synchronisation, sauvegarde.

## Mise en ligne (GitHub Pages)

1. Déposer le contenu du zip à la racine du dépôt `ostel`.
2. Settings → Pages → Source : `GitHub Actions`.
3. Ouvrir `https://<utilisateur>.github.io/ostel/` sur le téléphone, puis « Ajouter à l'écran d'accueil ».

À chaque mise à jour, changer `VERSION` dans `sw.js`.

## Partage entre téléphones (Firebase)

Sans configuration, l'appli fonctionne en local. Pour la partager :

1. **Créer le projet** : console.firebase.google.com → Ajouter un projet (Google Analytics inutile).
2. **Ajouter une appli Web** (icône `</>`), copier le bloc `firebaseConfig` et le coller dans `firebase-config.js` à la place de `null`.
3. **Authentication** → Commencer → activer **Google** et **Adresse e-mail/Mot de passe**. Dans Paramètres → Domaines autorisés, ajouter `<utilisateur>.github.io`.
4. **Firestore Database** → Créer une base (région `europe-west`, mode production).
5. **Règles** : coller le contenu de `firestore.rules` en remplaçant l'adresse par la vôtre (en minuscules), puis Publier.
6. Déployer, puis se connecter sur chaque téléphone avec le même compte.

Le premier téléphone connecté envoie ses données et crée le foyer ; les suivants le récupèrent.
