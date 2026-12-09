import { Menu, setIcon } from 'obsidian';
import { InternalQueryController, hostFileOf } from './internal';
import type CsvBasesPlugin from './main';

const ITEM_CLASS = 'csv-bases-toolbar-item';
const TRANSIENT_CLASSES = ['is-active', 'has-active-menu', 'is-disabled'];

export function shortName(ref: string): string {
	const inner = ref.replace(/^\[\[|\]\]$/g, '').split('|')[0];
	const [path, sub] = inner.split('#');
	const name = path.split('/').pop() ?? path;
	return sub ? `${name} › ${sub}` : name;
}

export class ToolbarButtons {
	constructor(private plugin: CsvBasesPlugin) {}

	update(controller: InternalQueryController): void {
		const toolbar = controller.viewHeaderEl?.querySelector<HTMLElement>('.bases-toolbar') ?? null;
		const existing = toolbar?.querySelector<HTMLElement>(`:scope > .${ITEM_CLASS}`) ?? null;
		const base = hostFileOf(this.plugin.app, controller);
		if (!toolbar || !base || !this.plugin.settings.showToolbarButton) {
			existing?.remove();
			return;
		}
		const item = existing ?? this.build(toolbar, controller);
		const button = item.querySelector<HTMLElement>('.csv-bases-toolbar-button');
		const label = item.querySelector<HTMLElement>('.csv-bases-toolbar-label');
		const refs = this.plugin.registry.references(controller) ?? [];
		const text = refs.length === 0 ? 'Source CSV' : refs.length === 1 ? shortName(refs[0]) : `${refs.length} sources CSV`;
		const problems = controller.csvBasesProblems ?? [];
		label?.setText(text);
		button?.toggleClass('is-active', refs.length > 0);
		button?.toggleClass('csv-bases-has-problem', problems.length > 0);
		const icon = button?.querySelector<HTMLElement>('.csv-bases-toolbar-icon');
		if (icon && icon.dataset.icon !== (problems.length ? 'warn' : 'ok')) {
			icon.dataset.icon = problems.length ? 'warn' : 'ok';
			setIcon(icon, problems.length ? 'lucide-alert-triangle' : 'lucide-sheet');
		}
		const tip = refs.length ? `Source CSV : ${refs.join(', ')}` : 'Définir une source CSV';
		button?.setAttr('aria-label', problems.length ? `${tip}\n${problems.join('\n')}` : tip);
	}

	remove(controller: InternalQueryController): void {
		controller.viewHeaderEl?.querySelectorAll(`.${ITEM_CLASS}`).forEach(el => el.remove());
	}

	private build(toolbar: HTMLElement, controller: InternalQueryController): HTMLElement {
		const refItem = toolbar.querySelector<HTMLElement>('.bases-toolbar-item:not(.bases-toolbar-new-item-menu)');
		const refButton = refItem?.firstElementChild as HTMLElement | null;
		const buttonCls = (refButton?.className || 'text-icon-button')
			.split(/\s+/)
			.filter(c => c && !TRANSIENT_CLASSES.includes(c));
		const iconCls = refButton?.children[0]?.className || 'text-button-icon';
		const labelCls = refButton?.children[1]?.className || 'text-button-label';

		const item = toolbar.createDiv({ cls: ['bases-toolbar-item', ITEM_CLASS] });
		const button = item.createDiv({ cls: [...buttonCls, 'csv-bases-toolbar-button'], attr: { tabindex: '0', role: 'button' } });
		const icon = button.createSpan({ cls: [iconCls, 'csv-bases-toolbar-icon'] });
		icon.dataset.icon = 'ok';
		setIcon(icon, 'lucide-sheet');
		button.createSpan({ cls: [labelCls, 'csv-bases-toolbar-label'] });

		const newItem = toolbar.querySelector<HTMLElement>(':scope > .bases-toolbar-new-item-menu');
		if (newItem) toolbar.insertBefore(item, newItem);

		button.addEventListener('click', evt => this.openMenu(controller, evt));
		button.addEventListener('keydown', evt => {
			if (evt.key !== 'Enter' && evt.key !== ' ') return;
			evt.preventDefault();
			const rect = button.getBoundingClientRect();
			this.openMenu(controller, null, { x: rect.left, y: rect.bottom });
		});
		return item;
	}

	private openMenu(controller: InternalQueryController, evt: MouseEvent | null, pos?: { x: number; y: number }): void {
		const { plugin } = this;
		const base = hostFileOf(plugin.app, controller);
		if (!base) return;
		const refs = plugin.registry.references(controller) ?? [];
		const menu = new Menu();
		for (const ref of refs) {
			menu.addItem(i => i
				.setTitle(`Ouvrir ${shortName(ref)}`)
				.setIcon('lucide-file-symlink')
				.onClick(() => plugin.openReference(ref, controller.sourcePath)));
		}
		if (refs.length) menu.addSeparator();
		menu.addItem(i => i
			.setTitle(refs.length ? 'Changer de source…' : 'Choisir une source…')
			.setIcon('lucide-sheet')
			.onClick(() => plugin.pickSource(base, controller, 'replace')));
		if (refs.length) {
			menu.addItem(i => i
				.setTitle('Ajouter une source…')
				.setIcon('lucide-plus')
				.onClick(() => plugin.pickSource(base, controller, 'append')));
			menu.addItem(i => i
				.setTitle('Retirer la source')
				.setIcon('lucide-x')
				.setWarning(true)
				.onClick(() => plugin.setSources(base, null, controller)));
		}
		if (evt) menu.showAtMouseEvent(evt);
		else if (pos) menu.showAtPosition(pos);
	}
}
