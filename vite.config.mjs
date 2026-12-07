import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: '/block81/',
  plugins: [{
    name: 'block81-offline',
    apply: 'build',
    transformIndexHtml() {
      if (mode !== 'pages-test') return;
      return [
        { tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' },
        {
          tag: 'aside',
          attrs: { class: 'test-banner' },
          children: `TEST · ${process.env.BLOCK81_PREVIEW_LABEL ?? 'ローカルビルド'}<span id="offline-test" hidden> · オフライン保存版</span>`,
          injectTo: 'body-prepend',
        },
      ];
    },
    async writeBundle(options) {
      const directory = resolve(options.dir);
      const paths = (await readdir(directory, { recursive: true, withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name !== 'sw.js')
        .map(entry => join(entry.parentPath, entry.name).slice(directory.length + 1).replaceAll('\\', '/'))
        .sort();
      const worker = await readFile(new URL('./src/sw.js', import.meta.url), 'utf8');
      const files = await Promise.all(paths.map(async path =>
        [path, createHash('sha256').update(await readFile(join(directory, path))).digest('hex')]));
      const manifest = JSON.stringify(files);
      const version = createHash('sha256').update(worker).update(manifest).digest('hex');
      await writeFile(join(directory, 'sw.js'),
        `const files = ${manifest};\nconst version = ${JSON.stringify(version)};\n${worker}`);
    },
  }, {
    name: 'build-version',
    transformIndexHtml(html) {
      const sha = (mode === 'pages-test' ? process.env.BLOCK81_PREVIEW_SHA : process.env.VITE_BUILD_SHA) ?? '';
      const version = /^[0-9a-f]{7,40}$/.test(sha) ? `バージョン ${sha.slice(0, 7)}` : 'ローカルビルド';
      return html.replace('id="build-version">ローカルビルド<', `id="build-version">${version}<`);
    },
  }],
}));
