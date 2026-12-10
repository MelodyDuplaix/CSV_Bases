# Changelog

## 0.2.0 — 2026-12-10

- Nouvelle source : une **table Markdown** d'une note, y compris dans un callout ou une citation (en-tête = colonnes). Même référence qu'un bloc (`[[note#Titre]]`, `[[note#^id]]`, `[[note]]`) ; sous un même titre, le bloc ```` ```csv ```` passe avant la table.
- Écriture fidèle dans la table : seules les lignes modifiées sont réécrites, la ligne d'alignement et les autres lignes restent telles quelles ; `|` écrit `\|`, saut de ligne écrit `<br>` ; une nouvelle colonne s'ajoute à l'en-tête et à l'alignement ; une table réduite à son en-tête est une source vide valide.
- « Créer une base à partir de cette table » dans le menu contextuel de l'éditeur ; le sélecteur de source propose aussi les tables.
- **Options de la source** dans l'interface : entrée du bouton « Source CSV », menu contextuel du `.base` et commande. Colonne du nom des lignes, séparateur de liste, type de chaque colonne ; écrit la clé `csvOptions` (fichier `.base` ou bloc ```` ```base ````) en gardant les clés qu'elle ne gère pas.
- Le nom des lignes (`file.name`, lien vers le formulaire) n'a plus la syntaxe des liens : `[[Fondation]]` donne `Fondation` au lieu de `--Fondation--`.
- Renommer le titre d'une table ou d'un bloc source ne casse plus la base : la source est retrouvée par son en-tête (même colonnes, même niveau de titres, une seule correspondance dans la note) et la clé `csv:` des fichiers `.base` et des blocs ```` ```base ```` est mise à jour, en gardant le style du lien. Fonctionne aussi si le titre a été renommé plugin désactivé.
- Robustesse : deux colonnes de même nom ne s'écrasent plus (`titre`, `titre 2`) ; une ligne qui a plus de cellules que l'en-tête garde ses cellules en trop quand on la modifie ; une écriture est refusée si la colonne clé n'est plus la même dans la source relue ; une erreur de rechargement d'une source n'empêche plus celui des autres sources de la note ; le frontmatter d'une note n'est plus analysé à la recherche de blocs.

## 0.1.3 — 2026-12-09

- L'interface suit la langue d'Obsidian : français si Obsidian est en français, anglais sinon (commandes, menus, formulaire, réglages, notices, info-bulles).
- Le nom par défaut des nouvelles lignes est traduit (« Sans titre » / « Untitled ») ; les lignes sans identifiant s'appellent `ligne-N` en français et `row-N` en anglais.
- README et description du plugin en anglais, avec une mention de l'usage d'une IA générative.

## 0.1.1 — 2026-12-09

Corrections issues de la revue automatique d'Obsidian.

- Version minimale d'Obsidian : 1.16.0, la seule version testée (la 0.1.0 annonçait 1.10.0).
- Onglet de réglages réécrit avec l'API déclarative d'Obsidian (`getSettingDefinitions`) : il n'a plus de titre « Interface » en tête, les réglages sont recherchables, et les sources chargées forment un groupe à part.
- Lint officiel (`eslint-plugin-obsidianmd`) ajouté au projet et à la CI, avec les corrections qu'il demandait : valeurs `any` typées, promesses non attendues dans les menus, conversions de valeurs en texte, erreurs levées comme objets `Error`, bouton Supprimer du formulaire avec `setDestructive()` au lieu de `setWarning()` (déprécié).
- Dépendance `builtin-modules` retirée (remplacée par `node:module`).
- Les releases publient une attestation de provenance GitHub pour `main.js`, `manifest.json` et `styles.css`.
- Nouveau workflow CI (lint, tests, build) sur `dev`, `main` et les pull requests.
- Description du plugin sans balises de code.

## 0.1.0 — 2026-12-09

Première version publiée. Un fichier `.csv` du coffre, ou un bloc ```` ```csv ```` d'une note, devient la source de données d'une base (plugin core Bases), en lecture et en écriture, dans toutes les vues.

⚠️ Le plugin s'appuie sur des API internes de Bases : testé avec Obsidian 1.16, il peut casser à une mise à jour d'Obsidian.

### Sources
- Clé `csv:` dans un `.base` ou dans un bloc ```` ```base ```` : fichier CSV, bloc d'une note (`[[note]]`, `[[note#Titre]]`, `[[note#^id]]`) ou plusieurs sources fusionnées.
- Bouton « Source CSV » (icône) dans la barre d'outils, y compris sur les bases intégrées dans une note : choisir, ajouter, retirer, ouvrir une source. Source introuvable signalée par une notice et une icône d'alerte.
- `csvOptions` dans la base : colonne identifiant, séparateur de liste, types forcés par colonne (`text`, `number`, `checkbox`, `date`, `datetime`, `list`).
- Renommer ou déplacer une source met à jour la clé `csv:` des fichiers `.base`.
- Sources chargées à la demande ; délimiteur détecté (`,`, `;`, tabulation), virgule décimale, dates `AAAA-MM-JJ`.

### Édition
- Édition de cellule, kanban, annuler/rétablir, suppression d'une ligne, nouvelle colonne (avec notice, désactivable).
- Formulaire d'une ligne au clic : éditeurs natifs du panneau Propriétés (date, liste, case à cocher, nombre, liens), suggestion des valeurs de la colonne, modifications annulables avec Ctrl+Z.
- « Nouveau » ouvre le formulaire vide ; la ligne n'est créée qu'à l'enregistrement.
- Écriture fidèle : seules les cellules modifiées sont réécrites (`007`, `1.50`, `TRUE` restent tels quels). Sans identifiant unique, l'écriture est refusée si la ligne a changé dans le fichier.

### Divers
- Pas d'aperçu au survol sur les lignes CSV.
- Réglages : bouton, action au clic, confirmation de suppression, nom des nouvelles lignes, colonnes proposées comme propriétés, détection des types, séparateurs.
- Patchs posés avec `monkey-around`, compatibles avec les autres plugins qui modifient les mêmes méthodes.

## Historique du prototype (versions internes, non publiées)

### Prototype 0.7 — 2026-12-09
- Projet TypeScript modulaire (esbuild, tests vitest, vérification de types).
- Bouton « Source CSV » dans la barre d'outils des bases : ouvrir, changer, ajouter ou retirer une source.
- Écran de réglages : bouton, action au clic, confirmation de suppression, nom des nouvelles lignes, colonnes comme propriétés, détection des types, séparateurs décimal et de liste, liste des sources chargées.
- Commandes « Ajouter une source CSV à cette base » et « Recharger toutes les sources CSV ».
- Changement de source sur une base ouverte via le sérialiseur de Bases (le fichier n'est plus reformaté par YAML).

### Prototype 0.6
- Blocs ```` ```csv ```` dans les notes comme source (`[[note]]`, `[[note#Titre]]`, `[[note#^id]]`).
- Clic droit dans un bloc CSV → créer une base. Sélecteur de source qui liste fichiers et blocs.

### Prototype 0.5
- Formulaire d'édition d'une ligne (modale), ajout de champ, suppression.

### Prototype 0.4
- Écriture : édition de cellule, kanban, annuler/rétablir, « Nouveau », suppression, nouvelle colonne.

### Prototype 0.3
- Choix de la source depuis l'interface (clic droit, palette), création d'une base depuis un CSV.

### Prototype 0.2
- Clé `csv:` dans le fichier `.base` ; colonnes proposées dans les menus de groupage, de tri et de filtre.

### Prototype 0.1
- Prototype en lecture seule : lignes CSV injectées comme entrées virtuelles.
