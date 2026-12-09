import { App, FuzzySuggestModal, Modal, Notice, Setting, TextComponent } from 'obsidian';
import { CellValue, findKey, typed } from '../csv';
import type { VirtualFile } from '../internal';
import type { SourceItem } from '../sources';
import type CsvBasesPlugin from '../main';

interface Field {
	name: string;
	widget: string;
	value: CellValue;
}

export class RowModal extends Modal {
	private fields: Field[] = [];
	private fieldsEl!: HTMLElement;
	private newFieldInput: TextComponent | null = null;
	private saving = false;

	constructor(private plugin: CsvBasesPlugin, private vf: VirtualFile) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl, titleEl, vf, plugin } = this;
		const { source, label, header, row } = vf.csvBases;
		const src = plugin.registry.getSource(source);
		const widgets: Record<string, string> = {};
		if (src) for (const col of src.columns) widgets[col.name] = col.widget;

		titleEl.setText(vf.basename);
		this.modalEl.addClass('csv-bases-modal');
		contentEl.createEl('p', { text: label || source, cls: 'csv-bases-source' });
		this.fieldsEl = contentEl.createDiv({ cls: 'csv-bases-fields' });
		for (const h of header) this.addField(h, (row[h] ?? null) as CellValue, widgets[h] ?? 'text');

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

	private addField(name: string, value: CellValue, widget: string): Setting {
		const field: Field = { name, widget, value };
		const setting = new Setting(this.fieldsEl).setName(name);
		if (widget === 'checkbox') {
			setting.addToggle(t => t.setValue(value === true).onChange(v => {
				field.value = v;
			}));
		} else {
			setting.addText(t => {
				t.setValue(value === null ? '' : String(value)).onChange(v => {
					field.value = typed(v, this.plugin.csvOptions());
				});
				if (widget === 'number') t.inputEl.inputMode = 'decimal';
			});
		}
		this.fields.push(field);
		return setting;
	}

	private addNewField(name: string): void {
		if (!name) return;
		if (this.fields.some(f => f.name.toLowerCase() === name.toLowerCase())) {
			new Notice(`Le champ « ${name} » existe déjà.`);
			return;
		}
		const setting = this.addField(name, null, 'text');
		this.newFieldInput?.setValue('');
		setting.controlEl.querySelector('input')?.focus();
	}

	private async save(): Promise<void> {
		if (this.saving) return;
		this.saving = true;
		try {
			await this.plugin.registry.writeRow(this.vf, fm => {
				for (const f of this.fields) fm[findKey(fm, f.name) ?? f.name] = f.value;
			});
			this.close();
		} catch (e) {
			console.error('[csv-bases]', e);
		} finally {
			this.saving = false;
		}
	}

	onClose(): void {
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
