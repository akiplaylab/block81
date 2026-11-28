import { build } from 'vite';

const number = process.argv[2];
if (!/^[1-9]\d*$/.test(number ?? '')) {
  throw new Error('Usage: npm run build:preview <PR number>');
}

const path = `block81/test/pr-${number}`;
await build({ base: `/${path}/`, build: { outDir: `preview/${path}` } });
