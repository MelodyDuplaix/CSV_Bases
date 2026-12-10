import { describe, expect, it } from 'vitest';
import {
	DEFAULT_CSV_OPTIONS,
	applyRowChanges,
	columnType,
	detectDelimiter,
	frontmatterToRow,
	headerNames,
	readTable,
	rowKey,
	rowKeys,
	rowToFrontmatter,
	sameRow,
	splitList,
	typed,
	typedCell,
	widgetFor,
	writeTable
} from '../src/csv';

const SAMPLE = [
	'titre;auteur;annee;note;lu',
	'Dune;Frank Herbert;1965;4,5;true',
	'"Fondation; tome 1";Isaac Asimov;1951;;false',
	'"Le Nom de la rose";Umberto Eco;1980;4;true',
	''
].join('\n');

describe('lecture', () => {
	it('détecte le délimiteur', () => {
		expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
		expect(detectDelimiter('a;b;c')).toBe(';');
		expect(detectDelimiter('a\tb\tc')).toBe('\t');
	});

	it('gère guillemets, délimiteur dans un champ et virgule décimale', () => {
		const t = readTable(SAMPLE);
		expect(t.delimiter).toBe(';');
		expect(t.decimalComma).toBe(true);
		expect(t.rows).toHaveLength(4);
		expect(t.rows[2][0]).toBe('Fondation; tome 1');
	});

	it('type les valeurs', () => {
		expect(typed('4,5')).toBe(4.5);
		expect(typed('1965')).toBe(1965);
		expect(typed('TRUE')).toBe(true);
		expect(typed('  ')).toBeNull();
		expect(typed('Dune')).toBe('Dune');
		expect(typed('42', { ...DEFAULT_CSV_OPTIONS, detectTypes: false })).toBe('42');
	});

	it('repère une première colonne utilisable comme identifiant', () => {
		expect(rowKeys([['a'], ['b']]).keyed).toBe(true);
		expect(rowKeys([['a'], ['a']]).keyed).toBe(false);
		expect(rowKeys([['a'], ['']]).keyed).toBe(false);
	});
});

describe('écriture', () => {
	it('relit et réécrit sans perte de données', () => {
		const t = readTable(SAMPLE);
		const again = readTable(writeTable(t));
		expect(again.rows).toEqual(t.rows);
		expect(writeTable(t).endsWith('\n')).toBe(true);
	});

	it('modifie une ligne en gardant la virgule décimale', () => {
		const t = readTable(SAMPLE);
		const fm = rowToFrontmatter(headerNames(t.rows[0]), t.rows[1]);
		fm.note = 3.5;
		fm.lu = false;
		t.rows[1] = frontmatterToRow(t, fm);
		expect(t.rows[1]).toEqual(['Dune', 'Frank Herbert', '1965', '3,5', 'false']);
	});

	it('ajoute une colonne quand une propriété inconnue est écrite', () => {
		const t = readTable(SAMPLE);
		const fm = rowToFrontmatter(headerNames(t.rows[0]), t.rows[1]);
		fm.genre = 'SF';
		t.rows[1] = frontmatterToRow(t, fm);
		expect(t.rows[0]).toContain('genre');
		const out = readTable(writeTable(t));
		expect(out.rows[2]).toHaveLength(6);
	});

	it('met des guillemets seulement quand c\'est nécessaire', () => {
		const t = readTable(SAMPLE);
		const text = writeTable(t);
		expect(text).toContain('"Fondation; tome 1"');
		expect(text).toContain('\nLe Nom de la rose;');
	});

	it('écrit les listes avec le séparateur choisi', () => {
		const t = readTable('a,b\n1,2\n');
		const fm = { a: 1, b: ['x', 'y'] };
		expect(frontmatterToRow(t, fm, { ...DEFAULT_CSV_OPTIONS, listSeparator: ' | ' })).toEqual(['1', 'x | y']);
	});
});

describe('fidélité des écritures', () => {
	const TEXT = 'id;code;prix;actif;titre\n1;007;1.50;TRUE;Dune\n2;01234;2.00;FALSE;Fondation\n';

	function edit(change: (fm: Record<string, unknown>) => void, allowNew = true) {
		const t = readTable(TEXT);
		const before = rowToFrontmatter(headerNames(t.rows[0]), t.rows[1]);
		const after = JSON.parse(JSON.stringify(before));
		change(after);
		const result = applyRowChanges(t, 1, before, after, DEFAULT_CSV_OPTIONS, allowNew);
		return { t, result };
	}

	it('garde les zéros initiaux et les grands identifiants en texte', () => {
		expect(typed('007')).toBe('007');
		expect(typed('01234')).toBe('01234');
		expect(typed('0')).toBe(0);
		expect(typed('0,5')).toBe(0.5);
		expect(typed('1234567890123456789')).toBe('1234567890123456789');
		expect(typed('-12')).toBe(-12);
	});

	it('garde les cellules au-delà de l\'en-tête', () => {
		const t = readTable('a,b\n1,2,extra\n');
		const before = rowToFrontmatter(headerNames(t.rows[0]), t.rows[1]);
		applyRowChanges(t, 1, before, { ...before, a: 5 });
		expect(t.rows[1]).toEqual(['5', '2', 'extra']);
	});

	it('distingue les colonnes de même nom', () => {
		expect(headerNames(['titre', 'Titre', '', 'titre'])).toEqual(['titre', 'Titre 2', 'col3', 'titre 3']);
		const t = readTable('titre,titre\nA,B\n');
		const fm = rowToFrontmatter(headerNames(t.rows[0]), t.rows[1]);
		expect(fm).toEqual({ titre: 'A', 'titre 2': 'B' });
		applyRowChanges(t, 1, fm, { ...fm, 'titre 2': 'C' });
		expect(t.rows[1]).toEqual(['A', 'C']);
	});

	it('nomme les lignes sans syntaxe de lien', () => {
		expect(rowKey('[[Fondation]]')).toBe('Fondation');
		expect(rowKey('[[Livres/Dune#Résumé]]')).toBe('Dune');
		expect(rowKey('[[a|Le titre]]')).toBe('Le titre');
		expect(rowKey('![[image.png]]')).toBe('image.png');
		expect(rowKey('Voir [site](http://x) : 1/2')).toBe('Voir site - 1-2');
	});

	it('ne touche pas aux cellules qui n\'ont pas changé', () => {
		const { t } = edit(fm => {
			fm.titre = 'Dune (poche)';
		});
		expect(t.rows[1]).toEqual(['1', '007', '1.50', 'TRUE', 'Dune (poche)']);
	});

	it('reformate seulement la cellule modifiée', () => {
		const { t } = edit(fm => {
			fm.prix = 3.25;
			fm.actif = false;
		});
		expect(t.rows[1]).toEqual(['1', '007', '3.25', 'false', 'Dune']);
	});

	it('vide la cellule d\'une propriété supprimée', () => {
		const { t } = edit(fm => {
			delete fm.titre;
		});
		expect(t.rows[1][4]).toBe('');
	});

	it('ajoute ou ignore une nouvelle colonne selon le réglage', () => {
		const added = edit(fm => {
			fm.genre = 'SF';
		});
		expect(added.result.added).toEqual(['genre']);
		expect(added.t.rows[0]).toContain('genre');
		expect(added.t.rows[1][5]).toBe('SF');
		const ignored = edit(fm => {
			fm.genre = 'SF';
		}, false);
		expect(ignored.result.ignored).toEqual(['genre']);
		expect(ignored.t.rows[0]).not.toContain('genre');
	});

	it('compare deux lignes sur les colonnes données', () => {
		expect(sameRow({ a: 1, b: 'x' }, { a: 1, b: 'x', c: 2 }, ['a', 'b'])).toBe(true);
		expect(sameRow({ a: 1 }, { a: 2 }, ['a'])).toBe(false);
		expect(sameRow({ A: null }, {}, ['a'])).toBe(true);
	});
});

describe('types de colonnes', () => {
	const opts = { ...DEFAULT_CSV_OPTIONS, listSeparator: ', ' };

	it('applique un type forcé', () => {
		expect(typedCell('007', 'number', opts)).toBe(7);
		expect(typedCell('42', 'text', opts)).toBe('42');
		expect(typedCell('oui', 'checkbox', opts)).toBe(true);
		expect(typedCell('non', 'checkbox', opts)).toBe(false);
		expect(typedCell('a, b ,c', 'list', opts)).toEqual(['a', 'b', 'c']);
		expect(typedCell('2024-05-01', 'date', opts)).toBe('2024-05-01');
		expect(typedCell('  ', 'list', opts)).toBeNull();
		expect(typedCell('12', undefined, opts)).toBe(12);
	});

	it('reconnaît les noms de types, en anglais ou en français', () => {
		expect(columnType('liste')).toBe('list');
		expect(columnType('Date')).toBe('date');
		expect(columnType('booléen')).toBe('checkbox');
		expect(columnType('inconnu')).toBeNull();
	});

	it('déduit le widget d\'une colonne', () => {
		expect(widgetFor(['2024-01-02', null, '2023-12-31'])).toBe('date');
		expect(widgetFor(['2024-01-02T10:00', '2024-01-02'])).toBe('datetime');
		expect(widgetFor([['a'], ['b', 'c']])).toBe('multitext');
		expect(widgetFor(['2024-01-02', 'demain'])).toBe('text');
	});

	it('relit une liste en tableau, quel que soit l\'espacement', () => {
		expect(splitList('a,b , c', ', ')).toEqual(['a', 'b', 'c']);
		expect(splitList('a | b', ' | ')).toEqual(['a', 'b']);
		expect(splitList(['x', ' y '], ', ')).toEqual(['x', 'y']);
		expect(splitList(null, ', ')).toEqual([]);
	});

	it('utilise une autre colonne comme identifiant', () => {
		expect(rowKeys([['a', 'x'], ['a', 'y']], 1)).toEqual({ keys: ['x', 'y'], keyed: true });
	});

	it('ignore les séparateurs entre guillemets pour détecter le délimiteur', () => {
		expect(detectDelimiter('"a,b,c";d;e\n1;2;3')).toBe(';');
		expect(detectDelimiter('"x\ny,z,w";a\n1;2')).toBe(';');
	});
});
