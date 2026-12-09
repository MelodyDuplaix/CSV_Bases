# CSV Bases

Plugin Obsidian qui permet d'utiliser **un fichier CSV** ou **un bloc ```` ```csv ```` dans une note** comme source de données d'une base (plugin core Bases), à la place des notes individuelles.

Chaque ligne du CSV devient une entrée de la base. Elle est donc visible dans **toutes les vues** : tableau, cartes, liste, kanban, et les vues ajoutées par d'autres plugins (testé avec Agate). Les modifications faites depuis la base sont réécrites dans le CSV.

> ⚠️ Le plugin s'appuie sur des API internes de Bases (monkey-patch). Il peut casser lors d'une mise à jour d'Obsidian. Testé sur Obsidian 1.16.

## Fonctionnalités

- **Source CSV** : un fichier `.csv` du coffre, un bloc ```` ```csv ```` d'une note, ou plusieurs sources fusionnées.
- **Lecture** : délimiteur détecté automatiquement (`,`, `;`, tabulation), guillemets, virgule décimale, nombres et booléens typés.
- **Écriture** depuis la base : édition de cellule, effacement d'une sélection, déplacement de carte dans un kanban, annuler/rétablir, bouton « Nouveau », suppression d'une ligne, nouvelle colonne.
- **Formulaire** : un clic sur une ligne ouvre un formulaire pour modifier tous ses champs ou en ajouter.
- **Interface** : un bouton « Source CSV » dans la barre d'outils des bases, des entrées dans le clic droit (fichier `.base`, fichier `.csv`, bloc CSV dans l'éditeur) et des commandes.
- **Réglages** : voir plus bas.

## Utilisation

### Relier une base à un CSV

Le plus simple est de passer par l'une de ces options :

- le bouton **Source CSV** dans la barre d'outils de la base ;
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

### Les lignes

- La **première colonne** sert de nom de ligne (`file.name`) si ses valeurs sont toutes remplies et uniques. Sinon, les lignes s'appellent `ligne-1`, `ligne-2`…
- Les colonnes sont des propriétés : on y accède par `statut`, `note.statut`, etc.
- Une propriété qui n'existe pas dans le CSV, si on la définit depuis la base ou le formulaire, crée une nouvelle colonne.

### Réglages

| Réglage | Rôle |
|---|---|
| Bouton dans la barre d'outils | affiche ou masque le bouton « Source CSV » |
| Clic sur une ligne | ouvre le formulaire ou la source (note ou CSV) |
| Confirmer la suppression | demande une confirmation avant de supprimer une ligne |
| Nom des nouvelles lignes | valeur par défaut de la 1re colonne (« Sans titre ») |
| Proposer les colonnes comme propriétés | nécessaire pour grouper, trier ou filtrer sur une colonne qui n'existe dans aucune note |
| Détecter les nombres et les booléens | désactivé, toutes les cellules sont lues comme du texte |
| Séparateur décimal à l'écriture | automatique, point ou virgule |
| Séparateur des listes | pour écrire une propriété de type liste dans une cellule |

## Limites connues

- Si tu renommes ou déplaces la source, le lien dans le `.base` n'est pas mis à jour automatiquement, car Obsidian n'indexe pas les liens des fichiers `.base`.
- Modifier la valeur de la 1re colonne (l'identifiant) crée en pratique une « nouvelle » ligne pour Bases, et Annuler ne la retrouve pas.
- Les modifications faites depuis le formulaire ne rejoignent pas l'historique Ctrl+Z de la vue.
- Les dates et les listes sont écrites en texte.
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
```

`dev.config.json` (ignoré par git), ou la variable d'environnement `CSV_BASES_PLUGIN_DIR`, indique le dossier du plugin dans le coffre de test. Après chaque build, `main.js`, `manifest.json` et `styles.css` y sont copiés.

Les informations techniques (fonctionnement interne, internes de Bases, procédure en cas de casse) sont dans [CLAUDE.md](CLAUDE.md).

## Licence

MIT
