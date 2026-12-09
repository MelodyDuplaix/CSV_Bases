import { App, PluginSettingTab, Setting } from 'obsidian';
import type { DecimalSeparator } from './csv';
import type CsvBasesPlugin from './main';

export type RowClickAction = 'modal' | 'source';

export interface CsvBasesSettings {
	showToolbarButton: boolean;
	exposeColumnsAsProperties: boolean;
	detectTypes: boolean;
	decimalSeparator: DecimalSeparator;
	listSeparator: string;
	newRowName: string;
	confirmRowDeletion: boolean;
	allowNewColumns: boolean;
	rowClickAction: RowClickAction;
}

export const DEFAULT_SETTINGS: CsvBasesSettings = {
	showToolbarButton: true,
	exposeColumnsAsProperties: true,
	detectTypes: true,
	decimalSeparator: 'auto',
	listSeparator: ', ',
	newRowName: 'Sans titre',
	confirmRowDeletion: true,
	allowNewColumns: true,
	rowClickAction: 'modal'
};

export class CsvBasesSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: CsvBasesPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl, plugin } = this;
		const s = plugin.settings;
		containerEl.empty();

		new Setting(containerEl).setName('Interface').setHeading();

		new Setting(containerEl)
			.setName('Bouton dans la barre d\'outils des bases')
			.setDesc('Ajoute un bouton « Source CSV » à côté de Trier, Filtrer, etc. pour choisir, ouvrir ou retirer la source.')
			.addToggle(t => t.setValue(s.showToolbarButton).onChange(async v => {
				s.showToolbarButton = v;
				await plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Clic sur une ligne')
			.setDesc('Ce qui se passe quand on clique sur le nom d\'une ligne dans une vue.')
			.addDropdown(d => d
				.addOption('modal', 'Ouvrir le formulaire d\'édition')
				.addOption('source', 'Ouvrir la source (note ou CSV)')
				.setValue(s.rowClickAction)
				.onChange(async v => {
					s.rowClickAction = v as CsvBasesSettings['rowClickAction'];
					await plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Confirmer la suppression d\'une ligne')
			.addToggle(t => t.setValue(s.confirmRowDeletion).onChange(async v => {
				s.confirmRowDeletion = v;
				await plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Nom des nouvelles lignes')
			.setDesc('Valeur mise dans la première colonne d\'une ligne créée avec le bouton « Nouveau ». Un numéro est ajouté si le nom existe déjà.')
			.addText(t => t.setValue(s.newRowName).onChange(async v => {
				s.newRowName = v.trim() || DEFAULT_SETTINGS.newRowName;
				await plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Proposer les colonnes CSV comme propriétés')
			.setDesc('Nécessaire pour grouper, trier ou filtrer sur une colonne qui n\'existe dans aucune note. Effet de bord : ces colonnes apparaissent aussi dans le panneau « Toutes les propriétés ».')
			.addToggle(t => t.setValue(s.exposeColumnsAsProperties).onChange(async v => {
				s.exposeColumnsAsProperties = v;
				await plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Créer une colonne pour une propriété inconnue')
			.setDesc('Quand une vue ou un autre plugin écrit une propriété qui n\'existe pas dans le CSV. Une notice signale chaque colonne ajoutée. Désactivé, ces propriétés sont ignorées. Le formulaire peut toujours ajouter un champ.')
			.addToggle(t => t.setValue(s.allowNewColumns).onChange(async v => {
				s.allowNewColumns = v;
				await plugin.saveSettings();
			}));

		new Setting(containerEl).setName('Lecture et écriture des valeurs').setHeading();

		new Setting(containerEl)
			.setName('Détecter les nombres et les booléens')
			.setDesc('Désactivé, toutes les cellules sont lues comme du texte.')
			.addToggle(t => t.setValue(s.detectTypes).onChange(async v => {
				s.detectTypes = v;
				await plugin.saveSettings(true);
			}));

		new Setting(containerEl)
			.setName('Séparateur décimal à l\'écriture')
			.setDesc('Automatique : virgule si le CSV en contient déjà, point sinon.')
			.addDropdown(d => d
				.addOption('auto', 'Automatique')
				.addOption('.', 'Point (4.5)')
				.addOption(',', 'Virgule (4,5)')
				.setValue(s.decimalSeparator)
				.onChange(async v => {
					s.decimalSeparator = v as DecimalSeparator;
					await plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Séparateur des listes')
			.setDesc('Utilisé pour écrire une propriété de type liste dans une seule cellule.')
			.addText(t => t.setValue(s.listSeparator).onChange(async v => {
				s.listSeparator = v || DEFAULT_SETTINGS.listSeparator;
				await plugin.saveSettings();
			}));

		new Setting(containerEl).setName('Sources chargées').setHeading();
		const sources = plugin.registry.listSources();
		if (sources.length === 0) {
			containerEl.createEl('p', { text: 'Aucune source chargée pour l\'instant.', cls: 'setting-item-description' });
		}
		for (const src of sources) {
			new Setting(containerEl)
				.setName(src.label)
				.setDesc(`${src.files.length} ligne(s) · ${src.header.length} colonne(s) · séparateur « ${src.delimiter === '\t' ? 'tab' : src.delimiter} »`);
		}
	}
}
