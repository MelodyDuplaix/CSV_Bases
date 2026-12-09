import { App, FuzzySuggestModal, Modal, Notice, Setting, TextComponent, setIcon } from 'obsidian';
import { ColumnType, CsvOptions, Frontmatter, findKey, isListWidget, splitList, typeOf, typedCell, widgetOfType } from '../csv';
import { PropertyWidgetComponent, Transaction, VirtualFile, assignedWidget, propertyWidget } from '../internal';
import type { SourceItem } from '../sources';
import type CsvBasesPlugin from '../main';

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

export class RowModal extends Modal {
	private fields: Field[] = [];
	private fieldsEl!: HTMLElement;
	private newFieldInput: TextComponent | null = null;
	private widgets: Record<string, string> = {};
	private saving = false;

	private opts!: CsvOptions;

	constructor(private plugin: CsvBasesPlugin, private vf: VirtualFile, private transaction: Transaction | null) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl, titleEl, vf, plugin } = this;
		const { source, label, header, row } = vf.csvBases;
		const src = plugin.registry.getSource(source);
		if (src) for (const col of src.columns) this.widgets[col.name] = col.widget;
		this.opts = src ? plugin.registry.csvOptionsOf(src) : plugin.csvOptions();
		plugin.suggestionSource = source;

		titleEl.setText(vf.basename);
		this.modalEl.addClass('csv-bases-modal');
		contentEl.createEl('p', { text: label || source, cls: 'csv-bases-source' });
		this.fieldsEl = contentEl.createDiv({ cls: 'csv-bases-fields' });
		for (const h of header) this.addField(h, row[h] ?? null, this.widgetOf(h));

		let newName = '';
		new Setting(contentEl)
			.setName('Ajouter un champ')
			.setDesc('Crée une nouvelle colonne dans le CSV à l\'enregistrement.')
			.addText(t => {
				t.setPlaceholder('nom de la colonne').onChange(v => {
					newName = v.trim();
				});
				t.inputEl.addEventListener('keydown', e => {
					if (e.key === 'Enter' && !e.isComposing) {
						e.preventDefault();
						this.addNewField(newName);
					}
				});
				this.newFieldInput = t;
			})
			.addExtraButton(b => b
				.setIcon('lucide-plus')
				.setTooltip('Ajouter')
				.onClick(() => this.addNewField(newName)));

		new Setting(contentEl)
			.addButton(b => b
				.setButtonText('Supprimer la ligne')
				.setWarning()
				.onClick(() => {
					this.close();
					void plugin.requestRowDeletion(this.vf);
				}))
			.addButton(b => b.setButtonText('Annuler').onClick(() => this.close()))
			.addButton(b => b.setButtonText('Enregistrer').setCta().onClick(() => void this.save()));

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
		if ((widget === 'date' || widget === 'datetime') && value !== null) return String(value);
		return value;
	}

	private normalize(name: string, value: unknown, widget: string): unknown {
		if (value === undefined || value === '') return null;
		if (Array.isArray(value)) return value.length ? value : null;
		if (widget === 'text' && typeof value === 'string') return typedCell(value, this.forcedType(name), this.opts);
		return value;
	}

	private addField(name: string, raw: unknown, widget: string): Field {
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
					sourcePath: this.vf.csvBases.source.split('#')[0],
					hoverSource: 'properties',
					onChange: v => {
						field.value = this.normalize(name, v, widget);
					},
					blur: () => {}
				}) ?? null;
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
			input.value = Array.isArray(value) ? value.join(this.opts.listSeparator) : value === null ? '' : String(value);
			if (widget === 'number') input.inputMode = 'decimal';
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
			new Notice(`Le champ « ${name} » existe déjà.`);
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
		if (active instanceof HTMLElement && this.contentEl.contains(active)) active.blur();
		const apply = (fm: Frontmatter): void => {
			for (const f of this.fields) fm[findKey(fm, f.name) ?? f.name] = f.value;
		};
		try {
			const { registry } = this.plugin;
			if (this.transaction) {
				await this.transaction(async changes => {
					await registry.writeRow(this.vf, fm => {
						const start = JSON.parse(JSON.stringify(fm)) as Frontmatter;
						apply(fm);
						changes.push({ file: this.vf, start, end: fm });
					}, true);
				});
			} else {
				await registry.writeRow(this.vf, apply, true);
			}
			this.close();
		} catch (e) {
			console.error('[csv-bases]', e);
		} finally {
			this.saving = false;
		}
	}

	onClose(): void {
		if (this.plugin.suggestionSource === this.vf.csvBases.source) this.plugin.suggestionSource = null;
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
			.addButton(b => b.setButtonText('Annuler').onClick(() => this.close()))
			.addButton(b => b.setButtonText('Supprimer').setWarning().onClick(async () => {
				this.close();
				await this.onConfirm();
			}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class SourceSuggestModal extends FuzzySuggestModal<SourceItem> {
	constructor(app: App, private items: SourceItem[], private onChoose: (item: SourceItem) => void) {
		super(app);
		this.setPlaceholder('Choisir un fichier CSV ou un bloc CSV…');
	}

	getItems(): SourceItem[] {
		return this.items;
	}

	getItemText(item: SourceItem): string {
		if (item.kind === 'file') return item.file.path;
		const where = item.heading ? ` › ${item.heading}` : '';
		const id = item.id ? ` ^${item.id}` : '';
		return `${item.file.path}${where} › bloc CSV ${(item.index ?? 0) + 1}${id}`;
	}

	onChooseItem(item: SourceItem): void {
		this.onChoose(item);
	}
}
