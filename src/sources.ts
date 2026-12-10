import { App, normalizePath, Notice, TFile } from 'obsidian';
import {
	CsvOptions,
	CsvTable,
	Frontmatter,
	applyRowChanges,
	cellText,
	findKey,
	frontmatterToRow,
	headerNames,
	isListWidget,
	readTable,
	rowKey,
	rowKeys,
	rowToFrontmatter,
	sameRow,
	sanitize,
	splitList,
	typeOf,
	widgetFor,
	widgetOfType,
	writeTable
} from './csv';
import {
	BlockKind,
	CsvBlock,
	blockContent,
	insertBlockId,
	insertTrailingId,
	newBlockId,
	relocateBlock,
	replaceBlockContent,
	resolveBlock,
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
import { referencesOf, splitReference } from './links';
import { markdownTableSource } from './table';
import { t as tr } from './i18n';
import { NO_OPTIONS, ParsedOptions, SourceOptions, optionsKey, parseSourceOptions } from './options';

export type SourceKind = 'file' | 'block';
export type SourceFormat = 'csv' | 'table';

export interface SourceMeta {
	id: string;
	kind: SourceKind;
	file: TFile;
	selector: string;
	label: string;
}

export interface Source extends SourceMeta {
	format: SourceFormat;
	header: string[];
	columns: PropertyInfo[];
	delimiter: string;
	keyed: boolean;
	keyIndex: number;
	files: VirtualFile[];
	options: SourceOptions;
	optionsFrom: string | null;
}

export interface SourceItem {
	kind: SourceKind;
	format?: SourceFormat;
	file: TFile;
	index?: number;
	id?: string | null;
	heading?: string | null;
	selector?: string;
}

export interface Resolved {
	sources: Source[];
	problems: string[];
}

interface Extracted {
	format: SourceFormat;
	table: CsvTable;
	replace(t: CsvTable): string;
	block?: CsvBlock;
}

export interface Footprint {
	kind: BlockKind;
	header: string[];
	depth: number;
}

const MAX_ALIASES = 8;

interface Request {
	options: SourceOptions;
	from: string | null;
}

export class SourceRegistry {
	private sources = new Map<string, Source>();
	private byPath = new Map<string, VirtualFile>();
	private watched = new Map<string, Set<string>>();
	private missing = new Set<string>();
	private pending = new Set<string>();
	private requests = new Map<string, Request>();
	private conflicts = new Set<string>();
	private fmCache = new Map<string, { cells: string; fm: string }>();
	private footprints = new Map<string, Footprint>();
	private aliases = new Map<string, string>();
	columns: Record<string, PropertyInfo> = {};
	onMoved: ((file: TFile, from: string, to: string) => void) | null = null;
	onFootprintsChanged: (() => void) | null = null;

	constructor(
		private app: App,
		private options: () => CsvOptions,
		private onChanged: () => void,
		private allowNewColumns: () => boolean
	) {}

	clear(): void {
		this.sources.clear();
		this.byPath.clear();
		this.watched.clear();
		this.missing.clear();
		this.pending.clear();
		this.requests.clear();
		this.conflicts.clear();
		this.fmCache.clear();
		this.footprints.clear();
		this.aliases.clear();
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

	csvOptionsOf(src: { options: SourceOptions }): CsvOptions {
		const global = this.options();
		return {
			...global,
			listSeparator: src.options.listSeparator ?? global.listSeparator,
			types: src.options.types
		};
	}

	async reloadAll(): Promise<void> {
		this.missing.clear();
		for (const [id, req] of [...this.requests]) {
			const target = this.targetOf(id);
			if (target) await this.load(target.file, target.selector, req.options, req.from);
			else this.requests.delete(id);
		}
		this.rebuildColumns();
	}

	private targetOf(id: string): { file: TFile; selector: string } | null {
		const direct = this.app.vault.getFileByPath(id);
		if (direct) return { file: direct, selector: '' };
		const i = id.indexOf('.md#');
		if (i < 0) return null;
		const file = this.app.vault.getFileByPath(id.slice(0, i + 3));
		return file ? { file, selector: id.slice(i + 4) } : null;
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

	columnValues(sourceId: string, key: string): string[] {
		const src = this.sources.get(sourceId);
		if (!src) return [];
		const col = src.columns.find(c => c.name.toLowerCase() === key.toLowerCase());
		if (!col) return [];
		const list = isListWidget(col.widget);
		const sep = this.csvOptionsOf(src).listSeparator;
		const out = new Set<string>();
		for (const vf of src.files) {
			const v = vf.csvBases.row[col.name];
			if (v === null || v === undefined || v === '') continue;
			if (list) for (const item of splitList(v, sep)) out.add(item);
			else out.add(cellText(v));
		}
		return [...out].sort((a, b) => a.localeCompare(b));
	}

	private buildSource(meta: SourceMeta, ex: Extracted, options: SourceOptions, from: string | null): Source | null {
		this.dropSource(meta.id);
		const t = ex.table;
		if (t.rows.length === 0) return null;
		const opts = this.csvOptionsOf({ options });
		const header = headerNames(t.rows[0]);
		const body = t.rows.slice(1);
		let keyIndex = 0;
		if (options.id) {
			const i = header.findIndex(h => h.toLowerCase() === options.id!.toLowerCase());
			if (i >= 0) keyIndex = i;
			else console.warn(`[csv-bases] ${meta.id}: id column "${options.id}" not found`);
		}
		const { keys, keyed } = rowKeys(body, keyIndex);
		const root = meta.kind === 'file'
			? meta.file.path
			: `${meta.file.path}/${sanitize(meta.selector.replace(/^\^/, '')) || 'csv'}`;
		const folder = createVirtualFolder(this.app.vault, root);
		const files = body.map((cells, index) => {
			const key = keyed ? keys[index] : `${tr('row.prefix')}-${index + 1}`;
			return createVirtualFile(this.app.vault, `${root}/${key}.md`, folder, meta.file, {
				source: meta.id,
				label: meta.label,
				index,
				keyed,
				keyIndex,
				header,
				row: rowToFrontmatter(header, cells, opts)
			});
		});
		const columns = header.map(h => {
			const forced = typeOf(opts, h);
			return { name: h, widget: forced ? widgetOfType(forced) : widgetFor(files.map(vf => vf.csvBases.row[h])) };
		});
		const src: Source = { ...meta, format: ex.format, header, columns, delimiter: t.delimiter, keyed, keyIndex, files, options, optionsFrom: from };
		this.sources.set(meta.id, src);
		for (const vf of files) this.byPath.set(vf.path, vf);
		if (meta.kind === 'block' && ex.block) {
			this.setFootprint(meta.id, { kind: ex.format === 'table' ? 'tables' : 'blocks', header, depth: ex.block.headings.length });
		}
		return src;
	}

	private metaOf(file: TFile, selector: string): SourceMeta {
		if (file.extension === 'csv') return { id: file.path, kind: 'file', file, selector: '', label: file.path };
		return {
			id: `${file.path}#${selector}`,
			kind: 'block',
			file,
			selector,
			label: selector ? `${file.path} › ${selector}` : `${file.path} › ${tr('source.block')}`
		};
	}

	async load(file: TFile, selector: string, options: SourceOptions = NO_OPTIONS, from: string | null = null): Promise<Source | null> {
		const meta = this.metaOf(file, selector);
		this.requests.set(meta.id, { options, from });
		if (meta.kind === 'block') {
			if (!this.watched.has(file.path)) this.watched.set(file.path, new Set());
			this.watched.get(file.path)!.add(meta.id);
		}
		const text = await this.app.vault.cachedRead(file);
		const ex = this.extract(meta, text);
		if (!ex && meta.kind === 'block') {
			const moved = this.relocate(meta.id, selector, text);
			if (moved !== null) {
				this.forget(meta.id, file.path);
				this.aliases.set(meta.id, moved);
				this.onMoved?.(file, selector, moved);
				return this.load(file, moved, options, from);
			}
		}
		const src = ex ? this.buildSource(meta, ex, options, from) : null;
		if (!src) {
			this.dropSource(meta.id);
			this.missing.add(meta.id);
			return null;
		}
		this.missing.delete(meta.id);
		return src;
	}

	async onFileChanged(file: TFile): Promise<boolean> {
		if (file.extension === 'csv') {
			if (this.missing.delete(file.path)) return true;
			const req = this.requests.get(file.path);
			if (!req) return false;
			await this.load(file, '', req.options, req.from);
		} else if (file.extension === 'md' && this.watched.has(file.path)) {
			for (const id of [...this.watched.get(file.path)!]) {
				const req = this.requests.get(id);
				try {
					await this.load(file, id.slice(file.path.length + 1), req?.options, req?.from ?? null);
				} catch (e) {
					console.error('[csv-bases]', id, e);
					this.dropSource(id);
					this.missing.add(id);
				}
			}
		} else return false;
		this.rebuildColumns();
		return true;
	}

	private releaseOptions(basePath: string): boolean {
		let changed = false;
		for (const [id, req] of [...this.requests]) {
			if (req.from !== basePath) continue;
			this.requests.set(id, { options: NO_OPTIONS, from: null });
			const target = this.targetOf(id);
			if (target) this.request(id, () => this.load(target.file, target.selector));
			changed = true;
		}
		return changed;
	}

	exportFootprints(): Record<string, Footprint> {
		return Object.fromEntries(this.footprints);
	}

	importFootprints(raw: unknown): void {
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
		for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
			const f = value as Partial<Footprint> | null;
			if (!f || (f.kind !== 'blocks' && f.kind !== 'tables') || typeof f.depth !== 'number') continue;
			if (!Array.isArray(f.header) || !f.header.every(h => typeof h === 'string')) continue;
			this.footprints.set(id, { kind: f.kind, header: f.header, depth: f.depth });
		}
	}

	private setFootprint(id: string, footprint: Footprint): void {
		const previous = this.footprints.get(id);
		if (previous && JSON.stringify(previous) === JSON.stringify(footprint)) return;
		this.footprints.set(id, footprint);
		this.onFootprintsChanged?.();
	}

	private deleteFootprint(id: string): void {
		if (this.footprints.delete(id)) this.onFootprintsChanged?.();
	}

	private relocate(id: string, selector: string, text: string): string | null {
		const footprint = this.footprints.get(id);
		if (!footprint || footprint.header.length === 0) return null;
		return relocateBlock(scanMarkdown(text), footprint.kind, footprint.header, footprint.depth, selector);
	}

	private forget(id: string, notePath: string): void {
		this.dropSource(id);
		this.missing.delete(id);
		this.requests.delete(id);
		this.deleteFootprint(id);
		this.watched.get(notePath)?.delete(id);
	}

	private resolveAlias(file: TFile, subpath: string): string {
		let current = subpath;
		for (let n = 0; n < MAX_ALIASES; n++) {
			const next = this.aliases.get(this.idFor(file, current));
			if (next === undefined || next === current) break;
			current = next;
		}
		return current;
	}

	onFileRemoved(path: string): boolean {
		if (path.endsWith('.base')) return this.releaseOptions(path);
		for (const id of [...this.aliases.keys(), ...this.footprints.keys()]) {
			if (id.startsWith(path + '#')) {
				this.aliases.delete(id);
				this.deleteFootprint(id);
			}
		}
		let changed = false;
		if (this.sources.has(path) || this.missing.has(path) || this.requests.has(path)) {
			this.dropSource(path);
			this.missing.delete(path);
			this.requests.delete(path);
			changed = true;
		}
		const ids = this.watched.get(path);
		if (ids) {
			for (const id of ids) {
				this.dropSource(id);
				this.missing.delete(id);
				this.requests.delete(id);
			}
			this.watched.delete(path);
			changed = true;
		}
		if (changed) this.rebuildColumns();
		return changed;
	}

	parseReference(text: string, from: string): { file: TFile; subpath: string } | null {
		const { linkpath, subpath } = splitReference(text);
		const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, from)
			?? this.app.vault.getFileByPath(normalizePath(linkpath));
		return file ? { file, subpath } : null;
	}

	references(controller: InternalQueryController): string[] | null {
		const query = controller.query;
		if (!query || !query.unrecognizedData) return null;
		const raw = query.unrecognizedData.csv;
		if (raw === undefined || raw === null) return null;
		return referencesOf(raw);
	}

	baseOptions(controller: InternalQueryController): ParsedOptions {
		return parseSourceOptions(controller.query?.unrecognizedData?.csvOptions);
	}

	private request(id: string, loader: () => Promise<unknown>): void {
		if (this.pending.has(id)) return;
		this.pending.add(id);
		loader()
			.catch(e => console.error('[csv-bases]', e))
			.finally(() => {
				this.pending.delete(id);
				this.rebuildColumns();
				this.onChanged();
			});
	}

	sourcesFor(controller: InternalQueryController): Resolved | null {
		const refs = this.references(controller);
		if (!refs) return null;
		const owner = controller.query?.file?.path ?? controller.currentFile?.path ?? controller.sourcePath ?? '';
		const from = owner;
		const base = this.baseOptions(controller);
		const options = base.declared ? base.options : NO_OPTIONS;
		const claim = base.declared ? owner : null;
		const sources: Source[] = [];
		const problems = base.warnings.map(w => `${owner} : ${w}`);
		for (const ref of refs) {
			const parsed = this.parseReference(ref, from);
			if (!parsed || (parsed.file.extension !== 'csv' && parsed.file.extension !== 'md')) {
				problems.push(tr('notice.notFound', { ref }));
				continue;
			}
			const { file } = parsed;
			const subpath = file.extension === 'csv' ? parsed.subpath : this.resolveAlias(file, parsed.subpath);
			const id = this.idFor(file, subpath);
			const src = this.sources.get(id);
			if (src) {
				sources.push(src);
				if (this.wantsReload(src, base, owner)) this.request(id, () => this.load(file, subpath, options, claim));
			} else if (this.missing.has(id)) {
				problems.push(tr(file.extension === 'csv' ? 'problem.emptyCsv' : 'problem.blockNotFound', { ref }));
			} else {
				this.request(id, () => this.load(file, subpath, options, claim));
			}
		}
		return { sources, problems };
	}

	private wantsReload(src: Source, base: ParsedOptions, owner: string): boolean {
		const current = optionsKey(src.options);
		if (!base.declared) return src.optionsFrom === owner;
		if (current === base.key) return false;
		if (src.optionsFrom && src.optionsFrom !== owner) {
			const conflict = `${src.id}|${owner}`;
			if (!this.conflicts.has(conflict)) {
				this.conflicts.add(conflict);
				new Notice(tr('notice.prefix') + tr('notice.optionsConflict', { source: src.label, from: src.optionsFrom ?? '', owner }));
			}
			return false;
		}
		return true;
	}

	private extract(src: SourceMeta, text: string): Extracted | null {
		if (src.kind === 'file') return { format: 'csv', table: readTable(text), replace: writeTable };
		const scan = scanMarkdown(text);
		const found = resolveBlock(scan, src.selector);
		if (!found) return null;
		const { kind, block } = found;
		if (kind === 'blocks') {
			return {
				format: 'csv',
				table: readTable(blockContent(scan, block)),
				replace: t => replaceBlockContent(scan, block, writeTable(t)),
				block
			};
		}
		const ts = markdownTableSource(scan, block);
		return { format: 'table', table: ts.table, replace: t => ts.write(t), block };
	}

	private async edit(src: Source, change: (t: CsvTable) => void): Promise<void> {
		let error: Error | null = null;
		await this.app.vault.process(src.file, text => {
			const ex = this.extract(src, text);
			if (!ex) {
				error = new Error(tr('error.blockNotFound'));
				return text;
			}
			const t = ex.table;
			if (t.rows.length === 0) {
				error = new Error(tr('error.emptyCsv'));
				return text;
			}
			try {
				change(t);
			} catch (e) {
				error = e instanceof Error ? e : new Error(String(e));
				return text;
			}
			return ex.replace(t);
		});
		const failure = error as Error | null;
		if (failure) {
			new Notice(tr('notice.prefix') + failure.message);
			throw failure;
		}
	}

	private sourceOf(vf: VirtualFile): Source {
		const src = this.sources.get(vf.csvBases.source);
		if (!src) throw new Error(tr('error.sourceNotFound', { source: vf.csvBases.source }));
		return src;
	}

	private locateRow(t: CsvTable, vf: VirtualFile, opts: CsvOptions): number {
		const info = vf.csvBases;
		const i = info.index + 1;
		if (info.keyed) {
			const k = info.keyIndex;
			const column = headerNames(t.rows[0] ?? [])[k] ?? '';
			if (column.toLowerCase() !== (info.header[k] ?? '').toLowerCase()) {
				throw new Error(tr('error.rowChanged', { name: vf.basename }));
			}
			if (t.rows[i] && rowKey(t.rows[i][k] ?? '') === vf.basename) return i;
			const found = t.rows.findIndex((r, j) => j > 0 && rowKey(r[k] ?? '') === vf.basename);
			if (found < 0) throw new Error(tr('error.rowNotFound', { name: vf.basename }));
			return found;
		}
		if (i >= t.rows.length) throw new Error(tr('error.rowNotFound', { name: vf.basename }));
		const current = rowToFrontmatter(headerNames(t.rows[0]), t.rows[i], opts);
		if (!sameRow(current, info.row, info.header)) {
			throw new Error(tr('error.rowChanged', { name: vf.basename }));
		}
		return i;
	}

	private reportColumns(src: Source, added: string[], ignored: string[]): void {
		if (added.length) new Notice(tr('notice.prefix') + tr('notice.columnsAdded', { source: src.label, columns: added.join(', ') }));
		if (ignored.length) new Notice(tr('notice.prefix') + tr('notice.propertiesIgnored', { source: src.label, columns: ignored.join(', ') }));
	}

	async writeRow(vf: VirtualFile, fn: (fm: Frontmatter) => void, allowNew = this.allowNewColumns()): Promise<void> {
		const src = this.sourceOf(vf);
		const opts = this.csvOptionsOf(src);
		const cacheKey = `${src.id}|${vf.csvBases.keyed ? vf.basename : vf.csvBases.index}`;
		let added: string[] = [];
		let ignored: string[] = [];
		await this.edit(src, t => {
			const idx = this.locateRow(t, vf, opts);
			const header = headerNames(t.rows[0]);
			const cached = this.fmCache.get(cacheKey);
			const cells = JSON.stringify(t.rows[idx]);
			const fm: Frontmatter = cached && cached.cells === cells
				? JSON.parse(cached.fm) as Frontmatter
				: rowToFrontmatter(header, t.rows[idx], opts);
			const before = JSON.parse(JSON.stringify(fm)) as Frontmatter;
			fn(fm);
			({ added, ignored } = applyRowChanges(t, idx, before, fm, opts, allowNew));
			this.fmCache.set(cacheKey, { cells: JSON.stringify(t.rows[idx]), fm: JSON.stringify(fm) });
			const newHeader = headerNames(t.rows[0]);
			vf.csvBases.header = newHeader;
			vf.csvBases.row = rowToFrontmatter(newHeader, t.rows[idx], opts);
		});
		this.reportColumns(src, added, ignored);
	}

	async deleteRow(vf: VirtualFile): Promise<void> {
		const src = this.sourceOf(vf);
		const opts = this.csvOptionsOf(src);
		await this.edit(src, t => {
			t.rows.splice(this.locateRow(t, vf, opts), 1);
		});
	}

	keyColumn(src: Source): string | null {
		return src.keyed || src.files.length === 0 ? src.header[src.keyIndex] ?? null : null;
	}

	draftRow(src: Source, cb?: NewItemCallback): Frontmatter {
		const fm: Frontmatter = {};
		if (!cb) return fm;
		const placeholder = createVirtualFile(
			this.app.vault,
			`${src.file.path}/nouvelle-ligne.md`,
			createVirtualFolder(this.app.vault, src.file.path),
			src.file,
			{ source: src.id, label: src.label, index: src.files.length, keyed: src.keyed, keyIndex: src.keyIndex, header: src.header, row: fm }
		);
		cb(fm, placeholder);
		return fm;
	}

	async addRow(src: Source, name: string, defaultName: string, fill?: (fm: Frontmatter) => void): Promise<string> {
		const opts = this.csvOptionsOf(src);
		let created = '';
		await this.edit(src, t => {
			const header = headerNames(t.rows[0]);
			const keyed = src.files.length === 0 || src.keyed;
			const k = src.keyIndex;
			const fm: Frontmatter = {};
			fill?.(fm);
			if (keyed) {
				const existing = new Set(t.rows.slice(1).map(r => rowKey(r[k] ?? '')));
				const base = sanitize(name) || defaultName;
				let key = base;
				let n = 2;
				while (existing.has(key)) key = `${base} ${n++}`;
				const col = findKey(fm, header[k]) ?? header[k];
				fm[col] = key;
				created = key;
			} else {
				created = `${tr('row.prefix')}-${t.rows.length}`;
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
			const sections = cache?.sections ?? [];
			if (!sections.some(s => s.type === 'code' || s.type === 'table' || s.type === 'callout' || s.type === 'blockquote')) continue;
			const scan = scanMarkdown(await this.app.vault.cachedRead(file));
			const push = (format: SourceFormat) => (b: CsvBlock, index: number) => items.push({
				kind: 'block',
				format,
				file,
				index,
				id: b.id,
				heading: b.headings[b.headings.length - 1] ?? null
			});
			scan.blocks.forEach(push('csv'));
			scan.tables.forEach(push('table'));
		}
		return items;
	}

	async selectorFor(item: SourceItem): Promise<string> {
		if (item.kind === 'file') return '';
		if (item.selector !== undefined) return item.selector;
		if (item.format === 'table') return this.tableSelector(item);
		if (item.id) return '^' + item.id;
		if (item.index === 0) return '';
		let id = null as string | null;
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
		if (!id) throw new Error(tr('error.blockNotFound'));
		return '^' + id;
	}

	private async tableSelector(item: SourceItem): Promise<string> {
		let selector = null as string | null;
		await this.app.vault.process(item.file, text => {
			const scan = scanMarkdown(text);
			const table = scan.tables[item.index ?? -1];
			if (!table) return text;
			if (table.id) {
				selector = '^' + table.id;
				return text;
			}
			const heading = table.headings[table.headings.length - 1];
			for (const candidate of heading ? [heading, ''] : ['']) {
				if (resolveBlock(scan, candidate)?.block === table) {
					selector = candidate;
					return text;
				}
			}
			const id = newBlockId();
			selector = '^' + id;
			return insertTrailingId(scan, table, id);
		});
		if (selector === null) throw new Error(tr('error.blockNotFound'));
		return selector;
	}

	linkFor(file: TFile, selector: string, fromPath: string): string {
		const target = this.app.metadataCache.fileToLinktext(file, fromPath, file.extension === 'md');
		return `[[${target}${selector ? '#' + selector : ''}]]`;
	}

	idFor(file: TFile, subpath: string): string {
		return file.extension === 'csv' ? file.path : `${file.path}#${subpath}`;
	}

	async sourceForItem(item: SourceItem, selector: string): Promise<Source | null> {
		const id = item.kind === 'file' ? item.file.path : `${item.file.path}#${selector}`;
		return this.sources.get(id) ?? this.load(item.file, selector);
	}
}
