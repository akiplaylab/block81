import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

let base;

export default defineConfig({
  base: '/block81/',
  plugins: [{
    name: 'block81-offline',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml() {
      if (base.includes('/test/')) {
        return [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' }];
      }
    },
    async writeBundle(options) {
      const directory = resolve(options.dir);
      const paths = (await readdir(directory, { recursive: true, withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name !== 'sw.js')
        .map(entry => join(entry.parentPath, entry.name).slice(directory.length + 1).replaceAll('\\', '/'))
        .sort();
      const worker = await readFile(new URL('./src/sw.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const path of paths) {
        hash.update(path).update(await readFile(join(directory, path)));
      }
      const version = hash.digest('hex').slice(0, 16);
      await writeFile(join(directory, 'sw.js'),
        `const files = ${JSON.stringify(paths)};\nconst version = ${JSON.stringify(version)};\n${worker}`);
    },
  }],
});
