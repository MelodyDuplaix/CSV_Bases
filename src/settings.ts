import { App, PluginSettingTab, SettingDefinitionItem } from 'obsidian';
import type { DecimalSeparator } from './csv';
import type CsvBasesPlugin from './main';
import { t } from './i18n';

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
	newRowName: '',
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
		if (key === 'newRowName') next = String(value).trim();
		if (key === 'listSeparator') next = value === '' ? DEFAULT_SETTINGS.listSeparator : value;
		settings[key] = next;
		await this.plugin.saveSettings(RELOAD_KEYS.includes(key as SettingKey));
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		const sources = this.plugin.registry.listSources();
		return [
			{
				name: t('settings.toolbar'),
				desc: t('settings.toolbarDesc'),
				control: { type: 'toggle', key: 'showToolbarButton', defaultValue: DEFAULT_SETTINGS.showToolbarButton }
			},
			{
				name: t('settings.rowClick'),
				desc: t('settings.rowClickDesc'),
				control: {
					type: 'dropdown',
					key: 'rowClickAction',
					defaultValue: DEFAULT_SETTINGS.rowClickAction,
					options: { modal: t('settings.rowClickModal'), source: t('settings.rowClickSource') }
				}
			},
			{
				name: t('settings.confirmDeletion'),
				control: { type: 'toggle', key: 'confirmRowDeletion', defaultValue: DEFAULT_SETTINGS.confirmRowDeletion }
			},
			{
				name: t('settings.newRowName'),
				desc: t('settings.newRowNameDesc'),
				control: { type: 'text', key: 'newRowName', defaultValue: DEFAULT_SETTINGS.newRowName, placeholder: t('row.untitled') }
			},
			{
				name: t('settings.allowNewColumns'),
				desc: t('settings.allowNewColumnsDesc'),
				control: { type: 'toggle', key: 'allowNewColumns', defaultValue: DEFAULT_SETTINGS.allowNewColumns }
			},
			{
				name: t('settings.exposeColumns'),
				desc: t('settings.exposeColumnsDesc'),
				control: { type: 'toggle', key: 'exposeColumnsAsProperties', defaultValue: DEFAULT_SETTINGS.exposeColumnsAsProperties }
			},
			{
				type: 'group',
				heading: t('settings.values'),
				items: [
					{
						name: t('settings.detectTypes'),
						desc: t('settings.detectTypesDesc'),
						control: { type: 'toggle', key: 'detectTypes', defaultValue: DEFAULT_SETTINGS.detectTypes }
					},
					{
						name: t('settings.decimal'),
						desc: t('settings.decimalDesc'),
						control: {
							type: 'dropdown',
							key: 'decimalSeparator',
							defaultValue: DEFAULT_SETTINGS.decimalSeparator,
							options: { auto: t('settings.decimalAuto'), '.': t('settings.decimalDot'), ',': t('settings.decimalComma') }
						}
					},
					{
						name: t('settings.listSeparator'),
						desc: t('settings.listSeparatorDesc'),
						control: { type: 'text', key: 'listSeparator', defaultValue: DEFAULT_SETTINGS.listSeparator }
					}
				]
			},
			{
				type: 'group',
				heading: t('settings.sources'),
				items: sources.length === 0
					? [{ name: t('settings.noSources'), searchable: false }]
					: sources.map(src => ({
						id: src.id,
						name: src.label,
						desc: t('settings.sourceDesc', { rows: src.files.length, columns: src.header.length, delimiter: src.delimiter === '\t' ? 'tab' : src.delimiter }),
						searchable: false
					}))
			}
		];
	}
}
