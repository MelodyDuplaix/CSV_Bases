export type CellValue = string | number | boolean | string[] | null;
export type Frontmatter = Record<string, unknown>;
export type DecimalSeparator = 'auto' | '.' | ',';
export type ColumnType = 'text' | 'number' | 'checkbox' | 'date' | 'datetime' | 'list';

export interface CsvOptions {
	detectTypes: boolean;
	decimalSeparator: DecimalSeparator;
	listSeparator: string;
	types?: Record<string, ColumnType>;
}

export interface CsvTable {
	bom: string;
	delimiter: string;
	rows: string[][];
	decimalComma: boolean;
	eol: string;
	trailing: boolean;
}

export const DEFAULT_CSV_OPTIONS: CsvOptions = {
	detectTypes: true,
	decimalSeparator: 'auto',
	listSeparator: ', '
};

const DELIMITERS = [',', ';', '\t'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const LIST_WIDGETS = new Set(['multitext', 'tags', 'aliases']);
const TYPE_ALIASES: Record<string, ColumnType> = {
	text: 'text',
	texte: 'text',
	number: 'number',
	nombre: 'number',
	checkbox: 'checkbox',
	boolean: 'checkbox',
	booleen: 'checkbox',
	'booléen': 'checkbox',
	date: 'date',
	datetime: 'datetime',
	list: 'list',
	liste: 'list',
	multitext: 'list',
	tags: 'list'
};

export function detectDelimiter(text: string): string {
	const counts = new Map<string, number>(DELIMITERS.map(d => [d, 0]));
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			if (quoted && text[i + 1] === '"') i++;
			else quoted = !quoted;
		} else if (!quoted && (c === '\n' || c === '\r')) break;
		else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
	}
	return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

export function parseCsv(text: string, delimiter: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else quoted = false;
			} else field += c;
		} else if (c === '"') quoted = true;
		else if (c === delimiter) {
			row.push(field);
			field = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += c;
	}
	if (field !== '' || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter(r => r.some(v => v.trim() !== ''));
}

export function readTable(text: string): CsvTable {
	const bom = text.startsWith('﻿') ? '﻿' : '';
	const body = bom ? text.slice(1) : text;
	const delimiter = detectDelimiter(body);
	const rows = parseCsv(body, delimiter);
	const decimalComma = rows.slice(1).some(r => r.some(f => /^\s*-?\d+,\d+\s*$/.test(f)));
	return {
		bom,
		delimiter,
		rows,
		decimalComma,
		eol: body.includes('\r\n') ? '\r\n' : '\n',
		trailing: /\r?\n$/.test(body)
	};
}

export function quoteField(field: string, delimiter: string): string {
	const needsQuotes = /["\r\n]/.test(field) || field.includes(delimiter) || field !== field.trim();
	return needsQuotes ? '"' + field.replace(/"/g, '""') + '"' : field;
}

export function writeTable(t: CsvTable): string {
	const width = Math.max(...t.rows.map(r => r.length));
	const lines = t.rows.map(r => r
		.concat(Array<string>(width - r.length).fill(''))
		.map(f => quoteField(f, t.delimiter))
		.join(t.delimiter));
	return t.bom + lines.join(t.eol) + (t.trailing ? t.eol : '');
}

export function headerNames(row: string[]): string[] {
	const seen = new Set<string>();
	return row.map((h, i) => {
		const base = h.trim() || `col${i + 1}`;
		let name = base;
		let n = 2;
		while (seen.has(name.toLowerCase())) name = `${base} ${n++}`;
		seen.add(name.toLowerCase());
		return name;
	});
}

export function columnType(value: unknown): ColumnType | null {
	if (typeof value !== 'string') return null;
	return TYPE_ALIASES[value.trim().toLowerCase()] ?? null;
}

export function isSafeNumber(t: string): boolean {
	if (!/^-?\d+([.,]\d+)?$/.test(t)) return false;
	if (/^-?0\d/.test(t)) return false;
	return t.replace(/[-.,]/g, '').length <= 15;
}

export function typed(raw: string, opts: CsvOptions = DEFAULT_CSV_OPTIONS): CellValue {
	const t = raw.trim();
	if (t === '') return null;
	if (!opts.detectTypes) return t;
	if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
	if (isSafeNumber(t)) return Number(t.replace(',', '.'));
	return t;
}

export function typedCell(raw: string, type: ColumnType | undefined, opts: CsvOptions = DEFAULT_CSV_OPTIONS): CellValue {
	if (!type) return typed(raw, opts);
	const t = raw.trim();
	if (t === '') return null;
	switch (type) {
		case 'number': {
			const n = Number(t.replace(',', '.'));
			return /^-?\d+([.,]\d+)?$/.test(t) && Number.isFinite(n) ? n : t;
		}
		case 'checkbox':
			if (/^(true|vrai|oui|yes|x|1)$/i.test(t)) return true;
			if (/^(false|faux|non|no|0)$/i.test(t)) return false;
			return t;
		case 'list':
			return splitList(t, opts.listSeparator);
		default:
			return t;
	}
}

export function typeOf(opts: CsvOptions, column: string): ColumnType | undefined {
	return opts.types?.[column.toLowerCase()];
}

export function formatValue(v: unknown, t: CsvTable, opts: CsvOptions = DEFAULT_CSV_OPTIONS): string {
	if (v === null || v === undefined) return '';
	if (Array.isArray(v)) return v.map(x => formatValue(x, t, opts)).join(opts.listSeparator);
	if (typeof v === 'number') {
		const sep = opts.decimalSeparator === 'auto' ? (t.decimalComma ? ',' : '.') : opts.decimalSeparator;
		return sep === ',' ? String(v).replace('.', ',') : String(v);
	}
	if (typeof v === 'boolean') return v ? 'true' : 'false';
	if (typeof v === 'string') return v;
	return JSON.stringify(v) ?? '';
}

export function widgetOfType(type: ColumnType): string {
	return type === 'list' ? 'multitext' : type;
}

export function widgetFor(values: unknown[]): string {
	const present = values.filter(v => v !== null && v !== undefined);
	if (present.length === 0) return 'text';
	if (present.every(v => typeof v === 'number')) return 'number';
	if (present.every(v => typeof v === 'boolean')) return 'checkbox';
	if (present.every(v => Array.isArray(v))) return 'multitext';
	if (present.every(v => typeof v === 'string' && DATE_RE.test(v))) return 'date';
	if (present.every(v => typeof v === 'string' && (DATETIME_RE.test(v) || DATE_RE.test(v)))) return 'datetime';
	return 'text';
}

export function cellText(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return JSON.stringify(value) ?? '';
}

export function isListWidget(widget: string): boolean {
	return LIST_WIDGETS.has(widget);
}

export function splitList(value: unknown, separator: string): string[] {
	if (value === null || value === undefined) return [];
	if (Array.isArray(value)) return value.map(v => cellText(v).trim()).filter(Boolean);
	const sep = separator.trim() || ',';
	return cellText(value).split(sep).map(s => s.trim()).filter(Boolean);
}

export function plainLinks(s: string): string {
	return s
		.replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
		.replace(/!?\[\[([^\]]*)\]\]/g, (_, target: string) => target.split('#')[0].split('/').pop() || target)
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
}

export function rowKey(s: string): string {
	return sanitize(plainLinks(s));
}

export function sanitize(s: string): string {
	return s.replace(/[\\/:*?"<>|#^[\]]/g, '-').trim();
}

export function findKey(obj: Frontmatter, name: string): string | undefined {
	const low = name.toLowerCase();
	return Object.keys(obj).find(k => k.toLowerCase() === low);
}

export function rowToFrontmatter(header: string[], cells: string[], opts: CsvOptions = DEFAULT_CSV_OPTIONS): Frontmatter {
	const fm: Frontmatter = {};
	header.forEach((h, j) => {
		fm[h] = typedCell(cells[j] ?? '', typeOf(opts, h), opts);
	});
	return fm;
}

export function addMissingColumns(t: CsvTable, fm: Frontmatter, allowNew: boolean): { added: string[]; ignored: string[] } {
	const header = t.rows[0];
	const names = headerNames(header);
	const added: string[] = [];
	const ignored: string[] = [];
	for (const k of Object.keys(fm)) {
		if (names.some(n => n.toLowerCase() === k.toLowerCase())) continue;
		if (fm[k] === null || fm[k] === undefined) continue;
		if (!allowNew) {
			ignored.push(k);
			continue;
		}
		header.push(k);
		names.push(k);
		added.push(k);
	}
	return { added, ignored };
}

export function frontmatterToRow(t: CsvTable, fm: Frontmatter, opts: CsvOptions = DEFAULT_CSV_OPTIONS, allowNew = true): string[] {
	addMissingColumns(t, fm, allowNew);
	return headerNames(t.rows[0]).map(n => {
		const k = findKey(fm, n);
		return formatValue(k === undefined ? null : fm[k], t, opts);
	});
}

function valueOf(fm: Frontmatter, name: string): string {
	const k = findKey(fm, name);
	const v = k === undefined ? null : fm[k];
	return JSON.stringify(v === undefined ? null : v);
}

export function applyRowChanges(
	t: CsvTable,
	index: number,
	before: Frontmatter,
	after: Frontmatter,
	opts: CsvOptions = DEFAULT_CSV_OPTIONS,
	allowNew = true
): { added: string[]; ignored: string[] } {
	const result = addMissingColumns(t, after, allowNew);
	const names = headerNames(t.rows[0]);
	const old = t.rows[index] ?? [];
	const cells = names.map((n, j) => {
		const raw = old[j] ?? '';
		if (valueOf(before, n) === valueOf(after, n)) return raw;
		const k = findKey(after, n);
		return formatValue(k === undefined ? null : after[k], t, opts);
	});
	t.rows[index] = cells.concat(old.slice(names.length));
	return result;
}

export function sameRow(a: Frontmatter, b: Frontmatter, columns: string[]): boolean {
	return columns.every(c => valueOf(a, c) === valueOf(b, c));
}

export function rowKeys(body: string[][], keyIndex = 0): { keys: string[]; keyed: boolean } {
	const keys = body.map(r => rowKey(r[keyIndex] ?? ''));
	const keyed = keys.every(k => k) && new Set(keys).size === keys.length;
	return { keys, keyed };
}
