import esbuild from 'esbuild';
import process from 'process';
import { builtinModules } from 'node:module';
import fs from 'fs';
import path from 'path';

const prod = process.argv[2] === 'production';

function pluginDir() {
	if (process.env.CSV_BASES_PLUGIN_DIR) return process.env.CSV_BASES_PLUGIN_DIR;
	if (fs.existsSync('dev.config.json')) {
		const cfg = JSON.parse(fs.readFileSync('dev.config.json', 'utf8'));
		if (cfg.pluginDir) return cfg.pluginDir;
	}
	return null;
}

const copyToVault = {
	name: 'copy-to-vault',
	setup(build) {
		build.onEnd(result => {
			const dir = pluginDir();
			if (!dir || result.errors.length) return;
			fs.mkdirSync(dir, { recursive: true });
			for (const f of ['main.js', 'manifest.json', 'styles.css']) {
				fs.copyFileSync(f, path.join(dir, f));
			}
			console.log(`[csv-bases] copié dans ${dir}`);
		});
	}
};

const context = await esbuild.context({
	banner: { js: '/* CSV Bases — fichier généré par esbuild, ne pas modifier. Sources : src/ */' },
	entryPoints: ['src/main.ts'],
	bundle: true,
	external: [
		'obsidian',
		'electron',
		'@codemirror/autocomplete',
		'@codemirror/collab',
		'@codemirror/commands',
		'@codemirror/language',
		'@codemirror/lint',
		'@codemirror/search',
		'@codemirror/state',
		'@codemirror/view',
		'@lezer/common',
		'@lezer/highlight',
		'@lezer/lr',
		...builtinModules
	],
	format: 'cjs',
	target: 'es2022',
	logLevel: 'info',
	sourcemap: prod ? false : 'inline',
	treeShaking: true,
	outfile: 'main.js',
	minify: prod,
	plugins: [copyToVault]
});

if (prod) {
	await context.rebuild();
	process.exit(0);
} else {
	await context.watch();
}
