import { CsvTable, headerNames } from './csv';
import type { CsvBlock, MarkdownScan } from './markdown';

export interface MarkdownTableSource {
	table: CsvTable;
	write(t: CsvTable): string;
}

const DELIMITER_CELL_RE = /^:?-+:?$/;

export function quotePrefix(line: string): string {
	return /^(?:[ \t]*>[ \t]?)*/.exec(line)![0];
}

export function quoteDepth(line: string): number {
	return (quotePrefix(line).match(/>/g) ?? []).length;
}

function skipCode(s: string, i: number): number {
	const run = /^`+/.exec(s.slice(i))![0];
	const j = s.indexOf(run, i + run.length);
	return j < 0 ? i + run.length - 1 : j + run.length - 1;
}

function skipLink(s: string, i: number): number {
	const j = s.indexOf(']]', i + 2);
	return j < 0 ? i + 1 : j + 1;
}

export function pipeSegments(s: string): { start: number; end: number }[] {
	const out: { start: number; end: number }[] = [];
	let from = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '\\') i++;
		else if (c === '`') i = skipCode(s, i);
		else if (c === '[' && s[i + 1] === '[') i = skipLink(s, i);
		else if (c === '|') {
			out.push({ start: from, end: i });
			from = i + 1;
		}
	}
	out.push({ start: from, end: s.length });
	return out.map(({ start, end }) => {
		while (start < end && /\s/.test(s[start])) start++;
		while (end > start && /\s/.test(s[end - 1])) end--;
		return { start, end };
	});
}

function unescapePipes(s: string): string {
	return s.replace(/\\\|/g, '|');
}

function rowBody(line: string): string {
	return line.slice(quotePrefix(line).length);
}

function rawCells(line: string): string[] {
	const body = rowBody(line).trim();
	const segs = pipeSegments(body);
	if (body.startsWith('|')) segs.shift();
	if (body.endsWith('|') && !body.endsWith('\\|') && segs.length > 0) segs.pop();
	return segs.map(s => body.slice(s.start, s.end));
}

export function tableCells(line: string): string[] {
	return rawCells(line).map(unescapePipes);
}

export function isTableDelimiter(line: string): boolean {
	const body = rowBody(line);
	if (!body.includes('-')) return false;
	const cells = rawCells(line);
	return cells.length > 0 && cells.every(c => DELIMITER_CELL_RE.test(c));
}

function isRow(line: string, depth: number): boolean {
	if (quoteDepth(line) !== depth) return false;
	const body = rowBody(line);
	return body.trim() !== '' && body.includes('|');
}

export function isTableStart(lines: string[], i: number): boolean {
	const line = lines[i] ?? '';
	const next = lines[i + 1];
	if (next === undefined) return false;
	const depth = quoteDepth(line);
	if (!isRow(line, depth) || quoteDepth(next) !== depth) return false;
	if (/^ {4,}|^\t/.test(rowBody(line))) return false;
	if (!isTableDelimiter(next)) return false;
	return rawCells(line).length === rawCells(next).length;
}

export function tableEnd(lines: string[], start: number): number {
	const depth = quoteDepth(lines[start]);
	let end = start + 1;
	while (end + 1 < lines.length && isRow(lines[end + 1], depth)) end++;
	return end;
}

function cellText(value: string): string {
	const s = value.replace(/\r?\n/g, '<br>').trim();
	let out = '';
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '\\' && s[i + 1] === '|') {
			out += '\\|';
			i++;
		} else out += s[i] === '|' ? '\\|' : s[i];
	}
	return out;
}

function rowLine(lead: string, cells: string[]): string {
	return `${lead}| ${cells.map(cellText).join(' | ')} |`;
}

export function readMarkdownTable(lines: string[], block: CsvBlock, eol = '\n'): CsvTable {
	const header = tableCells(lines[block.start]);
	const body = lines.slice(block.start + 2, block.end + 1).map(tableCells);
	return {
		bom: '',
		delimiter: '|',
		rows: [header, ...body],
		decimalComma: body.some(r => r.some(f => /^\s*-?\d+,\d+\s*$/.test(f))),
		eol,
		trailing: false
	};
}

export function reconcile(original: string[][], rows: string[][], count: number): { target: Map<number, string[]>; fresh: string[][] } {
	const index = new Map(original.slice(1).map((r, i) => [r, i]));
	const target = new Map<number, string[]>();
	const fresh: string[][] = [];
	const body = rows.slice(1);
	body.forEach(r => {
		const i = index.get(r);
		if (i !== undefined) target.set(i, r);
	});
	body.forEach((r, k) => {
		if (index.has(r)) return;
		if (k < count && !target.has(k)) target.set(k, r);
		else fresh.push(r);
	});
	return { target, fresh };
}

function pad(row: string[], width: number): string[] {
	return row.length >= width ? row : row.concat(Array<string>(width - row.length).fill(''));
}

export function markdownTableSource(scan: MarkdownScan, block: CsvBlock): MarkdownTableSource {
	const table = readMarkdownTable(scan.lines, block, scan.eol);
	const original = table.rows.slice();
	const width0 = original[0].length;
	const count = original.length - 1;
	const headerLine = scan.lines[block.start];
	const lead = quotePrefix(headerLine) + /^[ \t]*/.exec(rowBody(headerLine))![0];
	return {
		table,
		write(t: CsvTable): string {
			const width = headerNames(t.rows[0]).length;
			const out: string[] = [];
			if (width > width0) {
				out.push(rowLine(lead, t.rows[0]));
				const delim = rawCells(scan.lines[block.start + 1]);
				out.push(`${lead}| ${delim.concat(Array<string>(width - delim.length).fill('---')).join(' | ')} |`);
			} else {
				out.push(headerLine, scan.lines[block.start + 1]);
			}
			const { target, fresh } = reconcile(original, t.rows, count);
			for (let i = 0; i < count; i++) {
				const row = target.get(i);
				if (!row) continue;
				out.push(row === original[i + 1] ? scan.lines[block.start + 2 + i] : rowLine(lead, pad(row, width)));
			}
			for (const r of fresh) out.push(rowLine(lead, pad(r, width)));
			const lines = scan.lines.slice();
			lines.splice(block.start, block.end - block.start + 1, ...out);
			return lines.join(scan.eol);
		}
	};
}
