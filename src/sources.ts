import { App, normalizePath, Notice, TFile } from 'obsidian';
import {
	CsvOptions,
	CsvTable,
	Frontmatter,
	frontmatterToRow,
	headerNames,
	readTable,
	rowKeys,
	rowToFrontmatter,
	sanitize,
	typed,
	widgetFor,
	writeTable
} from './csv';
import {
	CsvBlock,
	blockContent,
	findBlock,
	insertBlockId,
	newBlockId,
	replaceBlockContent,
	scanMarkdown
} from './markdown';
import {
	InternalQueryController,
	NewItemCallback,
	PropertyInfo,
	VirtualFile,
	createVirtualFile,
	createVirtualFolder
} from './internal';

export type SourceKind = 'file' | 'block';

export interface SourceMeta {
	id: string;
	kind: SourceKind;
	file: TFile;
	selector: string;
	label: string;
}

export interface Source extends SourceMeta {
	header: string[];
	columns: PropertyInfo[];
	delimiter: string;
	keyed: boolean;
	files: VirtualFile[];
}

export interface SourceItem {
	kind: SourceKind;
	file: TFile;
	index?: number;
	id?: string | null;
	heading?: string | null;
	selector?: string;
}

interface Extracted {
	csv: string;
	replace(csv: string): string;
}

export class SourceRegistry {
	private sources = new Map<string, Source>();
	private byPath = new Map<string, VirtualFile>();
	private watched = new Map<string, Set<string>>();
	private missing = new Set<string>();
	private pending = new Set<string>();
	private fmCache = new Map<string, { cells: string; fm: string }>();
	columns: Record<string, PropertyInfo> = {};

	constructor(
		private app: App,
		private options: () => CsvOptions,
		private onChanged: () => void
	) {}

	clear(): void {
		this.sources.clear();
		this.byPath.clear();
		this.watched.clear();
		this.missing.clear();
		this.pending.clear();
		this.fmCache.clear();
		this.columns = {};
	}

	listSources(): Source[] {
		return [...this.sources.values()];
	}

	getSource(id: string): Source | undefined {
		return this.sources.get(id);
	}

	resolveVirtual(linktext: unknown): VirtualFile | null {
		if (typeof linktext !== 'string') return null;
		const p = linktext.split('#')[0];
		return this.byPath.get(p) ?? this.byPath.get(p + '.md') ?? null;
	}

	async loadAll(): Promise<void> {
		for (const f of this.app.vault.getFiles()) {
			if (f.extension === 'csv') await this.loadCsv(f);
		}
		this.rebuildColumns();
	}

	async reloadAll(): Promise<void> {
		const blocks = [...this.sources.values()].filter(s => s.kind === 'block');
		for (const src of [...this.sources.values()]) if (src.kind === 'file') await this.loadCsv(src.file);
		for (const src of blocks) await this.loadBlock(src.file, src.selector);
		this.rebuildColumns();
	}

	private dropSource(id: string): void {
		const src = this.sources.get(id);
		if (!src) return;
		for (const vf of src.files) this.byPath.delete(vf.path);
		this.sources.delete(id);
	}

	rebuildColumns(): void {
		const cols: Record<string, PropertyInfo> = {};
		for (const src of this.sources.values()) {
			for (const col of src.columns) {
				const key = col.name.toLowerCase();
				if (!Object.hasOwn(cols, key)) cols[key] = col;
				else if (cols[key].widget !== col.widget) cols[key] = { name: cols[key].name, widget: 'text' };
			}
		}
		this.columns = cols;
	}

	private buildSource(meta: SourceMeta, csvText: string): Source | null {
		this.dropSource(meta.id);
		const t = readTable(csvText);
		if (t.rows.length === 0) return null;
		const opts = this.options();
		const header = headerNames(t.rows[0]);
		const body = t.rows.slice(1);
		const { keys, keyed } = rowKeys(body);
		const root = meta.kind === 'file'
			? meta.file.path
			: `${meta.file.path}/${sanitize(meta.selector.replace(/^\^/, '')) || 'csv'}`;
		const folder = createVirtualFolder(this.app.vault, root);
		const files = body.map((cells, index) => {
			const key = keyed ? keys[index] : `ligne-${index + 1}`;
			const row: Frontmatter = {};
			header.forEach((h, j) => {
				row[h] = typed(cells[j] ?? '', opts);
			});
			return createVirtualFile(this.app.vault, `${root}/${key}.md`, folder, meta.file, {
				source: meta.id,
				label: meta.label,
				index,
				keyed,
				header,
				row
			});
		});
		const columns = header.map(h => ({ name: h, widget: widgetFor(files.map(vf => vf.csvBases.row[h])) }));
		const src: Source = { ...meta, header, columns, delimiter: t.delimiter, keyed, files };
		this.sources.set(meta.id, src);
		for (const vf of files) this.byPath.set(vf.path, vf);
		return src;
	}

	async loadCsv(file: TFile): Promise<Source | null> {
		const text = await this.app.vault.cachedRead(file);
		return this.buildSource({ id: file.path, kind: 'file', file, selector: '', label: file.path }, text);
	}

	async loadBlock(file: TFile, selector: string): Promise<Source | null> {
		const id = `${file.path}#${selector}`;
		if (!this.watched.has(file.path)) this.watched.set(file.path, new Set());
		this.watched.get(file.path)!.add(id);
		const meta: SourceMeta = {
			id,
			kind: 'block',
			file,
			selector,
			label: selector ? `${file.path} › ${selector}` : `${file.path} › bloc CSV`
		};
		const ex = this.extract(meta, await this.app.vault.cachedRead(file));
		if (!ex) {
			this.dropSource(id);
			this.missing.add(id);
			return null;
		}
		this.missing.delete(id);
		return this.buildSource(meta, ex.csv);
	}

	async onFileChanged(file: TFile): Promise<boolean> {
		if (file.extension === 'csv') {
			await this.loadCsv(file);
		} else if (file.extension === 'md' && this.watched.has(file.path)) {
			for (const id of this.watched.get(file.path)!) {
				await this.loadBlock(file, id.slice(file.path.length + 1));
			}
		} else return false;
		this.rebuildColumns();
		return true;
	}

	onFileRemoved(path: string): boolean {
		let changed = false;
		if (this.sources.has(path)) {
			this.dropSource(path);
			changed = true;
		}
		const ids = this.watched.get(path);
		if (ids) {
			for (const id of ids) {
				this.dropSource(id);
				this.missing.delete(id);
			}
			this.watched.delete(path);
			changed = true;
		}
		if (changed) this.rebuildColumns();
		return changed;
	}

	parseReference(text: string, from: string): { file: TFile; subpath: string } | null {
		const link = text.match(/^\[\[([^\]|#]+)(#[^\]|]*)?(?:\|[^\]]*)?\]\]$/);
		let linkpath: string;
		let subpath = '';
		if (link) {
			linkpath = link[1].trim();
			subpath = (link[2] ?? '').slice(1).trim();
		} else {
			const i = text.indexOf('#');
			linkpath = (i < 0 ? text : text.slice(0, i)).trim();
			subpath = i < 0 ? '' : text.slice(i + 1).trim();
		}
		const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, from)
			?? this.app.vault.getFileByPath(normalizePath(linkpath));
		return file ? { file, subpath } : null;
	}

	references(controller: InternalQueryController): string[] | null {
		const query = controller.query;
		if (!query || !query.unrecognizedData) return null;
		const raw = query.unrecognizedData.csv;
		if (raw === undefined || raw === null) return null;
		const list = Array.isArray(raw) ? raw : [raw];
		return list.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim());
	}

	sourcesFor(controller: InternalQueryController): Source[] | null {
		const refs = this.references(controller);
		if (!refs) return null;
		const from = controller.sourcePath || '';
		const out: Source[] = [];
		for (const ref of refs) {
			const parsed = this.parseReference(ref, from);
			if (!parsed) continue;
			const { file, subpath } = parsed;
			if (file.extension === 'csv') {
				const src = this.sources.get(file.path);
				if (src) out.push(src);
			} else if (file.extension === 'md') {
				const id = `${file.path}#${subpath}`;
				const src = this.sources.get(id);
				if (src) out.push(src);
				else if (!this.missing.has(id) && !this.pending.has(id)) {
					this.pending.add(id);
					this.loadBlock(file, subpath)
						.catch(e => console.error('[csv-bases]', e))
						.finally(() => {
							this.pending.delete(id);
							this.rebuildColumns();
							this.onChanged();
						});
				}
			}
		}
		return out;
	}

	private extract(src: SourceMeta, text: string): Extracted | null {
		if (src.kind === 'file') return { csv: text, replace: csv => csv };
		const scan = scanMarkdown(text);
		const block = findBlock(scan, src.selector);
		if (!block) return null;
		return {
			csv: blockContent(scan, block),
			replace: csv => replaceBlockContent(scan, block, csv)
		};
	}

	private async edit(src: Source, change: (t: CsvTable) => void): Promise<void> {
		let error: Error | null = null;
		await this.app.vault.process(src.file, text => {
			const ex = this.extract(src, text);
			if (!ex) {
				error = new Error('bloc CSV introuvable');
				return text;
			}
			const t = readTable(ex.csv);
			if (t.rows.length === 0) {
				error = new Error('CSV vide ou sans en-tête');
				return text;
			}
			try {
				change(t);
			} catch (e) {
				error = e instanceof Error ? e : new Error(String(e));
				return text;
			}
			return ex.replace(writeTable(t));
		});
		if (error) {
			new Notice('CSV Bases : ' + (error as Error).message);
			throw error;
		}
	}

	private sourceOf(vf: VirtualFile): Source {
		const src = this.sources.get(vf.csvBases.source);
		if (!src) throw new Error('Source CSV introuvable : ' + vf.csvBases.source);
		return src;
	}

	private locateRow(t: CsvTable, vf: VirtualFile): number {
		const i = vf.csvBases.index + 1;
		if (!vf.csvBases.keyed) return i < t.rows.length ? i : -1;
		if (t.rows[i] && sanitize(t.rows[i][0] ?? '') === vf.basename) return i;
		return t.rows.findIndex((r, j) => j > 0 && sanitize(r[0] ?? '') === vf.basename);
	}

	async writeRow(vf: VirtualFile, fn: (fm: Frontmatter) => void): Promise<void> {
		const src = this.sourceOf(vf);
		const opts = this.options();
		const cacheKey = `${src.id}|${vf.csvBases.keyed ? vf.basename : vf.csvBases.index}`;
		await this.edit(src, t => {
			const idx = this.locateRow(t, vf);
			if (idx < 1) throw new Error(`ligne introuvable (${vf.basename})`);
			const cached = this.fmCache.get(cacheKey);
			const cells = JSON.stringify(t.rows[idx]);
			const fm: Frontmatter = cached && cached.cells === cells
				? JSON.parse(cached.fm)
				: rowToFrontmatter(headerNames(t.rows[0]), t.rows[idx], opts);
			fn(fm);
			t.rows[idx] = frontmatterToRow(t, fm, opts);
			this.fmCache.set(cacheKey, { cells: JSON.stringify(t.rows[idx]), fm: JSON.stringify(fm) });
		});
	}

	async deleteRow(vf: VirtualFile): Promise<void> {
		const src = this.sourceOf(vf);
		await this.edit(src, t => {
			const idx = this.locateRow(t, vf);
			if (idx < 1) throw new Error(`ligne introuvable (${vf.basename})`);
			t.rows.splice(idx, 1);
		});
	}

	async addRow(src: Source, name: string, defaultName: string, cb?: NewItemCallback): Promise<string> {
		const opts = this.options();
		let created = '';
		await this.edit(src, t => {
			const header = headerNames(t.rows[0]);
			const keyed = src.files.length === 0 || src.keyed;
			const fm: Frontmatter = {};
			if (keyed) {
				const existing = new Set(t.rows.slice(1).map(r => sanitize(r[0] ?? '')));
				const base = sanitize(name) || defaultName;
				let key = base;
				let n = 2;
				while (existing.has(key)) key = `${base} ${n++}`;
				fm[header[0]] = key;
				created = key;
			} else {
				created = `ligne-${t.rows.length}`;
			}
			if (cb) {
				const placeholder = createVirtualFile(
					this.app.vault,
					`${src.file.path}/${created}.md`,
					createVirtualFolder(this.app.vault, src.file.path),
					src.file,
					{ source: src.id, label: src.label, index: t.rows.length - 1, keyed, header, row: fm }
				);
				cb(fm, placeholder);
			}
			t.rows.push(frontmatterToRow(t, fm, opts));
		});
		return created;
	}

	async collectItems(): Promise<SourceItem[]> {
		const items: SourceItem[] = [];
		for (const file of this.app.vault.getFiles()) {
			if (file.extension === 'csv') items.push({ kind: 'file', file });
		}
		for (const file of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache(file);
			if (!cache?.sections?.some(s => s.type === 'code')) continue;
			const scan = scanMarkdown(await this.app.vault.cachedRead(file));
			scan.blocks.forEach((b: CsvBlock, index: number) => items.push({
				kind: 'block',
				file,
				index,
				id: b.id,
				heading: b.headings[b.headings.length - 1] ?? null
			}));
		}
		return items;
	}

	async selectorFor(item: SourceItem): Promise<string> {
		if (item.kind === 'file') return '';
		if (item.selector !== undefined) return item.selector;
		if (item.id) return '^' + item.id;
		if (item.index === 0) return '';
		let id: string | null = null;
		await this.app.vault.process(item.file, text => {
			const scan = scanMarkdown(text);
			const b = scan.blocks[item.index ?? -1];
			if (!b) return text;
			if (b.id) {
				id = b.id;
				return text;
			}
			id = newBlockId();
			return insertBlockId(scan, b, id);
		});
		if (!id) throw new Error('bloc CSV introuvable');
		return '^' + id;
	}

	linkFor(file: TFile, selector: string, fromPath: string): string {
		const target = this.app.metadataCache.fileToLinktext(file, fromPath, file.extension === 'md');
		return `[[${target}${selector ? '#' + selector : ''}]]`;
	}

	async sourceForItem(item: SourceItem, selector: string): Promise<Source | null> {
		if (item.kind === 'file') return this.sources.get(item.file.path) ?? this.loadCsv(item.file);
		return this.loadBlock(item.file, selector);
	}
}
