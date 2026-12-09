import { describe, expect, it } from 'vitest';
import { blockContent, findBlock, insertBlockId, replaceBlockContent, scanMarkdown } from '../src/markdown';

const NOTE = [
	'# Note',
	'',
	'## Séries',
	'',
	'```csv',
	'titre,vu',
	'Severance,true',
	'```',
	'',
	'```js',
	'const x = "```csv";',
	'```',
	'',
	'## Films',
	'',
	'~~~csv',
	'titre;note',
	'Arrival;5',
	'~~~',
	'^films',
	'',
	'Fin.',
	''
].join('\n');

describe('scanMarkdown', () => {
	it('trouve uniquement les blocs csv', () => {
		const scan = scanMarkdown(NOTE);
		expect(scan.blocks).toHaveLength(2);
		expect(scan.blocks[0].headings).toEqual(['Note', 'Séries']);
		expect(scan.blocks[1].id).toBe('films');
	});

	it('résout les sélecteurs', () => {
		const scan = scanMarkdown(NOTE);
		expect(findBlock(scan, '')?.start).toBe(4);
		expect(findBlock(scan, 'Séries')?.start).toBe(4);
		expect(findBlock(scan, 'Note#Films')?.start).toBe(15);
		expect(findBlock(scan, '^films')?.start).toBe(15);
		expect(findBlock(scan, '^absent')).toBeNull();
	});

	it('remplace le contenu d\'un bloc sans toucher au reste', () => {
		const scan = scanMarkdown(NOTE);
		const block = findBlock(scan, '^films')!;
		expect(blockContent(scan, block)).toBe('titre;note\nArrival;5');
		const out = replaceBlockContent(scan, block, 'titre;note\nArrival;5\nDune;4\n');
		expect(out).toContain('Arrival;5\nDune;4\n~~~\n^films');
		expect(out.endsWith('Fin.\n')).toBe(true);
	});

	it('ajoute un identifiant sous un bloc', () => {
		const scan = scanMarkdown(NOTE);
		const out = insertBlockId(scan, scan.blocks[0], 'csv-abc');
		expect(findBlock(scanMarkdown(out), '^csv-abc')?.start).toBe(4);
	});

	it('conserve les fins de ligne Windows', () => {
		const crlf = NOTE.replace(/\n/g, '\r\n');
		const scan = scanMarkdown(crlf);
		const out = replaceBlockContent(scan, scan.blocks[0], 'titre,vu\nX,false');
		expect(out.includes('\r\n')).toBe(true);
		expect(out.replace(/\r\n/g, '').includes('\n')).toBe(false);
	});
});

describe('scanMarkdown pour une autre langue', () => {
	it('repère les blocs base', () => {
		const scan = scanMarkdown('# A\n\n```base\ncsv: x.csv\n```\n\n```csv\na\n```\n', 'base');
		expect(scan.blocks).toHaveLength(1);
		expect(blockContent(scan, scan.blocks[0])).toBe('csv: x.csv');
	});
});
