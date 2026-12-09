# CSV Bases

Plugin Obsidian qui permet d'utiliser **un fichier CSV** ou **un bloc ```` ```csv ```` dans une note** comme source de données d'une base (plugin core Bases), à la place des notes individuelles.

Chaque ligne du CSV devient une entrée de la base. Elle est donc visible dans **toutes les vues** : tableau, cartes, liste, kanban, et les vues ajoutées par d'autres plugins (testé avec Agate). Les modifications faites depuis la base sont réécrites dans le CSV.

> ⚠️ Le plugin s'appuie sur des API internes de Bases (monkey-patch). Il peut casser lors d'une mise à jour d'Obsidian. Testé sur Obsidian 1.16.

## Fonctionnalités

- **Source CSV** : un fichier `.csv` du coffre, un bloc ```` ```csv ```` d'une note, ou plusieurs sources fusionnées.
- **Lecture** : délimiteur détecté automatiquement (`,`, `;`, tabulation), guillemets, virgule décimale, nombres et booléens typés.
- **Écriture** depuis la base : édition de cellule, effacement d'une sélection, déplacement de carte dans un kanban, annuler/rétablir, bouton « Nouveau », suppression d'une ligne, nouvelle colonne.
- **Nouveau** : le bouton « Nouveau » de la base ouvre le formulaire vide (nom en attente, « Sans titre » s'il reste vide). La ligne n'est créée qu'à l'enregistrement ; dans un kanban, la colonne choisie est préremplie.
- **Formulaire** : un clic sur une ligne ouvre un formulaire avec les mêmes éditeurs que le panneau Propriétés (sélecteur de date, listes, cases à cocher, liens `[[…]]`) et la suggestion des valeurs déjà présentes dans la colonne. Ses modifications s'annulent avec Ctrl+Z dans la vue.
- **Fidélité** : seules les cellules réellement modifiées sont réécrites (`007`, `1.50`, `TRUE` restent tels quels).
- **Interface** : un bouton « Source CSV » dans la barre d'outils des bases, des entrées dans le clic droit (fichier `.base`, fichier `.csv`, bloc CSV dans l'éditeur) et des commandes.
- **Réglages** : voir plus bas.

## Utilisation

### Relier une base à un CSV

Le plus simple est de passer par l'une de ces options :

- le bouton **Source CSV** (icône de tableau, à gauche de « Nouveau ») dans la barre d'outils de la base, aussi sur une base intégrée dans une note (bloc ```` ```base ````). Survoler l'icône affiche la source ; elle passe en orange si la source est introuvable ;
- un clic droit sur le fichier `.base` → **Définir la source CSV…** ;
- un clic droit sur un fichier `.csv` → **Créer une base à partir de ce CSV** ;
- dans l'éditeur, un clic droit dans un bloc ```` ```csv ```` → **Créer une base à partir de ce bloc CSV**.

La source est enregistrée dans le fichier `.base` sous une clé `csv:`. Bases conserve les clés qu'il ne connaît pas.

```yaml
csv: "[[livres.csv]]"
views:
  - type: table
    name: Tableau
```

| Valeur de `csv:` | Source |
|---|---|
| `"[[livres.csv]]"` ou `Dossier/livres.csv` | un fichier CSV |
| `"[[Ma note]]"` | le premier bloc ```` ```csv ```` de la note |
| `"[[Ma note#Section]]"` | le premier bloc CSV sous ce titre |
| `"[[Ma note#^mon-id]]"` | le bloc suivi d'une ligne `^mon-id` |
| une liste YAML de ces valeurs | toutes ces sources fusionnées |

Une base qui a une clé `csv:` n'affiche **que** les lignes de ses sources. Les filtres, les formules, les tris et les groupes s'appliquent ensuite normalement. Une base sans clé `csv:` n'est pas modifiée.

Quand une source est renommée ou déplacée, la clé `csv:` des fichiers `.base` qui la citent est mise à jour automatiquement. Une source introuvable est signalée par une notice et par une icône d'alerte sur le bouton « Source CSV ».

### Options d'une base : `csvOptions`

```yaml
csv: "[[livres.csv]]"
csvOptions:
  id: isbn               # colonne qui sert de nom de ligne (par défaut : la 1re)
  listSeparator: " | "   # séparateur des listes pour cette source
  types:                 # types forcés : text, number, checkbox, date, datetime, list
    genres: list
    code_postal: text
    lu_le: date
```

- `text` garde la valeur telle quelle (utile pour les codes à zéro initial) ; `list` découpe la cellule avec le séparateur ; `checkbox` accepte aussi `oui`/`non`, `vrai`/`faux`, `x`, `1`/`0`.
- Les noms français (`texte`, `nombre`, `liste`, `booléen`) sont acceptés.
- Les options s'appliquent à la **source**. Si deux bases déclarent des options différentes pour la même source, la première l'emporte et une notice le signale.

### Les lignes

- La **première colonne** (ou celle de `csvOptions.id`) sert de nom de ligne (`file.name`) si ses valeurs sont toutes remplies et uniques. Sinon, les lignes s'appellent `ligne-1`, `ligne-2`…
- Les dates au format `AAAA-MM-JJ` (et `AAAA-MM-JJTHH:mm`) sont reconnues comme dates. Les nombres à zéro initial et ceux de plus de 15 chiffres restent du texte.
- Les colonnes sont des propriétés : on y accède par `statut`, `note.statut`, etc.
- Une propriété qui n'existe pas dans le CSV, si on la définit depuis la base ou le formulaire, crée une nouvelle colonne (une notice le signale ; voir le réglage ci-dessous).

### Réglages

| Réglage | Rôle |
|---|---|
| Bouton dans la barre d'outils | affiche ou masque le bouton « Source CSV » |
| Clic sur une ligne | ouvre le formulaire ou la source (note ou CSV) |
| Confirmer la suppression | demande une confirmation avant de supprimer une ligne |
| Nom des nouvelles lignes | valeur par défaut de la 1re colonne (« Sans titre ») |
| Créer une colonne pour une propriété inconnue | désactivé, une propriété absente du CSV écrite par une vue est ignorée (le formulaire peut toujours ajouter un champ) |
| Proposer les colonnes comme propriétés | nécessaire pour grouper, trier ou filtrer sur une colonne qui n'existe dans aucune note |
| Détecter les nombres et les booléens | désactivé, toutes les cellules sont lues comme du texte |
| Séparateur décimal à l'écriture | automatique, point ou virgule |
| Séparateur des listes | pour écrire une propriété de type liste dans une cellule |

## Accès au coffre

Le plugin lit et écrit uniquement les CSV et les notes citées comme sources, ainsi que les fichiers `.base` qui y font référence. Il parcourt la liste des fichiers du coffre dans deux cas seulement :

- le sélecteur de source (bouton de la barre d'outils, commandes) liste les fichiers `.csv` et les blocs ```` ```csv ```` des notes ;
- après le renommage ou le déplacement d'un CSV ou d'une note, il cherche les fichiers `.base` dont la clé `csv:` pointe vers l'ancien chemin, pour la mettre à jour.

Aucune donnée ne quitte le coffre.

## Limites connues

- Le renommage d'une source met à jour les fichiers `.base`, pas les blocs ```` ```base ```` intégrés dans des notes.
- Modifier la valeur de la colonne identifiant crée en pratique une « nouvelle » ligne pour Bases, et Annuler ne la retrouve pas.
- Sans identifiant unique, une ligne est retrouvée par sa position : si le fichier a changé entre-temps, l'écriture est refusée plutôt que de modifier la mauvaise ligne.
- Les listes ne sont relues comme des listes que si la colonne est déclarée `list` dans `csvOptions` (ou typée liste dans le coffre).
- Les plugins de vue qui lisent `metadataCache` ou le contenu du fichier directement, au lieu de passer par `BasesEntry`, verront des lignes vides.
- La commande CLI `obsidian base:query` ne voit pas les lignes CSV.
- À la première écriture, les guillemets inutiles sont retirés et les lignes trop courtes sont complétées.

## Développement

```powershell
npm install
copy dev.config.example.json dev.config.json   # puis adapter pluginDir
npm run dev        # build en continu + copie dans le coffre de test
npm run build      # vérification des types + build minifié
npm test           # tests unitaires (vitest)
npm run lint       # lint officiel d'Obsidian (eslint-plugin-obsidianmd)
```

### Publier une version

1. Mettre le même numéro dans `manifest.json`, `package.json` (et `package-lock.json`) et ajouter une clé dans `versions.json` (version → `minAppVersion`).
2. Ajouter une section `## X.Y.Z — date` en tête de `CHANGELOG.md` : elle sert de notes de version.
3. Committer sur `main`, puis `git tag X.Y.Z` et `git push origin X.Y.Z` (tag sans `v`, convention Obsidian).

Le workflow `.github/workflows/release.yml` vérifie que le tag correspond aux versions, lance le lint, les tests et le build, publie une attestation de provenance GitHub pour `main.js`, `manifest.json` et `styles.css`, puis crée la release avec ces trois fichiers. Le workflow `ci.yml` lance le lint, les tests et le build à chaque push sur `dev` ou `main` et sur les pull requests.

Sous Windows, lancer `npm test` depuis un chemin qui commence par `C:` en majuscule : avec `c:` (terminal de VS Code), vitest 1.x ne trouve aucun test (« No test suite found »).

`dev.config.json` (ignoré par git), ou la variable d'environnement `CSV_BASES_PLUGIN_DIR`, indique le dossier du plugin dans le coffre de test. Après chaque build, `main.js`, `manifest.json` et `styles.css` y sont copiés.

Les informations techniques (fonctionnement interne, internes de Bases, procédure en cas de casse) sont dans [CLAUDE.md](CLAUDE.md).

## Licence

MIT
