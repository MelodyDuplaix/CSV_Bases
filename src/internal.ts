import { App, BasesEntry, Component, FileView, Modal, ObjectValue, QueryController, TFile, TFolder, Vault, WorkspaceLeaf } from 'obsidian';
import type { Frontmatter } from './csv';

export interface BasesQuery {
	file?: TFile;
	unrecognizedData: Record<string, unknown>;
	save?: () => void;
}

export interface BasesContext {
	filter: { test(entry: BasesEntry): boolean } | null;
}

export interface NewItemCallback {
	(frontmatter: Frontmatter, file: TFile): void;
}

export interface NewItemMenu {
	queryController?: InternalQueryController;
	open(name?: string, cb?: NewItemCallback): Promise<void>;
}

export interface InternalQueryController extends Component {
	app: App;
	query: BasesQuery | null;
	ctx: BasesContext | null;
	results: Map<TFile, BasesEntry>;
	errors: Set<string>;
	queue: { stop(): void };
	initialScan: boolean;
	queryState: string | null;
	viewHeaderEl?: HTMLElement;
	newItemMenu?: NewItemMenu;
	readonly sourcePath: string;
	_loaded: boolean;
	currentFile?: TFile | null;
	csvBasesKey?: string | null;
	csvBasesProblems?: string[];
	view?: unknown;
	setQuery(query: BasesQuery | Error): void;
	runQuery(ctx: BasesContext): void;
	addResult(file: TFile, entry: BasesEntry): void;
	update(): void;
	requestNotifyView(): void;
}

export interface TransactionChange {
	file: TFile;
	start: Frontmatter;
	end: Frontmatter;
}

export type Transaction = (record: (changes: TransactionChange[]) => Promise<void>) => Promise<void>;

export function transactionOf(controller: InternalQueryController): Transaction | null {
	const view = controller.view as { createTransaction?: Transaction } | null | undefined;
	if (!view || typeof view.createTransaction !== 'function') return null;
	return record => view.createTransaction!.call(view, record);
}

export interface PropertyInfo {
	name: string;
	widget: string;
}

export interface MetadataTypeManager {
	properties: Record<string, PropertyInfo>;
	registeredTypeWidgets?: Record<string, PropertyWidget>;
	getAllProperties(): Record<string, PropertyInfo>;
	getPropertyInfo(name: string): PropertyInfo;
	getAssignedWidget?(name: string): string | null;
}

export interface PropertyWidgetContext {
	app: App;
	key: string;
	sourcePath: string;
	hoverSource: string;
	onChange(value: unknown): void;
	blur(): void;
	filterSuggestion?(text: string): boolean;
}

export interface PropertyWidgetComponent {
	focus?(mode?: string): void;
}

export interface PropertyWidget {
	type: string;
	icon: string;
	name(): string;
	render(el: HTMLElement, value: unknown, ctx: PropertyWidgetContext): PropertyWidgetComponent | void;
}

export function propertyWidget(app: App, type: string): PropertyWidget | null {
	const widgets = metadataTypeManager(app).registeredTypeWidgets;
	const w = widgets && Object.hasOwn(widgets, type) ? widgets[type] : null;
	return w && typeof w.render === 'function' ? w : null;
}

export function assignedWidget(app: App, name: string): string | null {
	const mtm = metadataTypeManager(app);
	return typeof mtm.getAssignedWidget === 'function' ? mtm.getAssignedWidget(name) ?? null : null;
}

export interface PropertyValuesSource {
	getFrontmatterPropertyValuesForKey(key: string): string[];
}

export function metadataCacheValues(app: App): PropertyValuesSource {
	return app.metadataCache as unknown as PropertyValuesSource;
}

export interface RowInfo {
	source: string;
	label: string;
	index: number;
	keyed: boolean;
	keyIndex: number;
	header: string[];
	row: Frontmatter;
}

export type VirtualFile = TFile & { csvBases: RowInfo };

type InternalEntry = BasesEntry & { frontmatter: Frontmatter; note: unknown };

const EntryCtor = BasesEntry as unknown as new (ctx: BasesContext, file: TFile) => InternalEntry;
const ObjectValueStatic = ObjectValue as unknown as { fromFrontMatter(app: App, file: TFile, fm: Frontmatter): unknown };
const TFileCtor = TFile as unknown as new (vault: Vault, path: string) => TFile;
const TFolderCtor = TFolder as unknown as new (vault: Vault, path: string) => TFolder;

export const queryControllerProto = QueryController.prototype as unknown as InternalQueryController;

export function isVirtual(file: unknown): file is VirtualFile {
	return !!file && typeof file === 'object' && 'csvBases' in file;
}

export function asController(c: unknown): InternalQueryController {
	return c as InternalQueryController;
}

export function metadataTypeManager(app: App): MetadataTypeManager {
	return (app as unknown as { metadataTypeManager: MetadataTypeManager }).metadataTypeManager;
}

export function createEntry(app: App, ctx: BasesContext, file: VirtualFile): BasesEntry {
	const entry = new EntryCtor(ctx, file);
	entry.frontmatter = file.csvBases.row;
	entry.note = ObjectValueStatic.fromFrontMatter(app, file, file.csvBases.row);
	return entry;
}

export function createVirtualFile(vault: Vault, path: string, parent: TFolder, source: TFile, info: RowInfo): VirtualFile {
	const vf = new TFileCtor(vault, path) as VirtualFile;
	vf.parent = parent;
	vf.stat = { ...source.stat };
	vf.csvBases = info;
	return vf;
}

export function createVirtualFolder(vault: Vault, path: string): TFolder {
	return new TFolderCtor(vault, path);
}

export function controllerOfLeaf(leaf: WorkspaceLeaf): InternalQueryController | null {
	const view = leaf.view as unknown as { controller?: InternalQueryController };
	return view.controller ?? null;
}

export function isExtensionRegistered(app: App, ext: string): boolean {
	const registry = (app as unknown as { viewRegistry?: { isExtensionRegistered(e: string): boolean } }).viewRegistry;
	return !!registry && registry.isExtensionRegistered(ext);
}

export function disableInitialFocus(modal: Modal): void {
	(modal as unknown as { hasInitialInputFocus: boolean }).hasInitialInputFocus = false;
}

export function rerenderEmbeddedBases(app: App): void {
	(app.workspace as unknown as { trigger(name: string): void }).trigger('post-processor-change');
}

export function hostFileOf(app: App, controller: InternalQueryController): TFile | null {
	const base = baseFileOf(app, controller);
	if (base) return base;
	const current = controller.currentFile;
	if (controller.query && !controller.query.file && current instanceof TFile && current.extension === 'md') return current;
	return null;
}

export function baseFileOf(app: App, controller: InternalQueryController): TFile | null {
	const file = controller.query?.file;
	if (file instanceof TFile && file.extension === 'base') return file;
	for (const leaf of app.workspace.getLeavesOfType('bases')) {
		if (controllerOfLeaf(leaf) !== controller) continue;
		const view = leaf.view;
		if (view instanceof FileView && view.file?.extension === 'base') return view.file;
	}
	return null;
}

export function openWithDefaultApp(app: App, path: string): boolean {
	const fn = (app as unknown as { openWithDefaultApp?: (p: string) => void }).openWithDefaultApp;
	if (!fn) return false;
	fn.call(app, path);
	return true;
}

export function availablePath(app: App, pathWithoutExt: string, ext: string): string {
	const vault = app.vault as unknown as { getAvailablePath?: (p: string, e: string) => string };
	if (vault.getAvailablePath) return vault.getAvailablePath(pathWithoutExt, ext);
	let candidate = `${pathWithoutExt}.${ext}`;
	for (let n = 1; app.vault.getAbstractFileByPath(candidate); n++) candidate = `${pathWithoutExt} ${n}.${ext}`;
	return candidate;
}
