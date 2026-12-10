import { headerNames, readTable } from './csv';
import { isTableStart, quoteDepth, quotePrefix, readMarkdownTable, tableEnd } from './table';

export type BlockKind = 'blocks' | 'tables';

export interface CsvBlock {
	start: number;
	end: number;
	headings: string[];
	id: string | null;
}

export interface MarkdownScan {
	eol: string;
	lines: string[];
	blocks: CsvBlock[];
	tables: CsvBlock[];
}

interface OpenFence {
	char: string;
	len: number;
	block: CsvBlock & { lang: string };
}

const ID_RE = /^\^([A-Za-z0-9-]+)\s*$/;

function frontmatterEnd(lines: string[]): number {
	if (lines[0]?.trimEnd() !== '---') return 0;
	for (let i = 1; i < lines.length; i++) {
		if (/^(---|\.\.\.)\s*$/.test(lines[i])) return i + 1;
	}
	return 0;
}

function idAfter(lines: string[], end: number): string | null {
	const depth = quoteDepth(lines[end]);
	const body = (j: number) => {
		const line = lines[j] ?? '';
		return quoteDepth(line) === depth ? line.slice(quotePrefix(line).length) : null;
	};
	let j = end + 1;
	if (body(j)?.trim() === '') j++;
	const m = body(j)?.match(ID_RE);
	return m ? m[1] : null;
}

export function scanMarkdown(text: string, lang = 'csv'): MarkdownScan {
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const lines = text.split(/\r?\n/);
	const blocks: (CsvBlock & { lang: string })[] = [];
	const tables: CsvBlock[] = [];
	const stack: { level: number; text: string }[] = [];
	let fence: OpenFence | null = null;
	for (let i = frontmatterEnd(lines); i < lines.length; i++) {
		const line = lines[i];
		if (fence) {
			const close = line.match(/^\s*(`{3,}|~{3,})\s*$/);
			if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
				fence.block.end = i;
				fence = null;
			}
			continue;
		}
		const open = line.match(/^\s*(`{3,}|~{3,})\s*([^\s`]*)/);
		if (open) {
			const block = { lang: open[2].toLowerCase(), start: i, end: -1, headings: stack.map(h => h.text), id: null };
			blocks.push(block);
			fence = { char: open[1][0], len: open[1].length, block };
			continue;
		}
		if (isTableStart(lines, i)) {
			const end = tableEnd(lines, i);
			tables.push({ start: i, end, headings: stack.map(h => h.text), id: idAfter(lines, end) });
			i = end;
			continue;
		}
		const h = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
		if (h) {
			const level = h[1].length;
			while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
			stack.push({ level, text: h[2].trim() });
		}
	}
	const csvBlocks: CsvBlock[] = blocks
		.filter(b => b.lang === lang && b.end > b.start)
		.map(({ start, end, headings }) => {
			const m = (lines[end + 1] ?? '').match(ID_RE);
			return { start, end, headings, id: m ? m[1] : null };
		});
	return { eol, lines, blocks: csvBlocks, tables };
}

export function findBlock(scan: MarkdownScan, selector: string, kind: BlockKind = 'blocks'): CsvBlock | null {
	const blocks = scan[kind];
	if (!selector) return blocks[0] ?? null;
	if (selector.startsWith('^')) return blocks.find(b => b.id === selector.slice(1)) ?? null;
	const parts = selector.split('#').filter(Boolean);
	const target = (parts[parts.length - 1] ?? '').trim().toLowerCase();
	return blocks.find(b => b.headings.some(h => h.toLowerCase() === target)) ?? null;
}

export function resolveBlock(scan: MarkdownScan, selector: string): { kind: BlockKind; block: CsvBlock } | null {
	for (const kind of ['blocks', 'tables'] as const) {
		const block = findBlock(scan, selector, kind);
		if (block) return { kind, block };
	}
	return null;
}

export function blockHeader(scan: MarkdownScan, kind: BlockKind, block: CsvBlock): string[] {
	const t = kind === 'tables' ? readMarkdownTable(scan.lines, block) : readTable(blockContent(scan, block));
	return t.rows.length ? headerNames(t.rows[0]) : [];
}

export function relocateBlock(scan: MarkdownScan, kind: BlockKind, header: string[], depth: number, old: string): string | null {
	const signature = JSON.stringify(header.map(h => h.toLowerCase()));
	const matches = scan[kind].filter(b =>
		b.headings.length === depth && JSON.stringify(blockHeader(scan, kind, b).map(h => h.toLowerCase())) === signature);
	if (matches.length !== 1) return null;
	const block = matches[0];
	const candidates = [block.headings[block.headings.length - 1], block.id ? '^' + block.id : undefined];
	for (const candidate of candidates) {
		if (candidate && candidate !== old && resolveBlock(scan, candidate)?.block === block) return candidate;
	}
	return null;
}

export function blockContent(scan: MarkdownScan, block: CsvBlock): string {
	return scan.lines.slice(block.start + 1, block.end).join('\n');
}

export function replaceBlockContent(scan: MarkdownScan, block: CsvBlock, csv: string): string {
	const lines = scan.lines.slice();
	const body = csv.replace(/\r?\n$/, '').split(/\r?\n/);
	lines.splice(block.start + 1, block.end - block.start - 1, ...body);
	return lines.join(scan.eol);
}

export function insertBlockId(scan: MarkdownScan, block: CsvBlock, id: string): string {
	const lines = scan.lines.slice();
	lines.splice(block.end + 1, 0, '^' + id);
	return lines.join(scan.eol);
}

export function insertTrailingId(scan: MarkdownScan, block: CsvBlock, id: string): string {
	const lines = scan.lines.slice();
	const prefix = quotePrefix(lines[block.start]);
	lines.splice(block.end + 1, 0, prefix.trimEnd(), prefix + '^' + id);
	return lines.join(scan.eol);
}

export function newBlockId(): string {
	return 'csv-' + Math.random().toString(36).slice(2, 8);
}
