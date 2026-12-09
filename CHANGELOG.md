# Changelog

## Non publié
- Formulaire : aucun champ n'a le focus à l'ouverture ; pas de suggestions sur le champ du nom.
- Plus d'aperçu au survol sur une ligne CSV (il proposait de créer une note).
- « Nouveau » ouvre le formulaire vide ; la ligne n'est créée qu'à l'enregistrement (« Sans titre » si le nom reste vide).
- Bouton « Source CSV » réduit à une icône (la source s'affiche au survol).
- Bouton « Source CSV » aussi sur les blocs ```` ```base ```` intégrés dans une note : la clé `csv:` est réécrite dans le bloc.
- Formulaire d'une ligne : éditeurs natifs du panneau Propriétés (date, date et heure, liste, case à cocher, nombre, texte avec liens), suggestion des valeurs de la colonne, icône de type par champ. Ses modifications rejoignent l'historique Ctrl+Z de la vue.
- Écriture fidèle : seules les cellules modifiées sont réécrites ; zéros initiaux et grands identifiants restent du texte.
- Sans identifiant unique, l'écriture est refusée si la ligne a changé dans le fichier depuis son chargement.
- Les listes font l'aller-retour (colonnes de type liste).
- Réglage « Créer une colonne pour une propriété inconnue », et notice à chaque colonne ajoutée.
- `csvOptions` dans le `.base` : colonne identifiant, séparateur de liste, types forcés par colonne.
- Renommer ou déplacer une source met à jour la clé `csv:` des fichiers `.base`.
- Sources chargées à la demande (seulement celles citées par une base) ; source introuvable signalée (notice + icône du bouton).
- Détection du délimiteur insensible aux séparateurs entre guillemets ; dates `AAAA-MM-JJ` reconnues.
- Monkey-patchs via `monkey-around`, compatibles avec les autres plugins qui patchent les mêmes méthodes.

## 0.7.0 — 2026-12-09
- Projet TypeScript modulaire (esbuild, tests vitest, vérification de types).
- Bouton « Source CSV » dans la barre d'outils des bases : ouvrir, changer, ajouter ou retirer une source.
- Écran de réglages : bouton, action au clic, confirmation de suppression, nom des nouvelles lignes, colonnes comme propriétés, détection des types, séparateurs décimal et de liste, liste des sources chargées.
- Commandes « Ajouter une source CSV à cette base » et « Recharger toutes les sources CSV ».
- Changement de source sur une base ouverte via le sérialiseur de Bases (le fichier n'est plus reformaté par YAML).

## 0.6.0
- Blocs ```` ```csv ```` dans les notes comme source (`[[note]]`, `[[note#Titre]]`, `[[note#^id]]`).
- Clic droit dans un bloc CSV → créer une base. Sélecteur de source qui liste fichiers et blocs.

## 0.5.0
- Formulaire d'édition d'une ligne (modale), ajout de champ, suppression.

## 0.4.0
- Écriture : édition de cellule, kanban, annuler/rétablir, « Nouveau », suppression, nouvelle colonne.

## 0.3.0
- Choix de la source depuis l'interface (clic droit, palette), création d'une base depuis un CSV.

## 0.2.0
- Clé `csv:` dans le fichier `.base` ; colonnes proposées dans les menus de groupage, de tri et de filtre.

## 0.1.0
- Prototype en lecture seule : lignes CSV injectées comme entrées virtuelles.
