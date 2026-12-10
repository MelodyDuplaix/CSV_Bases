import { Editor, MarkdownFileInfo, MarkdownView, Notice, Plugin, TAbstractFile, TFile, debounce, getLanguage, normalizePath, parseYaml, stringifyYaml } from 'obsidian';
import { CsvOptions, Frontmatter, headerNames, readTable, rowKeys } from './csv';
import { CsvBlock, MarkdownScan, blockContent, newBlockId, replaceBlockContent, resolveBlock, scanMarkdown } from './markdown';
import { quotePrefix, readMarkdownTable } from './table';
import {
	BasesContext,
	InternalQueryController,
	NewItemCallback,
	VirtualFile,
	Transaction,
	controllerOfLeaf,
	createEntry,
	rerenderEmbeddedBases,
	transactionOf,
	isExtensionRegistered,
	availablePath,
	isVirtual,
	openWithDefaultApp
} from './internal';
import { Patcher, csvKeyOf, patchNewItemMenu, patchOpening, patchPropertyTypes, patchQueryController, patchValueSuggestions, patchWrites } from './patches';
import { CsvBasesSettingTab, CsvBasesSettings, DEFAULT_SETTINGS } from './settings';
import { Resolved, Source, SourceItem, SourceRegistry } from './sources';
import { matchesPath, referencesOf, replaceReference, setCsvKey, setYamlKey, splitReference, withSubpath } from './links';
import { ToolbarButtons } from './toolbar';
import { setLanguage, t } from './i18n';
import { ConfirmModal, CsvOptionsModal, RowModal, SourceSuggestModal } from './ui/modals';

export default class CsvBasesPlugin extends Plugin {
	settings: CsvBasesSettings = { ...DEFAULT_SETTINGS };
	registry!: SourceRegistry;
	toolbar!: ToolbarButtons;
	controllers = new Set<InternalQueryController>();
	suggestionSource: string | null = null;
	private patcher = new Patcher();
	private newItemPatched = false;
	private storedFootprints: unknown = null;
	private requestSave = debounce(() => void this.persist(), 2000, true);
	private requestRefresh = debounce(() => this.refreshControllers(true), 150, true);

	async onload(): Promise<void> {
		setLanguage(getLanguage());
		await this.loadSettings();
		this.registry = new SourceRegistry(
			this.app,
			() => this.csvOptions(),
			() => this.requestRefresh(),
			() => this.settings.allowNewColumns
		);
		this.registry.onMoved = (file, from, to) => void this.updateSelectorReferences(file, from, to);
		this.registry.importFootprints(this.storedFootprints);
		this.registry.onFootprintsChanged = () => this.requestSave();
		this.toolbar = new ToolbarButtons(this);

		patchQueryController(this, this.patcher);
		patchPropertyTypes(this, this.patcher);
		patchOpening(this, this.patcher);
		patchWrites(this, this.patcher);
		patchValueSuggestions(this, this.patcher);

		this.addSettingTab(new CsvBasesSettingTab(this.app, this));
		this.registerCommands();
		this.registerMenus();

		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(this.app.vault.on('modify', f => void this.onFileChanged(f)));
			this.registerEvent(this.app.vault.on('create', f => void this.onFileChanged(f)));
			this.registerEvent(this.app.vault.on('delete', f => this.onFileRemoved(f.path)));
			this.registerEvent(this.app.vault.on('rename', (f, old) => {
				void this.updateBaseReferences(f, old).finally(() => {
					this.onFileRemoved(old);
					void this.onFileChanged(f);
				});
			}));
			this.refreshControllers(false);
			rerenderEmbeddedBases(this.app);
		});
	}

	onunload(): void {
		this.requestSave.run();
		this.patcher.restoreAll();
		this.newItemPatched = false;
		this.registry.clear();
		this.collectControllers();
		for (const c of this.controllers) {
			this.toolbar.remove(c);
			if (!c.results) continue;
			for (const k of [...c.results.keys()]) if (isVirtual(k)) c.results.delete(k);
			if (c._loaded && c.query) {
				c.queryState = '';
				c.update();
			}
		}
		this.controllers.clear();
		rerenderEmbeddedBases(this.app);
	}

	async loadSettings(): Promise<void> {
		const { footprints, ...saved } = ((await this.loadData()) ?? {}) as Partial<CsvBasesSettings> & { footprints?: unknown };
		this.storedFootprints = footprints;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
		if (this.settings.newRowName === 'Sans titre') this.settings.newRowName = '';
	}

	private async persist(): Promise<void> {
		await this.saveData({ ...this.settings, footprints: this.registry.exportFootprints() });
	}

	async saveSettings(reloadSources = false): Promise<void> {
		await this.persist();
		if (reloadSources) await this.registry.reloadAll();
		this.refreshControllers(false);
	}

	csvOptions(): CsvOptions {
		const { detectTypes, decimalSeparator, listSeparator } = this.settings;
		return { detectTypes, decimalSeparator, listSeparator };
	}

	newRowName(): string {
		return this.settings.newRowName.trim() || t('row.untitled');
	}

	notice(message: string): void {
		new Notice(t('notice.prefix') + message);
	}

	private async onFileChanged(file: unknown): Promise<void> {
		if (!(file instanceof TFile)) return;
		if (await this.registry.onFileChanged(file)) this.requestRefresh();
	}

	private onFileRemoved(path: string): void {
		if (this.registry.onFileRemoved(path)) this.requestRefresh();
	}

	private collectControllers(): void {
		for (const leaf of this.app.workspace.getLeavesOfType('bases')) {
			const c = controllerOfLeaf(leaf);
			if (c) this.controllers.add(c);
		}
	}

	refreshControllers(csvOnly: boolean): void {
		this.collectControllers();
		for (const c of [...this.controllers]) {
			if (!c._loaded) {
				this.controllers.delete(c);
				continue;
			}
			this.toolbar.update(c);
			if (!c.query) continue;
			const key = csvKeyOf(c.query);
			if (csvOnly && key === null) continue;
			c.csvBasesKey = key;
			c.queryState = '';
			c.update();
		}
	}

	runCsvQuery(controller: InternalQueryController, ctx: BasesContext, resolved: Resolved): void {
		const { sources, problems } = resolved;
		if (!this.newItemPatched && controller.newItemMenu) {
			this.newItemPatched = true;
			patchNewItemMenu(this, this.patcher, controller.newItemMenu);
		}
		controller.queue.stop();
		controller.errors.clear();
		controller.results.clear();
		controller.initialScan = false;
		if (ctx) {
			for (const src of sources) {
				for (const vf of src.files) {
					try {
						const entry = createEntry(this.app, ctx, vf);
						if (!ctx.filter || ctx.filter.test(entry)) controller.addResult(vf, entry);
					} catch (e) {
						console.warn('[csv-bases]', vf.path, e);
					}
				}
			}
		}
		const previous = controller.csvBasesProblems ?? [];
		for (const p of problems) if (!previous.includes(p)) controller.errors.add('CSV Bases : ' + p);
		controller.csvBasesProblems = problems;
		this.toolbar.update(controller);
		controller.requestNotifyView();
	}

	private controllerOf(vf: VirtualFile): InternalQueryController | null {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const candidates = [leaf ? controllerOfLeaf(leaf) : null, ...this.controllers];
		for (const c of candidates) {
			if (!c || !c._loaded || !c.results) continue;
			for (const k of c.results.keys()) if (k.path === vf.path) return c;
		}
		return null;
	}

	transactionFor(vf: VirtualFile): Transaction | null {
		const c = this.controllerOf(vf);
		return c ? transactionOf(c) : null;
	}

	private movedReferences(yaml: string, from: string, file: TFile, oldSubpath: string, subpath: string): [string, string][] {
		let refs: string[];
		try {
			refs = referencesOf((parseYaml(yaml) as Record<string, unknown> | null)?.csv);
		} catch {
			return [];
		}
		const out: [string, string][] = [];
		for (const ref of refs) {
			const parsed = this.registry.parseReference(ref, from);
			if (parsed?.file === file && parsed.subpath === oldSubpath) out.push([ref, withSubpath(ref, subpath)]);
		}
		return out;
	}

	private async updateSelectorReferences(file: TFile, oldSubpath: string, subpath: string): Promise<void> {
		let updated = 0;
		for (const base of this.app.vault.getFiles()) {
			if (base.extension === 'base') {
				const text = await this.app.vault.cachedRead(base);
				if (!text.includes(oldSubpath) || this.movedReferences(text, base.path, file, oldSubpath, subpath).length === 0) continue;
				await this.app.vault.process(base, current => {
					let out = current;
					for (const [a, b] of this.movedReferences(current, base.path, file, oldSubpath, subpath)) out = replaceReference(out, a, b);
					return out;
				});
				updated++;
			} else if (base.extension === 'md') {
				const sections = this.app.metadataCache.getFileCache(base)?.sections ?? [];
				if (!sections.some(s => s.type === 'code')) continue;
				const text = await this.app.vault.cachedRead(base);
				if (!text.includes(oldSubpath) || !/^\s*(```|~~~)\s*base/m.test(text)) continue;
				let changed = false;
				await this.app.vault.process(base, current => {
					let out = current;
					const count = scanMarkdown(out, 'base').blocks.length;
					for (let i = 0; i < count; i++) {
						const scan = scanMarkdown(out, 'base');
						const block = scan.blocks[i];
						let yaml = blockContent(scan, block);
						const pairs = this.movedReferences(yaml, base.path, file, oldSubpath, subpath);
						if (pairs.length === 0) continue;
						for (const [a, b] of pairs) yaml = replaceReference(yaml, a, b);
						out = replaceBlockContent(scan, block, yaml);
						changed = true;
					}
					return out;
				});
				if (changed) updated++;
			}
		}
		this.notice(t('notice.sourceMoved', { from: oldSubpath, to: subpath, count: updated }));
	}

	private async updateBaseReferences(file: TAbstractFile, oldPath: string): Promise<void> {
		if (!(file instanceof TFile) || (file.extension !== 'csv' && file.extension !== 'md')) return;
		let updated = 0;
		for (const base of this.app.vault.getFiles()) {
			if (base.extension !== 'base') continue;
			const text = await this.app.vault.cachedRead(base);
			if (!text.includes('csv')) continue;
			let refs: string[];
			try {
				refs = referencesOf((parseYaml(text) as Record<string, unknown> | null)?.csv);
			} catch {
				continue;
			}
			const replacements: [string, string][] = [];
			for (const ref of refs) {
				const { linkpath, subpath, wiki } = splitReference(ref);
				const dest = this.app.metadataCache.getFirstLinkpathDest(linkpath, base.path)
					?? this.app.vault.getFileByPath(normalizePath(linkpath));
				if (dest || !matchesPath(normalizePath(linkpath), oldPath)) continue;
				const next = wiki
					? this.registry.linkFor(file, subpath, base.path)
					: file.path + (subpath ? '#' + subpath : '');
				replacements.push([ref, next]);
			}
			if (replacements.length === 0) continue;
			await this.app.vault.process(base, current => {
				let out = current;
				for (const [from, to] of replacements) out = replaceReference(out, from, to);
				return out;
			});
			updated++;
		}
		if (updated) this.notice(t('notice.renamed', { count: updated }));
	}

	openRow(vf: VirtualFile): Promise<void> {
		if (this.settings.rowClickAction === 'source') {
			const src = this.registry.getSource(vf.csvBases.source);
			if (src) {
				void this.openSource(src);
				return Promise.resolve();
			}
		}
		new RowModal(this, { kind: 'edit', vf, transaction: this.transactionFor(vf) }).open();
		return Promise.resolve();
	}

	async requestRowDeletion(vf: VirtualFile): Promise<void> {
		if (!this.settings.confirmRowDeletion) {
			await this.registry.deleteRow(vf);
			return;
		}
		new ConfirmModal(
			this.app,
			t('modal.deleteRow'),
			t('modal.confirmDelete', { name: vf.basename, source: vf.csvBases.label }),
			() => this.registry.deleteRow(vf)
		).open();
	}

	openNewRow(src: Source, name: string, cb?: NewItemCallback): void {
		new RowModal(this, { kind: 'new', source: src, name, initial: this.registry.draftRow(src, cb) }).open();
	}

	async addRow(src: Source, name: string, fill?: (fm: Frontmatter) => void): Promise<void> {
		const created = await this.registry.addRow(src, name, this.newRowName(), fill);
		this.notice(t('notice.rowAdded', { name: created }));
	}

	private async openSource(src: Source): Promise<void> {
		if (src.kind === 'block') {
			await this.app.workspace.openLinkText(`${src.file.path}${src.selector ? '#' + src.selector : ''}`, '', false);
			return;
		}
		await this.openFile(src.file);
	}

	private async openFile(file: TFile): Promise<void> {
		if (file.extension === 'md' || isExtensionRegistered(this.app, file.extension)) {
			await this.app.workspace.getLeaf(false).openFile(file);
		} else if (!openWithDefaultApp(this.app, file.path)) {
			this.notice(t('notice.noView', { ext: file.extension }));
		}
	}

	async openReference(ref: string, from: string): Promise<void> {
		const parsed = this.registry.parseReference(ref, from);
		if (!parsed) {
			this.notice(t('notice.notFound', { ref }));
			return;
		}
		if (parsed.file.extension === 'md') {
			await this.app.workspace.openLinkText(`${parsed.file.path}${parsed.subpath ? '#' + parsed.subpath : ''}`, from, false);
		} else {
			await this.openFile(parsed.file);
		}
	}

	async pickSource(base: TFile, controller: InternalQueryController | null, mode: 'replace' | 'append'): Promise<void> {
		const items = await this.registry.collectItems();
		if (items.length === 0) {
			this.notice(t('notice.noSource'));
			return;
		}
		new SourceSuggestModal(this.app, items, item => void (async () => {
			const selector = await this.registry.selectorFor(item);
			const link = this.registry.linkFor(item.file, selector, base.path);
			const current = controller ? this.registry.references(controller) ?? [] : await this.readBaseReferences(base);
			const links = mode === 'append' ? [...current.filter(l => l !== link), link] : [link];
			await this.setSources(base, links, controller);
		})()).open();
	}

	private async readBaseReferences(base: TFile): Promise<string[]> {
		const text = await this.app.vault.cachedRead(base);
		const data = (text.trim() ? parseYaml(text) : null) as Record<string, unknown> | null;
		const raw = data?.csv;
		if (raw === undefined || raw === null) return [];
		return (Array.isArray(raw) ? raw : [raw]).filter((x): x is string => typeof x === 'string');
	}

	async setSources(base: TFile, links: string[] | null, controller: InternalQueryController | null): Promise<void> {
		const value = !links || links.length === 0 ? null : links.length === 1 ? links[0] : links;
		const ok = await this.setBaseKey(base, controller, 'csv', value, yaml => setCsvKey(yaml, value));
		if (!ok) return;
		this.notice(value === null ? t('notice.sourceRemoved') : t('notice.sourceSet', { refs: Array.isArray(value) ? value.join(', ') : value }));
	}

	private async setBaseKey(
		base: TFile,
		controller: InternalQueryController | null,
		key: 'csv' | 'csvOptions',
		value: unknown,
		inline: (yaml: string) => string
	): Promise<boolean> {
		const query = controller?.query;
		if (base.extension === 'md') {
			const previous = controller ? this.registry.references(controller) ?? [] : [];
			return this.editInlineBase(base, previous, inline);
		}
		if (query && query.file === base && typeof query.save === 'function') {
			if (value === null) delete query.unrecognizedData[key];
			else query.unrecognizedData[key] = value;
			query.save();
			return true;
		}
		await this.app.vault.process(base, text => {
			const data = ((text.trim() ? parseYaml(text) : null) ?? {}) as Record<string, unknown>;
			const out: Record<string, unknown> = {};
			if (key === 'csvOptions' && data.csv !== undefined) out.csv = data.csv;
			if (value !== null) out[key] = value;
			for (const [k, v] of Object.entries(data)) if (!(k in out) && k !== key) out[k] = v;
			return Object.keys(out).length ? stringifyYaml(out) : '';
		});
		return true;
	}

	async editOptions(base: TFile, controller: InternalQueryController | null): Promise<void> {
		const refs = controller ? this.registry.references(controller) ?? [] : await this.readBaseReferences(base);
		let raw: unknown = controller?.query?.unrecognizedData?.csvOptions;
		if (!controller && base.extension === 'base') {
			const text = await this.app.vault.cachedRead(base);
			raw = ((text.trim() ? parseYaml(text) : null) as Record<string, unknown> | null)?.csvOptions;
		}
		const sources = refs
			.map(ref => this.registry.parseReference(ref, base.path))
			.map(p => p ? this.registry.getSource(this.registry.idFor(p.file, p.subpath)) : undefined)
			.filter((s): s is Source => !!s);
		const columns: string[] = [];
		for (const src of sources) {
			for (const h of src.header) if (!columns.some(c => c.toLowerCase() === h.toLowerCase())) columns.push(h);
		}
		const draft = {
			raw: raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {},
			columns,
			listSeparator: this.settings.listSeparator
		};
		new CsvOptionsModal(this.app, draft, async value => {
			const entry = value === null ? null : stringifyYaml({ csvOptions: value }).trimEnd().split('\n');
			const ok = await this.setBaseKey(base, controller, 'csvOptions', value, yaml => setYamlKey(yaml, 'csvOptions', entry));
			if (ok) this.notice(value === null ? t('notice.optionsRemoved') : t('notice.optionsSaved'));
		}).open();
	}

	private async editInlineBase(note: TFile, previous: string[], change: (yaml: string) => string): Promise<boolean> {
		let status = 'none' as 'ok' | 'none' | 'ambiguous';
		await this.app.vault.process(note, text => {
			const scan = scanMarkdown(text, 'base');
			const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
			const refsOf = (i: number) => {
				try {
					return referencesOf((parseYaml(blockContent(scan, scan.blocks[i])) as Record<string, unknown> | null)?.csv);
				} catch {
					return null;
				}
			};
			let candidates = scan.blocks.map((_, i) => i).filter(i => {
				const refs = refsOf(i);
				return refs !== null && same(refs, previous);
			});
			if (candidates.length !== 1 && scan.blocks.length === 1) candidates = [0];
			if (candidates.length !== 1) {
				status = candidates.length ? 'ambiguous' : 'none';
				return text;
			}
			const block = scan.blocks[candidates[0]];
			status = 'ok';
			return replaceBlockContent(scan, block, change(blockContent(scan, block)));
		});
		if (status === 'ok') return true;
		this.notice(status === 'ambiguous'
			? t('notice.ambiguousBlock', { note: note.basename })
			: t('notice.blockNotFound', { note: note.basename }));
		return false;
	}

	private async createBaseFromItem(item: SourceItem): Promise<void> {
		const selector = await this.registry.selectorFor(item);
		const src = await this.registry.sourceForItem(item, selector);
		const header = src?.header ?? [];
		await this.createBase(item.file, selector, ['file.name', ...(src?.keyed ?? true ? header.slice(1) : header)]);
	}

	private async createBaseFromEditorTable(editor: Editor, file: TFile, scan: MarkdownScan, table: CsvBlock): Promise<void> {
		const heading = table.headings[table.headings.length - 1];
		let selector = table.id ? '^' + table.id : null;
		for (const candidate of heading ? [heading, ''] : ['']) {
			if (selector === null && resolveBlock(scan, candidate)?.block === table) selector = candidate;
		}
		if (selector === null) {
			const id = newBlockId();
			const prefix = quotePrefix(scan.lines[table.start]);
			editor.replaceRange(scan.eol + prefix.trimEnd() + scan.eol + prefix + '^' + id, { line: table.end, ch: editor.getLine(table.end).length });
			selector = '^' + id;
		}
		const t = readMarkdownTable(scan.lines, table);
		const header = headerNames(t.rows[0]);
		const { keyed } = rowKeys(t.rows.slice(1));
		await this.createBase(file, selector, ['file.name', ...(keyed ? header.slice(1) : header)]);
	}

	private async createBaseFromEditorBlock(editor: Editor, file: TFile, scan: MarkdownScan, index: number): Promise<void> {
		const block = scan.blocks[index];
		let selector = '';
		if (block.id) selector = '^' + block.id;
		else if (index > 0) {
			const id = newBlockId();
			editor.replaceRange(scan.eol + '^' + id, { line: block.end, ch: editor.getLine(block.end).length });
			selector = '^' + id;
		}
		const t = readTable(scan.lines.slice(block.start + 1, block.end).join('\n'));
		const header = t.rows.length ? headerNames(t.rows[0]) : [];
		const { keyed } = rowKeys(t.rows.slice(1));
		await this.createBase(file, selector, ['file.name', ...(keyed ? header.slice(1) : header)]);
	}

	private async createBase(file: TFile, selector: string, order: string[]): Promise<void> {
		const folder = file.parent?.path ?? '';
		const name = file.extension === 'csv' ? file.basename : `${file.basename} - CSV`;
		const path = availablePath(this.app, normalizePath(`${folder}/${name}`), 'base');
		const data = {
			csv: this.registry.linkFor(file, selector, path),
			views: [{ type: 'table', name: t('base.tableView'), order }]
		};
		const base = await this.app.vault.create(path, stringifyYaml(data));
		await this.app.workspace.getLeaf(false).openFile(base);
	}

	private activeBase(): TFile | null {
		const f = this.app.workspace.getActiveFile();
		return f && f.extension === 'base' ? f : null;
	}

	private activeController(base: TFile): InternalQueryController | null {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const c = leaf ? controllerOfLeaf(leaf) : null;
		return c && c.query?.file === base ? c : null;
	}

	private registerCommands(): void {
		this.addCommand({
			id: 'set-csv-source',
			name: t('command.setSource'),
			checkCallback: checking => {
				const base = this.activeBase();
				if (!base) return false;
				if (!checking) void this.pickSource(base, this.activeController(base), 'replace');
				return true;
			}
		});
		this.addCommand({
			id: 'add-csv-source',
			name: t('command.addSource'),
			checkCallback: checking => {
				const base = this.activeBase();
				if (!base) return false;
				if (!checking) void this.pickSource(base, this.activeController(base), 'append');
				return true;
			}
		});
		this.addCommand({
			id: 'remove-csv-source',
			name: t('command.removeSource'),
			checkCallback: checking => {
				const base = this.activeBase();
				if (!base) return false;
				if (!checking) void this.setSources(base, null, this.activeController(base));
				return true;
			}
		});
		this.addCommand({
			id: 'edit-csv-options',
			name: t('command.options'),
			checkCallback: checking => {
				const base = this.activeBase();
				if (!base) return false;
				if (!checking) void this.editOptions(base, this.activeController(base));
				return true;
			}
		});
		this.addCommand({
			id: 'create-base-from-csv',
			name: t('command.createBase'),
			callback: async () => {
				const items = await this.registry.collectItems();
				new SourceSuggestModal(this.app, items, item => void this.createBaseFromItem(item)).open();
			}
		});
		this.addCommand({
			id: 'reload-sources',
			name: t('command.reload'),
			callback: async () => {
				await this.registry.reloadAll();
				this.refreshControllers(false);
				this.notice(t('notice.reloaded', { count: this.registry.listSources().length }));
			}
		});
	}

	private registerMenus(): void {
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFile) || isVirtual(file)) return;
			if (file.extension === 'base') {
				menu.addItem(item => item
					.setSection('action')
					.setTitle(t('menu.setSource'))
					.setIcon('lucide-sheet')
					.onClick(() => void this.pickSource(file, null, 'replace')));
				menu.addItem(item => item
					.setSection('action')
					.setTitle(t('menu.options'))
					.setIcon('lucide-sliders-horizontal')
					.onClick(() => void this.editOptions(file, null)));
			} else if (file.extension === 'csv') {
				menu.addItem(item => item
					.setSection('action')
					.setTitle(t('menu.createFromCsv'))
					.setIcon('lucide-layout-list')
					.onClick(() => void this.createBaseFromItem({ kind: 'file', file })));
			}
		}));
		this.registerEvent(this.app.workspace.on('editor-menu', (menu, editor: Editor, info: MarkdownView | MarkdownFileInfo) => {
			const file = info.file;
			if (!file || file.extension !== 'md') return;
			const scan = scanMarkdown(editor.getValue());
			const line = editor.getCursor().line;
			const index = scan.blocks.findIndex(b => line >= b.start && line <= b.end);
			if (index >= 0) {
				menu.addItem(item => item
					.setSection('action')
					.setTitle(t('menu.createFromBlock'))
					.setIcon('lucide-layout-list')
					.onClick(() => void this.createBaseFromEditorBlock(editor, file, scan, index)));
			}
			const table = scan.tables.find(b => line >= b.start && line <= b.end);
			if (table) {
				menu.addItem(item => item
					.setSection('action')
					.setTitle(t('menu.createFromTable'))
					.setIcon('lucide-layout-list')
					.onClick(() => void this.createBaseFromEditorTable(editor, file, scan, table)));
			}
		}));
	}
}
