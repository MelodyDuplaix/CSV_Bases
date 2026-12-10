# CLAUDE.md — CSV Bases

Mémoire technique pour reprendre le travail sur ce plugin. À lire en entier avant de modifier `src/`.

## En bref

Plugin Obsidian qui fait d'un fichier `.csv`, ou d'un bloc ```` ```csv ```` ou d'une table Markdown dans une note, la source de données d'une base (plugin core **Bases**). Il le fait **par monkey-patch** des internes de Bases : aucune API publique ne permet à un plugin de fournir une source de données à Bases. Les plugins peuvent seulement ajouter des vues (`registerBasesView`, depuis la 1.10). Demande correspondante sur le forum : « Bases: data source from single CSV, JSON… » (août 2025).

- Obsidian de référence : **1.16.0** (apiVersion), sous Windows. `minAppVersion` = 1.16.0 depuis la 0.1.1 (l'onglet de réglages utilise l'API déclarative, apparue en 1.13). Types `obsidian` utilisés pour vérifier le code : 1.16.0.
- Auteure : Melody. L'interface suit la langue d'Obsidian (français ou anglais). Le README est en anglais, CLAUDE.md et le CHANGELOG en français.
- Statut : publié en 0.1.1 (les numéros 0.1 à 0.7 du prototype n'ont jamais été publiés, voir CHANGELOG). Testé à la main dans un coffre de test (vues natives + vue tierce « Agate »).
- Branches : `dev` pour le travail, `main` pour les versions publiées. Release = tag `X.Y.Z` poussé sur `main` → `.github/workflows/release.yml` (procédure dans « Publier une version », plus bas).

## Conventions du projet

- **Pas de commentaires dans le code** : Melody préfère ajouter les siens. Les explications vont ici.
- Tous les accès aux API non documentées passent par `src/internal.ts`, avec des casts explicites (`as unknown as …`). Ne jamais en disperser ailleurs.
- Textes d'interface traduits par `src/i18n.ts` : `t('clé', { variable })`, anglais (`en`, référence des clés) et français (`fr`, typé `Record<MessageKey, string>` donc complet). `setLanguage(getLanguage())` au début d'`onload` ; anglais pour toute langue non traduite. Jamais de texte en dur ailleurs. Dans `sources.ts`, la fonction est importée sous le nom `tr` (la table CSV s'appelle `t`). Notices préfixées par `t('notice.prefix')` (via `plugin.notice()`).
- `newRowName` vide = nom par défaut traduit (`plugin.newRowName()`). L'ancienne valeur enregistrée « Sans titre » est ramenée à vide au chargement. Les lignes sans clé s'appellent `row-N` / `ligne-N` selon la langue.
- Indentation par tabulations (voir `.editorconfig`). TypeScript strict.
- Toute écriture dans un CSV ou une note passe par `vault.process` (lecture + écriture atomiques). On relit le fichier au moment d'écrire, jamais à partir de l'état en mémoire.

## Arborescence

```
src/
  main.ts       plugin : cycle de vie, rafraîchissement des contrôleurs, commandes, menus, création de bases
  internal.ts   types et accès aux internes d'Obsidian/Bases (seul endroit autorisé)
  patches.ts    Patcher (monkey-around) + tous les monkey-patchs
  sources.ts    SourceRegistry : chargement à la demande, lignes virtuelles, csvOptions, lecture/écriture
  csv.ts        fonctions pures : parse, délimiteur, typage (auto ou forcé), réécriture cellule par cellule (testées)
  links.ts      fonctions pures : références csv:, ancien chemin, remplacement dans le YAML (testées)
  options.ts    fonctions pures : lecture de csvOptions (testées)
  markdown.ts   fonctions pures : repérage des blocs ```csv et des tables, titres, ^id, resolveBlock (testées)
  table.ts      fonctions pures : table Markdown ⇄ CsvTable, callouts, découpage sur |, reconcile (testées)
  toolbar.ts    bouton « Source CSV » injecté dans la barre d'outils des bases
  i18n.ts       traductions (en, fr) et t() (testé)
  settings.ts   réglages + onglet de réglages (API déclarative getSettingDefinitions / getControlValue / setControlValue)
  ui/modals.ts  formulaire d'une ligne, confirmation, sélecteur de source
tests/          vitest (csv, links, markdown, table, i18n)
```

## Fonctionnement

### 1. Sources et lignes virtuelles (`sources.ts`)

- Une **source** est un fichier CSV (`kind: 'file'`, id = chemin) ou un bloc dans une note (`kind: 'block'`, id = `chemin.md#sélecteur`). Un bloc est un bloc ```` ```csv ```` ou une table Markdown (`format: 'csv' | 'table'`, voir 1 quater).
- `extract()` renvoie `{ format, table: CsvTable, replace(t) }` : tout le reste (types, clé, `applyRowChanges`, Annuler) travaille sur la table, quel que soit le format.
- **Chargement à la demande** : rien n'est chargé au démarrage. `sourcesFor(controller)` lance `load()` pour chaque source citée et pas encore chargée (fichier ou bloc), puis `onChanged` relance les requêtes. `pending` évite les chargements en double, `missing` (bloc absent, CSV vide) évite une boucle ; on ne réessaie qu'après une modification du fichier (`watched` pour les notes). `requests` garde, par source, les options et la base qui les a demandées : `onFileChanged` et `reloadAll` rechargent avec les mêmes options.
- `sourcesFor` renvoie `{ sources, problems }`. `runCsvQuery` ajoute chaque **nouveau** problème à `controller.errors` (Bases les affiche en notices au prochain `notifyView`) et le garde dans `controller.csvBasesProblems` pour l'icône d'alerte du bouton.
- Chaque ligne devient un **faux `TFile`** (`VirtualFile`), qui n'est pas enregistré dans le vault :
  - chemin : `<csv>/<clé>.md` ou `<note.md>/<sélecteur>/<clé>.md`. L'extension `.md` est **obligatoire** : le kanban natif n'autorise le déplacement que si `extension === 'md'`. Le chemin permet aussi `file.inFolder("x.csv")` ;
  - `parent` est un faux `TFolder`, nécessaire pour `file.folder` ;
  - `stat` est copié de la source, pour `file.mtime` etc. ;
  - `csvBases: RowInfo` porte la source, l'index, `keyed`, l'en-tête et la ligne typée.
- **Clé de ligne** : la colonne `keyIndex` (1re, ou `csvOptions.id`) si toutes ses valeurs sont non vides et uniques (`keyed`), sinon `ligne-N`. `locateRow` retrouve la ligne à l'écriture par la clé. Sans clé, par l'index, **à condition** que la ligne relue soit identique à `vf.csvBases.row` ; sinon l'écriture est refusée (évite d'écrire sur la mauvaise ligne si le fichier a changé). `writeRow` met à jour `vf.csvBases.row` après écriture pour que les écritures rapprochées (et Annuler) restent possibles.

### 1 bis. Écriture fidèle et types

- `writeRow` construit le frontmatter, garde une copie `before`, applique `fn`, puis `applyRowChanges` : une cellule dont la valeur (JSON) n'a pas changé garde son **texte brut** ; seules les cellules modifiées passent par `formatValue`. Sans cela, `007` devenait `7`, `1.50` `1.5`, etc.
- `typed()` (détection auto) laisse en texte les nombres à zéro initial et ceux de plus de 15 chiffres. `typedCell(raw, type)` applique un type forcé (`text`, `number`, `checkbox`, `date`, `datetime`, `list`).
- Les colonnes inconnues écrites par `processFrontMatter` ne sont ajoutées que si le réglage `allowNewColumns` est actif (notice dans les deux cas). Le formulaire passe toujours `allowNew = true`.

### 1 quater. Tables Markdown (`table.ts`)

- Repérage (`scanMarkdown` → `scan.tables`, des `CsvBlock` dont `start` = en-tête et `end` = dernière ligne), hors frontmatter et hors code. `isTableStart` : une ligne avec `|`, suivie d'une ligne d'alignement (`:?-+:?` par cellule) qui a **autant de cellules** que l'en-tête (sinon `a | b` suivi de `---` serait une table), au même niveau de citation, pas indentée de 4 espaces. La table continue tant que les lignes sont au même niveau de citation, non vides et contiennent `|`.
- Callouts / citations : `quotePrefix` (`> `, `>> `…) est retiré à la lecture et remis à l'écriture (`lead` = préfixe + indentation de l'en-tête). `^id` d'une table : ligne juste après ou après une ligne vide, au même niveau de citation ; `insertTrailingId` écrit `>` puis `> ^id` dans un callout.
- `resolveBlock` : priorité bloc ```` ```csv ```` > table, pour un sélecteur vide (le premier de chaque sorte), un titre ou un `^id`.
- `pipeSegments` découpe sur `|` en sautant `\|`, le code en ligne (un ` non fermé est littéral) et `[[…]]` (alias non échappés tolérés). Écriture d'une cellule : tout `|` devient `\|` (y compris dans les liens, comme le fait Obsidian), saut de ligne → `<br>`.
- Écriture (`reconcile`) : copie des tableaux de lignes lus (`original`). Une ligne de la table identique (même objet) = inchangée, sa ligne de texte est recopiée telle quelle ; une ligne nouvelle à la position d'une ligne non retrouvée = modifiée (cas de `applyRowChanges`, qui remplace le tableau) ; le reste = nouvelles lignes, ajoutées en fin ; une ligne lue absente = supprimée. Chaque appel à `edit` ne fait qu'une opération, ce qui suffit.
- Ligne modifiée réécrite `| a | b |` (même `lead`) ; en-tête et alignement réécrits seulement si une colonne est ajoutée (alignements existants gardés, `---` en plus) ; lignes courtes complétées à l'écriture, cellules en trop gardées.
- `collectItems` propose toutes les tables (notes ayant une section `table`, `callout` ou `blockquote`). `tableSelector` et le menu de l'éditeur préfèrent le titre s'il résout bien vers cette table, puis `''`, sinon insèrent ligne vide + `^id` (par `editor.replaceRange` dans l'éditeur, pour ne pas écrire sous lui).
- ⚠️ Avec QuickAdd « ajouter en fin de section », un `^id` après la table casse tout (la ligne tombe après l'`^id`, hors de la table) : viser le titre.

### Titre renommé (`relocateBlock`)

- Obsidian n'émet rien quand un titre change. À chaque chargement d'une source de note, `SourceRegistry` garde une **empreinte** (`Footprint` : `kind`, en-tête via `headerNames`, nombre de titres au-dessus du bloc), enregistrée dans `data.json` (clé `footprints`, sauvegarde différée de 2 s, forcée au déchargement) pour survivre à un redémarrage ou à un renommage fait plugin désactivé.
- Dans `load()`, si le sélecteur ne résout plus, `relocateBlock` cherche dans la note **le seul** bloc du même type, avec le même en-tête (casse ignorée) et la même profondeur de titres. Nouveau sélecteur : son dernier titre, sinon son `^id`, à condition qu'il résolve bien vers ce bloc (priorité bloc > table). Sinon : rien (source introuvable comme avant).
- Si trouvé : l'ancien id est oublié (`forget`), un **alias** ancien id → nouveau sélecteur est posé (`resolveAlias` dans `sourcesFor`, pour que la base marche avant même la réécriture), la source est chargée sous le nouveau sélecteur, puis `onMoved` → `plugin.updateSelectorReferences` réécrit les références (`withSubpath`, qui garde le chemin, l'alias et le style du lien) dans les `.base` et les blocs ```` ```base ```` des notes. Une notice donne le nombre de bases mises à jour.
- Effet de bord assumé : pendant la saisie d'un titre, une sauvegarde intermédiaire (« Rom ») peut être suivie, puis la suivante (« Romans ») : les références convergent. Un titre vidé fait remonter la table d'un niveau : refusé (profondeur différente).

### Nom des lignes

`rowKey(cellule)` = `sanitize(plainLinks(cellule))` : `[[x]]` → `x` (sans chemin ni `#`), `[[x|alias]]` → `alias`, `[texte](url)` → `texte`. Utilisé par `rowKeys`, `locateRow` et `addRow` : les trois doivent rester d'accord, sinon l'écriture ne retrouve plus la ligne. `locateRow` refuse aussi d'écrire si la colonne clé n'a plus le même nom (source réorganisée entre-temps).

### En-têtes

`headerNames` rend les noms uniques sans tenir compte de la casse (`titre`, `Titre 2`, `col3`). Le fichier n'est pas modifié : seul le nom de propriété change. `applyRowChanges` garde les cellules au-delà de l'en-tête.

### Fenêtre d'options (`CsvOptionsModal`)

`plugin.editOptions(base, controller)` : colonnes = union des en-têtes des sources chargées de la base. Les clés de `csvOptions` que la fenêtre ne gère pas sont conservées. Écriture par `setBaseKey` (commun avec `setSources`) : `.base` ouvert → `query.unrecognizedData[clé]` + `query.save()` ; `.base` fermé → YAML réécrit avec `csv` puis `csvOptions` en tête ; bloc ```` ```base ```` → `editInlineBase` + `setYamlKey` (`csv` toujours en tête, `csvOptions` juste après ou à sa place).

### 1 ter. `csvOptions` (options par base)

- Lues dans `query.unrecognizedData.csvOptions` (comme `csv:`) par `parseSourceOptions` : `id`, `listSeparator`, `types`. `csvKeyOf` inclut `csvOptions` pour que leur modification relance la requête.
- Elles s'appliquent à la **source** (les `VirtualFile` sont partagés entre bases, et `writeRow` ne sait pas quelle base écrit). `src.optionsFrom` = chemin de la base qui les a posées. Une autre base avec des options différentes est ignorée (notice une fois, `conflicts`). Si la base propriétaire retire ses options ou est supprimée (`releaseOptions`), la source est rechargée sans options.
- `columns` (union des colonnes de toutes les sources, avec un type déduit) alimente le patch des propriétés.

### 2. Injection dans Bases (`patches.ts` → `main.runCsvQuery`)

- La clé `csv:` est lue dans `query.unrecognizedData.csv`. Le parseur de Bases range les clés inconnues dans `unrecognizedData` et les **réécrit** à la sérialisation, en tête du fichier.
- `QueryController.prototype.runQuery` est patché. Si la base a une clé `csv:`, on **n'appelle pas** l'original : on arrête la file (`queue.stop()`), on vide `results`, on met `initialScan = false`, puis pour chaque ligne on crée une entrée, on la passe dans `ctx.filter` et on l'ajoute avec `addResult`, avant d'appeler `requestNotifyView()`. Sans clé `csv:`, on purge les éventuelles entrées virtuelles et on appelle l'original.
- `QueryController.prototype.setQuery` est patché parce que `update()` ne relance la requête que si `queryState` (filtres + formules) change. Si la clé `csv:` change, on remet `queryState = ''`.
- Création d'une entrée (`internal.createEntry`) : `new BasesEntry(ctx, vf)`, puis on **remplace** `entry.frontmatter` et `entry.note = ObjectValue.fromFrontMatter(app, vf, row)`. Le constructeur lit le frontmatter une seule fois (`metadataCache.getFileCache(file)?.frontmatter ?? {}`), et tout le reste (formules, `getPropertyKeys`, colonnes disponibles) en découle.
- Rafraîchissement : `refreshControllers()` fait `c.queryState = ''; c.update()`, comme le fait Obsidian dans `onConfigChanged`. Les contrôleurs sont connus via le patch de `runQuery` (y compris les bases intégrées) et via `getLeavesOfType('bases')` → `leaf.view.controller`.

### 3. Patchs annexes

| Patch | Pourquoi |
|---|---|
| `metadataTypeManager.getAllProperties` / `getPropertyInfo` | Le sélecteur de propriétés (groupage, tri, filtre) liste `getAllProperties()` du coffre, pas les résultats. Sans ce patch, une colonne qui n'existe dans aucune note est absente de ces menus. Réglage `exposeColumnsAsProperties`. |
| `workspace.openLinkText`, `WorkspaceLeaf.prototype.openLinkText` / `openFile` | Un clic sur une carte ou une ligne appelle `openLinkText(entry.file.path, "")`, et pour un chemin inexistant **Obsidian crée la note**. On intercepte pour ouvrir le formulaire (ou la source). |
| `workspace.trigger('hover-link')` | Les cartes et lignes de Bases déclenchent l'aperçu au survol avec `linktext: entry.file.path`. Pour une ligne CSV, l'aperçu proposait « Cliquer pour la créer » (création d'une vraie note). On ignore l'événement quand `resolveVirtual` reconnaît le chemin. |
| `fileManager.processFrontMatter` | Toutes les écritures de Bases y passent : `BasesView.updateProperty`, `createTransaction`, effacement de cellules, kanban (`moveCardToColumn`), annuler/rétablir. On réécrit la ligne dans le CSV. |
| `fileManager.trashFile` / `promptForDeletion` | Suppression d'une ligne. |
| `metadataCache.getFrontmatterPropertyValuesForKey` | Suggestions des éditeurs natifs. Pendant que le formulaire est ouvert (`plugin.suggestionSource`), on ajoute les valeurs de la colonne de la source. |
| prototype du menu « Nouveau » (`controller.newItemMenu`) | L'original crée un vrai fichier puis appelle `processFrontMatter`. On ouvre à la place le formulaire en mode `new` (`openNewRow`) : `draftRow` appelle le callback `cb(fm, file)` (kanban : valeur de la colonne) sur un frontmatter vierge pour préremplir, et la ligne n'est écrite (`addRow`) qu'à l'enregistrement. Le champ identifiant est vide, avec `newRowName` en placeholder. Patché paresseusement au premier `runCsvQuery`. |

### 3 bis. Formulaire d'une ligne (`ui/modals.ts`)

- Pas de focus initial : `disableInitialFocus` met `hasInitialInputFocus = false` (sinon `Modal.open` donne le focus au premier champ, ce qui ouvrait sa liste de suggestions).
- Champ identifiant : `filterSuggestion: () => false` dans le contexte de l'éditeur natif retire les valeurs proposées (les liens `[[` restent).
- Deux modes (`RowTarget`) : `edit` (ligne existante, avec transaction pour Ctrl+Z) et `new` (rien n'est écrit avant « Enregistrer » ; Annuler ne crée rien ; pas de bouton Supprimer).

- Chaque champ est rendu par l'éditeur natif du panneau Propriétés : `metadataTypeManager.registeredTypeWidgets[type].render(el, valeur, ctx)` avec `ctx = { app, key, sourcePath, hoverSource, onChange, blur }` (signature lue dans `app.js` 1.16). Repli sur un `<input>` si l'éditeur manque ou lève une exception.
- Type d'un champ : type forcé par `csvOptions`, sinon type assigné dans le coffre (`getAssignedWidget`), sinon type déduit de la colonne (`widgetFor`, qui reconnaît aussi les dates).
- L'éditeur texte natif ne valide qu'au `blur` : `save()` retire d'abord le focus.
- Annuler : `plugin.transactionFor(vf)` trouve le contrôleur qui affiche la ligne, puis `controller.view.createTransaction(async changes => …)` ; on pousse `{ file, start, end }` comme le fait Bases. Ctrl+Z dans la vue rejoue ensuite par `processFrontMatter`.

### 3 ter. Renommage d'une source

`vault.on('rename')` → `updateBaseReferences(file, oldPath)` **avant** de mettre à jour le registre. Pour chaque `.base` : références `csv:` qui ne se résolvent plus et dont le chemin correspond à l'ancien (`matchesPath`) → nouveau lien (`linkFor`) ; remplacement textuel ciblé (`replaceReference`) pour ne pas reformater le fichier. Les blocs ```` ```base ```` dans les notes ne sont pas traités.

### 4. Annuler/rétablir

Bases stocke `{ file, start: copie(fm), end: fm }` et, à l'annulation, n'applique `start` que si `JSON.stringify(fm_actuel) === JSON.stringify(end)`. Il faut donc que le frontmatter reconstruit ait **le même ordre de clés** que celui produit à l'écriture :
- `rowToFrontmatter` inclut toutes les colonnes, les vides valant `null` ;
- `fmCache` (dans `SourceRegistry`) garde le dernier frontmatter écrit par ligne et le réutilise si les cellules n'ont pas changé.

### 5. Bouton de barre d'outils (`toolbar.ts`)

Aucune API. Bouton **icône seule** (28 px, `flex: 0 0 auto`) : la source et les problèmes sont dans l'info-bulle (`aria-label`). Un libellé écrasait les boutons voisins dans les bases intégrées étroites. On injecte `div.bases-toolbar-item.csv-bases-toolbar-item` dans `controller.viewHeaderEl .bases-toolbar`, avant `.bases-toolbar-new-item-menu`. Pour suivre le thème, on **copie à l'exécution les classes** du premier bouton voisin (sans `is-active`/`has-active-menu`). Mis à jour à chaque `setQuery`/`runQuery`. Le fichier hôte vient de `hostFileOf` : le `.base` (vue ou `![[x.base]]`), sinon, pour un bloc ```` ```base ```` intégré (`query.file` vide), la note `controller.currentFile`. Changement de source :
- `.base` ouvert : `query.unrecognizedData.csv = …; query.save()` (sérialiseur de Bases) ; sinon `parseYaml`/`stringifyYaml` sur le fichier ;
- bloc intégré : `setInlineSources` réécrit le bloc par `vault.process` (`scanMarkdown(text, 'base')` + `setCsvKey`, qui ne touche que la clé `csv:`). Le bloc visé est celui dont `csv:` vaut les références actuelles, ou le seul bloc base de la note. On n'utilise pas `query.save()` : pour un bloc, Bases appelle `ctx.replaceCode()`, qui ne fait rien en mode lecture.
- Les bases intégrées ne sont pas connues du plugin tant qu'elles ne relancent pas leur requête : au chargement et au déchargement, `rerenderEmbeddedBases` déclenche `workspace.trigger('post-processor-change')`, ce qui refait le rendu des blocs (Bases le fait lui-même à son activation).
- ⚠️ `controller.sourcePath` est un getter : `currentFile.path`, et pour une vue `.base` `currentFile` suit le fichier **actif** (pour `this`). Pour l'hôte, utiliser `query.file` puis `currentFile`.

## Internes de Bases (Obsidian 1.16.0)

Les noms minifiés **changent à chaque version** : ils servent seulement à retrouver le code dans un dump. Le plugin n'utilise que des noms de propriétés (non minifiés) et des classes exportées par le module `obsidian` (`QueryController`, `BasesEntry`, `ObjectValue`, `TFile`, `TFolder`).

| Minifié (1.16) | Rôle | Ce qui compte |
|---|---|---|
| `Ih` = `QueryController` | contrôleur d'une base (vue ou intégrée) | `runQuery(ctx)`, `setQuery`, `update()`, `queryState`, `results: Map<TFile, BasesEntry>`, `addResult`, `removeResult`, `queue`, `initialScan`, `requestNotifyView`, `viewHeaderEl`, `newItemMenu`, `ctx`, `query`, `getProperties()` (= `FILE_PROPERTIES` + `relevantProperties` + formules) |
| `Fo` = `BasesEntry` | une entrée | constructeur `(ctx, file)`, `frontmatter`, `note`, `implicit` (`file.*`), `formulaResults`, `getValue(propId)`, `getPropertyKeys()` |
| `Jm` | file de scan des fichiers | `start()` → `vault.getFiles()`, écoute `create/modify/rename/delete` et `metadataCache.changed` |
| `yd` | requête (fichier `.base` parsé) | `parse()` met les clés inconnues dans `unrecognizedData`, `getSerializable()` les réécrit en premier ; `save()` → `saveFn` |
| `Qu` | config d'une vue | `set(k, v)` → `query.save()` |
| `Ey` | contexte (`ctx`) | `filter`, `formulas`, `local` (pour `this`) |
| `ff` | `BasesQueryResult` | `groupedData`, `properties`, tris, limites |
| `E3` | `metadataTypeManager` | `properties`, `getAllProperties()`, `getPropertyInfo()`, `getTypeInfo()` |
| `cf` | combobox de propriété (tri/groupe) | `getItems()` = `getProperties()` (hors `note.*`) + `getAllProperties()` du coffre |
| `yD` | menu « Nouveau » | `open(name, cb)` : `createNewFile` puis `processFrontMatter`, puis popover |
| `wf` | base intégrée `![[x.base]]` | a son propre `controller` |
| `Jt` | `FileValue` (`file.*`) | `folder` → `file.parent.path`, `ctime/mtime/size` → `file.stat` |
| `oi` = `TExternalFile` | fichiers hors coffre (préfixe de chemin) | piste possible pour des sources externes, non utilisée |
| `x3`, `Yre`, `Jre`… | éditeurs de propriétés (`registeredTypeWidgets`) | `render(el, value, ctx)` → composant avec `focus()` ; le texte (`yV`) valide au blur |
| (méthode de `BasesView`) | `createTransaction(fn)` | `fn(changes)` ; empilé dans `undoStack` si un `start` ≠ `end` ; `controller.view` donne la vue |

Autres faits utiles :
- `notifyView()` ne fait rien tant que `initialScan` vaut `true`. Il vide `controller.errors` en affichant chaque message en notice.
- Le code d'Obsidian peut se lire **sans plugin sonde** dans `%APPDATA%\obsidian\obsidian-<version>.asar` (archive non compressée : `grep -a -o 'motif.\{0,300\}'`).
- `inFolder(x)` teste `file.path.startsWith(x + "/")`.
- `metadataCache.getCache(path)` renvoie `null` pour un chemin inconnu, sans exception.
- `ObjectValue.fromFrontMatter(app, file, fm)` type les valeurs (liens, tags, dates) comme pour une note.
- La commande CLI `base:query` a son propre code (`getMarkdownFiles()` direct), elle n'est pas patchée.

### Si une mise à jour d'Obsidian casse le plugin

1. Regarder la console (`[csv-bases]`). Vérifier que `QueryController.prototype.runQuery`, `setQuery`, `addResult`, `requestNotifyView`, `queue`, `results` et `initialScan` existent toujours.
2. Faire un dump d'`app.js` **en lecture seule** avec un plugin sonde temporaire, activé à la main par Melody puis supprimé :
   ```js
   const { Plugin } = require('obsidian');
   module.exports = class extends Plugin {
     onload() { this.app.workspace.onLayoutReady(async () => {
       const a = this.app.vault.adapter, dir = this.manifest.dir + '/dump';
       if (!(await a.exists(dir))) await a.mkdir(dir);
       for (const src of [...document.scripts].map(s => s.src).filter(Boolean)) {
         const name = src.split('/').pop().split('?')[0];
         await a.write(dir + '/' + name, await (await fetch(src)).text());
       }
     }); }
   };
   ```
   Puis chercher dans `app.js` : `QueryController:()=>`, `BasesEntry:()=>`, `runQuery(`, `new <BasesEntry>(`, `unrecognizedData`, `getAllProperties(`, `openLinkText(this.entry.file.path`.
3. ⚠️ Ne **jamais** proposer de pont « fichier → eval » (un plugin qui exécute du JS lu dans un fichier) : c'est une porte dérobée, et c'est refusé.

## Développement

- `npm install`, puis `npm run dev` (watch). `dev.config.json` (`pluginDir`) ou `CSV_BASES_PLUGIN_DIR` copie le build dans le coffre de test.
- `npm run build` = `tsc --noEmit --skipLibCheck` + bundle minifié. `npm test` = vitest. `npm run lint` = `eslint .` avec `eslint-plugin-obsidianmd` (config `recommended`, `eslint.config.mjs`) : c'est le lint de la revue automatique d'Obsidian, il doit rester à 0 problème (CI : `ci.yml` et `release.yml`).
- Conflit de règles : `obsidianmd/prefer-instanceof` réclame `el.instanceOf(HTMLElement)`, que `@typescript-eslint/no-deprecated` signale comme déprécié en 1.16. Éviter les deux (test de propriété, par ex. `'blur' in el`).
- Releases : `release.yml` publie une attestation de provenance (`actions/attest-build-provenance`) pour les trois fichiers ; la revue d'Obsidian la recommande.
- Vault Enumeration (signalé par la revue) : `getFiles`/`getMarkdownFiles` ne servent qu'au sélecteur de source (`collectItems`), à `updateBaseReferences` après un renommage de fichier et à `updateSelectorReferences` après un renommage de titre. Documenté dans le README (« Vault access »).
- Seuls les modules purs (`csv.ts`, `links.ts`, `options.ts`, `markdown.ts`, `i18n.ts`) sont testés unitairement ; le reste se teste dans Obsidian.
- ⚠️ vitest 1.x sous Windows : lancé depuis `c:\…` (minuscule, cas du terminal VS Code), il répond « No test suite found ». Lancer depuis `C:\…` (PowerShell : `Set-Location 'C:\Users\melos\Documents\CSV_Bases'`).
- Test dans Obsidian en ligne de commande : `obsidian vault=test eval code="…"` (CLI officielle). Pour recharger le plugin de façon fiable : `app.plugins.disablePlugin('csv-bases')` puis `enablePlugin`.
- Rechargement à chaud : le plugin **Developer Toolbox** est installé dans le coffre de test. Ajouter `csv-bases` à `tools.reloader.devPluginIds` dans ses réglages pour recharger le plugin à chaque build.
- Coffre de test : `C:\Users\melos\Documents\Second Brain Manager\test`. Le plugin est dans `.obsidian/plugins/csv-bases/`, les données de test dans `CSV Bases test/` :
  - `livres.csv` (`;`, virgules décimales, champ entre guillemets avec `;`) et `livres.base` (3 vues, une formule) ;
  - `Lectures et films.md` (2 blocs CSV, un bloc JS piège, `^films`), `films (bloc).base`, `séries (bloc).base` ;
  - `Table de lectures.md` (table sous « Livres », table dans un callout sous « Films »), `table.base`, `films (table callout).base` ;
  - `Liste de lectures.md`, `liste.base`, `tâches (liste).base` : pour la branche `feature/list_format` (sources liste), sans effet ailleurs.
- Le coffre de test est synchronisé (Obsidian Sync) et le plugin core « Récupération de fichiers » est actif : on peut récupérer une version antérieure d'un CSV.

### Publier une version

1. Mettre le même numéro dans `manifest.json`, `package.json` (champ `version` et `packages[""].version` de `package-lock.json`) et ajouter une clé dans `versions.json` (version → `minAppVersion`).
2. Ajouter une section `## X.Y.Z — date` en tête de `CHANGELOG.md` : le workflow l'extrait comme notes de version.
3. Fusionner `dev` dans `main`, puis `git tag X.Y.Z` et `git push origin X.Y.Z` (tag sans `v`, convention Obsidian).

`release.yml` vérifie que le tag correspond aux versions, lance lint, tests et build, publie l'attestation de provenance, puis crée la release avec `main.js`, `manifest.json` et `styles.css`. `ci.yml` lance lint, tests et build à chaque push sur `dev`/`main` et sur les pull requests.

### Check-list de test manuel

1. Ouvrir `livres.base` : 8 lignes, les 3 vues, la formule `pages_par_an`.
2. Grouper par `statut` en kanban, déplacer une carte, Ctrl+Z.
3. Éditer une cellule, effacer une sélection, Ctrl+Z / Ctrl+Shift+Z.
4. « Nouveau » dans le tableau et dans une colonne kanban.
5. Clic sur une ligne → formulaire : éditeurs natifs (date, liste, case), suggestions de valeurs, modifier, ajouter un champ, supprimer ; Ctrl+Z dans la vue annule la modification. Vérifier que les autres cellules de la ligne sont inchangées dans le CSV.
5 bis. Renommer `livres.csv` : la clé `csv:` de `livres.base` suit. Ajouter `csvOptions` (id, types `list`/`text`, un type invalide → notice).
6. Bouton barre d'outils : changer de source, ajouter une source (fusion), retirer, ouvrir.
7. `films (bloc).base` avec la note ouverte à côté : vérifier que le bloc se met à jour et que `^films` reste en place.
7 bis. `table.base` et `films (table callout).base` : éditer une cellule, cocher, « Nouveau », supprimer, Ctrl+Z ; ajouter une ligne à la main ou avec QuickAdd en fin de table ; clic sur le nom → formulaire ; clic droit dans la table → « Créer une base à partir de cette table ».
7 ter. « Options de la source… » : forcer un type, changer la colonne du nom, retirer les options ; vérifier le YAML d'un `.base` et d'un bloc ```` ```base ````.
7 quater. Renommer « Livres » dans `Table de lectures.md` (base ouverte, puis plugin désactivé) : la clé `csv:` de `table.base` suit, notice. Remettre « Livres ».
8. Une base sans `csv:` ne doit montrer aucune ligne CSV.
9. Désactiver le plugin : les bases redeviennent normales, sans erreur dans la console.

## Pistes / TODO

- Sources liste à puces : travail exploratoire sur la branche `feature/list_format` (4 syntaxes de champs), mis de côté.

- Renommage : traiter aussi les blocs ```` ```base ```` intégrés dans les notes.
- Bloc ```` ```base ```` dans un callout (`> `) : non repéré par `scanMarkdown`.
- `csvOptions` vraiment par base (aujourd'hui par source), ce qui demanderait des `VirtualFile` par couple base/source.
- Limiter l'exposition des colonnes aux menus de Bases (aujourd'hui elles apparaissent aussi dans « Toutes les propriétés »).
- Performances sur de gros CSV (milliers de lignes) : `vf.stat` partagé, construction des lignes à la volée.
- Sources JSON, sources hors coffre (`TExternalFile`).
- Tester sur mobile.
