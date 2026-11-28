import { compareAnswer, factors, makeQuestion, type Factor } from './game';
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

function blocks(rows: number, columns: number) {
  return Array.from({ length: columns }, (_, column) =>
    `<span class="column">${Array.from({ length: rows }, (_, row) =>
      `<span class="tile" style="--hue:${(row + column) * 32}"></span>`).join('')}</span>`
  ).join('');
}

function renderHome(moveFocus = false) {
  screen++;
  app.innerHTML = `
    <section class="home">
      <div class="brand-blocks" aria-hidden="true">${blocks(2, 3)}</div>
      <h1 tabindex="-1">ブロック <span>81</span></h1>
      <p>ブロックを ならべて、くくを おぼえよう</p>
      <h2>どの だんで あそぶ？</h2>
      <div class="stages">
        ${factors.map(stage => `<button type="button" data-stage="${stage}" aria-label="${stage} のだん"><strong>${stage}</strong><span>のだん</span></button>`).join('')}
      </div>
      <p class="score">せいかい <strong>${correct}</strong> もん</p>
    </section>`;
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-stage]')) {
    button.onclick = () => renderQuestion(Number(button.dataset.stage) as Factor);
  }
  if (moveFocus) app.querySelector('h1')?.focus();
}

function renderQuestion(stage: Factor) {
  const currentScreen = ++screen;
  const { answer, product, choices } = makeQuestion(stage);
  let locked = false;
  app.innerHTML = `
    <section class="game">
      <header>
        <button type="button" class="home-button">もどる</button>
        <span>${stage} のだん</span>
        <span class="score">せいかい <strong>${correct}</strong></span>
      </header>
      <h1 class="equation" tabindex="-1">${stage} × <span class="unknown">?</span> = ${product}</h1>
      <div class="board-area">
        <div class="board" role="img" aria-label="たてに ${stage} こずつ、よこに ${answer} れつの ます。${product} こ" style="--rows:${stage}; --columns:${answer}; --digits:${String(product).length}">
          ${blocks(stage, answer)}
          <span class="rainbow-block" hidden><span>${product}</span></span>
        </div>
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
  const rainbow = board.querySelector<HTMLElement>('.rainbow-block')!;
  const choicesPanel = app.querySelector<HTMLElement>('.choices')!;
  const buttons = [...app.querySelectorAll<HTMLButtonElement>('.choice')];
  const status = app.querySelector<HTMLElement>('[role="status"]')!;
  const next = app.querySelector<HTMLButtonElement>('.next')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  app.querySelector<HTMLButtonElement>('.home-button')!.onclick = () => renderHome(true);
  next.onclick = () => renderQuestion(stage);
  app.querySelector('h1')?.focus();

  async function select(button: HTMLButtonElement) {
    if (locked) return;
    locked = true;
    prepareSound();
    for (const item of buttons) item.setAttribute('aria-disabled', 'true');

    const choice = Number(button.dataset.choice) as Factor;
    const result = compareAnswer(choice, answer);
    const overflowColumns = Math.max(0, choice - answer);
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
      const fromPadding = getComputedStyle(boardArea).paddingRight;
      if (!toBoard) boardArea.style.removeProperty('--overflow-columns');
      const sourceTransform = offset();
      if (toBoard && overflowColumns > 0) {
        boardArea.style.setProperty('--overflow-columns', String(overflowColumns));
      }
      const timing = {
        duration: reduced.matches ? 0 : 330,
        easing: 'ease-in-out',
      };
      const blockMove = placed.animate([
        { transform: toBoard ? sourceTransform : 'none' },
        { transform: toBoard ? 'none' : sourceTransform },
      ], { ...timing, fill: toBoard ? 'none' : 'forwards' });
      if (overflowColumns === 0) {
        await blockMove.finished;
        return;
      }
      const spaceMove = boardArea.animate([
        { paddingRight: fromPadding },
        { paddingRight: getComputedStyle(boardArea).paddingRight },
      ], timing);
      await Promise.all([blockMove.finished, spaceMove.finished]);
    }

    await move(true);
    if (currentScreen !== screen) return;
    if (result === 'correct') {
      recordCorrect();
      app.querySelector('.unknown')!.textContent = String(answer);
      app.querySelector('.score strong')!.textContent = String(correct);
      choicesPanel.hidden = true;
      if (!reduced.matches) {
        await placed.animate([
          { filter: 'brightness(1)' },
          { filter: 'brightness(1.48)' },
          { filter: 'brightness(1)' },
        ], 155).finished;
        if (currentScreen !== screen) return;
        board.classList.add('merging');
        await placed.animate([
          { columnGap: 'var(--column-gap)' },
          { columnGap: '0px' },
        ], { duration: 180, easing: 'ease-in-out', fill: 'forwards' }).finished;
        if (currentScreen !== screen) return;
      }
      const mergedColumn = placed.firstElementChild!.getBoundingClientRect();
      placed.remove();
      board.classList.remove('merging');
      board.classList.add('completed');
      board.setAttribute('aria-label', `たて ${stage}、よこ ${answer} の にじのブロック。 ${product}`);
      rainbow.hidden = false;
      playSuccess();
      if (!reduced.matches) {
        const bounds = rainbow.getBoundingClientRect();
        const startWidth = mergedColumn.width * answer;
        const startHeight = mergedColumn.height;
        const startY = mergedColumn.top + startHeight / 2 - bounds.top - bounds.height / 2;
        await rainbow.animate([
          { transform: `translateY(${startY}px) scale(${startWidth / bounds.width}, ${startHeight / bounds.height})` },
          { transform: 'scale(1.10)', offset: .39 },
          { transform: 'scale(.97)', offset: .68 },
          { transform: 'scale(1)' },
        ], { duration: 350, easing: 'ease-out' }).finished;
        if (currentScreen !== screen) return;
      }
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
