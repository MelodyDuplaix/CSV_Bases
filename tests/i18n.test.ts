import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage, t } from '../src/i18n';

describe('i18n', () => {
	afterEach(() => setLanguage('en'));

	it('uses English by default and for unknown languages', () => {
		expect(t('modal.save')).toBe('Save');
		setLanguage('de');
		expect(t('modal.save')).toBe('Save');
	});

	it('uses French for fr and regional variants', () => {
		setLanguage('fr');
		expect(t('modal.save')).toBe('Enregistrer');
		setLanguage('fr-CA');
		expect(t('row.untitled')).toBe('Sans titre');
	});

	it('fills placeholders and keeps unknown ones', () => {
		expect(t('notice.rowAdded', { name: 'Dune' })).toBe('row “Dune” added.');
		expect(t('notice.rowAdded')).toBe('row “{name}” added.');
		setLanguage('fr');
		expect(t('settings.sourceDesc', { rows: 3, columns: 2, delimiter: ';' })).toBe('3 ligne(s) · 2 colonne(s) · séparateur « ; »');
	});
});
