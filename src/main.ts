import { compareAnswer, factors, makeQuestion, type Factor } from './game';
import { saveMultiplicationCompletion, type Attempt } from './storage';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const base = import.meta.env.BASE_URL;
let correct = 0;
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

function blocks(rows: number, columns: number) {
  return Array.from({ length: columns }, () =>
    `<span class="column">${'<span class="tile"></span>'.repeat(rows)}</span>`
  ).join('');
}

function renderHome(moveFocus = false) {
  screen++;
  document.body.classList.remove('playing');
  app.innerHTML = `
    <section class="home">
      <h1 class="logo" tabindex="-1" aria-label="ブロック 81">
        <span aria-hidden="true">ブ</span><span aria-hidden="true">ロ</span><span aria-hidden="true">ッ</span><span aria-hidden="true">ク</span><strong aria-hidden="true">81</strong>
      </h1>
      <div class="brand-blocks solid" aria-hidden="true">${blocks(2, 3)}</div>
      <div class="stage-picker">
        <h2 id="stage-label">どの だんで あそぶ？</h2>
        <div class="stages" role="group" aria-labelledby="stage-label">
          ${factors.map(stage => `<button type="button" data-stage="${stage}" aria-label="${stage} のだん"><strong>${stage}</strong><span>のだん</span></button>`).join('')}
        </div>
      </div>
    </section>`;
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-stage]')) {
    button.onclick = () => {
      correct = 0;
      renderQuestion(Number(button.dataset.stage) as Factor);
    };
  }
  if (moveFocus) app.querySelector('h1')?.focus();
}

function renderQuestion(stage: Factor) {
  const currentScreen = ++screen;
  document.body.classList.add('playing');
  const question = makeQuestion(stage);
  const { answer, product, choices } = question;
  const attempts: Attempt[] = [];
  const startedAt = performance.now();
  let locked = false;
  app.innerHTML = `
    <section class="game">
      <header>
        <button type="button" class="home-button utility"><span aria-hidden="true">⌂</span> ホーム</button>
        <span class="score" aria-live="polite">🌈 × <strong>${correct}</strong></span>
      </header>
      <h1 class="equation" tabindex="-1" aria-live="polite" aria-atomic="true"><span class="first">${stage}</span> <span>×</span> <span class="unknown">?</span> <span>=</span> <span>${product}</span></h1>
      <div class="reward">
        <div class="board-area">
          <div class="board" role="img" aria-label="たてに ${stage} こずつ、よこに ${answer} れつの ます。${product} こ" style="--rows:${stage}; --columns:${answer}; --digits:${String(product).length}">
            ${blocks(stage, answer)}
            <span class="rainbow-block" hidden><span>${product}</span></span>
          </div>
        </div>
        <div class="result" role="status" hidden><span aria-hidden="true">✦</span> できた！ <span aria-hidden="true">✦</span></div>
      </div>
      <div class="feedback">
        <span role="status"></span>
      </div>
      <button type="button" class="next primary" hidden>つぎへ</button>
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
  const status = app.querySelector<HTMLElement>('.feedback [role="status"]')!;
  const success = app.querySelector<HTMLElement>('.result')!;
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
    attempts.push({ selected: choice, correct: result === 'correct' });
    const overflowColumns = Math.max(0, choice - answer);
    const cascade = result === 'correct' && answer > 1 && !reduced.matches;
    const landingOffset = 'translateY(-8px)';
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
        { transform: toBoard ? (cascade ? landingOffset : 'none') : sourceTransform },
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
      saveMultiplicationCompletion(base, question, attempts, startedAt);
      correct++;
      app.querySelector('.unknown')!.textContent = String(answer);
      app.querySelector('.score strong')!.textContent = String(correct);
      if (cascade && !reduced.matches) {
        const interval = Math.min(52, 200 / (answer - 1));
        await Promise.all([...placed.children].map((column, index) => column.animate([
          { transform: landingOffset },
          { transform: 'translateY(0) scaleY(.96)', offset: .62 },
          { transform: 'translateY(0) scaleY(1)' },
        ], { delay: index * interval, duration: 150, easing: 'ease-out', fill: 'backwards' }).finished));
        if (currentScreen !== screen) return;
      }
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
      choicesPanel.hidden = true;
      success.hidden = false;
      next.hidden = false;
      next.focus();
      return;
    }

    status.textContent = result === 'short' ? 'ちょっと たりないね' : 'ちょっと おおいね';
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
