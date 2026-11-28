# Ostel

PWA de répartition des charges communes : combien chacun vire sur chaque compte, chaque mois.

- **Accueil** : total à virer, une vignette par personne (bleu / rouge) avec le détail par compte.
- **Postes** (swipe vers la gauche) : montants modifiables, ajout et suppression de postes. Pastille bleue = payé par la personne 1, rouge = personne 2, les deux = payé à deux (selon la répartition du compte).
- **Profil** (swipe vers la droite) : prénoms, comptes, répartition en %, postes rattachés à chaque compte.

Aucune base de données : tout est gardé dans le navigateur du téléphone (localStorage). L'export/import JSON du profil sert de sauvegarde.

## Mise en ligne (GitHub Pages)

1. Créer un dépôt (ex. `ostel`) et y déposer le contenu du zip à la racine.
2. Settings → Pages → Source : `GitHub Actions`. Le workflow `.github/workflows/deploy.yml` publie le site à chaque push sur `main`.
3. Ouvrir `https://<utilisateur>.github.io/ostel/` sur le téléphone, puis « Ajouter à l'écran d'accueil ».

À chaque mise à jour, changer `VERSION` dans `sw.js` pour forcer le rafraîchissement.
