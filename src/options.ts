import { ColumnType, columnType } from './csv';

export interface SourceOptions {
	id: string | null;
	listSeparator: string | null;
	types: Record<string, ColumnType>;
}

export interface ParsedOptions {
	declared: boolean;
	options: SourceOptions;
	key: string;
	warnings: string[];
}

export const NO_OPTIONS: SourceOptions = { id: null, listSeparator: null, types: {} };

export function optionsKey(o: SourceOptions): string {
	const types = Object.keys(o.types).sort().map(k => [k, o.types[k]]);
	return JSON.stringify([o.id, o.listSeparator, types]);
}

export function parseSourceOptions(raw: unknown): ParsedOptions {
	if (raw === undefined || raw === null) {
		return { declared: false, options: NO_OPTIONS, key: optionsKey(NO_OPTIONS), warnings: [] };
	}
	const warnings: string[] = [];
	const options: SourceOptions = { id: null, listSeparator: null, types: {} };
	if (typeof raw !== 'object' || Array.isArray(raw)) {
		warnings.push('csvOptions doit contenir des clés (id, listSeparator, types).');
	} else {
		const data = raw as Record<string, unknown>;
		if (typeof data.id === 'string' && data.id.trim()) options.id = data.id.trim();
		else if (data.id !== undefined && data.id !== null) warnings.push('csvOptions.id doit être un nom de colonne.');
		if (typeof data.listSeparator === 'string' && data.listSeparator !== '') options.listSeparator = data.listSeparator;
		else if (data.listSeparator !== undefined && data.listSeparator !== null) warnings.push('csvOptions.listSeparator doit être un texte non vide.');
		const types = data.types;
		if (types && typeof types === 'object' && !Array.isArray(types)) {
			for (const [col, value] of Object.entries(types as Record<string, unknown>)) {
				const type = columnType(value);
				if (type) options.types[col.toLowerCase()] = type;
				else warnings.push(`type inconnu pour la colonne « ${col} » : ${String(value)} (text, number, checkbox, date, datetime, list).`);
			}
		} else if (types !== undefined && types !== null) {
			warnings.push('csvOptions.types doit associer des colonnes à des types.');
		}
	}
	return { declared: true, options, key: optionsKey(options), warnings };
}
