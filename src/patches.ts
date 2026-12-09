import { around } from 'monkey-around';
import { WorkspaceLeaf } from 'obsidian';
import {
	BasesContext,
	BasesQuery,
	InternalQueryController,
	NewItemCallback,
	NewItemMenu,
	PropertyInfo,
	isVirtual,
	metadataCacheValues,
	metadataTypeManager,
	queryControllerProto
} from './internal';
import type { Frontmatter } from './csv';
import type CsvBasesPlugin from './main';
import { t } from './i18n';

type OrigFn = (...args: unknown[]) => unknown;
type WrappedFn = (...args: never[]) => unknown;

export class Patcher {
	private restorers: (() => void)[] = [];

	patch(obj: object, name: string, wrap: (orig: OrigFn) => WrappedFn): void {
		const factories = { [name]: wrap } as unknown as Record<string, (next: OrigFn) => OrigFn>;
		this.restorers.push(around(obj as Record<string, OrigFn>, factories));
	}

	restoreAll(): void {
		for (const restore of this.restorers.reverse()) restore();
		this.restorers = [];
	}
}

export function csvKeyOf(query: BasesQuery | Error | null | undefined): string | null {
	if (!query || query instanceof Error || !query.unrecognizedData) return null;
	const { csv, csvOptions } = query.unrecognizedData;
	return csv === undefined || csv === null ? null : JSON.stringify([csv, csvOptions ?? null]);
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
		const resolved = plugin.registry.sourcesFor(this);
		if (!resolved) {
			for (const k of [...this.results.keys()]) if (isVirtual(k)) this.results.delete(k);
			return orig.apply(this, [ctx]);
		}
		try {
			plugin.runCsvQuery(this, ctx, resolved);
		} catch (e) {
			console.error('[csv-bases]', e);
		}
		return undefined;
	});
}

export function patchPropertyTypes(plugin: CsvBasesPlugin, patcher: Patcher): void {
	const mtm = metadataTypeManager(plugin.app);
	patcher.patch(mtm, 'getAllProperties', orig => function (this: typeof mtm) {
		const all = orig.apply(this, []) as Record<string, PropertyInfo>;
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
	const guardLink = (orig: OrigFn) => function (this: unknown, linktext: unknown, ...rest: unknown[]) {
		const vf = plugin.registry.resolveVirtual(linktext);
		if (vf) return plugin.openRow(vf);
		return orig.apply(this, [linktext, ...rest]);
	};
	patcher.patch(plugin.app.workspace, 'openLinkText', guardLink);
	patcher.patch(plugin.app.workspace, 'trigger', orig => function (this: unknown, name: unknown, ...data: unknown[]) {
		if (name === 'hover-link') {
			const info = data[0] as { linktext?: unknown } | undefined;
			if (info && plugin.registry.resolveVirtual(info.linktext)) return;
		}
		return orig.apply(this, [name, ...data]);
	});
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
	patcher.patch(Object.getPrototypeOf(menu) as object, 'open', orig => async function (this: NewItemMenu, name?: unknown, cb?: NewItemCallback) {
		const controller = this.queryController;
		const sources = controller ? plugin.registry.sourcesFor(controller)?.sources : null;
		if (!sources) return orig.apply(this, [name, cb]);
		if (sources.length === 0) {
			plugin.notice(t('notice.csvSourceNotFound'));
			return undefined;
		}
		plugin.openNewRow(sources[0], typeof name === 'string' ? name : '', cb);
		return undefined;
	});
}

export function patchValueSuggestions(plugin: CsvBasesPlugin, patcher: Patcher): void {
	patcher.patch(metadataCacheValues(plugin.app), 'getFrontmatterPropertyValuesForKey', orig => function (this: unknown, key: string) {
		const values = orig.apply(this, [key]) as string[];
		const source = plugin.suggestionSource;
		if (!source) return values;
		const extra = plugin.registry.columnValues(source, key);
		if (extra.length === 0) return values;
		const seen = new Set(values);
		return [...values, ...extra.filter(v => !seen.has(v))];
	});
}
