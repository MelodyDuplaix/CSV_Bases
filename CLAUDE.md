# CLAUDE.md — CSV Bases

Mémoire technique pour reprendre le travail sur ce plugin. À lire en entier avant de modifier `src/`.

## En bref

Plugin Obsidian qui fait d'un fichier `.csv`, ou d'un bloc ```` ```csv ```` dans une note, la source de données d'une base (plugin core **Bases**). Il le fait **par monkey-patch** des internes de Bases : aucune API publique ne permet à un plugin de fournir une source de données à Bases. Les plugins peuvent seulement ajouter des vues (`registerBasesView`, depuis la 1.10). Demande correspondante sur le forum : « Bases: data source from single CSV, JSON… » (août 2025).

- Obsidian de référence : **1.16.0** (apiVersion), sous Windows. Types `obsidian` utilisés pour vérifier le code : 1.13.1.
- Auteure : Melody. L'interface et la doc sont **en français**.
- Statut : prototype fonctionnel, testé à la main dans un coffre de test (vues natives + vue tierce « Agate »).

## Conventions du projet

- **Pas de commentaires dans le code** : Melody préfère ajouter les siens. Les explications vont ici.
- Tous les accès aux API non documentées passent par `src/internal.ts`, avec des casts explicites (`as unknown as …`). Ne jamais en disperser ailleurs.
- Textes d'interface en français. Notices préfixées par `CSV Bases : ` (via `plugin.notice()`).
- Indentation par tabulations (voir `.editorconfig`). TypeScript strict.
- Toute écriture dans un CSV ou une note passe par `vault.process` (lecture + écriture atomiques). On relit le fichier au moment d'écrire, jamais à partir de l'état en mémoire.

## Arborescence

```
src/
  main.ts       plugin : cycle de vie, rafraîchissement des contrôleurs, commandes, menus, création de bases
  internal.ts   types et accès aux internes d'Obsidian/Bases (seul endroit autorisé)
  patches.ts    Patcher (patch/restauration) + tous les monkey-patchs
  sources.ts    SourceRegistry : chargement, lignes virtuelles, lecture/écriture des CSV et des blocs
  csv.ts        fonctions pures : parse, détection du délimiteur, typage, réécriture (testées)
  markdown.ts   fonctions pures : repérage des blocs ```csv, titres, ^id (testées)
  toolbar.ts    bouton « Source CSV » injecté dans la barre d'outils des bases
  settings.ts   réglages + onglet de réglages
  ui/modals.ts  formulaire d'une ligne, confirmation, sélecteur de source
tests/          vitest (csv.test.ts, markdown.test.ts)
```

## Fonctionnement

### 1. Sources et lignes virtuelles (`sources.ts`)

- Une **source** est un fichier CSV (`kind: 'file'`, id = chemin) ou un bloc dans une note (`kind: 'block'`, id = `chemin.md#sélecteur`).
- Tous les `.csv` du coffre sont chargés au démarrage. Les blocs sont chargés à la demande, dès qu'une base y fait référence. `pending` évite les chargements en double, `missing` évite une boucle quand le bloc n'existe pas. On ne réessaie qu'après une modification de la note (`watched`).
- Chaque ligne devient un **faux `TFile`** (`VirtualFile`), qui n'est pas enregistré dans le vault :
  - chemin : `<csv>/<clé>.md` ou `<note.md>/<sélecteur>/<clé>.md`. L'extension `.md` est **obligatoire** : le kanban natif n'autorise le déplacement que si `extension === 'md'`. Le chemin permet aussi `file.inFolder("x.csv")` ;
  - `parent` est un faux `TFolder`, nécessaire pour `file.folder` ;
  - `stat` est copié de la source, pour `file.mtime` etc. ;
  - `csvBases: RowInfo` porte la source, l'index, `keyed`, l'en-tête et la ligne typée.
- **Clé de ligne** : la 1re colonne si toutes ses valeurs sont non vides et uniques (`keyed`), sinon `ligne-N`. `locateRow` retrouve la ligne à l'écriture par la clé (ou par l'index si non keyed).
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
| `fileManager.processFrontMatter` | Toutes les écritures de Bases y passent : `BasesView.updateProperty`, `createTransaction`, effacement de cellules, kanban (`moveCardToColumn`), annuler/rétablir. On réécrit la ligne dans le CSV. |
| `fileManager.trashFile` / `promptForDeletion` | Suppression d'une ligne. |
| prototype du menu « Nouveau » (`controller.newItemMenu`) | L'original crée un vrai fichier puis appelle `processFrontMatter` ; on ajoute une ligne à la place. Le callback `cb(fm, file)` (kanban : valeur de la colonne) est appelé sur un frontmatter vierge. Patché paresseusement au premier `runCsvQuery`. |

### 4. Annuler/rétablir

Bases stocke `{ file, start: copie(fm), end: fm }` et, à l'annulation, n'applique `start` que si `JSON.stringify(fm_actuel) === JSON.stringify(end)`. Il faut donc que le frontmatter reconstruit ait **le même ordre de clés** que celui produit à l'écriture :
- `rowToFrontmatter` inclut toutes les colonnes, les vides valant `null` ;
- `fmCache` (dans `SourceRegistry`) garde le dernier frontmatter écrit par ligne et le réutilise si les cellules n'ont pas changé.

### 5. Bouton de barre d'outils (`toolbar.ts`)

Aucune API. On injecte `div.bases-toolbar-item.csv-bases-toolbar-item` dans `controller.viewHeaderEl .bases-toolbar`, avant `.bases-toolbar-new-item-menu`. Pour suivre le thème, on **copie à l'exécution les classes** du premier bouton voisin (sans `is-active`/`has-active-menu`). Mis à jour à chaque `setQuery`/`runQuery`. Masqué pour les bases sans fichier `.base` (blocs ```` ```base ````). Le changement de source sur une base ouverte passe par `query.unrecognizedData.csv = …; query.save()` (sérialiseur de Bases). Sinon, on passe par `parseYaml`/`stringifyYaml` sur le fichier.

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

Autres faits utiles :
- `notifyView()` ne fait rien tant que `initialScan` vaut `true`.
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
- `npm run build` = `tsc --noEmit --skipLibCheck` + bundle minifié. `npm test` = vitest. Seuls `csv.ts` et `markdown.ts` sont testés unitairement ; le reste se teste dans Obsidian.
- Rechargement à chaud : le plugin **Developer Toolbox** est installé dans le coffre de test. Ajouter `csv-bases` à `tools.reloader.devPluginIds` dans ses réglages pour recharger le plugin à chaque build.
- Coffre de test : `C:\Users\melos\Documents\Second Brain Manager\test`. Le plugin est dans `.obsidian/plugins/csv-bases/`, les données de test dans `CSV Bases test/` :
  - `livres.csv` (`;`, virgules décimales, champ entre guillemets avec `;`) et `livres.base` (3 vues, une formule) ;
  - `Lectures et films.md` (2 blocs CSV, un bloc JS piège, `^films`), `films (bloc).base`, `séries (bloc).base`.
- Le coffre de test est synchronisé (Obsidian Sync) et le plugin core « Récupération de fichiers » est actif : on peut récupérer une version antérieure d'un CSV.

### Check-list de test manuel

1. Ouvrir `livres.base` : 8 lignes, les 3 vues, la formule `pages_par_an`.
2. Grouper par `statut` en kanban, déplacer une carte, Ctrl+Z.
3. Éditer une cellule, effacer une sélection, Ctrl+Z / Ctrl+Shift+Z.
4. « Nouveau » dans le tableau et dans une colonne kanban.
5. Clic sur une ligne → formulaire : modifier, ajouter un champ, supprimer.
6. Bouton barre d'outils : changer de source, ajouter une source (fusion), retirer, ouvrir.
7. `films (bloc).base` avec la note ouverte à côté : vérifier que le bloc se met à jour et que `^films` reste en place.
8. Une base sans `csv:` ne doit montrer aucune ligne CSV.
9. Désactiver le plugin : les bases redeviennent normales, sans erreur dans la console.

## Pistes / TODO

- Mettre à jour la clé `csv:` des `.base` quand une source est renommée ou déplacée (`vault.on('rename')` + parcours des `.base`).
- Réglage par base : colonne identifiant, types forcés par colonne (date, liste), séparateur de liste.
- Limiter l'exposition des colonnes aux menus de Bases (aujourd'hui elles apparaissent aussi dans « Toutes les propriétés »).
- Ajouter les modifications du formulaire à l'historique Ctrl+Z de la vue (`createTransaction` de `BasesView`).
- Performances sur de gros CSV (milliers de lignes) : chargement paresseux des CSV non référencés, `vf.stat` partagé.
- Rendre `Patcher` compatible avec d'autres plugins qui patchent les mêmes méthodes (par exemple avec `monkey-around`).
- Sources JSON, sources hors coffre (`TExternalFile`).
- Tester sur mobile.
