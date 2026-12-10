# CSV Bases

Obsidian plugin that uses **a CSV file**, **a ```` ```csv ```` block** or **a Markdown table in a note** as the data source of a base (core Bases plugin), instead of individual notes.

Each row of the CSV or table becomes an entry of the base, so it shows up in **every view**: table, cards, list, kanban, and views added by other plugins (tested with Agate). Changes made from the base are written back to the CSV file or the note.

A Markdown table is often the simplest source: it renders natively, can be edited with Obsidian's table editor, and a row can be appended with plugins that add lines to a note (QuickAdd, Quick Capture, Templater).

> **Note:** This plugin was developed with the help of generative AI. Every feature was designed and specified by the author, and the code was reviewed and tested by hand in Obsidian.

> ⚠️ The plugin relies on internal Bases APIs (monkey-patching). It may break when Obsidian is updated. Tested on Obsidian 1.16.

## Features

- **Sources**: a `.csv` file in the vault, a ```` ```csv ```` block or a Markdown table in a note (also inside a callout), or several sources merged together.
- **Reading**: delimiter detected automatically (`,`, `;`, tab), quotes, decimal comma, typed numbers and booleans.
- **Writing** from the base: cell editing, clearing a selection, moving a card in a kanban, undo/redo, the "New" button, deleting a row, new columns.
- **New rows**: the base's "New" button opens an empty form (name left blank, "Untitled" if it stays empty). The row is only created when you save; in a kanban, the chosen column is prefilled.
- **Row form**: clicking a row opens a form with the same editors as the Properties panel (date picker, lists, checkboxes, `[[…]]` links) and suggestions from the values already in the column. Its changes can be undone with Ctrl+Z in the view.
- **Faithful writing**: only the cells that actually changed are rewritten (`007`, `1.50`, `TRUE` stay as they are); in a table, only the rows that changed.
- **Clickable row name**: the row name (`file.name`) opens the row form, and is shown without link syntax.
- **Follows renames**: renaming or moving a source file, or renaming the heading of a block or table source, updates the bases that use it.
- **Per-base options window**: row name column, list separator and column types, without editing YAML.
- **Interface**: a "CSV source" button in the base toolbar, context menu entries (`.base` file, `.csv` file, CSV block or table in the editor) and commands.
- **Settings**: see below.

## Usage

### Link a base to a source

The easiest way is one of the following:

- the **CSV source** button (table icon, left of "New") in the base toolbar, also available on a base embedded in a note (```` ```base ```` block). Hovering the icon shows the source; it turns orange if the source cannot be found;
- right-click the `.base` file → **Set CSV source…**;
- right-click a `.csv` file → **Create a base from this CSV**;
- in the editor, right-click inside a ```` ```csv ```` block → **Create a base from this CSV block**, or inside a table → **Create a base from this table**.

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
| `"[[My note]]"` | the first ```` ```csv ```` block of the note, otherwise its first table |
| `"[[My note#Section]]"` | the first CSV block under that heading, otherwise the first table |
| `"[[My note#^my-id]]"` | the block or table followed by a `^my-id` line |
| a YAML list of these values | all these sources merged |

A ```` ```csv ```` block always wins over a table under the same heading.

A base with a `csv:` key shows **only** the rows of its sources. Filters, formulas, sorting and grouping then apply as usual. A base without a `csv:` key is left untouched.

When a source is renamed or moved, the `csv:` key of the `.base` files that reference it is updated automatically. When the heading above a block or table source is renamed, the plugin finds the source again by its columns (same header, same heading level, only one match in the note) and updates the `csv:` key of `.base` files and ```` ```base ```` blocks. A missing source is reported by a notice and by a warning icon on the "CSV source" button.

### Use a Markdown table as a source

A table in a note works like a CSV: the header row names the columns, each row is a row of the base.

```markdown
## Reading list

| title | author | year | status |
| --- | --- | --- | --- |
| Dune | Frank Herbert | 1965 | read |
| [[Foundation]] | Isaac Asimov | 1951 | reading |
```

```yaml
csv: "[[My note#Reading list]]"
```

- Only the rows that change are rewritten; the alignment row and the other rows are kept as they are. A `|` in a value is written `\|`, a line break `<br>`. A new column is added to the header.
- A table with only its header is a valid, empty source: handy to start one.
- Tables inside a callout or a quote (`> | a | b |`) are supported.
- Rows are easy to append with QuickAdd or Quick capture: add `| {{VALUE:title}} | {{VALUE:author}} | | |` at the end of the table. Point the base at the **heading**: a row appended after a `^block-id` line would not belong to the table.

### Row name

The row name (`file.name`) is the link that opens the row form. It comes from the first column (or `csvOptions.id`), without link syntax: `[[Foundation]]` gives `Foundation`, `[[a|Title]]` gives `Title`.

### Per-base options: `csvOptions`

The easiest way is the **Source options…** entry of the "CSV source" button (or right-click the `.base` file → **CSV source options…**, or the command): it lists the columns of the source and writes the `csvOptions` key for you, in a `.base` file or a ```` ```base ```` block.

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

- The **first column** (or the `csvOptions.id` column) is used as the row name (`file.name`) if all its values are filled in and unique (see "Row name" above). Otherwise rows are named `row-1`, `row-2`… (`ligne-1`, `ligne-2`… in French).
- Dates in `YYYY-MM-DD` format (and `YYYY-MM-DDTHH:mm`) are recognized as dates. Numbers with leading zeros and numbers longer than 15 digits stay text.
- Columns are properties: use `status`, `note.status`, etc. Two columns with the same name are told apart as `title` and `title 2`.
- Setting a property that does not exist in the source, from the base or the form, creates a new column (a notice reports it; see the setting below).

### Settings

| Setting | Purpose |
|---|---|
| Toolbar button | shows or hides the "CSV source" button |
| Row click | opens the form or the source (note or CSV) |
| Confirm deletion | asks for confirmation before deleting a row |
| New row name | default value of the first column ("Untitled" when empty) |
| Create a column for an unknown property | when off, a property missing from the CSV and written by a view is ignored (the form can still add a field) |
| Offer columns as properties | needed to group, sort or filter on a column that does not exist in any note |
| Detect numbers and booleans | when off, every cell is read as text |
| Decimal separator when writing | automatic, dot or comma |
| List separator | used to write a list property into a cell |

## Vault access

The plugin only reads and writes the CSV files and notes used as sources, and the `.base` files that reference them. It goes through the vault's file list in three cases only:

- the source picker (toolbar button, commands) lists `.csv` files, ```` ```csv ```` blocks and tables in notes;
- after a CSV or a note is renamed or moved, it looks for `.base` files whose `csv:` key points to the old path, to update it;
- after the heading of a block or table source is renamed, it looks for `.base` files and ```` ```base ```` blocks whose `csv:` key points to the old heading, to update it.

To recognize a renamed heading, the plugin stores the column names of each block or table source in its own data file (`data.json`).

No data leaves the vault.

## Known limitations

- Renaming a source updates `.base` files, not ```` ```base ```` blocks embedded in notes.
- Changing the value of the ID column effectively creates a "new" row for Bases, and Undo cannot find it.
- Without a unique ID, a row is located by its position: if the file changed in the meantime, the write is refused rather than editing the wrong row.
- Lists are read back as lists only if the column is declared `list` in `csvOptions` (or typed as a list in the vault).
- View plugins that read `metadataCache` or the file content directly, instead of going through `BasesEntry`, will see empty rows.
- The `obsidian base:query` CLI command does not see CSV rows.
- On the first write, unnecessary quotes are removed and short rows are padded.
- A ```` ```csv ```` block or a ```` ```base ```` block inside a callout is not detected (tables are).

## Development

```powershell
npm install
copy dev.config.example.json dev.config.json   # then set pluginDir
npm run dev        # watch build + copy to the test vault
npm run build      # type check + minified build
npm test           # unit tests (vitest)
npm run lint       # official Obsidian lint (eslint-plugin-obsidianmd)
```