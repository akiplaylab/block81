import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: '/block81/',
  plugins: [{
    name: 'block81-offline',
    apply: 'build',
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
      const preview = mode === 'pages-test';
      const sha = (preview ? process.env.BLOCK81_PREVIEW_SHA : process.env.VITE_BUILD_SHA) ?? '';
      const revision = /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : '';
      const version = revision ? `バージョン ${revision}` : 'ローカルビルド';
      const number = process.env.BLOCK81_PREVIEW_PR ?? '';
      const label = /^[1-9]\d*$/.test(number) ? `TEST · PR #${number}` : 'TEST';
      const previewLine = preview
        ? `<br><span id="preview-revision" data-preview-revision="${label} · ${revision || 'ローカルビルド'}">${label}</span><span id="offline-test" hidden> · オフライン保存版</span>`
        : '';
      return {
        html: html.replace(/(<p class="build-version"><span id="build-version">)ローカルビルド(.*?)(<\/p>)/,
          `$1${version}$2${previewLine}$3`),
        tags: preview ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' }] : [],
      };
    },
  }],
}));
