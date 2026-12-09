import { WorkspaceLeaf } from 'obsidian';
import {
	BasesContext,
	BasesQuery,
	InternalQueryController,
	NewItemCallback,
	NewItemMenu,
	isVirtual,
	metadataTypeManager,
	queryControllerProto
} from './internal';
import type { Frontmatter } from './csv';
import type CsvBasesPlugin from './main';

type AnyFn = (...args: any[]) => any;

export class Patcher {
	private restorers: (() => void)[] = [];

	patch(obj: object, name: string, wrap: (orig: AnyFn) => AnyFn): void {
		const target = obj as Record<string, unknown>;
		const own = Object.prototype.hasOwnProperty.call(target, name);
		const orig = target[name] as AnyFn;
		target[name] = wrap(orig);
		this.restorers.push(() => {
			if (own) target[name] = orig;
			else delete target[name];
		});
	}

	restoreAll(): void {
		for (const restore of this.restorers.reverse()) restore();
		this.restorers = [];
	}
}

export function csvKeyOf(query: BasesQuery | Error | null | undefined): string | null {
	if (!query || query instanceof Error || !query.unrecognizedData) return null;
	const raw = query.unrecognizedData.csv;
	return raw === undefined || raw === null ? null : JSON.stringify(raw);
}

export function patchQueryController(plugin: CsvBasesPlugin, patcher: Patcher): void {
	patcher.patch(queryControllerProto, 'setQuery', orig => function (this: InternalQueryController, query: BasesQuery | Error) {
		const key = csvKeyOf(query);
		if (key !== (this.csvBasesKey ?? null)) {
			this.csvBasesKey = key;
			this.queryState = '';
		}
		const res = orig.apply(this, [query]);
		plugin.toolbar.update(this);
		return res;
	});
	patcher.patch(queryControllerProto, 'runQuery', orig => function (this: InternalQueryController, ctx: BasesContext) {
		plugin.controllers.add(this);
		plugin.toolbar.update(this);
		const sources = plugin.registry.sourcesFor(this);
		if (!sources) {
			for (const k of [...this.results.keys()]) if (isVirtual(k)) this.results.delete(k);
			return orig.apply(this, [ctx]);
		}
		try {
			plugin.runCsvQuery(this, ctx, sources);
		} catch (e) {
			console.error('[csv-bases]', e);
		}
	});
}

export function patchPropertyTypes(plugin: CsvBasesPlugin, patcher: Patcher): void {
	const mtm = metadataTypeManager(plugin.app);
	patcher.patch(mtm, 'getAllProperties', orig => function (this: typeof mtm) {
		const all = orig.apply(this, []);
		if (!plugin.settings.exposeColumnsAsProperties) return all;
		const cols = plugin.registry.columns;
		const extra: typeof all = {};
		for (const key in cols) if (!Object.hasOwn(all, key)) extra[key] = cols[key];
		return Object.keys(extra).length ? Object.assign({}, all, extra) : all;
	});
	patcher.patch(mtm, 'getPropertyInfo', orig => function (this: typeof mtm, name: string) {
		const key = String(name).toLowerCase();
		const cols = plugin.registry.columns;
		if (plugin.settings.exposeColumnsAsProperties && !Object.hasOwn(this.properties, key) && Object.hasOwn(cols, key)) {
			return cols[key];
		}
		return orig.apply(this, [name]);
	});
}

export function patchOpening(plugin: CsvBasesPlugin, patcher: Patcher): void {
	const guardLink = (orig: AnyFn) => function (this: unknown, linktext: unknown, ...rest: unknown[]) {
		const vf = plugin.registry.resolveVirtual(linktext);
		if (vf) return plugin.openRow(vf);
		return orig.apply(this, [linktext, ...rest]);
	};
	patcher.patch(plugin.app.workspace, 'openLinkText', guardLink);
	patcher.patch(WorkspaceLeaf.prototype, 'openLinkText', guardLink);
	patcher.patch(WorkspaceLeaf.prototype, 'openFile', orig => function (this: WorkspaceLeaf, file: unknown, ...rest: unknown[]) {
		if (isVirtual(file)) return plugin.openRow(file);
		return orig.apply(this, [file, ...rest]);
	});
}

export function patchWrites(plugin: CsvBasesPlugin, patcher: Patcher): void {
	const fm = plugin.app.fileManager;
	patcher.patch(fm, 'processFrontMatter', orig => function (this: unknown, file: unknown, fn: (fm: Frontmatter) => void, ...rest: unknown[]) {
		if (isVirtual(file)) return plugin.registry.writeRow(file, fn);
		return orig.apply(this, [file, fn, ...rest]);
	});
	patcher.patch(fm, 'trashFile', orig => function (this: unknown, file: unknown, ...rest: unknown[]) {
		if (isVirtual(file)) return plugin.registry.deleteRow(file);
		return orig.apply(this, [file, ...rest]);
	});
	if (typeof fm.promptForDeletion === 'function') {
		patcher.patch(fm, 'promptForDeletion', orig => function (this: unknown, file: unknown, ...rest: unknown[]) {
			if (isVirtual(file)) return plugin.requestRowDeletion(file).then(() => false);
			return orig.apply(this, [file, ...rest]);
		});
	}
}

export function patchNewItemMenu(plugin: CsvBasesPlugin, patcher: Patcher, menu: NewItemMenu): void {
	patcher.patch(Object.getPrototypeOf(menu), 'open', orig => async function (this: NewItemMenu, name?: unknown, cb?: NewItemCallback) {
		const controller = this.queryController;
		const sources = controller ? plugin.registry.sourcesFor(controller) : null;
		if (!sources) return orig.apply(this, [name, cb]);
		if (sources.length === 0) {
			plugin.notice('source CSV introuvable.');
			return;
		}
		await plugin.addRow(sources[0], typeof name === 'string' ? name : '', cb);
	});
}
