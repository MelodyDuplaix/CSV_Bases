import { describe, expect, it } from 'vitest';
import { matchesPath, referencesOf, replaceReference, setCsvKey, setYamlKey, splitReference, withSubpath } from '../src/links';
import { optionsKey, parseSourceOptions } from '../src/options';

describe('références csv:', () => {
	it('découpe un lien ou un chemin', () => {
		expect(splitReference('[[livres.csv]]')).toEqual({ linkpath: 'livres.csv', subpath: '', wiki: true });
		expect(splitReference('[[Notes/Lectures#^films|Films]]')).toEqual({ linkpath: 'Notes/Lectures', subpath: '^films', wiki: true });
		expect(splitReference('Dossier/livres.csv')).toEqual({ linkpath: 'Dossier/livres.csv', subpath: '', wiki: false });
		expect(splitReference('Ma note#Section')).toEqual({ linkpath: 'Ma note', subpath: 'Section', wiki: false });
	});

	it('reconnaît l\'ancien chemin d\'un fichier', () => {
		expect(matchesPath('livres.csv', 'Data/livres.csv')).toBe(true);
		expect(matchesPath('Data/livres.csv', 'Data/livres.csv')).toBe(true);
		expect(matchesPath('Lectures', 'Notes/Lectures.md')).toBe(true);
		expect(matchesPath('vres.csv', 'Data/livres.csv')).toBe(false);
		expect(matchesPath('autres.csv', 'Data/livres.csv')).toBe(false);
	});

	it('remplace une référence sans toucher au reste', () => {
		const yaml = 'csv: "[[livres.csv]]"\nfilters:\n  and:\n    - titre != "[[livres.csv]] bis"\n';
		expect(replaceReference(yaml, '[[livres.csv]]', '[[Data/livres-2.csv]]'))
			.toBe('csv: "[[Data/livres-2.csv]]"\nfilters:\n  and:\n    - titre != "[[livres.csv]] bis"\n');
		expect(replaceReference('csv: Data/livres.csv\nviews: []', 'Data/livres.csv', 'Archives/livres.csv'))
			.toBe('csv: Archives/livres.csv\nviews: []');
		expect(replaceReference('csv:\n  - "[[a.csv]]"\n  - "[[b.csv]]"', '[[b.csv]]', '[[c.csv]]'))
			.toBe('csv:\n  - "[[a.csv]]"\n  - "[[c.csv]]"');
		expect(replaceReference('csv: autres-livres.csv', 'livres.csv', 'x.csv')).toBe('csv: autres-livres.csv');
	});

	it('lit une ou plusieurs références', () => {
		expect(referencesOf('[[a.csv]]')).toEqual(['[[a.csv]]']);
		expect(referencesOf([' a.csv ', '', 3, 'b.csv'])).toEqual(['a.csv', 'b.csv']);
		expect(referencesOf(null)).toEqual([]);
	});
});

describe('csvOptions', () => {
	it('sans clé, rien n\'est déclaré', () => {
		expect(parseSourceOptions(undefined).declared).toBe(false);
	});

	it('lit l\'identifiant, le séparateur et les types', () => {
		const p = parseSourceOptions({ id: 'isbn', listSeparator: ' | ', types: { Genres: 'liste', Lu: 'date' } });
		expect(p.declared).toBe(true);
		expect(p.warnings).toEqual([]);
		expect(p.options).toEqual({ id: 'isbn', listSeparator: ' | ', types: { genres: 'list', lu: 'date' } });
	});

	it('signale les valeurs invalides', () => {
		const p = parseSourceOptions({ id: 3, types: { a: 'couleur' } });
		expect(p.warnings).toHaveLength(2);
		expect(parseSourceOptions('texte').warnings).toHaveLength(1);
	});

	it('donne la même clé quel que soit l\'ordre des types', () => {
		const a = parseSourceOptions({ types: { a: 'text', b: 'list' } }).options;
		const b = parseSourceOptions({ types: { b: 'list', a: 'text' } }).options;
		expect(optionsKey(a)).toBe(optionsKey(b));
	});
});

describe('withSubpath', () => {
	it('change le titre en gardant le style du lien', () => {
		expect(withSubpath('[[Note#Livres]]', 'Romans')).toBe('[[Note#Romans]]');
		expect(withSubpath('[[Dossier/Note#Livres|mes livres]]', 'Romans')).toBe('[[Dossier/Note#Romans|mes livres]]');
		expect(withSubpath('Dossier/Note.md#Livres', '^tab')).toBe('Dossier/Note.md#^tab');
		expect(withSubpath('[[Note]]', 'Romans')).toBe('[[Note#Romans]]');
	});
});

describe('setCsvKey', () => {
	const YAML = 'csv: "valise.csv"\ncsvOptions:\n  types:\n    tags: list\nviews:\n  - type: table';

	it('remplace la valeur existante sans toucher au reste', () => {
		expect(setCsvKey(YAML, '[[valise.csv]]')).toBe('csv: "[[valise.csv]]"\ncsvOptions:\n  types:\n    tags: list\nviews:\n  - type: table');
	});

	it('remplace une liste par une liste', () => {
		const list = 'views: []\ncsv:\n  - "[[a.csv]]"\n  - "[[b.csv]]"\nformulas: {}';
		expect(setCsvKey(list, ['[[a.csv]]', '[[c.csv]]'])).toBe('csv:\n  - "[[a.csv]]"\n  - "[[c.csv]]"\nviews: []\nformulas: {}');
	});

	it('place csvOptions après csv, ou à la place de l\'ancienne', () => {
		const opts = ['csvOptions:', '  listFormat: pipe'];
		expect(setYamlKey('csv: "a.csv"\nviews: []', 'csvOptions', opts)).toBe('csv: "a.csv"\ncsvOptions:\n  listFormat: pipe\nviews: []');
		expect(setYamlKey(YAML, 'csvOptions', opts)).toBe('csv: "valise.csv"\ncsvOptions:\n  listFormat: pipe\nviews:\n  - type: table');
		expect(setYamlKey(YAML, 'csvOptions', null)).toBe('csv: "valise.csv"\nviews:\n  - type: table');
	});

	it('ajoute ou retire la clé', () => {
		expect(setCsvKey('views: []', '[[a.csv]]')).toBe('csv: "[[a.csv]]"\nviews: []');
		expect(setCsvKey(YAML, null)).toBe('csvOptions:\n  types:\n    tags: list\nviews:\n  - type: table');
	});

	it('ne confond pas csvOptions avec csv', () => {
		expect(setCsvKey('csvOptions:\n  id: x', 'a.csv')).toBe('csv: "a.csv"\ncsvOptions:\n  id: x');
	});
});
