# Changelog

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
