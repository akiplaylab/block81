import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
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
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function startStage(page, stage, action = 'click') {
  await page.locator('#select-stage')[action]();
  await page.locator(`[data-stage="${stage}"]`)[action]();
  await page.locator('#play-selected')[action]();
}

test('the board, retry, progression, offline play and preview isolation work in Chromium', async t => {
  let updatedPreview = false;
  let closedPreview = false;
  let offline = false;
  let corruptIcon = false;
  let update;
  let interruptUpdate = false;
  let interruptedUpdates = 0;
  const server = createServer(async (request, response) => {
    if (offline) return response.destroy();
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const mount = paths.find(path => pathname.startsWith(path));
    if (mount && !(mount === previewPaths[0] && closedPreview)) {
      const path = pathname.slice(mount.length) || 'index.html';
      if (/^(?:assets\/)?[\w.-]+$/.test(path)) {
        const folder = mount === productionPath ? 'dist' : `preview${mount.slice(0, -1)}`;
        const data = (mount === productionPath && update?.get(path)) ||
          await readFile(new URL(`../${folder}/${path}`, import.meta.url)).catch(() => undefined);
        if (data) {
          if (mount === productionPath && path === 'icon-512.png' && interruptUpdate) {
            interruptedUpdates++;
            offline = true;
            return response.destroy();
          }
          response.writeHead(200, {
            'Content-Type': mime[extname(path)] ?? 'application/octet-stream',
            'Cache-Control': 'no-store',
          });
          if (mount === productionPath && path === 'icon-512.png' && corruptIcon) {
            return response.end('incomplete');
          }
          if (mount === previewPaths[0] && path === 'index.html' && updatedPreview) {
            return response.end(data.toString().replaceAll('1234567', 'fedcba9'));
          }
          response.end(data);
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

  async function waitForReady(page) {
    await page.locator('#settings-open').click();
    await page.locator('#offline-ready').waitFor();
    await page.locator('#settings-close').click();
  }

  async function checkBuildVersion(page, version, label = '', offline = false) {
    assert.equal(await page.locator('.test-banner').count(), 0);
    await page.locator('#settings-open').click();
    const settings = page.locator('#settings');
    const footer = settings.locator('> :last-child.build-version');
    await footer.scrollIntoViewIfNeeded();
    assert.ok(await settings.evaluate(dialog => dialog.scrollTop > 0));
    assert.equal(await footer.locator('#build-version').textContent(), version);
    assert.equal(await footer.locator('a').getAttribute('href'), 'https://akiplaylab.github.io/privacy/');
    const preview = footer.locator('#preview-revision');
    if (label) {
      assert.equal(await preview.textContent(), label);
      assert.equal(await preview.getAttribute('data-preview-revision'), `${label} · ${version.replace('バージョン ', '')}`);
      assert.equal(await footer.locator('#offline-test').isVisible(), offline);
    } else {
      assert.equal(await preview.count(), 0);
      assert.equal(await footer.locator('#offline-test').count(), 0);
    }
    const viewport = page.viewportSize();
    for (const width of [viewport.width, 375]) {
      await page.setViewportSize({ ...viewport, width });
      const layout = await footer.evaluate(footer => {
        return Array.from(footer.querySelectorAll('#build-version, a, #preview-revision, #offline-test:not([hidden])'), item => {
          const range = document.createRange();
          range.selectNodeContents(item);
          return Array.from(range.getClientRects(), rect => rect.top);
        });
      });
      assert.ok(layout.every(lines => lines.length === 1), `Version footer items stay on one line at ${width}px`);
      assert.equal(layout[0][0], layout[1][0], `Version and privacy share the first line at ${width}px`);
      if (label) assert.ok(layout[2][0] > layout[0][0], `Preview label starts a second line at ${width}px`);
    }
    await page.setViewportSize(viewport);
    await page.locator('#settings-close').click();
    await settings.waitFor({ state: 'hidden' });
  }

  await t.test('the stage picker remembers only stages started from the dialog', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(origin + productionPath);
      const picker = page.locator('#stage-picker');
      const open = () => page.locator('#select-stage').click();
      const mainPlay = () => page.locator('#play-two').click();
      const home = () => page.getByRole('button', { name: 'ホーム' }).click();
      const selected = () => picker.locator('[aria-pressed="true"]').textContent();
      const current = () => page.locator('.game .equation .first').textContent();
      await mainPlay();
      assert.equal(await current(), '2');
      await home();
      await open();
      assert.equal(await selected(), '2');
      await page.keyboard.press('Escape');
      await startStage(page, 7);
      assert.equal(await current(), '7');
      await home();
      await open();
      assert.equal(await selected(), '7');
      await picker.getByRole('button', { name: '8 のだん' }).focus();
      await page.keyboard.press('Space');
      assert.equal(await selected(), '8');
      assert.equal(await page.locator('.game').count(), 0);
      await picker.getByRole('button', { name: 'とじる' }).click();
      await open();
      assert.equal(await selected(), '7');
      await page.reload();
      await open();
      assert.equal(await selected(), '7');
      await page.keyboard.press('Escape');
      await startStage(page, 8);
      assert.equal(await current(), '8');
      await home();
      await mainPlay();
      assert.equal(await current(), '2');
      await home();
      await open();
      assert.equal(await selected(), '8');
      await page.keyboard.press('Escape');
      await page.evaluate(() => localStorage.setItem('block81.lastStage', '10'));
      await open();
      assert.equal(await selected(), '2');
    } finally {
      await page.close();
    }
  });

  await t.test('each answer method celebrates its own target at every tested size', async () => {
    const cases = [
      { viewport: { width: 320, height: 568 }, stage: 2, answer: 3, reducedMotion: 'no-preference' },
      { viewport: { width: 568, height: 320 }, stage: 5, answer: 6, reducedMotion: 'no-preference' },
      { viewport: { width: 768, height: 1024 }, stage: 9, answer: 9, reducedMotion: 'no-preference' },
      { viewport: { width: 1366, height: 768 }, stage: 1, answer: 1, reducedMotion: 'no-preference' },
      { viewport: { width: 1366, height: 768 }, stage: 5, answer: 6, reducedMotion: 'reduce' },
    ];
    for (const { viewport, stage, answer, reducedMotion } of cases) {
      const context = await browser.newContext({ viewport, reducedMotion, hasTouch: viewport.width < 1000 });
      try {
        await context.addInitScript(answer => { Math.random = () => (answer - 0.5) / 9; }, answer);
        await context.addInitScript(() => {
          const animate = Element.prototype.animate;
          window.answerFlights = [];
          Element.prototype.animate = function (frames, options) {
            if (this.matches('.number-flyer')) window.answerFlights.push('number');
            if (this.matches('.correct-placement') && !this.closest('.board').classList.contains('merging')) {
              window.answerFlights.push('blocks');
            }
            return animate.call(this, frames, options);
          };
        });
        const page = await context.newPage();
        const area = page.locator('.board-area');
        const rainbow = page.locator('.rainbow-block');
        const equation = page.locator('.game .equation');
        const next = page.locator('.next');
        const history = () => page.evaluate(stage => JSON.parse(localStorage.getItem(`block81.multiplication.stage${stage}.history`) ?? '[]'), stage);
        const changeMethod = async method => {
          await page.locator('#settings-open').click();
          await page.locator(`[name="answer-method"][value="${method}"]`).check();
          await page.locator('#settings-close').click();
        };
        const product = answer * stage;
        await page.goto(origin + productionPath);
        await startStage(page, stage);

        for (const [index, method] of ['blocks', 'choices', 'input'].entries()) {
          if (index) await next.click();
          assert.equal(await page.locator('.equation.celebrate, .completion-burst').count(), 0);
          const showBlocks = method === 'blocks';
          assert.equal(await area.isVisible(), method === 'blocks');
          assert.equal(await rainbow.isVisible(), false);
          let submitCorrect;
          if (method === 'input') {
            const wrong = answer === 9 ? 1 : 9;
            const digit = value => page.locator('.keypad').getByRole('button', { name: String(value), exact: true });
            if (viewport.width < 1000) await digit(wrong).tap();
            else await digit(wrong).click();
            submitCorrect = viewport.width === 568 ? () => digit(answer).tap() : () => page.keyboard.press(String(answer));
          } else {
            await page.locator(`.choice:not([data-choice="${answer}"])`).first().click();
            submitCorrect = () => page.locator(`.choice[data-choice="${answer}"]`).click();
          }
          await page.locator('.feedback [role="status"]').filter({ hasText: /ちょっと/ }).waitFor();
          assert.equal(await area.isVisible(), method === 'blocks');
          assert.equal(await rainbow.isVisible(), false);
          assert.equal(await equation.locator('.unknown').textContent(), '?');
          await page.evaluate(() => {
            window.celebration = undefined;
            document.addEventListener('animationstart', function capture(event) {
              if (event.animationName !== 'completion-pop') return;
              document.removeEventListener('animationstart', capture);
              const target = event.target;
              const pop = target.getAnimations()[0];
              const stars = [...document.querySelectorAll('.completion-burst > span')];
              const bursts = stars.flatMap(star => star.getAnimations());
              const { duration, easing, fill } = pop.effect.getTiming();
              window.celebration = {
                duration, easing, fill,
                target: target.classList.contains('equation') ? 'equation' : 'rainbow',
                popEasing: getComputedStyle(target).animationTimingFunction,
                burstEasing: getComputedStyle(stars[0]).animationTimingFunction,
                frames: pop.effect.getKeyframes().map(({ offset, transform }) => [offset, transform]),
                stars: stars.length,
                synchronized: bursts.every(burst => burst.startTime === pop.startTime),
                burstTiming: [...new Set(bursts.map(burst => {
                  const { duration, easing, fill } = burst.effect.getTiming();
                  return `${duration} ${easing} ${fill}`;
                }))],
                nextVisible: !document.querySelector('.next').hidden,
                resultVisible: !document.querySelector('.result').hidden,
              };
            }, { signal: AbortSignal.timeout(5000) });
          });
          await submitCorrect();
          await next.waitFor();
          assert.deepEqual(await page.evaluate(() => window.answerFlights.splice(0)),
            reducedMotion === 'reduce' ? [] : [method === 'blocks' ? 'blocks' : 'number']);
          if (reducedMotion === 'reduce') {
            assert.equal(await rainbow.evaluate(block => block.getAnimations().length), 0);
            assert.equal(await equation.evaluate(node => node.getAnimations().length), 0);
            assert.equal(await page.locator('.completion-burst').count(), 0);
          } else {
            const celebration = await page.waitForFunction(() => window.celebration).then(handle => handle.jsonValue());
            assert.deepEqual(celebration, {
              duration: showBlocks ? 350 : 370, easing: 'linear', fill: 'both',
              target: showBlocks ? 'rainbow' : 'equation',
              popEasing: 'ease-out', burstEasing: 'ease-out',
              frames: [[0, 'scale(1)'], [.39, 'scale(1.1)'], [.68, 'scale(0.97)'], [1, 'scale(1)']],
              stars: 12, synchronized: true, burstTiming: ['670 linear both'],
              nextVisible: true, resultVisible: true,
            });
          }
          assert.equal(await area.isVisible(), showBlocks);
          assert.equal(await rainbow.isVisible(), showBlocks);
          if (showBlocks) {
            assert.equal(await rainbow.textContent(), String(product));
            assert.equal(await page.locator('.board.completed').getAttribute('aria-label'), `たて ${stage}、よこ ${answer} の にじのブロック。 ${product}`);
          } else {
            const layout = await page.locator('.game').evaluate(game => {
              const items = [...game.querySelectorAll('.equation, .result, .next')];
              const bounds = items.map(item => item.getBoundingClientRect());
              return bounds.every(({ left, top, right, bottom, x, width }, index) =>
                left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight &&
                Math.abs(x + width / 2 - innerWidth / 2) < 2 &&
                (index === 0 || bounds[index - 1].bottom <= top));
            });
            assert.ok(layout, 'the equation, result and next button fit in a centered column');
          }
          assert.match(await equation.textContent(), new RegExp(`${stage} × ${answer} = ${product}`));
          assert.equal(await page.getByText('できた！').isVisible(), true);
          assert.equal(await page.locator('.choices').isVisible(), false);
          assert.equal(await page.locator('.keypad').isVisible(), false);
          assert.equal(await page.locator('.placed').count(), 0);
          assert.equal(await page.locator('.score strong').textContent(), String(index + 1));
          assert.equal((await history()).length, index + 1);
          assert.equal((await history()).at(-1).attemptCount, 2);
          const target = showBlocks ? rainbow : equation;
          const pop = await target.evaluateHandle(node => node.getAnimations()[0]);
          await changeMethod(['choices', 'input', 'blocks'][index]);
          assert.equal(await page.locator('.game').getAttribute('data-method'), method);
          assert.equal(await target.evaluate((node, original) => node.getAnimations()[0] === original, pop), true);
          await pop.dispose();
          assert.equal(await rainbow.isVisible(), showBlocks);
          assert.equal(await next.isVisible(), true);
        }

        if (reducedMotion === 'no-preference') {
          await changeMethod('choices');
          await next.click();
          await page.evaluate(answer => {
            document.querySelector(`.choice[data-choice="${answer}"]`).click();
            document.querySelector('.home-button').click();
          }, answer);
          await startStage(page, stage);
          for (const [index, selector] of ['.next', '.home-button'].entries()) {
            await page.evaluate(selector => {
              window.transition = undefined;
              document.addEventListener('animationstart', function navigate(event) {
                if (event.animationName !== 'completion-pop') return;
                document.removeEventListener('animationstart', navigate);
                const burst = document.querySelector('.completion-burst');
                const stars = [...burst.children];
                const withinViewport = stars.every(({ style }) => {
                  const x = parseFloat(style.left) + parseFloat(style.getPropertyValue('--x'));
                  const y = parseFloat(style.top) + parseFloat(style.getPropertyValue('--y'));
                  return x >= 17.99 && x <= innerWidth - 17.99 && y >= 17.99 && y <= innerHeight - 17.99;
                });
                const score = document.querySelector('.score strong').textContent;
                document.querySelector(selector).click();
                window.transition = { score, withinViewport, cleanedUp: !burst.isConnected && !event.target.isConnected };
              });
            }, selector);
            await page.locator(`.choice[data-choice="${answer}"]`).click();
            const transition = await page.waitForFunction(() => window.transition).then(handle => handle.jsonValue());
            assert.deepEqual(transition, { score: String(index + 1), withinViewport: true, cleanedUp: true });
            assert.equal((await history()).length, 4 + index);
          }
        }
      } finally {
        await context.close();
      }
    }
  });

  await t.test('division distributes blocks, retries in every answer method, and keeps its own history', async () => {
    const tenBlockPool = [2, 2, 2, 2, 1, 1];
    const blue = '#2bacf4';
    const orange = '#ffbb4a';
    const blockColors = locator => locator.evaluateAll(blocks =>
      blocks.map(block => getComputedStyle(block).getPropertyValue('--mid').trim()));
    const columnHeights = pool => pool.locator(':scope > .column').evaluateAll(columns =>
      columns.map(column => column.children.length));
    for (const { width, height, stage, answer, reducedMotion, wrongChoices } of [
      { width: 320, height: 568, stage: 2, answer: 5, reducedMotion: 'no-preference' },
      { width: 320, height: 568, stage: 3, answer: 9, reducedMotion: 'no-preference' },
      { width: 320, height: 568, stage: 5, answer: 2, reducedMotion: 'reduce' },
      { width: 568, height: 320, stage: 9, answer: 9, reducedMotion: 'no-preference' },
      { width: 320, height: 568, stage: 9, answer: 9, reducedMotion: 'no-preference' },
      { width: 375, height: 812, stage: 6, answer: 7, reducedMotion: 'reduce' },
      { width: 768, height: 1024, stage: 1, answer: 5, reducedMotion: 'no-preference' },
      { width: 320, height: 568, stage: 9, answer: 1, reducedMotion: 'reduce' },
      { width: 320, height: 568, stage: 1, answer: 1, reducedMotion: 'reduce' },
      { width: 320, height: 568, stage: 2, answer: 6, reducedMotion: 'reduce', wrongChoices: [3, 8] },
      { width: 320, height: 568, stage: 2, answer: 7, reducedMotion: 'no-preference', wrongChoices: [3, 8] },
      { width: 375, height: 812, stage: 5, answer: 5, reducedMotion: 'no-preference', wrongChoices: [4, 6] },
      { width: 812, height: 375, stage: 4, answer: 6, reducedMotion: 'reduce', wrongChoices: [3, 8] },
    ]) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
      try {
        const retryChoices = wrongChoices ?? (answer === 2 ? [1, 5] : answer === 9 ? [1, 3]
          : [answer === 5 ? 4 : 2, answer === 5 ? 6 : 3]);
        await context.addInitScript(({ answer, wrongChoices }) => {
          const first = (answer - .5) / 9;
          const pool = Array.from({ length: 9 }, (_, index) => index + 1).filter(value => value !== answer);
          const next = wrongChoices.map(choice => {
            const index = pool.indexOf(choice);
            const random = (index + .5) / pool.length;
            pool.splice(index, 1);
            return random;
          });
          let call = 0;
          Math.random = () => [first, ...next][call++ % 3];
        }, { answer, wrongChoices: retryChoices });
        const page = await context.newPage();
        const gear = page.locator('#settings-open');
        const close = page.locator('#settings-close');
        const equation = page.locator('.game .equation');
        const board = page.locator('.board');
        const next = page.locator('.next');
        const status = page.locator('.feedback [role="status"]');
        const choice = number => page.locator(`[data-choice="${number}"]`);
        const history = () => page.evaluate(stage =>
          JSON.parse(localStorage.getItem(`block81.division.stage${stage}.history`)), stage);
        const representative = stage === 2 && answer === 5;
        if (representative) {
          await page.addInitScript(() => {
            const animate = Element.prototype.animate;
            window.divisionMotion = { flights: [], waveInTray: [], hold: false };
            let batch = 0;
            let startingRow = false;
            Element.prototype.animate = function (frames, options) {
              const animation = animate.call(this, frames, options);
              const motion = window.divisionMotion;
              if (this.matches('.division-piece')) {
                if (!startingRow) {
                  startingRow = true;
                  batch++;
                  queueMicrotask(() => { startingRow = false; });
                }
                const slot = this.parentElement;
                const column = slot.parentElement;
                motion.flights.push({
                  animation,
                  batch,
                  row: Array.from(column.children).indexOf(slot),
                  column: Array.from(column.parentElement.children).indexOf(column),
                  color: getComputedStyle(this).getPropertyValue('--mid').trim(),
                });
                if (motion.hold) {
                  animation.pause();
                  animation.currentTime = 0;
                }
              }
              if (motion.hold && this.matches('.division-rainbow') && frames[0].gap) {
                motion.spread = animation;
                animation.pause();
                animation.currentTime = 0;
              }
              if (this.matches('.column-color')) {
                motion.waveInTray.push(Boolean(this.closest('[data-choice="5"] .choice-blocks')));
              }
              return animation;
            };
          });
        }
        const screenshot = async phase => {
          const directory = process.env.BLOCK81_DIVISION_SCREENSHOTS;
          if (representative && directory) {
            await page.screenshot({
              path: `${directory}/division-${phase}.png`,
              animations: phase === 'completion' ? 'disabled' : 'allow',
            });
          }
        };
        const visibleSupply = board.locator(':scope > .column > .tile:visible');
        const supplyPositions = () => visibleSupply.evaluateAll(tiles =>
          tiles.map(tile => { const { x, y } = tile.getBoundingClientRect(); return [x, y]; }));
        const slotStyle = slot => slot.evaluate(element => ({
          fill: getComputedStyle(element).backgroundColor,
          rim: getComputedStyle(element).boxShadow.split(/, (?=rgba?\()/),
        }));
        const distribution = (columns, count) => Array.from({ length: count }, (_, index) =>
          [Math.floor(index / columns), index % columns]);
        const flightOrder = () => page.evaluate(() =>
          window.divisionMotion.flights.map(({ row, column }) => [row, column]));
        await page.goto(origin + productionPath);
        if (representative) await waitForReady(page);
        await gear.click();
        await page.locator('.operations label').filter({ hasText: 'わりざん' }).click();
        assert.deepEqual(await page.locator('.method-preview > span:first-child').allTextContents(),
          Array(3).fill('10 ÷ ? = 2'));
        assert.deepEqual(await columnHeights(page.locator('.preview-board.division-supply')), tenBlockPool);
        assert.equal(await page.locator('.preview-blocks.division-slots .tile').count(), 15);
        const previewSlot = await slotStyle(page.locator('.preview-blocks.division-slots .tile').first());
        assert.equal(previewSlot.fill, 'rgb(214, 234, 255)');
        await close.click();
        assert.equal(await page.locator('.home .equation').textContent(), '10 ÷ ? = 2');
        assert.deepEqual(await columnHeights(page.locator('.brand-blocks.division-supply')), tenBlockPool);
        await page.reload();
        assert.equal(await page.locator('.home .equation').textContent(), '10 ÷ ? = 2');
        await startStage(page, stage);
        assert.equal(await equation.textContent(), `${stage * answer} ÷ ? = ${stage}`);
        if (stage * answer === 10) {
          assert.deepEqual(await columnHeights(board), tenBlockPool);
        }
        await gear.click();
        assert.equal(await page.locator('.operation-settings').isVisible(), false);
        await close.click();
        const chosenTray = choice(answer).locator('.choice-blocks');
        const equationBefore = await equation.boundingBox();
        assert.equal(await chosenTray.locator(':scope > .column').count(), answer);
        for (const candidate of [answer, ...retryChoices]) {
          const heights = await choice(candidate).locator('.choice-blocks > .column').evaluateAll(columns =>
            columns.map(column => column.children.length));
          assert.deepEqual(heights, Array(candidate).fill(stage));
        }
        const firstColumnSlots = chosenTray.locator('.column').first().locator('.tile');
        const playSlot = await slotStyle(firstColumnSlots.first());
        assert.equal(playSlot.fill, previewSlot.fill);
        assert.deepEqual(playSlot.rim.slice(0, 3), previewSlot.rim.slice(0, 3));
        assert.match(playSlot.rim[2], /^rgb\(80, 120, 159\)/);
        if (stage > 1) {
          const secondSlot = await slotStyle(firstColumnSlots.nth(1));
          assert.deepEqual(secondSlot.rim.slice(0, 2), playSlot.rim.slice(0, 2));
          assert.match(secondSlot.rim[2], /^rgba\(80, 120, 159, 0\.25/);
        }
        const lastSlot = await slotStyle(firstColumnSlots.last());
        assert.match(lastSlot.rim[3], /^rgb\(80, 120, 159\)/);
        const initialSupply = await supplyPositions();
        assert.deepEqual(await blockColors(visibleSupply), Array(stage * answer).fill(blue));
        const supplyGap = await board.evaluate(element => Number.parseFloat(getComputedStyle(element).columnGap));
        await screenshot('before');

        for (const wrong of retryChoices) {
          await choice(wrong).click();
          const quotient = Math.floor(stage * answer / wrong);
          const filled = quotient * wrong;
          const remainder = stage * answer - filled;
          const description = `${wrong} れつに わけると ${quotient} こずつ。みほんは ${stage} こずつ。のこり ${remainder} こ。`;
          const trial = choice(wrong).locator('.choice-blocks');
          await status.filter({ hasText: description }).waitFor();
          assert.equal(await status.evaluate(element => getComputedStyle(element).clipPath), 'inset(50%)');
          assert.equal(await choice(wrong).getAttribute('aria-label'), description);
          assert.equal(await board.getAttribute('aria-label'), `${remainder} こ のこり`);
          assert.equal(await visibleSupply.count(), remainder);
          assert.deepEqual(await blockColors(visibleSupply), Array(remainder).fill(orange));
          await board.evaluate(async element => {
            await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished));
          });
          const packed = await visibleSupply.evaluateAll(tiles => tiles.map(tile => {
            const { x, y, width } = tile.getBoundingClientRect();
            return { x, y, width, outline: getComputedStyle(tile).outlineStyle };
          }));
          const leftEdge = await board.locator(':scope > .column').first().evaluate(column =>
            column.getBoundingClientRect().left);
          const poolWidth = await board.locator(':scope > .column').count();
          assert.ok(packed.every(tile => tile.outline === 'none'));
          const rows = [];
          for (const tile of packed) {
            const row = rows.find(tiles => Math.abs(tile.y - tiles[0].y) < 1);
            if (row) row.push(tile);
            else rows.push([tile]);
          }
          rows.sort((a, b) => a[0].y - b[0].y);
          assert.deepEqual(rows.map(tiles => tiles.length),
            Array.from({ length: Math.ceil(remainder / poolWidth) }, (_, row) =>
              Math.min(poolWidth, remainder - row * poolWidth)));
          for (const tiles of rows) {
            tiles.sort((a, b) => a.x - b.x);
            assert.ok(Math.abs(tiles[0].x - leftEdge) < 1);
            assert.ok(tiles.slice(1).every((tile, index) =>
              Math.abs(tile.x - tiles[index].x - tile.width - supplyGap) < 1));
          }
          const backdrop = await trial.evaluate((element, stage) => {
            const style = getComputedStyle(element, '::before');
            const cells = [...element.querySelectorAll('.tile:not(.extra-slot)')].map(tile => tile.getBoundingClientRect());
            return {
              color: style.backgroundColor,
              border: style.borderTopStyle,
              height: Number.parseFloat(style.height),
              width: Number.parseFloat(style.width),
              templateHeight: cells[stage - 1].bottom - cells[0].top,
              templateWidth: cells.at(-1).right - cells[0].left,
            };
          }, stage);
          assert.equal(backdrop.color, 'rgb(214, 234, 255)');
          assert.equal(backdrop.border, 'none');
          assert.ok(Math.abs(backdrop.height - backdrop.templateHeight) < 1);
          assert.ok(Math.abs(backdrop.width - backdrop.templateWidth) < 1);
          assert.equal(await choice(wrong).locator('.filled-slot > .division-piece').count(), filled);
          assert.equal((await choice(wrong).textContent()).trim(), String(wrong));
          const groups = await choice(wrong).locator('.choice-blocks > .column').evaluateAll(columns =>
            columns.map(column => column.querySelectorAll('.filled-slot').length));
          assert.deepEqual(groups, Array(wrong).fill(quotient));
          assert.equal(await choice(wrong).locator('.tile:not(.extra-slot, .filled-slot)').count(),
            Math.max(0, stage - quotient) * wrong);
          assert.equal(await choice(wrong).locator('.extra-slot.filled-slot').count(),
            Math.max(0, quotient - stage) * wrong);
          assert.deepEqual(await blockColors(trial.locator('.extra-slot > .division-piece')),
            Array(Math.max(0, quotient - stage) * wrong).fill(orange));
          assert.deepEqual(await blockColors(trial.locator('.tile:not(.extra-slot) > .division-piece')),
            Array(Math.min(stage, quotient) * wrong).fill(blue));
          const wrongBounds = await trial.boundingBox();
          assert.ok(wrongBounds.x >= 0 && wrongBounds.x + wrongBounds.width <= width &&
            wrongBounds.y >= 0 && wrongBounds.y + wrongBounds.height <= height);
          if (representative) {
            assert.deepEqual(await flightOrder(), distribution(wrong, filled));
            assert.deepEqual(await page.evaluate(() => window.divisionMotion.flights.map(({ color }) => color)),
              Array(filled).fill(blue));
            await page.evaluate(() => { window.divisionMotion.flights = []; });
            await screenshot(`answer-${wrong}`);
          }
          const retryBounds = await choice(answer).boundingBox();
          assert.ok(retryBounds && retryBounds.x >= 0 && retryBounds.x + retryBounds.width <= width &&
            retryBounds.y >= 0 && retryBounds.y + retryBounds.height <= height);
          if (quotient > 9 && width !== 320) {
            await page.locator('.division-trial').waitFor({ state: 'detached' });
            assert.equal(await visibleSupply.count(), stage * answer);
            assert.equal(await choice(wrong).locator('.choice-blocks .tile').count(), stage * wrong);
            assert.equal(await page.locator('.division-trial, .division-remainder, .expanded-tray').count(), 0);
            assert.equal(await status.textContent(), '');
          }
          assert.equal(await equation.locator('.unknown').textContent(), '?');
        }

        const source = board.locator(':scope > .column > .tile').first();
        const landed = chosenTray.locator('.division-rainbow');
        const rainbow = page.locator('.choices > .division-rainbow');
        let originBounds;
        let slotBounds;
        if (representative) {
          await page.locator('.division-trial').waitFor({ state: 'detached' });
          assert.equal(await page.locator('.filled-slot').count(), 0);
          assert.equal(await visibleSupply.count(), 10);
          assert.deepEqual(await blockColors(visibleSupply), Array(10).fill(blue));
          assert.deepEqual(await supplyPositions(), initialSupply);
          await page.evaluate(() => { window.divisionMotion.hold = true; });
        }
        await choice(answer).click();
        if (representative) {
          const near = (a, b) => Math.abs(a - b) < 1;
          const piece = chosenTray.locator('.division-piece').first();
          originBounds = await source.evaluate(tile => tile.getBoundingClientRect().toJSON());
          slotBounds = await chosenTray.locator('.tile').first().boundingBox();
          const start = await piece.boundingBox();
          assert.ok(near(start.x, originBounds.x) && near(start.y, originBounds.y));
          assert.equal(await source.isVisible(), false);
          assert.equal(await page.locator('.filled-slot').count(), 0);
          assert.equal(await piece.evaluate(element => getComputedStyle(element).backgroundImage),
            await source.evaluate(element => getComputedStyle(element).backgroundImage));
          assert.match(await piece.evaluate(element => getComputedStyle(element, '::before').backgroundColor), /255, 255, 255/);
          await page.waitForFunction(() => window.divisionMotion.flights.length === 10);
          assert.deepEqual(await flightOrder(), distribution(5, 10));
          assert.deepEqual(await page.evaluate(() => {
            const batches = window.divisionMotion.flights.map(({ batch }) => batch);
            return batches.map(batch => batch - batches[0]);
          }), [...Array(5).fill(0), ...Array(5).fill(1)]);
          assert.equal(await page.locator('.filled-slot').count(), 0);
          await page.evaluate(() => window.divisionMotion.flights.slice(0, 5).forEach(({ animation }) => {
            animation.currentTime = animation.effect.getTiming().duration / 2;
          }));
          const midpoint = await piece.boundingBox();
          assert.ok(midpoint.y > originBounds.y && midpoint.y < slotBounds.y);
          assert.ok(midpoint.x > Math.min(originBounds.x, slotBounds.x) && midpoint.x < Math.max(originBounds.x, slotBounds.x));
          assert.equal(await page.evaluate(() => {
            const supply = [...document.querySelectorAll('.board.division-supply .tile')];
            return supply.filter(tile => getComputedStyle(tile).visibility === 'visible').length +
              document.querySelectorAll('.division-piece').length;
          }), 10);
          await screenshot('in-flight');
          await page.evaluate(() => window.divisionMotion.flights.slice(0, 5).forEach(({ animation }) => animation.finish()));
          assert.deepEqual(await chosenTray.locator(':scope > .column').evaluateAll(columns => columns.map(column =>
            [...column.children].map(tile => tile.classList.contains('filled-slot')))), Array.from({ length: 5 }, () => [true, false]));
          assert.equal(await equation.locator('.unknown').textContent(), '?');
          await screenshot('first-row');
          await page.evaluate(() => window.divisionMotion.flights.slice(5, 9).forEach(({ animation }) => animation.finish()));
          assert.equal(await page.locator('.filled-slot').count(), 9);
          assert.equal(await equation.locator('.unknown').textContent(), '?');
          assert.equal(await landed.count(), 0);
          await page.evaluate(() => window.divisionMotion.flights[9].animation.finish());
          await landed.waitFor();
          const location = await landed.locator('.tile').first().boundingBox();
          assert.ok(near(location.x, slotBounds.x) && near(location.y, slotBounds.y));
          assert.equal(await equation.locator('.unknown').textContent(), '5');
          await screenshot('landed');
          await page.evaluate(() => window.divisionMotion.spread.finish());
        }
        await next.waitFor();
        assert.equal(await equation.textContent(), `${stage * answer} ÷ ${answer} = ${stage}`);
        assert.equal(await board.locator('.division-piece').count(), 0);
        if (representative) {
          assert.deepEqual(await page.evaluate(() => ({
            flights: window.divisionMotion.flights.length,
            wave: window.divisionMotion.waveInTray,
          })), { flights: 10, wave: Array(5).fill(true) });
          await page.evaluate(() => { window.divisionMotion.hold = false; });
        }
        assert.deepEqual(await rainbow.locator('.quotient').allTextContents(), Array(answer).fill(String(stage)));
        assert.deepEqual(await rainbow.locator('.column-color').evaluateAll(colors => colors.map(color =>
          [color.style.backgroundSize, color.style.backgroundPositionX])),
        Array.from({ length: answer }, (_, index) => [`${answer * 100}% 100%`,
          answer === 1 ? '0%' : `${Number((index * 100 / (answer - 1)).toPrecision(6))}%`]));
        const bounds = await rainbow.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= height);
        const nextBounds = await next.boundingBox();
        assert.ok(nextBounds.y >= 0 && nextBounds.y + nextBounds.height <= height - 23);
        assert.ok(Math.abs((await equation.boundingBox()).y - equationBefore.y) < 12);
        assert.equal(await page.locator('.division-rainbow.popping').count(), reducedMotion === 'reduce' ? 0 : 1);
        assert.equal(await page.locator('.number-flyer').count(), 0);
        const [completion] = await history();
        assert.deepEqual([completion.operation, completion.first, completion.divisor, completion.quotient],
          ['division', stage * answer, answer, stage]);
        assert.deepEqual(completion.attempts, [...retryChoices, answer].map(selected => ({ selected, correct: selected === answer })));
        await screenshot('completion');

        for (const method of ['choices', 'input']) {
          await next.click();
          await gear.click();
          await page.locator(`[name="answer-method"][value="${method}"]`).check();
          await close.click();
          assert.equal(await board.isVisible(), false);
          const submit = async number => method === 'input' ? page.keyboard.press(String(number)) : choice(number).click();
          await submit(retryChoices[0]);
          await status.filter({ hasText: retryChoices[0] < answer ? 'ちょっと たりないね' : 'ちょっと おおいね' }).waitFor();
          await submit(answer);
          await next.waitFor();
          assert.equal(await equation.locator('.unknown').textContent(), String(answer));
          assert.equal(await rainbow.count(), 0);
        }
        assert.equal((await history()).length, 3);
        assert.equal(await page.evaluate(stage => localStorage.getItem(`block81.multiplication.stage${stage}.history`), stage), null);
        if (representative) {
          await next.click();
          await gear.click();
          await page.locator('[name="answer-method"][value="blocks"]').check();
          await close.click();
          await choice(4).click();
          await gear.click();
          await page.locator('[name="answer-method"][value="choices"]').check();
          await close.click();
          await board.waitFor({ state: 'hidden' });
          assert.equal(await page.locator('.filled-slot').count(), 0);
          assert.equal(await page.locator('.remainder-piece').count(), 0);
          assert.equal(await page.locator('.division-trial, .division-remainder').count(), 0);
          await gear.click();
          await page.locator('[name="answer-method"][value="blocks"]').check();
          await close.click();
          await choice(5).click();
          await page.locator('.home-button').dispatchEvent('click');
          await startStage(page, stage);
          assert.equal(await equation.textContent(), '10 ÷ ? = 2');
          assert.equal(await page.locator('.filled-slot').count(), 0);
          assert.deepEqual(await blockColors(visibleSupply), Array(10).fill(blue));
        }
        await page.locator('.home-button').click();
        if (representative) {
          await context.setOffline(true);
          await page.reload();
          assert.equal(await page.locator('.home .equation').textContent(), '10 ÷ ? = 2');
        }
        await gear.click();
        await page.locator('#reset-open').click();
        await page.locator('#reset-confirm').click();
        await close.click();
        assert.equal(await page.locator('.home .equation').textContent(), '2 × ? = 10');
        assert.equal((await history()).length, 3);
      } finally {
        await context.close();
      }
    }
  });

  await t.test('division keeps the equation stable and briefly shows the last blue round on a narrow phone', async () => {
    const viewport = { width: 375, height: 550 };
    const context = await browser.newContext({ viewport, hasTouch: true });
    try {
      await context.addInitScript(() => {
        Math.random = () => 3.5 / 9;
        localStorage.setItem('block81.settings', JSON.stringify({ operation: 'division' }));
      });
      const page = await context.newPage();
      await page.goto(origin + productionPath);
      await page.locator('#play-two').click();
      const equation = page.locator('.game .equation');
      const next = page.locator('.next');
      const before = await equation.boundingBox();
      const directory = process.env.BLOCK81_DIVISION_SCREENSHOTS;
      const screenshot = async phase => {
        if (directory) await page.screenshot({ path: `${directory}/division-eight-${phase}.png` });
      };
      assert.equal(await equation.textContent(), '8 ÷ ? = 2');
      await screenshot('before');
      await page.locator('[data-choice="4"]').click();
      await page.waitForFunction(() => {
        const pieces = document.querySelectorAll('.division-piece');
        return pieces.length > 1 && [...pieces].some(piece => piece.getAnimations().some(
          animation => animation.currentTime > 20 && animation.currentTime < 110));
      });
      await screenshot('in-flight');
      const settled = await page.waitForFunction(() => {
        const filled = [...document.querySelectorAll('.choice-blocks .filled-slot')];
        return filled.length === 8 && !document.querySelector('.column-color') &&
          filled.every(tile => tile.querySelector('.division-piece'));
      });
      assert.equal(await settled.jsonValue(), true);
      await screenshot('landed');
      await next.waitFor();
      assert.equal(await equation.textContent(), '8 ÷ 4 = 2');
      assert.ok(Math.abs((await equation.boundingBox()).y - before.y) < 8);
      const nextBounds = await next.boundingBox();
      assert.ok(nextBounds.y + nextBounds.height <= viewport.height - 23);
      await screenshot('completion');
    } finally {
      await context.close();
    }
  });

  await t.test('answer methods preserve the round and history, including offline play', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      await context.addInitScript(() => { Math.random = () => 0; });
      const page = await context.newPage();
      const equation = page.locator('.game .equation');
      const next = page.locator('.next');
      const board = page.locator('.board');
      const digits = page.locator('.keypad');
      const setting = method => page.locator(`[name="answer-method"][value="${method}"]`);
      const history = () => page.evaluate(() => JSON.parse(localStorage.getItem('block81.multiplication.stage3.history')));
      const changeMethod = async method => {
        await page.locator('#settings-open').click();
        await setting(method).check();
        await page.locator('#settings-close').click();
      };

      await page.goto(origin + productionPath);
      await waitForReady(page);
      await startStage(page, 3);
      const question = await equation.textContent();
      await board.waitFor();
      await page.locator('.choice[data-choice="2"]').click();
      await changeMethod('choices');
      await board.waitFor({ state: 'hidden' });
      assert.equal(await equation.textContent(), question);
      await page.getByRole('button', { name: '3', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'ちょっと おおいね' }).waitFor();
      await changeMethod('input');
      await digits.waitFor();
      assert.equal(await equation.textContent(), question);
      await digits.getByRole('button', { name: '9' }).tap();
      await page.getByRole('status').filter({ hasText: 'ちょっと おおいね' }).waitFor();
      await page.keyboard.press('1');
      await changeMethod('blocks');
      await next.waitFor();
      assert.equal(await page.locator('.game').getAttribute('data-method'), 'input');
      assert.ok(await page.locator('.equation.celebrate').isVisible());
      assert.ok(await board.isHidden());
      assert.equal(await page.locator('.score strong').textContent(), '1');
      assert.deepEqual((await history())[0].attempts, [
        { selected: 2, correct: false },
        { selected: 3, correct: false },
        { selected: 9, correct: false },
        { selected: 1, correct: true },
      ]);
      await changeMethod('choices');
      await next.click();
      await page.locator('.choice[data-choice="1"]').click();
      await next.waitFor();
      assert.equal((await history()).length, 2);

      const preview = await context.newPage();
      await preview.goto(origin + previewPaths[0]);
      await preview.locator('#settings-open').click();
      assert.equal(await preview.locator('[name="answer-method"][value="blocks"]').isChecked(), true);

      await context.setOffline(true);
      await page.reload();
      await startStage(page, 3);
      await page.getByRole('button', { name: '1', exact: true }).click();
      await next.waitFor();
      assert.equal((await history()).length, 3);
      assert.ok(await page.locator('.equation.celebrate').isVisible());
      assert.ok(await board.isHidden());
      await page.locator('.home-button').click();
      await page.locator('#settings-open').click();
      await page.locator('#reset-open').click();
      await page.locator('#reset-confirm').click();
      assert.equal(await setting('blocks').isChecked(), true);
      assert.equal((await history()).length, 3);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('block81.settings')).answerMethod), 'blocks');
      await page.locator('#settings-close').click();
      await changeMethod('input');
      await startStage(page, 3);
      for (const viewport of [
        { width: 320, height: 568 },
        { width: 568, height: 320 },
        { width: 768, height: 1024 },
        { width: 1366, height: 768 },
      ]) {
        await page.setViewportSize(viewport);
        const bounds = await digits.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.y >= 0 &&
          bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
      }
      await page.keyboard.press('Shift+Numpad1');
      await next.waitFor();
      assert.equal((await history()).length, 4);
      assert.ok(await page.locator('.equation.celebrate').isVisible());
      assert.ok(await board.isHidden());
    } finally {
      await context.close();
    }
  });

  await t.test('touch zoom and native menus are suppressed only during play', async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
    });
    try {
      await context.addInitScript(() => { Math.random = () => 0; });
      const page = await context.newPage();
      await page.goto(origin + productionPath);
      const session = await context.newCDPSession(page);
      const scale = () => page.evaluate(() => visualViewport.scale);
      async function pinch() {
        const fingers = distance => [{ x: 195 - distance, y: 320 }, { x: 195 + distance, y: 320 }];
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
        for (const distance of [45, 60, 80, 105, 130]) {
          await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(distance) });
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      async function assertNativeEvents(selector, prevented) {
        const results = await page.locator(selector).evaluate(target =>
          ['contextmenu', 'dragstart'].map(type =>
            !target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))));
        assert.deepEqual(results, [prevented, prevented], selector);
      }

      await assertNativeEvents('body', false);
      await startStage(page, 9, 'tap');
      assert.equal(await page.locator('html').evaluate(root => getComputedStyle(root).touchAction), 'pan-x pan-y');
      for (const selector of ['body', '.equation', '.board', '[data-choice="2"]']) {
        await assertNativeEvents(selector, true);
      }
      for (const [x, y] of [[15, 730], ...await Promise.all(['.equation', '.board'].map(async selector => {
        const { x, y, width, height } = await page.locator(selector).boundingBox();
        return [Math.round(x + width / 2), Math.round(y + height / 2)];
      }))]) {
        await page.touchscreen.tap(x, y);
        await page.touchscreen.tap(x, y);
      }
      await pinch();
      assert.equal(await scale(), 1);
      await page.locator('#settings-open').tap();
      await assertNativeEvents('#settings h2', false);
      assert.equal(await page.locator('html').evaluate(root => getComputedStyle(root).touchAction), 'auto');
      await page.locator('#settings-close').tap();
      await page.locator('[data-choice="2"]').tap();
      await page.getByText('ちょっと おおいね').waitFor();
      await page.locator('[data-choice="1"]').press('Enter');
      await page.locator('.next').waitFor();
      await page.keyboard.press('Enter');
      await page.locator('[data-choice="1"]').waitFor();
      await page.locator('.home-button').press('Enter');
      await assertNativeEvents('body', false);
      await pinch();
      await page.waitForFunction(() => visualViewport.scale > 1, undefined, { timeout: 3000 });
    } finally {
      await context.close();
    }
  });

  await t.test('first offline launch from a fresh profile supports every stage and setting', async () => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      await context.addInitScript(() => {
        Math.random = () => 0;
        window.notes = 0;
        const start = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function (...args) {
          start.apply(this, args);
          window.notes++;
        };
      });
      const initial = await context.newPage();
      const url = origin + productionPath;
      await initial.goto(url);
      await waitForReady(initial);
      await initial.close();
      offline = true;
      await context.setOffline(true);
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.setCacheDisabled', { cacheDisabled: true });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('requestfailed', request => errors.push(request.url()));
      page.on('response', response => {
        if (response.status() >= 400) errors.push(response.url());
      });
      const response = await page.goto(url);
      assert.ok(response.fromServiceWorker());
      await waitForReady(page);
      const dist = new URL('../dist/', import.meta.url);
      for (const path of (await readdir(dist, { recursive: true })).filter(path => extname(path) && path !== 'sw.js')) {
        const name = path.replaceAll('\\', '/');
        const actual = await page.evaluate(async name => {
          const response = await fetch(name, { cache: 'no-store' });
          if (!response.ok) throw new Error(`${name}: ${response.status}`);
          const bytes = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
          return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
        }, name);
        assert.equal(actual, digest(await readFile(new URL(name, dist))), name);
      }

      await page.locator('#settings-open').click();
      assert.equal(await page.getByRole('group', { name: 'こたえかた' }).getByRole('radio').count(), 3);
      assert.equal(await page.getByRole('radio', { name: 'ブロックつき' }).isChecked(), true);
      assert.equal(await page.getByRole('radio', { name: 'かけざん' }).isChecked(), true);
      await page.locator('#settings-close').click();
      for (let stage = 1; stage <= 9; stage++) {
        await startStage(page, stage);
        if (stage === 1) {
          await page.locator('[data-choice="2"]').click();
          await page.getByText('おおい', { exact: false }).first().waitFor();
          await page.locator('[data-choice="1"]:not([aria-disabled])').waitFor();
        }
        await page.locator('[data-choice="1"]').click();
        await page.locator('.rainbow-block').waitFor();
        await page.locator('.result').waitFor();
        await page.locator('.next').click();
        await page.locator('.home-button').click();
      }
      assert.ok(await page.evaluate(() => window.notes > 0));
      const records = await page.evaluate(() => Array.from({ length: 9 }, (_, index) =>
        JSON.parse(localStorage.getItem(`block81.multiplication.stage${index + 1}.history`))));
      records.forEach(([record], index) => {
        assert.equal(record.first, index + 1);
        assert.equal(record.attemptCount, index === 0 ? 2 : 1);
        assert.equal(record.attempts.at(-1).correct, true);
      });
      assert.deepEqual(errors, []);
    } finally {
      offline = false;
      await context.close();
    }
  });

  await t.test('an invalid first response stays unready and installation retries on reconnect', async () => {
    const context = await browser.newContext();
    try {
      corruptIcon = true;
      const page = await context.newPage();
      await page.addInitScript(() => {
        const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
        navigator.serviceWorker.register = async (...args) => {
          const registration = await register(...args);
          const worker = registration.installing;
          const track = () => { window.installState = worker.state; };
          worker?.addEventListener('statechange', track);
          if (worker) track();
          return registration;
        };
      });
      await page.goto(origin + productionPath);
      await page.waitForFunction(() => window.installState === 'redundant');
      await page.locator('#settings-open').click();
      assert.equal(await page.locator('#offline-ready').isVisible(), false);
      assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null);
      await context.setOffline(true);
      corruptIcon = false;
      await context.setOffline(false);
      await page.locator('#offline-ready').waitFor();
    } finally {
      corruptIcon = false;
      await context.close();
    }
  });

  await t.test('an interrupted update keeps the verified version and the current round', async () => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      await context.addInitScript(() => { Math.random = () => 0; });
      const page = await context.newPage();
      const url = origin + productionPath;
      await page.goto(url);
      await waitForReady(page);
      await startStage(page, 3);
      const html = await readFile(new URL('../dist/index.html', import.meta.url));
      const nextHtml = html.toString().replace('</head>', '<meta name="test-revision" content="2"></head>');
      const worker = await readFile(new URL('../dist/sw.js', import.meta.url), 'utf8');
      update = new Map([
        ['index.html', nextHtml],
        ['sw.js', worker.replace(digest(html), digest(nextHtml))
          .replace(/const version = "[a-f0-9]+";/, `const version = "${digest(nextHtml)}";`)],
      ]);
      interruptUpdate = true;
      await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker.addEventListener('statechange', () => { window.updateState = worker.state; });
        });
        await registration.update();
      });
      await page.waitForFunction(() => window.updateState === 'redundant');
      assert.ok(interruptedUpdates > 0);
      await page.locator('[data-choice="1"]').click();
      await page.locator('.result').waitFor();
      await page.reload();
      assert.equal(await page.locator('meta[name="test-revision"]').count(), 0);
      await waitForReady(page);
      interruptUpdate = false;
      offline = false;
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.ready).waiting));
      await page.reload();
      assert.equal(await page.locator('meta[name="test-revision"]').count(), 0);
      await page.close();
      const nextPage = await context.newPage();
      await nextPage.goto(url);
      await nextPage.locator('meta[name="test-revision"]').waitFor({ state: 'attached' });
      await waitForReady(nextPage);
      assert.equal(await nextPage.evaluate(() =>
        JSON.parse(localStorage.getItem('block81.multiplication.stage3.history')).length), 1);
    } finally {
      interruptUpdate = false;
      offline = false;
      update = undefined;
      await context.close();
    }
  });

  for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1366, height: 768 }]) {
    await t.test(`${viewport.width} × ${viewport.height}`, async () => {
      const context = await browser.newContext({ viewport, reducedMotion: viewport.width === 768 ? 'no-preference' : 'reduce' });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.addInitScript(() => {
          const samples = [2.5 / 9, 1.5 / 8, 1.5 / 7, 0, 0.999, 0, 0.999, 0, 0.999, 0, 0.999, 0];
          Math.random = () => samples.shift() ?? 0;
        });
        await page.goto(origin + productionPath);
        const gear = page.getByRole('button', { name: 'せってい' });
        const settings = page.getByRole('dialog', { name: 'せってい' });
        const gearBounds = await gear.boundingBox();
        assert.ok(gearBounds.width >= 44 && gearBounds.x + gearBounds.width <= viewport.width);
        await gear.click();
        const settingsBounds = await settings.boundingBox();
        assert.ok(settingsBounds.x >= 12 && settingsBounds.y >= 12 &&
          settingsBounds.x + settingsBounds.width <= viewport.width - 12 &&
          settingsBounds.y + settingsBounds.height <= viewport.height - 12);
        assert.deepEqual(await settings.locator('.method-preview > span:first-child').allTextContents(),
          Array(3).fill('2 × ? = 10'));
        assert.deepEqual(await settings.locator('.preview-board .column').evaluateAll(columns =>
          columns.map(column => column.querySelectorAll('.tile').length)), Array(5).fill(2));
        assert.deepEqual(await settings.locator('.preview-blocks').evaluateAll(choices =>
          choices.map(choice => choice.querySelectorAll('.column').length)), [4, 5, 6]);
        assert.deepEqual((await settings.locator('.preview-choices b').allTextContents()).map(text => text.trim()),
          ['4', '5', '6', '4', '5', '6']);
        assert.equal(await settings.locator('.preview-input').textContent(), '5');
        for (const preview of await settings.locator('.method-preview').all()) {
          const { x, width } = await preview.boundingBox();
          assert.ok(x >= settingsBounds.x && x + width <= settingsBounds.x + settingsBounds.width);
        }
        await page.keyboard.press('Escape');
        assert.equal(await settings.isVisible(), false);
        await page.evaluate(() => localStorage.setItem('block81:/block81/:correct', '42'));
        assert.equal(await page.locator('.score').count(), 0);
        const home = page.locator('.home');
        assert.equal(await home.locator('.equation').textContent(), '2 × ? = 10');
        assert.equal(await home.getByRole('img', { name: 'たてに 2 こずつ、よこに 5 れつの ます。10 こ' }).count(), 1);
        assert.deepEqual(await home.locator('.brand-blocks .column').evaluateAll(columns =>
          columns.map(column => column.querySelectorAll('.tile').length)), Array(5).fill(2));
        assert.deepEqual(await home.locator('.brand-blocks .column').evaluateAll(columns =>
          columns.map(column => getComputedStyle(column, '::after').borderStyle)), Array(5).fill('dashed'));
        assert.deepEqual(await home.locator('.equation span').evaluateAll(spans =>
          [...new Set(spans.map(span => getComputedStyle(span).color))]), ['rgb(33, 55, 98)']);
        assert.equal(await home.locator('[data-stage]').count(), 0);
        assert.equal(await home.locator('.random-card').count(), 0);
        assert.equal(await page.locator('#random-editor').count(), 0);
        await page.locator('#select-stage').click();
        const picker = page.getByRole('dialog', { name: 'どの だんで あそぶ？' });
        const stages = picker.locator('[data-stage]');
        assert.deepEqual(await stages.allTextContents(), [...'123456789']);
        assert.equal(await stages.filter({ hasText: /^2$/ }).getAttribute('aria-pressed'), 'true');
        const bounds = await Promise.all((await stages.all()).map(button => button.boundingBox()));
        for (const [index, box] of bounds.entries()) {
          assert.ok(box.width >= 44 && box.height >= 44);
          assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height);
          assert.ok(Math.abs(box.width - bounds[0].width) < 1);
          assert.equal(box.x, bounds[index % 3].x);
          assert.equal(box.y, bounds[Math.floor(index / 3) * 3].y);
        }
        for (const button of await picker.locator('form button').all()) {
          const { x, y, width, height } = await button.boundingBox();
          assert.ok(x >= 0 && y >= 0 && x + width <= viewport.width && y + height <= viewport.height);
        }
        await page.keyboard.press('Escape');
        assert.equal(await picker.isVisible(), false);
        assert.equal(await page.locator('#select-stage').evaluate(button => button === document.activeElement), true);
        const logo = home.locator('.logo');
        const logoBounds = await logo.boundingBox();
        assert.ok(logoBounds.x + logoBounds.width <= gearBounds.x ||
          logoBounds.y >= gearBounds.y + gearBounds.height);
        for (const element of [logo, home.locator('.brand-blocks'), home.locator('.equation'), home.locator('#play-two'), home.locator('#select-stage')]) {
          const { x, y, width, height } = await element.boundingBox();
          assert.ok(x >= 0 && y >= 0 && x + width <= viewport.width && y + height <= viewport.height);
        }
        assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
          [viewport.width, viewport.height]);
        await startStage(page, 3);
        const board = page.locator('.board');
        const equation = page.locator('.equation');
        const score = page.locator('.score strong');
        const answerButton = value => page.locator(`[data-choice="${value}"]`);
        const choose = value => answerButton(value).click();
        const status = page.locator('.feedback [role="status"], .result');
        const rainbow = board.locator('.rainbow-block');
        async function checkCompletion(stage, answer) {
          await status.filter({ hasText: 'できた！' }).waitFor();
          assert.equal(await rainbow.textContent(), String(stage * answer));
          assert.equal(await board.locator('.placed').count(), 0);
          assert.equal(await page.locator('.choices').isVisible(), false);
          assert.ok(await rainbow.evaluate(async (block, { stage, answer }) => {
            await Promise.all(block.getAnimations().map(animation => animation.finished));
            const bounds = block.getBoundingClientRect();
            const number = block.firstElementChild.getBoundingClientRect();
            const style = getComputedStyle(block);
            const fontSize = parseFloat(style.fontSize);
            const stroke = parseFloat(style.webkitTextStrokeWidth) / 2;
            const shadow = fontSize * .08;
            const frame = parseFloat(style.getPropertyValue('--frame-width'));
            const cell = block.parentElement.querySelector('.tile').getBoundingClientRect().width;
            const inset = 2 * (frame + Math.max(1, Math.min(cell * .09, 3)));
            const minWidth = fontSize * block.textContent.length * .8 + inset;
            const minHeight = fontSize * 1.26 + inset;
            return style.backgroundImage.startsWith('linear-gradient') &&
              Math.abs(fontSize - cell * 1.7) < .1 &&
              Math.abs(bounds.width - Math.max(cell * answer, minWidth)) < .25 &&
              Math.abs(bounds.height - Math.max(cell * stage, minHeight)) < .25 &&
              bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight &&
              number.left - stroke - bounds.left >= frame + 1 &&
              bounds.right - number.right - stroke >= frame + 1 &&
              number.top - stroke - bounds.top >= frame + 1 &&
              bounds.bottom - number.bottom - stroke - shadow >= frame + 1 &&
              Math.abs(number.left + number.right - bounds.left - bounds.right) < 1 &&
              Math.abs(number.top + number.bottom - bounds.top - bounds.bottom) < 1;
          }, { stage, answer }), `${stage} × ${answer} completion size, alignment, and clearance`);
        }
        assert.equal(await equation.textContent(), '3 × ? = 9');
        assert.equal(await board.locator(':scope > .column .tile').count(), 9);
        assert.equal(await board.locator('.placed').count(), 0);
        assert.deepEqual(await page.locator('[data-choice]').evaluateAll(items => items.map(item => item.dataset.choice)), ['2', '3', '4']);
        const rect = await board.boundingBox();
        const choicesRect = await page.locator('.choices').boundingBox();
        await choose(2);
        if (viewport.width === 768) {
          assert.ok(await board.locator('.placed').evaluate(placed =>
            placed.getAnimations().some(animation => animation.effect.getTiming().duration === 210)));
        }
        await status.filter({ hasText: 'たりない' }).waitFor();
        assert.equal(await rainbow.isVisible(), false);
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
        assert.equal(await board.locator('.placed .tile').count(), 6);
        assert.equal(await board.locator(':scope > .column .tile').count(), 9);
        assert.equal(await score.textContent(), '0');
        await page.locator('[data-choice="2"]:not([aria-disabled])').waitFor();
        assert.equal(await equation.textContent(), '3 × ? = 9');
        await choose(4);
        await status.filter({ hasText: 'おおい' }).waitFor();
        assert.equal(await rainbow.isVisible(), false);
        const shiftedBoard = await board.boundingBox();
        assert.equal(shiftedBoard.y, rect.y);
        const over = await board.locator('.placed').boundingBox();
        assert.ok(over.x + over.width > shiftedBoard.x + shiftedBoard.width);
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
        await page.locator('[data-choice="4"]:not([aria-disabled])').waitFor();
        assert.deepEqual(await page.locator('.choices').boundingBox(), choicesRect);
        const flight = await answerButton(3).evaluate(button => {
          button.click();
          button.click();
          return {
            count: document.querySelectorAll('.number-flyer').length,
            slot: document.querySelector('.unknown').textContent,
          };
        });
        assert.deepEqual(flight, { count: 0, slot: '?' });
        if (viewport.width === 768) await page.waitForFunction(() => document.querySelector('.completion-burst'));
        const burst = page.locator('.completion-burst');
        if (viewport.width === 768) {
          assert.deepEqual(await burst.evaluate(layer => {
            const block = document.querySelector('.rainbow-block').getBoundingClientRect();
            const star = layer.firstElementChild;
            return {
              count: layer.childElementCount,
              centered: Math.abs(parseFloat(star.style.left) - block.left - block.width / 2) < 1 &&
                Math.abs(parseFloat(star.style.top) - block.top - block.height / 2) < 1,
              decorative: layer.getAttribute('aria-hidden'),
            };
          }), { count: 12, centered: true, decorative: 'true' });
          await burst.waitFor({ state: 'detached' });
        } else {
          assert.equal(await burst.count(), 0);
        }
        await checkCompletion(3, 3);
        assert.equal(await page.locator('.number-flyer').count(), 0);
        const historyKey = 'block81.multiplication.stage3.history';
        const [completion] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), historyKey);
        const { elapsedMs, completedAt, ...record } = completion;
        assert.deepEqual(record, {
          operation: 'multiplication', first: 3, product: 9, choices: [2, 3, 4],
          attempts: [{ selected: 2, correct: false }, { selected: 4, correct: false }, { selected: 3, correct: true }],
          attemptCount: 3,
        });
        assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0);
        assert.equal(new Date(completedAt).toISOString(), completedAt);
        assert.equal(await equation.textContent(), '3 × 3 = 9');
        assert.equal(await score.textContent(), '1');
        await page.getByRole('button', { name: 'つぎへ' }).click();
        assert.equal(await equation.textContent(), '3 × ? = 3');
        assert.equal(await page.locator('.choices').isVisible(), true);
        assert.equal(await rainbow.isVisible(), false);
        assert.equal(await score.textContent(), '1');
        await choose(2);
        await status.filter({ hasText: 'おおい' }).waitFor();
        await page.getByRole('button', { name: 'ホーム' }).click();
        assert.equal(await score.count(), 0);
        assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey), 1);
        await startStage(page, 9);
        assert.equal(await score.textContent(), '0');
        assert.equal(await equation.textContent(), '9 × ? = 81');
        assert.deepEqual(await board.locator(':scope > .column').evaluateAll(items =>
          items.map(item => item.childElementCount)), Array(9).fill(9));
        assert.deepEqual(await answerButton(9).locator('.column').evaluateAll(items =>
          items.map(item => item.childElementCount)), Array(9).fill(9));
        assert.ok(await answerButton(9).evaluate(button => {
          const choice = button.querySelector('.choice-blocks').getBoundingClientRect();
          const bounds = button.getBoundingClientRect();
          return choice.left >= bounds.left && choice.right <= bounds.right;
        }));
        assert.ok(await page.locator('.choices').evaluate(element =>
          element.getBoundingClientRect().bottom <= innerHeight &&
          document.documentElement.scrollWidth === innerWidth));
        await page.getByRole('button', { name: 'ホーム' }).click();
        await startStage(page, 1);
        assert.equal(await equation.textContent(), '1 × ? = 1');
        await choose(9);
        await status.filter({ hasText: 'おおい' }).waitFor();
        const maxOverflow = await board.locator('.placed').boundingBox();
        assert.ok(maxOverflow.x >= 0 && maxOverflow.x + maxOverflow.width <= viewport.width);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);

        await page.locator('.home-button').click();
        await page.evaluate(() => {
          const samples = [2.5 / 9, 1.5 / 8, 2.5 / 7];
          Math.random = () => samples.shift() ?? 0;
        });
        await startStage(page, 4);
        assert.equal(await equation.textContent(), '4 × ? = 12');
        const boardArea = page.locator('.board-area');
        const compactChoices = await page.locator('.choices').boundingBox();
        const compactArea = await boardArea.boundingBox();
        const compactBoard = await board.boundingBox();
        assert.ok(compactArea.height - compactBoard.height < 8);
        const columns = board.locator(':scope > .column');
        assert.deepEqual(await columns.evaluateAll(items => items.map(item => item.childElementCount)), [4, 4, 4]);
        assert.equal(await columns.first().evaluate(column => getComputedStyle(column, '::after').borderTopStyle), 'dashed');
        const connected = column => {
          const tiles = [...column.children];
          const bounds = column.getBoundingClientRect();
          return getComputedStyle(column).overflow === 'hidden' &&
            parseFloat(getComputedStyle(column).borderTopLeftRadius) > 0 &&
            Math.abs(bounds.height - bounds.width * tiles.length) < 1 &&
            tiles.slice(1).every((tile, index) =>
              tile.getBoundingClientRect().top === tiles[index].getBoundingClientRect().bottom &&
              getComputedStyle(tile).borderTopStyle === 'solid');
        };
        assert.ok(await columns.first().evaluate(connected));
        for (const choice of [2, 3, 5]) {
          const choiceColumns = answerButton(choice).locator('.column');
          assert.deepEqual(await choiceColumns.evaluateAll(items =>
            items.map(item => item.childElementCount)), Array(choice).fill(4));
          assert.ok(await choiceColumns.first().evaluate(connected));
        }
        await choose(2);
        await status.filter({ hasText: 'たりない' }).waitFor();
        const short = await board.locator('.placed').boundingBox();
        const firstColumn = await columns.first().boundingBox();
        assert.ok(Math.abs(short.x - firstColumn.x) <= 4);
        assert.equal(short.y, firstColumn.y);
        assert.ok(short.x + short.width < (await columns.last().boundingBox()).x);
        assert.equal(await board.locator('.trial').evaluate(trial => getComputedStyle(trial).opacity), '0.76');
        assert.equal(await answerButton(2).getAttribute('aria-disabled'), null);
        const shake = await answerButton(2).evaluate(button =>
          button.getAnimations().find(animation => animation.effect.getTiming().duration === 280)
            ?.effect.getKeyframes().map(frame => frame.translate));
        assert.deepEqual(shake, viewport.width === 768 ? ['0px', '-5px', '5px', '-5px', '5px', '0px'] : undefined);
        await page.locator('#settings-open').click();
        await answerButton(3).evaluate(button => button.click());
        assert.equal(await board.locator('.correct-placement').count(), 0);
        await page.locator('#settings-close').click();
        await answerButton(2).evaluate(button => button.click());
        await status.filter({ hasText: 'たりない' }).waitFor();
        assert.equal(await board.locator('.trial').count(), 1);

        const columnPitch = (await columns.nth(1).boundingBox()).x - firstColumn.x;
        await choose(5);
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
        const expandedBoard = await board.boundingBox();
        assert.ok(Math.abs(compactBoard.x - expandedBoard.x - columnPitch) < 1);
        assert.deepEqual(await page.locator('.choices').boundingBox(), compactChoices);
        const placed = await board.locator('.placed').boundingBox();
        assert.ok(placed.x + placed.width > expandedBoard.x + expandedBoard.width);
        assert.ok(placed.x >= 0 && placed.x + placed.width <= viewport.width);
        await page.locator('[data-choice="5"]:not([aria-disabled])').waitFor();
        await board.locator('.placed').waitFor({ state: 'detached' });
        assert.deepEqual(await board.boundingBox(), compactBoard);
        assert.equal(await page.locator('.feedback [role="status"]').textContent(), '');
        await choose(3);
        if (viewport.width === 768) {
          await page.waitForFunction(() => {
            const block = document.querySelector('.board.merging > .placed');
            return block?.children.length === 3 && block.getAnimations().some(animation =>
              animation.effect.getKeyframes().at(-1).columnGap === '0px');
          });
        }
        await checkCompletion(4, 3);
        const tileWidth = await columns.first().evaluate(column => column.getBoundingClientRect().width);
        for (const [stage, answer] of [[1, 1], [4, 1], [9, 1], [1, 9], [5, 1], [5, 2], [5, 3], [5, 5], [5, 9], [3, 4], [6, 6], [9, 9]]) {
          await page.locator('.home-button').click();
          await page.evaluate(answer => {
            let first = true;
            Math.random = () => {
              const sample = first ? (answer - 0.5) / 9 : 0;
              first = false;
              return sample;
            };
          }, answer);
          await startStage(page, stage);
          assert.deepEqual(await board.locator(':scope > .column').evaluateAll(items =>
            items.map(item => item.childElementCount)), Array(answer).fill(stage));
          assert.equal((await board.locator(':scope > .column .tile').first().boundingBox()).width, tileWidth);
          const choiceHeights = await page.locator('.choice').evaluateAll(items =>
            items.map(item => item.getBoundingClientRect().height));
          assert.equal(new Set(choiceHeights).size, 1);
          assert.ok(await page.locator('.choices').evaluate(element =>
            element.getBoundingClientRect().bottom <= innerHeight &&
            document.documentElement.scrollWidth === innerWidth));
          if (stage === 5 && viewport.height > viewport.width) {
            assert.ok(await page.locator('.feedback').evaluate(element =>
              element.getBoundingClientRect().top - document.querySelector('.board').getBoundingClientRect().bottom < 8));
          }
          await choose(answer);
          if (viewport.width === 768 && (stage === 5 || stage === 3)) {
            const coloring = await page.waitForFunction(() => {
              const placed = document.querySelector('.placed');
              const colors = [...document.querySelectorAll('.placed .column-color')];
              if (colors.length === 0) return false;
              return {
                gap: parseFloat(getComputedStyle(placed).columnGap),
                moving: placed.getAnimations().length > 0,
                colors: colors.map(color => {
                  const { delay, duration } = color.getAnimations()[0]?.effect.getTiming() ?? {};
                  const { backgroundSize, backgroundPositionX, backgroundImage } = getComputedStyle(color);
                  return { delay, duration, backgroundSize, backgroundPositionX, backgroundImage };
                }),
              };
            }).then(handle => handle.jsonValue());
            assert.ok(coloring.gap > 0);
            assert.equal(coloring.moving, answer === 1);
            const interval = answer === 1 ? 0 : Math.min(52.5, 252 / (answer - 1));
            const lead = coloring.colors[0].delay;
            assert.ok(lead === 0 || lead === 32);
            assert.deepEqual(coloring.colors.map(color => color.delay), Array.from({ length: answer }, (_, index) => lead + index * interval));
            assert.ok(coloring.colors.every(color =>
              color.duration === 70 && color.backgroundSize === `${answer * 100}% 100%` &&
              color.backgroundImage.startsWith('linear-gradient')));
            assert.equal(coloring.colors[0].backgroundPositionX, '0%');
            assert.equal(coloring.colors.at(-1).backgroundPositionX, answer === 1 ? '0%' : '100%');
          }
          await checkCompletion(stage, answer);
        }

        if (viewport.width === 768) {
          await page.locator('.home-button').click();
          await page.evaluate(() => { Math.random = () => 3.5 / 9; });
          const previousCount = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey);
          await startStage(page, 3);
          await answerButton(4).evaluate(button => { button.click(); button.click(); });
          await page.locator('.placed .column-color').first().waitFor();
          assert.equal(await score.textContent(), '1');
          await page.locator('.home-button').evaluate(button => button.click());
          await startStage(page, 3);
          assert.equal(await score.textContent(), '0');
          assert.equal(await page.locator('.result').isVisible(), false);
          assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey), previousCount + 1);
        }

        if (viewport.width !== 320) return;
        await page.waitForFunction(() => navigator.serviceWorker.controller);
        const completedBeforeOffline = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey);
        await context.setOffline(true);
        await page.reload();
        assert.equal(await score.count(), 0);
        await startStage(page, 3);
        await choose(3);
        await status.filter({ hasText: 'できた！' }).waitFor();
        assert.equal(await score.textContent(), '1');
        await page.reload();
        assert.equal(await score.count(), 0);
        assert.equal(await page.evaluate(() => localStorage.getItem('block81:/block81/:correct')), '42');
        assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey), completedBeforeOffline + 1);
        await context.setOffline(false);
        const preview = await context.newPage();
        await preview.goto(origin + previewPaths[0]);
        await preview.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.includes('/test/pr-3/'));
        assert.equal(await preview.locator('.score').count(), 0);
        await checkBuildVersion(preview, 'バージョン 1234567', 'TEST · PR #3');
        assert.equal(await preview.locator('meta[name="robots"]').getAttribute('content'), 'noindex');
        assert.equal(await page.locator('.test-banner, meta[name="robots"]').count(), 0);
        await checkBuildVersion(page, process.env.VITE_BUILD_SHA
          ? `バージョン ${process.env.VITE_BUILD_SHA.slice(0, 7)}` : 'ローカルビルド');
        await preview.evaluate(key => localStorage.setItem(key, '7'), 'block81:/block81/test/pr-3/:correct');
        await startStage(preview, 3);
        assert.equal(await preview.locator('.test-banner').count(), 0);
        const previewProduct = Number(await preview.locator('.equation span').last().textContent());
        await preview.locator(`[data-choice="${previewProduct / 3}"]`).click();
        await preview.locator('.result').waitFor();
        const previewHistory = 'block81.test.pr-3.multiplication.stage3.history';
        assert.equal(await preview.evaluate(key => JSON.parse(localStorage.getItem(key)).length, previewHistory), 1);

        const otherPreview = await context.newPage();
        await otherPreview.goto(origin + previewPaths[1]);
        await otherPreview.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.includes('/test/pr-4/'));
        assert.equal(await otherPreview.locator('.score').count(), 0);
        assert.equal(await otherPreview.evaluate(() => localStorage.getItem('block81.test.pr-4.multiplication.stage3.history')), null);
        assert.equal(await otherPreview.evaluate(key => JSON.parse(localStorage.getItem(key)).length, historyKey), completedBeforeOffline + 1);
        await checkBuildVersion(otherPreview, 'バージョン abcdef1', 'TEST · PR #4');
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
        assert.equal(await preview.locator('.score').count(), 0);
        assert.equal(await preview.evaluate(() => localStorage.getItem('block81:/block81/test/pr-3/:correct')), '7');
        await checkBuildVersion(preview, 'バージョン 1234567', 'TEST · PR #3', true);
        await startStage(preview, 3);
        const offlineProduct = Number(await preview.locator('.equation span').last().textContent());
        await preview.locator(`[data-choice="${offlineProduct / 3}"]`).click();
        await preview.locator('.result').waitFor();
        await otherPreview.reload();
        assert.equal(await otherPreview.locator('.score').count(), 0);
        await checkBuildVersion(otherPreview, 'バージョン abcdef1', 'TEST · PR #4', true);
        await page.reload();
        assert.equal(await score.count(), 0);
        await context.setOffline(false);
        updatedPreview = true;
        await preview.reload();
        await checkBuildVersion(preview, 'バージョン 1234567', 'TEST · PR #3');
        closedPreview = true;
        assert.equal((await preview.reload()).status(), 404);
      } finally {
        updatedPreview = false;
        closedPreview = false;
        await context.close();
      }
    });
  }

  await t.test('settings preserve the current round, keep fixed motion and stop scheduled sound', async () => {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    try {
      await page.addInitScript(() => {
        Math.random = () => 8.5 / 9;
        const animate = Element.prototype.animate;
        const start = OscillatorNode.prototype.start;
        const stop = OscillatorNode.prototype.stop;
        window.timings = [];
        window.audioEvents = [];
        Element.prototype.animate = function (frames, options) {
          window.timings.push([this.classList[0], options.duration, options.delay ?? 0]);
          return animate.call(this, frames, options);
        };
        OscillatorNode.prototype.start = function (at) {
          window.audioEvents.push(['start', this.type]);
          return start.call(this, at);
        };
        OscillatorNode.prototype.stop = function (at) {
          if (at === undefined) window.audioEvents.push(['cancel', this.type]);
          return stop.call(this, at);
        };
      });
      const gear = page.getByRole('button', { name: 'せってい' });
      const dialog = page.getByRole('dialog', { name: 'せってい' });
      const sound = dialog.getByRole('button', { name: 'おと' });
      const close = () => dialog.getByRole('button', { name: 'とじる' }).click();
      const reset = dialog.getByRole('button', { name: 'はじめの せっていに もどす' });
      const choose = () => page.locator('[data-choice="9"]').click();
      const next = page.locator('.next');
      const historyKey = 'block81.multiplication.stage3.history';
      await page.goto(origin + productionPath);
      assert.equal(await page.locator('#offline-ready').isVisible(), false);
      await page.evaluate(() => localStorage.setItem('block81.settings', JSON.stringify({ sound: true, speed: 'normal' })));
      await page.reload();
      await gear.click();
      assert.equal(await dialog.getByRole('group', { name: 'こたえかた' }).getByRole('radio').count(), 3);
      assert.equal(await dialog.getByRole('radio', { name: 'かけざん' }).isChecked(), true);
      assert.equal(await sound.getAttribute('aria-pressed'), 'true');
      await close();
      assert.equal(await gear.evaluate(button => button === document.activeElement), true);
      await startStage(page, 3);
      await choose();
      await page.waitForFunction(() => window.audioEvents.length === 9);
      await gear.click();
      assert.equal(await reset.count(), 0);
      await sound.click();
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('block81.settings'))), {
        sound: false, answerMethod: 'blocks', operation: 'multiplication',
      });
      await next.waitFor();
      assert.equal(await dialog.evaluate(d => d.contains(document.activeElement)), true);
      const readTimings = () => page.evaluate(() => window.timings.splice(0));
      const expected = [
        ['placed', 231, 0],
        ...Array.from({ length: 9 }, (_, index) => ['column-color', 70, 32 + index * 31.5]),
        ['placed', 126, 0],
      ];
      assert.deepEqual(await readTimings(), expected);
      const readAudio = () => page.evaluate(() => window.audioEvents.splice(0));
      const audio = await readAudio();
      assert.equal(audio.filter(([event]) => event === 'start').length, 9);
      assert.ok(audio.some(([event, type]) => event === 'cancel' && type === 'custom'));
      await close();
      assert.equal(await gear.evaluate(button => button === document.activeElement), true);
      assert.equal(await page.locator('.score strong').textContent(), '1');
      await next.click();
      await choose();
      await next.waitFor();
      const fastTimings = await readTimings();
      assert.deepEqual(fastTimings, expected);
      assert.deepEqual(await readAudio(), []);
      await gear.click();
      await sound.click();
      assert.deepEqual(await readAudio(), []);
      await close();
      await next.click();
      await choose();
      await page.locator('.rainbow-block').waitFor();
      await gear.click();
      await sound.click();
      await next.waitFor();
      assert.deepEqual(await readTimings(), fastTimings);
      assert.ok((await readAudio()).some(([event, type]) => event === 'cancel' && type === 'sine'));
      const history = await page.evaluate(key => localStorage.getItem(key), historyKey);
      assert.equal(JSON.parse(history).length, 3);

      await page.reload();
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'false');
      await reset.click();
      const confirmation = page.getByRole('dialog', { name: 'はじめの せっていに もどす？' });
      const no = confirmation.getByRole('button', { name: 'いいえ' });
      assert.equal(await no.evaluate(button => button === document.activeElement), true);
      await no.click();
      await reset.click();
      await confirmation.getByRole('button', { name: 'はい' }).click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.evaluate(key => localStorage.getItem(key), historyKey), history);

      await page.goto(origin + previewPaths[0]);
      await gear.click();
      await sound.click();
      await close();
      await page.goto(origin + previewPaths[1]);
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'true');
      await page.goto(origin + productionPath);
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'true');
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await page.context().setOffline(true);
      await page.reload();
      await gear.click();
      await sound.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'false');
      await page.evaluate(() => localStorage.setItem('block81.settings', '{"sound":"off","randomStages":[2,10]}'));
      await page.reload();
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'true');
      await page.evaluate(() => localStorage.setItem('block81.settings',
        JSON.stringify({ sound: false, answerMethod: 'choices', randomStages: [2, 5, 9] })));
      await page.reload();
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('[value="choices"]').isChecked(), true);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), historyKey), history);
      await sound.click();
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('block81.settings'))),
        { sound: true, answerMethod: 'choices', operation: 'multiplication' });
      await close();
      await startStage(page, 9);
      assert.equal(await page.locator('.game .first').textContent(), '9');
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage unavailable'); } });
      });
      await page.reload();
      await gear.click();
      await sound.click();
      await close();
      await gear.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'false');
    } finally {
      await page.close();
    }
  });

  await t.test('leaving during answer animation drops its audio and the next keyboard answer plays', async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    try {
      await page.addInitScript(() => {
        Math.random = () => .5;
        const start = OscillatorNode.prototype.start;
        window.noteStarts = 0;
        OscillatorNode.prototype.start = function (at) {
          window.noteStarts++;
          return start.call(this, at);
        };
        const animate = Element.prototype.animate;
        window.leaveOnPlacement = true;
        Element.prototype.animate = function (frames, options) {
          const animation = animate.call(this, frames, options);
          if (this.classList.contains('placed') && window.leaveOnPlacement) {
            window.leaveOnPlacement = false;
            window.dispatchEvent(new PageTransitionEvent('pagehide'));
            window.dispatchEvent(new PageTransitionEvent('pageshow'));
          }
          return animation;
        };
      });
      await page.goto(origin + productionPath);
      await startStage(page, 3);
      await page.locator('[data-choice="5"]').click();
      await page.locator('.result').waitFor();
      assert.equal(await page.evaluate(() => window.noteStarts), 0);
      await page.locator('.next').click();
      await page.locator('#settings-open').click();
      await page.locator('[name="answer-method"][value="input"]').check();
      await page.locator('#settings-close').click();
      await page.keyboard.press('5');
      await page.locator('.result').waitFor();
      assert.equal(await page.evaluate(() => window.noteStarts), 4);
    } finally {
      await page.close();
    }
  });

  await t.test('fixed gloss and pentatonic column sounds work in gameplay and offline', async () => {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 } });
    page.setDefaultTimeout(10_000);
    try {
      await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        const start = OscillatorNode.prototype.start;
        const disconnect = GainNode.prototype.disconnect;
        const connect = GainNode.prototype.connect;
        const answerOutputs = new WeakSet();
        window.animationTimings = [];
        window.notes = [];
        window.disconnectedAudio = 0;
        Element.prototype.animate = function (frames, options) {
          window.animationTimings.push([this.classList[0], options.duration, options.delay ?? 0]);
          return animate.call(this, frames, options);
        };
        OscillatorNode.prototype.start = function (at) {
          window.notes.push({ type: this.type, frequency: this.frequency.value, at, now: this.context.currentTime });
          return start.call(this, at);
        };
        GainNode.prototype.connect = function (destination) {
          if (destination === this.context.destination) answerOutputs.add(this);
          return connect.call(this, destination);
        };
        GainNode.prototype.disconnect = function () {
          if (answerOutputs.has(this)) window.disconnectedAudio++;
          return disconnect.call(this);
        };
      });
      await page.goto(origin + productionPath);
      const takeTimings = () => page.evaluate(() => window.animationTimings.splice(0));
      const takeNotes = () => page.evaluate(() => window.notes.splice(0));
      const checkBlock10Gloss = async selector => {
        assert.ok(await page.locator(selector).first().evaluate(column => {
          const cell = parseFloat(getComputedStyle(column.querySelector('.tile')).width);
          const gloss = getComputedStyle(column, '::before');
          const [, red, green, blue, alpha] = gloss.backgroundColor.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/) ?? [];
          return [[gloss.left, .13], [gloss.top, .12], [gloss.width, .26], [gloss.height, .13]]
            .every(([actual, ratio]) => Math.abs(parseFloat(actual) - cell * ratio) < .05) &&
            [red, green, blue].every(channel => channel === '255') &&
            Math.abs(Number(alpha) - 179 / 255) < .003 && gloss.opacity === '1' &&
            gloss.borderRadius === '100%' && gloss.transform !== 'none' &&
            getComputedStyle(column).backgroundImage.startsWith('linear-gradient(150deg');
        }), selector);
      };
      await page.goto(origin + previewPaths[1] + '?audio-check=sine');
      assert.equal(await page.getByText('演出比較').count(), 0);
      assert.equal(await page.getByRole('button', { name: '列音を1音だけ鳴らす' }).count(), 0);
      for (const stage of [1, 2, 5, 9]) {
        await startStage(page, stage);
        await checkBlock10Gloss('.choice-blocks .column');
        await page.locator('.home-button').click();
      }
      const pitches = [60, 62, 64, 67, 69, 72, 74, 76, 79];
      for (const [answer, viewport] of [
        [1, { width: 320, height: 568 }],
        [2, { width: 568, height: 320 }],
        [5, { width: 768, height: 1024 }],
        [9, { width: 1366, height: 768 }],
      ]) {
        await page.setViewportSize(viewport);
        await page.evaluate(answer => { Math.random = () => (answer - .5) / 9; }, answer);
        await startStage(page, 3);
        if (answer === 9) {
          await page.locator('.choice').first().click();
          await page.locator('.placed').waitFor({ state: 'detached' });
          assert.deepEqual(await takeTimings(), [['placed', 210, 0], ['placed', 210, 0], ['choice', 280, 0]]);
          const wrongNotes = await takeNotes();
          assert.deepEqual(wrongNotes.map(note => note.frequency), [440, Math.fround(329.63)]);
          assert.ok(Math.abs(wrongNotes[1].at - wrongNotes[0].at - .08) < .0001);
        }
        await page.locator(`[data-choice="${answer}"]`).click();
        await checkBlock10Gloss('.correct-placement .column');
        if (answer === 5) {
          await page.locator('.column-color').first().waitFor();
          await checkBlock10Gloss('.correct-placement .column');
        }
        await page.locator('.result').waitFor();
        const interval = answer === 1 ? 0 : Math.min(52.5, 252 / (answer - 1));
        assert.deepEqual(await takeTimings(), [
          ['placed', 231, 0],
          ...(answer === 1 ? [['placed', 102, 0]] : []),
          ...Array.from({ length: answer }, (_, index) => ['column-color', 70, 32 + index * interval]),
          ...(answer > 1 ? [['placed', 126, 0]] : []),
        ]);
        const notes = await takeNotes();
        const columnNotes = notes.filter(note => note.type === 'custom');
        assert.deepEqual(columnNotes.map(note => Math.round(69 + 12 * Math.log2(note.frequency / 440))), pitches.slice(0, answer));
        assert.ok(columnNotes[0].at - columnNotes[0].now >= .02);
        columnNotes.forEach((note, index) =>
          assert.ok(Math.abs((note.at - columnNotes[0].at) * 1000 - index * interval) < .1));
        const completionNotes = notes.filter(note => note.type === 'sine');
        assert.deepEqual(completionNotes.map(note => note.frequency), [523.25, 659.25, 783.99, 1046.5].map(Math.fround));
        completionNotes.forEach((note, index) =>
          assert.ok(Math.abs((note.at - completionNotes[0].at) * 1000 - index * 60) < .1));
        await page.locator('.home-button').click();
      }
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await page.context().setOffline(true);
      await page.reload();
      await page.evaluate(() => { Math.random = () => 8.5 / 9; });
      await startStage(page, 3);
      await page.locator('[data-choice="9"]').click();
      await page.waitForFunction(() => window.notes.length === 9);
      assert.deepEqual((await takeNotes()).map(note => Math.round(69 + 12 * Math.log2(note.frequency / 440))),
        pitches);
      await page.locator('.home-button').click();
      assert.equal(await page.evaluate(() => window.disconnectedAudio), 1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await startStage(page, 3);
      await page.locator('[data-choice="9"]').click();
      await page.locator('.result').waitFor();
      assert.deepEqual((await takeNotes()).map(note => note.type), ['sine', 'sine', 'sine', 'sine']);
    } finally {
      await page.close();
    }
  });

  await t.test('real-time audio reaches the answer gain before the device output', async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    try {
      await page.addInitScript(() => {
        const Audio = window.AudioContext;
        const connect = GainNode.prototype.connect;
        const start = OscillatorNode.prototype.start;
        window.starts = [];
        window.frames = [];
        window.states = [];
        window.resumes = [];
        window.AudioContext = class extends Audio {
          constructor() {
            super();
            window.realtime = this;
            window.states.push(this.state);
            this.addEventListener('statechange', () => window.states.push(this.state));
            const processor = URL.createObjectURL(new Blob([`
              registerProcessor('capture', class extends AudioWorkletProcessor {
                process(inputs) {
                  const samples = inputs[0]?.[0];
                  if (samples) this.port.postMessage({ time: currentTime, samples });
                  return true;
                }
              });
            `], { type: 'text/javascript' }));
            window.capture = this.audioWorklet.addModule(processor).then(() => {
              URL.revokeObjectURL(processor);
              const capture = new AudioWorkletNode(this, 'capture');
              capture.port.onmessage = ({ data }) => window.frames.push(data);
              capture.connect(this.createMediaStreamDestination());
              return capture;
            });
          }
          async resume() {
            const before = this.state;
            await super.resume();
            window.resumes.push({ before, after: this.state, at: this.currentTime });
          }
        };
        GainNode.prototype.connect = function (destination) {
          const connected = connect.call(this, destination);
          if (destination === window.realtime?.destination) {
            window.capture.then(capture => connect.call(this, capture));
          }
          return connected;
        };
        OscillatorNode.prototype.start = function (at) {
          window.starts.push({ at, now: this.context.currentTime, state: this.context.state, type: this.type });
          return start.call(this, at);
        };
      });
      const recorded = answer => page.evaluate(answer => {
        const notes = window.starts.slice(0, answer);
        const sampleRate = window.realtime.sampleRate;
        const attacks = notes.map(({ at }) => {
          const samples = window.frames.flatMap(frame => {
            if (frame.time > at + .018 || frame.time + frame.samples.length / sampleRate < at + .003) return [];
            return Array.from(frame.samples).filter((_, index) => {
              const time = frame.time + index / sampleRate;
              return time >= at + .003 && time <= at + .018;
            });
          });
          return Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
        });
        return { notes, attacks, states: window.states, resumes: window.resumes, completion: window.starts.slice(answer) };
      }, answer);
      const clearRecording = () => page.evaluate(() => {
        window.starts.length = 0;
        window.frames.length = 0;
      });
      await page.goto(origin + previewPaths[1]);
      for (const answer of [1, 2, 3, 9]) {
        await page.evaluate(answer => { Math.random = () => (answer - .5) / 9; }, answer);
        await clearRecording();
        await startStage(page, 3);
        await page.locator('[data-choice="' + answer + '"]').click();
        await page.locator('.result').waitFor();
        await page.waitForFunction(answer => {
          const note = window.starts[answer - 1];
          return note && window.frames.at(-1)?.time > note.at + .018;
        }, answer);
        const result = await recorded(answer);
        assert.ok(result.states.includes('running'), JSON.stringify(result.states));
        assert.equal(result.notes.length, answer);
        assert.ok(result.resumes.every(resume => resume.after === 'running' && resume.at <= result.notes[0].at));
        assert.ok(result.notes.every(note => note.state === 'running' && note.at > note.now && note.type === 'custom'));
        assert.ok(result.attacks.every(rms => rms > .015), JSON.stringify(result));
        assert.deepEqual(result.completion.map(note => note.type), ['sine', 'sine', 'sine', 'sine']);
        await page.locator('.home-button').click();
      }
    } finally {
      await page.close();
    }
  });

  await t.test('a round can finish when local storage is unavailable', async () => {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    try {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('Storage unavailable', 'SecurityError'); },
        });
        Math.random = () => 0;
      });
      await page.goto(origin + productionPath);
      await startStage(page, 3);
      await page.locator('[data-choice="1"]').click();
      await page.locator('.result').waitFor();
      assert.equal(await page.locator('.score').textContent(), '🌈 × 1');
    } finally {
      await page.close();
    }
  });
});
