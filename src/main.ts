import { compareAnswer, factors, fixedProducts, makeFixedProductQuestion, makeQuestion, type Factor, type FixedProduct, type PlayMode } from './game';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const base = import.meta.env.BASE_URL;
const storageKey = `block81:${base}:correct`;
let correct = readCorrect();
let screen = 0;
let audio: AudioContext | undefined;

function prepareSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  } catch {
    return;
  }
}

function playSuccess() {
  if (!audio || audio.state !== 'running') return;
  const context = audio;
  const start = context.currentTime;
  [587.33, 739.99, 880].forEach((frequency, index) => {
    const at = start + index * 0.075;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.09, at + 0.012);
    volume.gain.linearRampToValueAtTime(0, at + 0.15);
    tone.connect(volume).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.15);
  });
}

function readCorrect() {
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isSafeInteger(saved) && saved >= 0) return saved;
  } catch {
    return 0;
  }
  return 0;
}

function recordCorrect() {
  correct = Math.max(correct, readCorrect()) + 1;
  try {
    localStorage.setItem(storageKey, String(correct));
  } catch {
    return;
  }
}

function blocks(columns: number, rows: number) {
  return Array.from({ length: rows }, (_, row) =>
    `<span class="row">${Array.from({ length: columns }, (_, column) =>
      `<span class="tile" style="--hue:${(row + column) * 32}"></span>`).join('')}</span>`
  ).join('');
}

function renderHome(moveFocus = false) {
  screen++;
  app.innerHTML = `
    <section class="home">
      <div class="brand-blocks" aria-hidden="true">${blocks(3, 2)}</div>
      <h1 tabindex="-1">ブロック <span>81</span></h1>
      <p>ブロックを ならべて、くくを おぼえよう</p>
      <h2>どの だんで あそぶ？</h2>
      <div class="stages">
        ${factors.map(stage => `<button type="button" data-stage="${stage}" aria-label="${stage} のだん"><strong>${stage}</strong><span>のだん</span></button>`).join('')}
      </div>
      <h2>いくつ つくる？</h2>
      <div class="stages products">
        ${fixedProducts.map(product => `<button type="button" data-product="${product}" aria-label="${product} を つくる"><strong>${product}</strong><span>を つくる</span></button>`).join('')}
      </div>
      <p class="score">せいかい <strong>${correct}</strong> もん</p>
    </section>`;
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-stage]')) {
    button.onclick = () => renderQuestion({ stage: Number(button.dataset.stage) as Factor });
  }
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-product]')) {
    button.onclick = () => renderQuestion({ product: Number(button.dataset.product) as FixedProduct });
  }
  if (moveFocus) app.querySelector('h1')?.focus();
}

function renderQuestion(mode: PlayMode) {
  const currentScreen = ++screen;
  const question = 'product' in mode ? makeFixedProductQuestion(mode.product) : makeQuestion(mode.stage);
  const { stage, answer, product, choices } = question;
  let locked = false;
  app.innerHTML = `
    <section class="game">
      <header>
        <button type="button" class="home-button">もどる</button>
        <span>${'product' in mode ? `${mode.product} を つくる` : `${stage} のだん`}</span>
        <span class="score">せいかい <strong>${correct}</strong></span>
      </header>
      <h1 class="equation" tabindex="-1">${stage} × <span class="unknown">?</span> = ${product}</h1>
      <div class="board-area">
        <div class="board" role="img" aria-label="${stage} こずつ、${answer} だんの ます。${product} こ">${blocks(stage, answer)}</div>
      </div>
      <div class="feedback">
        <span role="status"></span>
        <button type="button" class="next" hidden>つぎへ</button>
      </div>
      <div class="choices" aria-label="こたえ">
        ${choices.map(choice => `<button type="button" class="choice" data-choice="${choice}" aria-label="${choice} まとまり">
          <strong>${choice}</strong><span class="choice-blocks solid" aria-hidden="true">${blocks(stage, choice)}</span>
        </button>`).join('')}
      </div>
    </section>`;

  const board = app.querySelector<HTMLElement>('.board')!;
  const boardArea = app.querySelector<HTMLElement>('.board-area')!;
  const buttons = [...app.querySelectorAll<HTMLButtonElement>('.choice')];
  const status = app.querySelector<HTMLElement>('[role="status"]')!;
  const next = app.querySelector<HTMLButtonElement>('.next')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  app.querySelector<HTMLButtonElement>('.home-button')!.onclick = () => renderHome(true);
  next.onclick = () => renderQuestion(mode);
  app.querySelector('h1')?.focus();

  async function select(button: HTMLButtonElement) {
    if (locked) return;
    locked = true;
    prepareSound();
    for (const item of buttons) item.setAttribute('aria-disabled', 'true');

    const choice = Number(button.dataset.choice) as Factor;
    const result = compareAnswer(choice, answer);
    const overflowRows = Math.max(0, choice - answer);
    const source = button.querySelector<HTMLElement>('.choice-blocks')!;
    const placed = source.cloneNode(true) as HTMLElement;
    placed.className = 'placed solid';
    board.append(placed);
    source.style.visibility = 'hidden';

    function offset() {
      const from = source.getBoundingClientRect();
      const to = placed.getBoundingClientRect();
      return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    }

    async function move(toBoard: boolean) {
      const fromPadding = getComputedStyle(boardArea).paddingBottom;
      if (!toBoard) boardArea.style.removeProperty('--overflow-rows');
      const sourceTransform = offset();
      if (toBoard && overflowRows > 0) {
        boardArea.style.setProperty('--overflow-rows', String(overflowRows));
      }
      const timing = {
        duration: reduced.matches ? 0 : 330,
        easing: 'ease-in-out',
      };
      const blockMove = placed.animate([
        { transform: toBoard ? sourceTransform : 'none' },
        { transform: toBoard ? 'none' : sourceTransform },
      ], { ...timing, fill: toBoard ? 'none' : 'forwards' });
      if (overflowRows === 0) {
        await blockMove.finished;
        return;
      }
      const spaceMove = boardArea.animate([
        { paddingBottom: fromPadding },
        { paddingBottom: getComputedStyle(boardArea).paddingBottom },
      ], timing);
      await Promise.all([blockMove.finished, spaceMove.finished]);
    }

    await move(true);
    if (currentScreen !== screen) return;
    board.dataset.result = result;

    if (result === 'correct') {
      recordCorrect();
      playSuccess();
      app.querySelector('.unknown')!.textContent = String(answer);
      app.querySelector('.score strong')!.textContent = String(correct);
      status.textContent = 'できた！';
      next.hidden = false;
      next.focus();
      return;
    }

    status.textContent = result === 'short' ? 'たりない' : 'おおい';
    const shake = reduced.matches ? 0 : 4;
    await placed.animate(
      [{ transform: 'translateX(0)' }, { transform: `translateX(-${shake}px)`, offset: 0.08 },
        { transform: `translateX(${shake}px)`, offset: 0.16 }, { transform: 'translateX(0)', offset: 0.25 },
        { transform: 'translateX(0)' }],
      { duration: 950 }
    ).finished;
    if (currentScreen !== screen) return;
    await move(false);
    if (currentScreen !== screen) return;
    placed.remove();
    source.style.visibility = '';
    delete board.dataset.result;
    status.textContent = '';
    for (const item of buttons) item.removeAttribute('aria-disabled');
    locked = false;
  }

  for (const button of buttons) button.onclick = () => void select(button);
}

renderHome();
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(console.error);
}
