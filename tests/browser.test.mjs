import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';

const mime = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
const paths = ['/block81/test/pr-3/', '/block81/'];

test('the board, retry, progression, offline play and preview isolation work in Chromium', async t => {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const mount = paths.find(path => pathname.startsWith(path));
    if (mount) {
      const path = pathname.slice(mount.length) || 'index.html';
      if (/^(?:assets\/)?[\w.-]+$/.test(path)) {
        const folder = mount === paths[0] ? 'preview/block81/test/pr-3' : 'dist';
        const data = await readFile(new URL(`../${folder}/${path}`, import.meta.url)).catch(() => undefined);
        if (data) {
          response.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream' });
          response.end(data);
          return;
        }
      }
    }
    response.writeHead(404).end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const chromeOnWindows = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser = await chromium.launch({
    executablePath: process.env.BLOCK81_CHROME || (existsSync(chromeOnWindows) ? chromeOnWindows : undefined),
  });
  t.after(() => browser.close());

  for (const viewport of [{ width: 320, height: 568 }, { width: 768, height: 1024 }, { width: 1366, height: 768 }]) {
    await t.test(`${viewport.width} × ${viewport.height}`, async () => {
      const context = await browser.newContext({ viewport, reducedMotion: viewport.width === 768 ? 'no-preference' : 'reduce' });
      try {
        const page = await context.newPage();
        await page.addInitScript(() => {
          const samples = [2.5 / 9, 1.5 / 8, 1.5 / 7, 0, 0.999, 0, 0.999, 0, 0.999, 0, 0.999, 0];
          Math.random = () => samples.shift() ?? 0;
        });
        await page.goto(origin + paths[1]);
        assert.equal(await page.locator('[data-stage]').count(), 9);
        await page.locator('[data-stage="3"]').click();
        const board = page.locator('.board');
        const equation = page.locator('.equation');
        const score = page.locator('.score strong');
        const answerButton = value => page.locator(`[data-choice="${value}"]`);
        const choose = value => answerButton(value).click();
        const status = page.getByRole('status');
        assert.equal(await equation.textContent(), '3 × ? = 9');
        assert.equal(await board.locator(':scope > .row .tile').count(), 9);
        assert.equal(await board.locator('.placed').count(), 0);
        assert.deepEqual(await page.locator('[data-choice]').evaluateAll(items => items.map(item => item.dataset.choice)), ['2', '3', '4']);
        const rect = await board.boundingBox();
        await choose(2);
        if (viewport.width === 768) {
          assert.ok(await board.locator('.placed').evaluate(placed =>
            placed.getAnimations().some(animation => animation.effect.getTiming().duration === 330)));
        }
        await status.filter({ hasText: 'たりない' }).waitFor();
        assert.equal(await board.locator('.placed .tile').count(), 6);
        assert.equal(await board.locator(':scope > .row .tile').count(), 9);
        assert.equal(await score.textContent(), '0');
        await page.locator('[data-choice="2"]:not([aria-disabled])').waitFor();
        assert.equal(await equation.textContent(), '3 × ? = 9');
        await choose(4);
        await status.filter({ hasText: 'おおい' }).waitFor();
        assert.deepEqual(await board.boundingBox(), rect);
        const over = await board.locator('.placed').boundingBox();
        assert.ok(over.y + over.height > rect.y + rect.height);
        await page.locator('[data-choice="4"]:not([aria-disabled])').waitFor();
        await answerButton(3).evaluate(button => { button.click(); button.click(); });
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.equal(await equation.textContent(), '3 × 3 = 9');
        assert.equal(await score.textContent(), '1');
        const colors = await board.locator('.placed .tile').evaluateAll(tiles =>
          tiles.map(tile => getComputedStyle(tile).backgroundColor));
        assert.ok(new Set(colors).size > 1);
        await page.getByRole('button', { name: 'つぎへ' }).click();
        assert.equal(await equation.textContent(), '3 × ? = 3');
        await page.getByRole('button', { name: 'もどる' }).click();
        await page.locator('[data-stage="9"]').click();
        assert.equal(await equation.textContent(), '9 × ? = 81');
        assert.equal(await board.locator(':scope > .row .tile').count(), 81);
        assert.equal(await answerButton(9).locator('.tile').count(), 81);
        assert.ok(await page.locator('.choices').evaluate(element =>
          element.getBoundingClientRect().bottom <= innerHeight &&
          document.documentElement.scrollWidth === innerWidth));
        await page.getByRole('button', { name: 'もどる' }).click();
        await page.locator('[data-stage="1"]').click();
        assert.equal(await equation.textContent(), '1 × ? = 1');
        await choose(9);
        await status.filter({ hasText: 'おおい' }).waitFor();
        const maxOverflow = await board.locator('.placed').boundingBox();
        assert.ok(maxOverflow.y + maxOverflow.height < (await page.locator('.feedback').boundingBox()).y);

        if (viewport.width !== 320) return;
        await page.waitForFunction(() => navigator.serviceWorker.controller);
        await context.setOffline(true);
        await page.reload();
        assert.equal(await score.textContent(), '1');
        await page.locator('[data-stage="3"]').click();
        await choose(3);
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.equal(await score.textContent(), '2');
        await page.reload();
        assert.equal(await score.textContent(), '2');

        await context.setOffline(false);
        const preview = await context.newPage();
        await preview.goto(origin + paths[0]);
        await preview.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.includes('/test/pr-3/'));
        assert.equal(await preview.locator('.score strong').textContent(), '0');
        await context.setOffline(true);
        await preview.reload();
        assert.equal(await preview.locator('.score strong').textContent(), '0');
        await page.reload();
        assert.equal(await score.textContent(), '2');
      } finally {
        await context.close();
      }
    });
  }
});
