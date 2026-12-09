# CSV Bases

Obsidian plugin that uses **a CSV file** or **a ```` ```csv ```` block in a note** as the data source of a base (core Bases plugin), instead of individual notes.

Each CSV row becomes an entry of the base, so it shows up in **every view**: table, cards, list, kanban, and views added by other plugins (tested with Agate). Changes made from the base are written back to the CSV.

> [!NOTE]
> This plugin was developed with the help of generative AI. Every feature was designed and specified by the author, and the code was reviewed and tested by hand in Obsidian.

> ⚠️ The plugin relies on internal Bases APIs (monkey-patching). It may break when Obsidian is updated. Tested on Obsidian 1.16.

The plugin interface is in French. The labels below are given in French, with their English meaning.

## Features

- **CSV source**: a `.csv` file in the vault, a ```` ```csv ```` block in a note, or several sources merged together.
- **Reading**: delimiter detected automatically (`,`, `;`, tab), quotes, decimal comma, typed numbers and booleans.
- **Writing** from the base: cell editing, clearing a selection, moving a card in a kanban, undo/redo, the "Nouveau" (New) button, deleting a row, new columns.
- **New rows**: the base's "Nouveau" button opens an empty form (name left blank, "Sans titre" (Untitled) if it stays empty). The row is only created when you save; in a kanban, the chosen column is prefilled.
- **Row form**: clicking a row opens a form with the same editors as the Properties panel (date picker, lists, checkboxes, `[[…]]` links) and suggestions from the values already in the column. Its changes can be undone with Ctrl+Z in the view.
- **Faithful writing**: only the cells that actually changed are rewritten (`007`, `1.50`, `TRUE` stay as they are).
- **Interface**: a "Source CSV" button in the base toolbar, context menu entries (`.base` file, `.csv` file, CSV block in the editor) and commands.
- **Settings**: see below.

## Usage

### Link a base to a CSV

The easiest way is one of the following:

- the **Source CSV** button (table icon, left of "Nouveau") in the base toolbar, also available on a base embedded in a note (```` ```base ```` block). Hovering the icon shows the source; it turns orange if the source cannot be found;
- right-click the `.base` file → **Définir la source CSV…** (Set CSV source);
- right-click a `.csv` file → **Créer une base à partir de ce CSV** (Create a base from this CSV);
- in the editor, right-click inside a ```` ```csv ```` block → **Créer une base à partir de ce bloc CSV** (Create a base from this CSV block).

The source is stored in the `.base` file under a `csv:` key. Bases keeps keys it does not know.

```yaml
csv: "[[books.csv]]"
views:
  - type: table
    name: Table
```

| `csv:` value | Source |
|---|---|
| `"[[books.csv]]"` or `Folder/books.csv` | a CSV file |
| `"[[My note]]"` | the first ```` ```csv ```` block of the note |
| `"[[My note#Section]]"` | the first CSV block under that heading |
| `"[[My note#^my-id]]"` | the block followed by a `^my-id` line |
| a YAML list of these values | all these sources merged |

A base with a `csv:` key shows **only** the rows of its sources. Filters, formulas, sorting and grouping then apply as usual. A base without a `csv:` key is left untouched.

When a source is renamed or moved, the `csv:` key of the `.base` files that reference it is updated automatically. A missing source is reported by a notice and by a warning icon on the "Source CSV" button.

### Per-base options: `csvOptions`

```yaml
csv: "[[books.csv]]"
csvOptions:
  id: isbn               # column used as the row name (default: the first one)
  listSeparator: " | "   # list separator for this source
  types:                 # forced types: text, number, checkbox, date, datetime, list
    genres: list
    zip_code: text
    read_on: date
```

- `text` keeps the value as is (useful for codes with leading zeros); `list` splits the cell with the separator; `checkbox` also accepts `oui`/`non`, `vrai`/`faux`, `yes`/`no`, `true`/`false`, `x`, `1`/`0`.
- French type names (`texte`, `nombre`, `liste`, `booléen`) are accepted too.
- Options apply to the **source**. If two bases declare different options for the same source, the first one wins and a notice reports it.

### Rows

- The **first column** (or the `csvOptions.id` column) is used as the row name (`file.name`) if all its values are filled in and unique. Otherwise rows are named `ligne-1`, `ligne-2`…
- Dates in `YYYY-MM-DD` format (and `YYYY-MM-DDTHH:mm`) are recognized as dates. Numbers with leading zeros and numbers longer than 15 digits stay text.
- Columns are properties: use `status`, `note.status`, etc.
- Setting a property that does not exist in the CSV, from the base or the form, creates a new column (a notice reports it; see the setting below).

### Settings

| Setting | Purpose |
|---|---|
| Toolbar button | shows or hides the "Source CSV" button |
| Row click | opens the form or the source (note or CSV) |
| Confirm deletion | asks for confirmation before deleting a row |
| New row name | default value of the first column ("Sans titre") |
| Create a column for an unknown property | when off, a property missing from the CSV and written by a view is ignored (the form can still add a field) |
| Offer columns as properties | needed to group, sort or filter on a column that does not exist in any note |
| Detect numbers and booleans | when off, every cell is read as text |
| Decimal separator when writing | automatic, dot or comma |
| List separator | used to write a list property into a cell |

## Vault access

The plugin only reads and writes the CSV files and notes used as sources, and the `.base` files that reference them. It goes through the vault's file list in two cases only:

- the source picker (toolbar button, commands) lists `.csv` files and ```` ```csv ```` blocks in notes;
- after a CSV or a note is renamed or moved, it looks for `.base` files whose `csv:` key points to the old path, to update it.

No data leaves the vault.

## Known limitations

- Renaming a source updates `.base` files, not ```` ```base ```` blocks embedded in notes.
- Changing the value of the ID column effectively creates a "new" row for Bases, and Undo cannot find it.
- Without a unique ID, a row is located by its position: if the file changed in the meantime, the write is refused rather than editing the wrong row.
- Lists are read back as lists only if the column is declared `list` in `csvOptions` (or typed as a list in the vault).
- View plugins that read `metadataCache` or the file content directly, instead of going through `BasesEntry`, will see empty rows.
- The `obsidian base:query` CLI command does not see CSV rows.
- On the first write, unnecessary quotes are removed and short rows are padded.

## Development

```powershell
npm install
copy dev.config.example.json dev.config.json   # then set pluginDir
npm run dev        # watch build + copy to the test vault
npm run build      # type check + minified build
npm test           # unit tests (vitest)
npm run lint       # official Obsidian lint (eslint-plugin-obsidianmd)
```

### Publishing a release

1. Set the same version in `manifest.json`, `package.json` (and `package-lock.json`) and add a key to `versions.json` (version → `minAppVersion`).
2. Add a `## X.Y.Z — date` section at the top of `CHANGELOG.md`: it is used as the release notes.
3. Commit on `main`, then `git tag X.Y.Z` and `git push origin X.Y.Z` (tag without `v`, Obsidian convention).

The `.github/workflows/release.yml` workflow checks that the tag matches the versions, runs lint, tests and build, publishes a GitHub build provenance attestation for `main.js`, `manifest.json` and `styles.css`, then creates the release with these three files. The `ci.yml` workflow runs lint, tests and build on every push to `dev` or `main` and on pull requests.

On Windows, run `npm test` from a path starting with an uppercase `C:`: with `c:` (VS Code terminal), vitest 1.x finds no tests ("No test suite found").

`dev.config.json` (ignored by git), or the `CSV_BASES_PLUGIN_DIR` environment variable, gives the plugin folder in the test vault. After each build, `main.js`, `manifest.json` and `styles.css` are copied there.

Technical notes (internals, Bases internals, what to do when an update breaks the plugin) are in [CLAUDE.md](CLAUDE.md), in French.

## License

MIT
