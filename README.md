# Ostel

PWA de gestion du budget du foyer : entrées d'argent, sorties, et répartition des virements par compte.

- **Accueil** : onglets personne 1 / Foyer / personne 2. Foyer = solde du mois (entrées − sorties − épargne), à virer et épargne de chacun, détail par compte (replié). Onglet personne = charges à virer, entrées, reste, et ses épargnes : petits comptes personnels saisis chaque mois, avec leur cumul. La languette au-dessus de la barre du bas ouvre l'historique des paies et de l'épargne.
- **Postes** (swipe vers la gauche) : onglets Entrées / Sorties, verrouillés par défaut (cadenas). Pastille bleue = personne 1, rouge = personne 2, les deux = commun. Une entrée « Salaire mensuel » correspond à la paie du mois précédent : elle repart à zéro chaque début de mois et alimente l'historique.
- **Profil** (swipe vers la droite) : prénoms, comptes verrouillés par défaut, réduits à leur nom (répartition en %, postes rattachés), synchronisation manuelle, rappel du 1er du mois, sauvegarde.

Le rappel du 1er du mois utilise la synchronisation périodique du navigateur : notification en arrière-plan sur Chrome Android avec l'appli installée (heure non garantie, le navigateur choisit). Ailleurs, la fenêtre de rappel s'ouvre au premier lancement du mois.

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
5. **Règles** : coller le contenu de `firestore.rules` (en remplaçant les deux adresses du bloc de reprise), puis Publier.
6. Déployer, puis se connecter.

### Plusieurs foyers

Chaque foyer est un document `foyers/<id>` avec la liste des adresses de ses membres. À la première connexion, une personne sans foyer peut en créer un ; elle invite ensuite son conjoint dans Profil → Membres du foyer. Chacun ne voit que son foyer. Le foyer créé avant le lot 6 (document `foyers/foyer`) est repris automatiquement : il reçoit sa liste de membres à la première connexion.

### Mode optimisation fiscale

Profil → Outils. Chaque personne a ses bulletins dans un document privé `foyers/<foyer>/fiscal/<a|b>` (propriétaire = son adresse), partageable en lecture avec l'autre membre via un interrupteur. Vue simple ou détaillée, années repliables, simulation d'impôt (barème 2026 sur revenus 2025, abattement 10 %, décote, 1 part).

L'import d'une fiche de paie PDF se fait sur le téléphone avec pdf.js (chargé depuis jsDelivr) : le fichier n'est ni envoyé ni conservé, seuls les montants reconnus sont enregistrés après validation.
