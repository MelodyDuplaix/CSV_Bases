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

function removeKey(lines: string[], key: string): { out: string[]; at: number } {
	const re = new RegExp(`^${key}\\s*:`);
	const out: string[] = [];
	let at = -1;
	let skipping = false;
	for (const line of lines) {
		if (skipping) {
			if (/^(\s|-)/.test(line) && line.trim() !== '') continue;
			skipping = false;
		}
		if (re.test(line)) {
			skipping = true;
			if (at < 0) at = out.length;
			continue;
		}
		out.push(line);
	}
	return { out, at };
}

export function withSubpath(ref: string, subpath: string): string {
	const trimmed = ref.trim();
	const link = trimmed.match(/^\[\[([^\]|#]+)(#[^\]|]*)?((?:\|[^\]]*)?)\]\]$/);
	const suffix = subpath ? '#' + subpath : '';
	if (link) return `[[${link[1]}${suffix}${link[3]}]]`;
	const i = trimmed.indexOf('#');
	return (i < 0 ? trimmed : trimmed.slice(0, i)) + suffix;
}

export function setYamlKey(yaml: string, key: string, entry: string[] | null): string {
	const eol = yaml.includes('\r\n') ? '\r\n' : '\n';
	const { out, at } = removeKey(yaml.split(/\r?\n/), key);
	if (entry === null) return out.join(eol);
	let pos = key === 'csv' ? 0 : at;
	if (pos < 0 && key !== 'csv') {
		const csv = removeKey(out, 'csv');
		pos = csv.at < 0 ? 0 : csv.at + out.length - csv.out.length;
	}
	out.splice(Math.max(pos, 0), 0, ...entry);
	return out.join(eol);
}

export function setCsvKey(yaml: string, value: string | string[] | null): string {
	if (value === null) return setYamlKey(yaml, 'csv', null);
	const entry = Array.isArray(value)
		? ['csv:', ...value.map(v => '  - ' + yamlString(v))]
		: ['csv: ' + yamlString(value)];
	return setYamlKey(yaml, 'csv', entry);
}
