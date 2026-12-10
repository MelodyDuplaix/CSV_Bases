import { describe, expect, it } from 'vitest';
import { applyRowChanges, frontmatterToRow, rowToFrontmatter } from '../src/csv';
import { insertTrailingId, relocateBlock, resolveBlock, scanMarkdown } from '../src/markdown';
import { markdownTableSource, tableCells } from '../src/table';

const NOTE = [
	'---',
	'titre: a | b',
	'---',
	'# Lectures',
	'',
	'## Livres',
	'',
	'| titre | auteur | note |',
	'|:------|--------|-----:|',
	'| Dune  | Frank Herbert | 4,5 |',
	'| [[Fondation\\|Fondation (roman)]] | Asimov | |',
	'| Ubik | Philip K. Dick |',
	'',
	'^livres',
	'',
	'## Vide',
	'',
	'titre | lu',
	'--- | ---',
	'',
	'## Callout',
	'',
	'> [!note] Films',
	'> | titre | vu |',
	'> | --- | --- |',
	'> | Arrival | true |',
	'',
	'## Pièges',
	'',
	'a | b',
	'---',
	'',
	'    | code | indenté |',
	'    | --- | --- |',
	'',
	'```',
	'| a | b |',
	'|---|---|',
	'```',
	''
].join('\n');

function sourceFor(selector: string, text = NOTE) {
	const scan = scanMarkdown(text);
	const found = resolveBlock(scan, selector);
	if (!found || found.kind !== 'tables') throw new Error('table introuvable');
	return markdownTableSource(scan, found.block);
}

function lines(selector: string, change: (t: ReturnType<typeof sourceFor>['table']) => void): string[] {
	const src = sourceFor(selector);
	change(src.table);
	return src.write(src.table).split('\n');
}

function editRow(t: ReturnType<typeof sourceFor>['table'], row: number, change: Record<string, unknown>): void {
	const before = rowToFrontmatter(t.rows[0], t.rows[row]);
	applyRowChanges(t, row, before, { ...before, ...change });
}

describe('découpage des cellules', () => {
	it('gère \\|, liens, code et bords', () => {
		expect(tableCells('| a | [[x\\|y]] | `c|d` | e\\|f |')).toEqual(['a', '[[x|y]]', '`c|d`', 'e|f']);
		expect(tableCells('a | b')).toEqual(['a', 'b']);
		expect(tableCells('| a | |')).toEqual(['a', '']);
		expect(tableCells('> | a | b |')).toEqual(['a', 'b']);
		expect(tableCells('| `x | y |')).toEqual(['`x', 'y']);
	});
});

describe('repérage', () => {
	it('trouve les tables, y compris en callout, et ignore les pièges', () => {
		const scan = scanMarkdown(NOTE);
		expect(scan.tables.map(t => [t.start, t.end, t.id, t.headings.at(-1)])).toEqual([
			[7, 11, 'livres', 'Livres'],
			[17, 18, null, 'Vide'],
			[23, 25, null, 'Callout']
		]);
	});

	it('demande autant de cellules dans l\'en-tête que dans la ligne d\'alignement', () => {
		expect(scanMarkdown('| a | b |\n| --- |\n| 1 | 2 |').tables).toHaveLength(0);
	});

	it('le bloc csv reste prioritaire', () => {
		const scan = scanMarkdown('| a |\n| --- |\n\n```csv\nx\n1\n```');
		expect(resolveBlock(scan, '')?.kind).toBe('blocks');
		expect(resolveBlock(scanMarkdown('| a |\n| --- |'), '')?.kind).toBe('tables');
	});

	it('pose un ^id après une table de callout', () => {
		const scan = scanMarkdown(NOTE);
		const out = insertTrailingId(scan, scan.tables[2], 'films').split('\n');
		expect(out.slice(25, 28)).toEqual(['> | Arrival | true |', '>', '> ^films']);
		expect(scanMarkdown(out.join('\n')).tables[2].id).toBe('films');
	});
});

describe('titre renommé', () => {
	const NOTE2 = [
		'# Lectures',
		'## Romans',
		'| titre | auteur |',
		'| --- | --- |',
		'| Dune | Herbert |',
		'## Films',
		'| titre | vu |',
		'| --- | --- |',
		'```csv',
		'titre,auteur',
		'X,Y',
		'```'
	].join('\n');

	it('retrouve la table par son en-tête, au même niveau de titres', () => {
		const scan = scanMarkdown(NOTE2);
		expect(relocateBlock(scan, 'tables', ['titre', 'auteur'], 2, 'Livres')).toBe('Romans');
		expect(relocateBlock(scan, 'tables', ['Titre', 'VU'], 2, 'Cinéma')).toBe(null);
		expect(relocateBlock(scan, 'blocks', ['titre', 'auteur'], 2, 'Livres')).toBe('Films');
	});

	it('refuse un niveau de titres différent ou un en-tête ambigu', () => {
		const scan = scanMarkdown(NOTE2);
		expect(relocateBlock(scan, 'tables', ['titre', 'auteur'], 1, 'Livres')).toBe(null);
		expect(relocateBlock(scanMarkdown(NOTE2 + '\n## Autres\n| titre | auteur |\n| --- | --- |'), 'tables', ['titre', 'auteur'], 2, 'Livres')).toBe(null);
	});

	it('se rabat sur le ^id quand le titre ne désigne pas la table', () => {
		const scan = scanMarkdown('## A\n| x |\n| --- |\n\n| y |\n| --- |\n\n^deux');
		expect(relocateBlock(scan, 'tables', ['y'], 1, 'B')).toBe('^deux');
	});
});

describe('lecture', () => {
	it('lit la table', () => {
		const t = sourceFor('Livres').table;
		expect(t.rows).toEqual([
			['titre', 'auteur', 'note'],
			['Dune', 'Frank Herbert', '4,5'],
			['[[Fondation|Fondation (roman)]]', 'Asimov', ''],
			['Ubik', 'Philip K. Dick']
		]);
		expect(t.decimalComma).toBe(true);
	});

	it('une table vide est une source sans ligne', () => {
		expect(sourceFor('Vide').table.rows).toEqual([['titre', 'lu']]);
	});
});

describe('écriture', () => {
	it('réécrit seulement la ligne modifiée, en échappant les |', () => {
		const out = lines('Livres', t => editRow(t, 2, { auteur: 'Isaac | Asimov' }));
		expect(out[10]).toBe('| [[Fondation\\|Fondation (roman)]] | Isaac \\| Asimov |  |');
		expect(out[9]).toBe('| Dune  | Frank Herbert | 4,5 |');
		expect(out[8]).toBe('|:------|--------|-----:|');
		expect(out[13]).toBe('^livres');
	});

	it('écrit un saut de ligne en <br>', () => {
		expect(lines('Livres', t => editRow(t, 1, { note: 'a\nb' }))[9]).toBe('| Dune | Frank Herbert | a<br>b |');
	});

	it('ajoute une colonne à l\'en-tête et à l\'alignement', () => {
		const out = lines('Livres', t => editRow(t, 3, { annee: 1969 }));
		expect(out.slice(7, 9)).toEqual(['| titre | auteur | note | annee |', '| :------ | -------- | -----: | --- |']);
		expect(out[11]).toBe('| Ubik | Philip K. Dick |  | 1969 |');
		expect(out[9]).toBe('| Dune  | Frank Herbert | 4,5 |');
	});

	it('ajoute et supprime des lignes', () => {
		const out = lines('Livres', t => {
			t.rows.splice(1, 1);
			t.rows.push(frontmatterToRow(t, { titre: 'Solaris', note: 5 }));
		});
		expect(out.slice(7, 14)).toEqual([
			'| titre | auteur | note |',
			'|:------|--------|-----:|',
			'| [[Fondation\\|Fondation (roman)]] | Asimov | |',
			'| Ubik | Philip K. Dick |',
			'| Solaris |  | 5 |',
			'',
			'^livres'
		]);
	});

	it('remplit une table vide', () => {
		const out = lines('Vide', t => t.rows.push(frontmatterToRow(t, { titre: 'Dune', lu: true })));
		expect(out.slice(17, 21)).toEqual(['titre | lu', '--- | ---', '| Dune | true |', '']);
	});

	it('écrit dans un callout', () => {
		const out = lines('Callout', t => {
			editRow(t, 1, { vu: false });
			t.rows.push(frontmatterToRow(t, { titre: 'Dune', vu: true }));
		});
		expect(out.slice(22, 27)).toEqual(['> [!note] Films', '> | titre | vu |', '> | --- | --- |', '> | Arrival | false |', '> | Dune | true |']);
	});

	it('garde les CRLF', () => {
		const src = sourceFor('Livres', NOTE.replace(/\n/g, '\r\n'));
		src.table.rows.splice(1, 1);
		expect(src.write(src.table).replace(/\r\n/g, '').includes('\n')).toBe(false);
	});
});
