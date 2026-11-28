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
const productionPath = '/block81/';
const previewPaths = ['/block81/test/pr-3/', '/block81/test/pr-4/'];
const paths = [...previewPaths, productionPath];

test('the board, retry, progression, offline play and preview isolation work in Chromium', async t => {
  let updatedPreview = false;
  let closedPreview = false;
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const mount = paths.find(path => pathname.startsWith(path));
    if (mount && !(mount === previewPaths[0] && closedPreview)) {
      const path = pathname.slice(mount.length) || 'index.html';
      if (/^(?:assets\/)?[\w.-]+$/.test(path)) {
        const folder = mount === productionPath ? 'dist' : `preview${mount.slice(0, -1)}`;
        const data = await readFile(new URL(`../${folder}/${path}`, import.meta.url)).catch(() => undefined);
        if (data) {
          response.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream' });
          response.end(mount === previewPaths[0] && path === 'index.html' && updatedPreview
            ? data.toString().replace('1234567', 'fedcba9')
            : data);
          return;
        }
      }
    }
    response.writeHead(404, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Not Found</title>');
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
        await page.goto(origin + productionPath);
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
        const choicesRect = await page.locator('.choices').boundingBox();
        await choose(2);
        if (viewport.width === 768) {
          assert.ok(await board.locator('.placed').evaluate(placed =>
            placed.getAnimations().some(animation => animation.effect.getTiming().duration === 330)));
        }
        await status.filter({ hasText: 'たりない' }).waitFor();
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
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
        assert.ok(over.y + over.height < (await page.locator('.feedback').boundingBox()).y);
        assert.ok((await page.locator('.choices').boundingBox()).y > choicesRect.y);
        await page.locator('[data-choice="4"]:not([aria-disabled])').waitFor();
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
        await answerButton(3).evaluate(button => { button.click(); button.click(); });
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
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

        await page.locator('.home-button').click();
        await page.evaluate(() => {
          const samples = [2.5 / 9, 3.5 / 8, 0.999];
          Math.random = () => samples.shift() ?? 0;
        });
        await page.locator('[data-stage="4"]').click();
        assert.equal(await equation.textContent(), '4 × ? = 12');
        const boardArea = page.locator('.board-area');
        const compactChoices = await page.locator('.choices').boundingBox();
        const compactArea = await boardArea.boundingBox();
        const compactBoard = await board.boundingBox();
        assert.ok(compactArea.height - compactBoard.height < 8);
        const rows = board.locator(':scope > .row');
        const rowPitch = (await rows.nth(1).boundingBox()).y - (await rows.first().boundingBox()).y;
        for (const choice of [5, 9]) {
          await choose(choice);
          if (viewport.width === 768) {
            assert.ok(await boardArea.evaluate(area => {
              const [space] = area.getAnimations();
              const [block] = area.querySelector('.placed').getAnimations();
              return space.startTime === block.startTime &&
                space.effect.getTiming().duration === block.effect.getTiming().duration &&
                space.effect.getTiming().easing === block.effect.getTiming().easing;
            }));
          }
          await status.filter({ hasText: 'おおい' }).waitFor();
          const expansion = (choice - 3) * rowPitch;
          assert.ok(Math.abs((await boardArea.boundingBox()).height - compactArea.height - expansion) < 1);
          assert.ok(Math.abs((await page.locator('.choices').boundingBox()).y - compactChoices.y - expansion) < 1);
          const placed = await board.locator('.placed').boundingBox();
          assert.ok(placed.y + placed.height < (await page.locator('.feedback').boundingBox()).y);
          await page.locator(`[data-choice="${choice}"]:not([aria-disabled])`).waitFor();
          assert.deepEqual(await boardArea.boundingBox(), compactArea);
          assert.deepEqual(await page.locator('.choices').boundingBox(), compactChoices);
        }
        await choose(3);
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.deepEqual(await boardArea.boundingBox(), compactArea);
        assert.deepEqual(await page.locator('.choices').boundingBox(), compactChoices);

        const equationTop = (await equation.boundingBox()).y;
        const tileWidth = (await board.locator(':scope > .row .tile').first().boundingBox()).width;
        for (const [stage, answer] of [[1, 1], [9, 1], [1, 9], [5, 4]]) {
          await page.locator('.home-button').click();
          await page.evaluate(answer => {
            let first = true;
            Math.random = () => {
              const sample = first ? (answer - 0.5) / 9 : 0;
              first = false;
              return sample;
            };
          }, answer);
          await page.locator(`[data-stage="${stage}"]`).click();
          assert.equal(await board.locator(':scope > .row .tile').count(), stage * answer);
          assert.equal((await equation.boundingBox()).y, equationTop);
          assert.equal((await board.locator(':scope > .row .tile').first().boundingBox()).width, tileWidth);
          const choiceHeights = await page.locator('.choice').evaluateAll(items =>
            items.map(item => item.getBoundingClientRect().height));
          assert.equal(new Set(choiceHeights).size, 1);
          assert.ok(await page.locator('.choices').evaluate(element =>
            element.getBoundingClientRect().bottom <= innerHeight &&
            document.documentElement.scrollWidth === innerWidth));
          if (stage === 5) {
            assert.ok(await page.locator('.feedback').evaluate(element =>
              element.getBoundingClientRect().top - document.querySelector('.board').getBoundingClientRect().bottom < 8));
          }
        }

        for (const [product, firstSample, stage, answer, nextStage, nextAnswer] of [
          [12, 0.625, 4, 3, 6, 2],
          [24, 0.125, 3, 8, 8, 3],
        ]) {
          await page.locator('.home-button').click();
          await page.evaluate(firstSample => {
            const samples = [firstSample, 0, 0.999, 0.875, 0, 0.999];
            Math.random = () => samples.shift() ?? 0;
          }, firstSample);
          await page.getByRole('button', { name: `${product} を つくる`, exact: true }).click();
          const rows = board.locator(':scope > .row');
          const assertQuestion = async (stage, answer) => {
            assert.equal(await equation.textContent(), `${stage} × ? = ${product}`);
            assert.equal(await rows.count(), answer);
            assert.equal(await rows.first().locator('.tile').count(), stage);
            assert.ok(await page.locator('.choices').evaluate(element =>
              element.getBoundingClientRect().bottom <= innerHeight &&
              document.documentElement.scrollWidth === innerWidth));
          };
          await assertQuestion(stage, answer);
          for (const [choice, feedback] of [[1, 'たりない'], [9, 'おおい']]) {
            await choose(choice);
            await status.filter({ hasText: feedback }).waitFor();
            assert.equal(await board.locator('.placed .tile').count(), stage * choice);
            await page.locator(`[data-choice="${choice}"]:not([aria-disabled])`).waitFor();
            assert.equal(await board.locator('.placed').count(), 0);
          }
          await choose(answer);
          await status.filter({ hasText: 'できた！' }).waitFor();
          assert.equal(await board.locator('.placed .tile').count(), product);
          await page.getByRole('button', { name: 'つぎへ' }).click();
          await assertQuestion(nextStage, nextAnswer);
        }

        if (viewport.width !== 320) return;
        await page.waitForFunction(() => navigator.serviceWorker.controller);
        await context.setOffline(true);
        await page.reload();
        assert.equal(await score.textContent(), '4');
        await page.locator('[data-stage="3"]').click();
        await choose(3);
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.equal(await score.textContent(), '5');
        await page.reload();
        assert.equal(await score.textContent(), '5');
        await context.setOffline(false);
        const preview = await context.newPage();
        await preview.goto(origin + previewPaths[0]);
        await preview.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.includes('/test/pr-3/'));
        assert.equal(await preview.locator('.score strong').textContent(), '0');
        assert.match(await preview.locator('.test-banner').innerText(), /^TEST · PR #3 · 1234567$/);
        assert.equal(await preview.locator('meta[name="robots"]').getAttribute('content'), 'noindex');
        assert.equal(await page.locator('.test-banner, meta[name="robots"]').count(), 0);
        await preview.evaluate(key => localStorage.setItem(key, '7'), 'block81:/block81/test/pr-3/:correct');

        const otherPreview = await context.newPage();
        await otherPreview.goto(origin + previewPaths[1]);
        await otherPreview.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.includes('/test/pr-4/'));
        assert.equal(await otherPreview.locator('.score strong').textContent(), '0');
        assert.match(await otherPreview.locator('.test-banner').innerText(), /^TEST · PR #4 · abcdef1$/);
        for (const path of paths) {
          const url = origin + path;
          const response = await context.request.get(url + 'manifest.webmanifest');
          assert.ok(response.ok());
          const manifest = await response.json();
          for (const field of ['id', 'start_url', 'scope']) {
            assert.equal(new URL(manifest[field], response.url()).href, url);
          }
        }
        const cacheNames = await page.evaluate(() => caches.keys());
        for (const path of paths) {
          assert.equal(cacheNames.filter(name => name.startsWith(`block81:${path}:`)).length, 1);
        }
        await context.setOffline(true);
        await preview.reload();
        assert.equal(await preview.locator('.score strong').textContent(), '7');
        assert.ok(await preview.locator('#offline-test').isVisible());
        await otherPreview.reload();
        assert.equal(await otherPreview.locator('.score strong').textContent(), '0');
        assert.ok(await otherPreview.locator('#offline-test').isVisible());
        await page.reload();
        assert.equal(await score.textContent(), '5');
        await context.setOffline(false);
        updatedPreview = true;
        await preview.reload();
        assert.match(await preview.locator('.test-banner').innerText(), /^TEST · PR #3 · fedcba9$/);
        closedPreview = true;
        assert.equal((await preview.reload()).status(), 404);
      } finally {
        await context.close();
      }
    });
  }
});
