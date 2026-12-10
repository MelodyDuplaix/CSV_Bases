import { App, FuzzySuggestModal, Modal, Notice, Setting, TextComponent, setIcon } from 'obsidian';
import { ColumnType, CsvOptions, Frontmatter, cellText, columnType, findKey, isListWidget, splitList, typeOf, typedCell, widgetOfType } from '../csv';
import { PropertyWidgetComponent, Transaction, VirtualFile, assignedWidget, disableInitialFocus, propertyWidget } from '../internal';
import type { Source, SourceItem } from '../sources';
import type CsvBasesPlugin from '../main';
import { t } from '../i18n';

interface Field {
	name: string;
	widget: string;
	value: unknown;
	component: PropertyWidgetComponent | null;
	inputEl: HTMLElement | null;
}

const FALLBACK_ICONS: Record<string, string> = {
	text: 'lucide-text',
	number: 'lucide-binary',
	checkbox: 'lucide-check-square',
	date: 'lucide-calendar',
	datetime: 'lucide-clock',
	multitext: 'lucide-list',
	tags: 'lucide-tags',
	aliases: 'lucide-forward'
};

export type RowTarget =
	| { kind: 'edit'; vf: VirtualFile; transaction: Transaction | null }
	| { kind: 'new'; source: Source; name: string; initial: Frontmatter };

export class RowModal extends Modal {
	private fields: Field[] = [];
	private fieldsEl!: HTMLElement;
	private newFieldInput: TextComponent | null = null;
	private widgets: Record<string, string> = {};
	private saving = false;

	private opts!: CsvOptions;
	private sourceId = '';
	private keyColumn: string | null = null;

	constructor(private plugin: CsvBasesPlugin, private target: RowTarget) {
		super(plugin.app);
		disableInitialFocus(this);
	}

	onOpen(): void {
		const { contentEl, titleEl, target, plugin } = this;
		const editing = target.kind === 'edit';
		this.sourceId = editing ? target.vf.csvBases.source : target.source.id;
		const src = editing ? plugin.registry.getSource(this.sourceId) : target.source;
		const label = editing ? target.vf.csvBases.label : target.source.label;
		const header = editing ? target.vf.csvBases.header : target.source.header;
		const row = editing ? target.vf.csvBases.row : target.initial;
		if (src) for (const col of src.columns) this.widgets[col.name] = col.widget;
		this.opts = src ? plugin.registry.csvOptionsOf(src) : plugin.csvOptions();
		this.keyColumn = src ? plugin.registry.keyColumn(src) : null;
		plugin.suggestionSource = this.sourceId;

		titleEl.setText(editing ? target.vf.basename : t('modal.newRow'));
		this.modalEl.addClass('csv-bases-modal');
		contentEl.createEl('p', { text: label || this.sourceId, cls: 'csv-bases-source' });
		this.fieldsEl = contentEl.createDiv({ cls: 'csv-bases-fields' });
		for (const h of header) {
			const k = findKey(row, h);
			let value = k === undefined ? null : row[k] ?? null;
			if (target.kind === 'new' && h === this.keyColumn) value = target.name || null;
			this.addField(h, value, this.widgetOf(h), !editing && h === this.keyColumn ? plugin.newRowName() : undefined);
		}
		for (const k of Object.keys(row)) {
			if (!header.some(h => h.toLowerCase() === k.toLowerCase())) this.addField(k, row[k] ?? null, this.widgetOf(k));
		}

		let newName = '';
		new Setting(contentEl)
			.setName(t('modal.addField'))
			.setDesc(t('modal.addFieldDesc'))
			.addText(text => {
				text.setPlaceholder(t('modal.columnName')).onChange(v => {
					newName = v.trim();
				});
				text.inputEl.addEventListener('keydown', e => {
					if (e.key === 'Enter' && !e.isComposing) {
						e.preventDefault();
						this.addNewField(newName);
					}
				});
				this.newFieldInput = text;
			})
			.addExtraButton(b => b
				.setIcon('lucide-plus')
				.setTooltip(t('modal.add'))
				.onClick(() => this.addNewField(newName)));

		const buttons = new Setting(contentEl);
		if (target.kind === 'edit') {
			buttons.addButton(b => b
				.setButtonText(t('modal.deleteRow'))
				.setDestructive()
				.onClick(() => {
					this.close();
					void plugin.requestRowDeletion(target.vf);
				}));
		}
		buttons
			.addButton(b => b.setButtonText(t('modal.cancel')).onClick(() => this.close()))
			.addButton(b => b.setButtonText(t('modal.save')).setCta().onClick(() => void this.save()));

		this.scope.register(['Mod'], 'Enter', e => {
			e.preventDefault();
			void this.save();
			return false;
		});
	}

	private widgetOf(name: string): string {
		const forced = this.forcedType(name);
		if (forced) return widgetOfType(forced);
		return assignedWidget(this.app, name) ?? this.widgets[name] ?? 'text';
	}

	private forcedType(name: string): ColumnType | undefined {
		return typeOf(this.opts, name);
	}

	private initialValue(value: unknown, widget: string): unknown {
		if (isListWidget(widget)) return splitList(value, this.opts.listSeparator);
		if ((widget === 'date' || widget === 'datetime') && value !== null) return cellText(value);
		return value;
	}

	private normalize(name: string, value: unknown, widget: string): unknown {
		if (value === undefined || value === '') return null;
		if (Array.isArray(value)) return value.length ? value : null;
		if (widget === 'text' && typeof value === 'string') return typedCell(value, this.forcedType(name), this.opts);
		return value;
	}

	private addField(name: string, raw: unknown, widget: string, placeholder?: string): Field {
		const field: Field = { name, widget, value: raw, component: null, inputEl: null };
		const value = this.initialValue(raw, widget);
		const native = propertyWidget(this.app, widget) ?? propertyWidget(this.app, 'text');
		const rowEl = this.fieldsEl.createDiv({ cls: 'csv-bases-field', attr: { 'data-property-key': name.toLowerCase() } });
		const keyEl = rowEl.createDiv({ cls: 'csv-bases-field-key' });
		const iconEl = keyEl.createSpan({ cls: 'csv-bases-field-icon' });
		setIcon(iconEl, native?.icon ?? FALLBACK_ICONS[widget] ?? 'lucide-text');
		keyEl.createSpan({ cls: 'csv-bases-field-name', text: name });
		const valueEl = rowEl.createDiv({ cls: 'csv-bases-field-value metadata-property-value' });

		if (native) {
			try {
				field.component = native.render(valueEl, value, {
					app: this.app,
					key: name,
					sourcePath: this.sourceId.split('#')[0],
					hoverSource: 'properties',
					onChange: v => {
						field.value = this.normalize(name, v, widget);
					},
					blur: () => {},
					filterSuggestion: name === this.keyColumn ? () => false : undefined
				}) ?? null;
				if (placeholder) valueEl.querySelector('[placeholder]')?.setAttr('placeholder', placeholder);
				return this.register(field);
			} catch (e) {
				console.warn('[csv-bases]', name, e);
				valueEl.empty();
			}
		}
		if (widget === 'checkbox') {
			const input = valueEl.createEl('input', { type: 'checkbox' });
			input.checked = value === true;
			input.addEventListener('change', () => {
				field.value = input.checked;
			});
			field.inputEl = input;
		} else {
			const input = valueEl.createEl('input', { type: 'text', cls: 'csv-bases-field-input' });
			input.value = Array.isArray(value) ? value.map(cellText).join(this.opts.listSeparator) : cellText(value);
			if (widget === 'number') input.inputMode = 'decimal';
			if (placeholder) input.placeholder = placeholder;
			input.addEventListener('input', () => {
				field.value = this.normalize(name, input.value, 'text');
			});
			field.inputEl = input;
		}
		return this.register(field);
	}

	private register(field: Field): Field {
		this.fields.push(field);
		return field;
	}

	private focusField(field: Field): void {
		if (field.component?.focus) field.component.focus('end');
		else field.inputEl?.focus();
	}

	private addNewField(name: string): void {
		if (!name) return;
		if (this.fields.some(f => f.name.toLowerCase() === name.toLowerCase())) {
			new Notice(t('notice.fieldExists', { name }));
			return;
		}
		const field = this.addField(name, null, assignedWidget(this.app, name) ?? 'text');
		this.newFieldInput?.setValue('');
		this.focusField(field);
	}

	private async save(): Promise<void> {
		if (this.saving) return;
		this.saving = true;
		const active = this.contentEl.doc.activeElement;
		if (active && 'blur' in active && this.contentEl.contains(active)) (active as HTMLElement).blur();
		const apply = (fm: Frontmatter): void => {
			for (const f of this.fields) fm[findKey(fm, f.name) ?? f.name] = f.value;
		};
		const { target } = this;
		try {
			const { registry } = this.plugin;
			if (target.kind === 'new') {
				const keyField = this.fields.find(f => f.name === this.keyColumn);
				const name = cellText(keyField?.value);
				await this.plugin.addRow(target.source, name, fm => {
					for (const f of this.fields) if (f !== keyField && f.value !== null) fm[f.name] = f.value;
				});
			} else if (target.transaction) {
				const { vf, transaction } = target;
				await transaction(async changes => {
					await registry.writeRow(vf, fm => {
						const start = JSON.parse(JSON.stringify(fm)) as Frontmatter;
						apply(fm);
						changes.push({ file: vf, start, end: fm });
					}, true);
				});
			} else {
				await registry.writeRow(target.vf, apply, true);
			}
			this.close();
		} catch (e) {
			console.error('[csv-bases]', e);
		} finally {
			this.saving = false;
		}
	}

	onClose(): void {
		if (this.plugin.suggestionSource === this.sourceId) this.plugin.suggestionSource = null;
		this.contentEl.empty();
	}
}

export class ConfirmModal extends Modal {
	constructor(app: App, private heading: string, private message: string, private onConfirm: () => Promise<void> | void) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, titleEl } = this;
		titleEl.setText(this.heading);
		contentEl.createEl('p', { text: this.message });
		new Setting(contentEl)
			.addButton(b => b.setButtonText(t('modal.cancel')).onClick(() => this.close()))
			.addButton(b => b.setButtonText(t('modal.delete')).setDestructive().onClick(async () => {
				this.close();
				await this.onConfirm();
			}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface OptionsDraft {
	raw: Record<string, unknown>;
	columns: string[];
	listSeparator: string;
}

const COLUMN_TYPES: ColumnType[] = ['text', 'number', 'checkbox', 'date', 'datetime', 'list'];
const MANAGED = ['id', 'listSeparator', 'types'];

export class CsvOptionsModal extends Modal {
	private id = '';
	private separator = '';
	private types: Record<string, string> = {};

	constructor(app: App, private draft: OptionsDraft, private onSave: (value: Record<string, unknown> | null) => Promise<void>) {
		super(app);
		const raw = draft.raw;
		if (typeof raw.id === 'string') this.id = raw.id;
		if (typeof raw.listSeparator === 'string') this.separator = raw.listSeparator;
		if (raw.types && typeof raw.types === 'object' && !Array.isArray(raw.types)) {
			for (const [col, value] of Object.entries(raw.types as Record<string, unknown>)) {
				const type = columnType(value);
				if (type) this.types[col] = type;
			}
		}
	}

	onOpen(): void {
		const { contentEl, titleEl } = this;
		const { columns } = this.draft;
		titleEl.setText(t('options.title'));
		new Setting(contentEl)
			.setName(t('options.idName'))
			.setDesc(t('options.idDesc'))
			.addDropdown(d => {
				d.addOption('', t('options.firstColumn'));
				for (const c of columns) d.addOption(c, c);
				if (this.id && !columns.includes(this.id)) d.addOption(this.id, this.id);
				d.setValue(this.id).onChange(v => { this.id = v; });
			});
		new Setting(contentEl)
			.setName(t('options.separatorName'))
			.setDesc(t('options.separatorDesc'))
			.addText(x => x.setPlaceholder(this.draft.listSeparator).setValue(this.separator).onChange(v => { this.separator = v; }));
		if (columns.length) {
			new Setting(contentEl).setName(t('options.typesName')).setDesc(t('options.typesDesc')).setHeading();
			for (const c of columns) {
				const key = this.typeKey(c);
				new Setting(contentEl).setName(c).addDropdown(d => {
					d.addOption('', t('options.type.auto'));
					for (const type of COLUMN_TYPES) d.addOption(type, t(`options.type.${type}`));
					d.setValue(key ? this.types[key] : '').onChange(v => {
						const k = this.typeKey(c);
						if (k) delete this.types[k];
						if (v) this.types[c] = v;
					});
				});
			}
		}
		new Setting(contentEl)
			.addButton(b => b.setButtonText(t('options.reset')).setDestructive().onClick(() => void this.finish(null)))
			.addButton(b => b.setButtonText(t('modal.cancel')).onClick(() => this.close()))
			.addButton(b => b.setButtonText(t('modal.save')).setCta().onClick(() => void this.finish(this.build())));
	}

	private typeKey(column: string): string | undefined {
		const low = column.toLowerCase();
		return Object.keys(this.types).find(k => k.toLowerCase() === low);
	}

	private build(): Record<string, unknown> | null {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(this.draft.raw)) if (!MANAGED.includes(k)) out[k] = v;
		if (this.id) out.id = this.id;
		if (this.separator) out.listSeparator = this.separator;
		if (Object.keys(this.types).length) out.types = { ...this.types };
		return Object.keys(out).length ? out : null;
	}

	private async finish(value: Record<string, unknown> | null): Promise<void> {
		this.close();
		await this.onSave(value);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class SourceSuggestModal extends FuzzySuggestModal<SourceItem> {
	constructor(app: App, private items: SourceItem[], private onChoose: (item: SourceItem) => void) {
		super(app);
		this.setPlaceholder(t('modal.pickSource'));
	}

	getItems(): SourceItem[] {
		return this.items;
	}

	getItemText(item: SourceItem): string {
		if (item.kind === 'file') return item.file.path;
		const where = item.heading ? ` › ${item.heading}` : '';
		const id = item.id ? ` ^${item.id}` : '';
		const kind = item.format === 'table' ? 'source.tableNumber' : 'source.blockNumber';
		return `${item.file.path}${where} › ${t(kind, { n: (item.index ?? 0) + 1 })}${id}`;
	}

	onChooseItem(item: SourceItem): void {
		this.onChoose(item);
	}
}
