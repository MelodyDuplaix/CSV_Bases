export interface Reference {
	linkpath: string;
	subpath: string;
	wiki: boolean;
}

export function splitReference(text: string): Reference {
	const link = text.trim().match(/^\[\[([^\]|#]+)(#[^\]|]*)?(?:\|[^\]]*)?\]\]$/);
	if (link) return { linkpath: link[1].trim(), subpath: (link[2] ?? '').slice(1).trim(), wiki: true };
	const i = text.indexOf('#');
	return {
		linkpath: (i < 0 ? text : text.slice(0, i)).trim(),
		subpath: i < 0 ? '' : text.slice(i + 1).trim(),
		wiki: false
	};
}

export function matchesPath(linkpath: string, path: string): boolean {
	const lp = linkpath.replace(/^\/+/, '');
	if (!lp) return false;
	const candidates = path.endsWith('.md') ? [path, path.slice(0, -3)] : [path];
	return candidates.some(c => c === lp || c.endsWith('/' + lp));
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function replaceReference(text: string, oldRef: string, newRef: string): string {
	const re = new RegExp(`(^|[\\s"'\\[,:])${escapeRegExp(oldRef)}(?=["'\\],]|\\s*(?:#.*)?$)`, 'gm');
	return text.replace(re, (_m, before: string) => before + newRef);
}

export function referencesOf(raw: unknown): string[] {
	if (raw === undefined || raw === null) return [];
	const list = Array.isArray(raw) ? raw : [raw];
	return list.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim());
}

function yamlString(value: string): string {
	return JSON.stringify(value);
}

export function setCsvKey(yaml: string, value: string | string[] | null): string {
	const eol = yaml.includes('\r\n') ? '\r\n' : '\n';
	const lines = yaml.split(/\r?\n/);
	const out: string[] = [];
	let skipping = false;
	for (const line of lines) {
		if (skipping) {
			if (/^(\s|-)/.test(line) && line.trim() !== '') continue;
			skipping = false;
		}
		if (/^csv\s*:/.test(line)) {
			skipping = true;
			continue;
		}
		out.push(line);
	}
	if (value === null) return out.join(eol);
	const entry = Array.isArray(value)
		? ['csv:', ...value.map(v => '  - ' + yamlString(v))]
		: ['csv: ' + yamlString(value)];
	return [...entry, ...out].join(eol);
}
