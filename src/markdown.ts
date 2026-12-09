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
}

interface OpenFence {
	char: string;
	len: number;
	block: CsvBlock & { lang: string };
}

export function scanMarkdown(text: string, lang = 'csv'): MarkdownScan {
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const lines = text.split(/\r?\n/);
	const blocks: (CsvBlock & { lang: string })[] = [];
	const stack: { level: number; text: string }[] = [];
	let fence: OpenFence | null = null;
	for (let i = 0; i < lines.length; i++) {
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
			const m = (lines[end + 1] ?? '').match(/^\^([A-Za-z0-9-]+)\s*$/);
			return { start, end, headings, id: m ? m[1] : null };
		});
	return { eol, lines, blocks: csvBlocks };
}

export function findBlock(scan: MarkdownScan, selector: string): CsvBlock | null {
	if (!selector) return scan.blocks[0] ?? null;
	if (selector.startsWith('^')) return scan.blocks.find(b => b.id === selector.slice(1)) ?? null;
	const parts = selector.split('#').filter(Boolean);
	const target = (parts[parts.length - 1] ?? '').trim().toLowerCase();
	return scan.blocks.find(b => b.headings.some(h => h.toLowerCase() === target)) ?? null;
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

export function newBlockId(): string {
	return 'csv-' + Math.random().toString(36).slice(2, 8);
}
