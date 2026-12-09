import { App, PluginSettingTab, SettingDefinitionItem } from 'obsidian';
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

type SettingKey = keyof CsvBasesSettings;

const RELOAD_KEYS: SettingKey[] = ['detectTypes'];

export class CsvBasesSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: CsvBasesPlugin) {
		super(app, plugin);
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as SettingKey];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings as unknown as Record<string, unknown>;
		let next = value;
		if (key === 'newRowName') next = String(value).trim() || DEFAULT_SETTINGS.newRowName;
		if (key === 'listSeparator') next = value === '' ? DEFAULT_SETTINGS.listSeparator : value;
		settings[key] = next;
		await this.plugin.saveSettings(RELOAD_KEYS.includes(key as SettingKey));
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		const sources = this.plugin.registry.listSources();
		return [
			{
				name: 'Bouton dans la barre d\'outils des bases',
				desc: 'Ajoute une icône « Source CSV » à côté de Trier, Filtrer, etc. pour choisir, ouvrir ou retirer la source.',
				control: { type: 'toggle', key: 'showToolbarButton', defaultValue: DEFAULT_SETTINGS.showToolbarButton }
			},
			{
				name: 'Clic sur une ligne',
				desc: 'Ce qui se passe quand on clique sur le nom d\'une ligne dans une vue.',
				control: {
					type: 'dropdown',
					key: 'rowClickAction',
					defaultValue: DEFAULT_SETTINGS.rowClickAction,
					options: { modal: 'Ouvrir le formulaire d\'édition', source: 'Ouvrir la source (note ou CSV)' }
				}
			},
			{
				name: 'Confirmer la suppression d\'une ligne',
				control: { type: 'toggle', key: 'confirmRowDeletion', defaultValue: DEFAULT_SETTINGS.confirmRowDeletion }
			},
			{
				name: 'Nom des nouvelles lignes',
				desc: 'Nom donné à une ligne créée avec « Nouveau » quand le champ du nom reste vide. Un numéro est ajouté si le nom existe déjà.',
				control: { type: 'text', key: 'newRowName', defaultValue: DEFAULT_SETTINGS.newRowName, placeholder: DEFAULT_SETTINGS.newRowName }
			},
			{
				name: 'Créer une colonne pour une propriété inconnue',
				desc: 'Quand une vue ou un autre plugin écrit une propriété qui n\'existe pas dans le CSV. Une notice signale chaque colonne ajoutée. Désactivé, ces propriétés sont ignorées. Le formulaire peut toujours ajouter un champ.',
				control: { type: 'toggle', key: 'allowNewColumns', defaultValue: DEFAULT_SETTINGS.allowNewColumns }
			},
			{
				name: 'Proposer les colonnes CSV comme propriétés',
				desc: 'Nécessaire pour grouper, trier ou filtrer sur une colonne qui n\'existe dans aucune note. Effet de bord : ces colonnes apparaissent aussi dans le panneau « Toutes les propriétés ».',
				control: { type: 'toggle', key: 'exposeColumnsAsProperties', defaultValue: DEFAULT_SETTINGS.exposeColumnsAsProperties }
			},
			{
				type: 'group',
				heading: 'Lecture et écriture des valeurs',
				items: [
					{
						name: 'Détecter les nombres et les booléens',
						desc: 'Désactivé, toutes les cellules sont lues comme du texte.',
						control: { type: 'toggle', key: 'detectTypes', defaultValue: DEFAULT_SETTINGS.detectTypes }
					},
					{
						name: 'Séparateur décimal à l\'écriture',
						desc: 'Automatique : virgule si le CSV en contient déjà, point sinon.',
						control: {
							type: 'dropdown',
							key: 'decimalSeparator',
							defaultValue: DEFAULT_SETTINGS.decimalSeparator,
							options: { auto: 'Automatique', '.': 'Point (4.5)', ',': 'Virgule (4,5)' }
						}
					},
					{
						name: 'Séparateur des listes',
						desc: 'Utilisé pour écrire une propriété de type liste dans une seule cellule.',
						control: { type: 'text', key: 'listSeparator', defaultValue: DEFAULT_SETTINGS.listSeparator }
					}
				]
			},
			{
				type: 'group',
				heading: 'Sources chargées',
				items: sources.length === 0
					? [{ name: 'Aucune source chargée pour l\'instant.', searchable: false }]
					: sources.map(src => ({
						id: src.id,
						name: src.label,
						desc: `${src.files.length} ligne(s) · ${src.header.length} colonne(s) · séparateur « ${src.delimiter === '\t' ? 'tab' : src.delimiter} »`,
						searchable: false
					}))
			}
		];
	}
}
