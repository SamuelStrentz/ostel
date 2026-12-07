# Ostel

## À venir

### 1.0

- Piste : widget Android sur l'écran d'accueil (appli Android TWA avec un widget natif en Kotlin, qui lit le foyer dans Firebase)
- Piste : simulation d'impôt pour un couple marié ou pacsé (imposition commune, 2 parts)
- Piste : barème de l'impôt sur les revenus 2026, une fois la loi de finances 2027 votée
- Piste : rappel garanti le 1er du mois, par un événement récurrent dans le calendrier du téléphone

## 0.14 — 2026-12-07 — Lot 13

### Nouveautés

- Fichier CHANGELOG.md à la racine du dépôt, lu par le tableau de bord Isara
- Numéro de version affiché en bas du Profil au format 0.x, identique à celui du CHANGELOG

## 0.13 — 2026-12-03 — Lot 12

### Nouveautés

- Tutoriel guidé en 6 écrans illustrés, ouvert à la création d'un foyer ou au premier lancement en mode local
- Bouton « Revoir le tutoriel » dans Profil → Outils
- Colonne « Variations » (brut variable − brut fixe) dans le tableau des bulletins en vue détaillée
- Détail « base + variations » sous le brut cumulé

### Correctifs

- Brut fixe = salaire brut de base, brut variable = brut réel du mois : le brut du mois n'additionne plus les deux
- Conversion automatique, une seule fois, des bulletins importés avec l'ancienne logique
- L'import de fiche de paie range le brut de base dans le brut fixe et le brut total dans le brut variable

## 0.12 — 2026-12-03 — Lot 11

### Nouveautés

- Mode célibataire, par défaut à la création d'un foyer
- Interrupteur « Mode couple » dans Profil → Prénoms, avec proposition de partager les charges à 50/50
- En solo : pas d'onglets, de pastilles, de pourcentages ni de membres ; tout est compté pour une seule personne
- Graphique d'évolution réduit au net à payer, avec un axe des ordonnées gradué

## 0.11 — 2026-12-01 — Lot 10

### Nouveautés

- Numéro de version affiché en bas du Profil

### Correctifs

- L'appli installée pouvait rester bloquée sur une ancienne version : les fichiers sont désormais toujours revalidés auprès de GitHub

## 0.10 — 2026-12-01 — Lot 9

### Correctifs

- Blocage « Profil déjà utilisé » dans le mode optimisation fiscale : suppression du choix d'identité et des documents privés
- Accès libre aux profils des deux personnes dans le mode optimisation fiscale
- Récupération automatique des bulletins rangés à part au lot 8

## 0.9 — 2026-12-01 — Lot 8

### Nouveautés

- Vue simple ou détaillée dans le mode optimisation fiscale
- Années repliables dans les statistiques, l'année en cours dépliée par défaut
- Cadenas sur les bulletins de paie, verrouillés par défaut
- Import d'une fiche de paie PDF, lue sur le téléphone sans être conservée
- Simulation d'impôt sur l'année en cours (abattement de 10 %, barème, décote, prélèvement déjà effectué)
- Statistiques détaillées : écart super brut / brut, part prélevée sur le coût employeur

### Correctifs

- Les onglets Samuel / Noémie de la page fiscale perturbaient l'accueil

## 0.8 — 2026-12-01 — Lot 7

### Nouveautés

- Mode optimisation fiscale, accessible depuis Profil → Outils
- Animation de bienvenue à l'ouverture
- Tableau des bulletins de paie par mois, avec ajout de mois antérieurs
- Net à payer prérempli avec les paies saisies dans Ostel
- Courbe d'évolution mensuelle et statistiques par année
- Lexique des types de salaire

## 0.7 — 2026-11-28 — Lot 6

### Nouveautés

- Plusieurs foyers dans le même projet Firebase, chacun isolé des autres
- Écran de création de foyer à la première connexion
- Invitation du conjoint par e-mail dans Profil → Membres du foyer
- Reprise automatique du foyer créé avant ce lot

## 0.6 — 2026-11-28 — Lot 5

### Nouveautés

- Accueil Foyer : vignettes Charges fixes, Épargne et Reste à vivre pour chacun
- Onglet personne : Reste et Reste après épargne
- Postes groupés par payeur (communs, Noémie, Samuel) avec une ligne de séparation
- Postes verrouillés réduits à une ligne (libellé et montant)
- Épargnes verrouillables : montants figés et ajout masqué

### Correctifs

- Le reste à vivre ne retirait pas l'épargne

## 0.5 — 2026-11-28 — Lot 4

### Nouveautés

- Épargne personnelle en petits comptes, gérée depuis l'onglet de chaque personne sur l'accueil
- Montants d'épargne saisis chaque mois, remis à zéro au début du mois, avec cumul
- Épargne séparée des charges à virer
- Section « Par compte » repliée par défaut sur l'accueil
- Comptes verrouillés réduits à leur nom dans le Profil
- Épargne mensuelle ajoutée à l'historique

## 0.4 — 2026-11-28 — Lot 3

### Nouveautés

- Cadenas sur les postes et les comptes, verrouillés par défaut
- Onglets Samuel / Foyer / Noémie sur l'accueil
- Saisie de la paie du mois précédent pour le budget du mois en cours
- Postes cochés seuls dans chaque compte, les autres dans un sous-menu replié
- Onglet Épargne dans l'écran des postes
- Bouton de synchronisation manuelle
- Rappel du 1er du mois par notification (Chrome Android, appli installée)

## 0.3 — 2026-11-28 — Lot 2

### Nouveautés

- Écran des postes séparé en entrées et sorties
- Accueil en compte de résultat : solde du mois, entrées, sorties et reste par personne
- Languette d'historique des salaires au-dessus de la barre de navigation
- Remise à zéro des salaires au début du mois, avec une fenêtre de rappel
- Connexion Google ou e-mail et synchronisation entre téléphones avec Firebase

## 0.2 — 2026-11-28 — Lot 1

### Nouveautés

- Nouveau nom : Ostel
- Logo maison bleu roi
- Workflow de déploiement GitHub Pages

## 0.1 — 2026-11-28

### Nouveautés

- Première version « Charges communes » en PWA
- Trois écrans en glissement : postes, accueil, profil
- Vignettes par personne avec le montant à virer, compte par compte
- Pastilles payeur (lui, elle, les deux) sur chaque poste
- Comptes joints avec répartition en pourcentage et postes rattachés
- Données gardées sur le téléphone, export et import en JSON
