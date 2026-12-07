import { build } from 'vite';

const [number, sha] = process.argv.slice(2);
if (!/^[1-9]\d*$/.test(number ?? '') || (sha !== undefined && !/^[0-9a-f]{7,40}$/.test(sha))) {
  throw new Error('Usage: npm run build:preview <PR number> [commit SHA]');
}

process.env.BLOCK81_PREVIEW_SHA = sha ?? '';
process.env.BLOCK81_PREVIEW_LABEL = sha
  ? `PR #${number} · ${sha.slice(0, 7)}`
  : `PR #${number} · ローカルビルド`;
const path = `block81/test/pr-${number}`;
await build({ base: `/${path}/`, mode: 'pages-test', build: { outDir: `preview/${path}` } });
