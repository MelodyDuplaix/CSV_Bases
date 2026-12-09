import { describe, expect, it } from 'vitest';
import {
	DEFAULT_CSV_OPTIONS,
	detectDelimiter,
	frontmatterToRow,
	headerNames,
	readTable,
	rowKeys,
	rowToFrontmatter,
	typed,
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
