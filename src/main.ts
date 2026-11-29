import { compareAnswer, factors, makeQuestion, type Factor } from './game';
import { initializeOffline } from './offline';
import { initializeSettings } from './settings';
import { saveMultiplicationCompletion, type Attempt } from './storage';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const base = import.meta.env.BASE_URL;
const columnNotes = [60, 62, 64, 67, 69, 72, 74, 76, 79];
const columnAudioLeadMs = 32;
const completionNotes = [523.25, 659.25, 783.99, 1046.5];
let correct = 0;
let screen = 0;
let audio: AudioContext | undefined;
let answerSound: GainNode | undefined;
let columnTimbre: PeriodicWave | undefined;
const answerTones = new Set<OscillatorNode>();
const settings = initializeSettings(base, enabled => {
  if (enabled) prepareSound();
  else stopAnswerSound();
});

function prepareSound() {
  if (!settings.soundEnabled) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  } catch {
    return;
  }
}

function playSuccess() {
  if (!settings.soundEnabled || !audio || audio.state !== 'running') return;
  const context = audio;
  const output = answerSoundOutput(context);
  const start = context.currentTime;
  completionNotes.forEach((frequency, index) => {
    const at = start + index * 0.06;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(.00024, at);
    volume.gain.exponentialRampToValueAtTime(.108, at + .012);
    volume.gain.exponentialRampToValueAtTime(.00024, at + .14);
    tone.connect(volume).connect(output);
    trackTone(tone);
    tone.start(at);
    tone.stop(at + 0.15);
  });
}

function answerSoundOutput(context: AudioContext) {
  if (!answerSound) {
    answerSound = context.createGain();
    answerSound.connect(context.destination);
  }
  return answerSound;
}

function stopAnswerSound() {
  answerSound?.disconnect();
  answerSound = undefined;
  for (const tone of answerTones) tone.stop();
  answerTones.clear();
}

function trackTone(tone: OscillatorNode) {
  answerTones.add(tone);
  tone.onended = () => { answerTones.delete(tone); };
}

function playColumns(delays: number[]) {
  if (!settings.soundEnabled || !audio || audio.state !== 'running') return;
  const context = audio;
  const output = answerSoundOutput(context);
  const timbre = columnTimbre ??= context.createPeriodicWave(
    new Float32Array(6), Float32Array.of(0, 1, .26, .14, .07, .04)
  );
  const voices = delays.map((_, index) => {
    const frequency = 440 * 2 ** ((columnNotes[index] - 69) / 12);
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.setPeriodicWave(timbre);
    tone.frequency.value = frequency;
    tone.connect(volume).connect(output);
    return { tone, gain: volume.gain };
  });
  const start = context.currentTime + columnAudioLeadMs / 1000;
  voices.forEach(({ tone, gain }, index) => {
    const at = start + delays[index] / 1000;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(.072, at + .004);
    gain.exponentialRampToValueAtTime(.011, at + .023);
    gain.exponentialRampToValueAtTime(.0002, at + .18);
    trackTone(tone);
    tone.start(at);
    tone.stop(at + .19);
  });
}

function blocks(rows: number, columns: number) {
  return Array.from({ length: columns }, () =>
    `<span class="column">${'<span class="tile"></span>'.repeat(rows)}</span>`
  ).join('');
}

async function flyAnswerNumber(source: HTMLElement, destination: HTMLElement, duration: number) {
  const from = source.getBoundingClientRect();
  const to = destination.getBoundingClientRect();
  const destinationStyle = getComputedStyle(destination);
  const flyer = document.createElement('span');
  flyer.className = 'number-flyer';
  flyer.setAttribute('aria-hidden', 'true');
  flyer.textContent = source.textContent;
  flyer.style.left = `${to.left + to.width / 2}px`;
  flyer.style.top = `${to.top + to.height / 2}px`;
  flyer.style.fontFamily = destinationStyle.fontFamily;
  flyer.style.fontSize = destinationStyle.fontSize;
  flyer.style.fontWeight = destinationStyle.fontWeight;
  flyer.style.lineHeight = destinationStyle.lineHeight;
  flyer.style.color = destinationStyle.color;
  destination.closest('.game')!.append(flyer);

  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  source.style.visibility = 'hidden';
  try {
    await flyer.animate([
      { transform: `translate(${dx}px, ${dy}px) translate(-50%, -50%)` },
      { transform: 'translate(-50%, -50%)' },
    ], { duration, easing: 'cubic-bezier(.24,.78,.24,1)', fill: 'both' }).finished.catch(() => undefined);
  } finally {
    flyer.remove();
    source.style.visibility = '';
  }
}

function burstCompletion(block: HTMLElement, durationMultiplier: number) {
  const bounds = block.getBoundingClientRect();
  const burst = document.createElement('span');
  burst.className = 'completion-burst';
  burst.setAttribute('aria-hidden', 'true');
  burst.style.setProperty('--burst-duration', `${670 * durationMultiplier}ms`);
  const hues = [44, 52, 326, 190, 268];
  const count = 12;

  for (let index = 0; index < count; index++) {
    const star = document.createElement('span');
    const angle = index * 2 * Math.PI / count;
    const distance = index % 3;
    star.textContent = index % 2 ? '✦' : '★';
    star.style.left = `${bounds.left + bounds.width / 2}px`;
    star.style.top = `${bounds.top + bounds.height / 2}px`;
    star.style.setProperty('--x', `${Math.cos(angle) * bounds.width * (.4 + distance * .06)}px`);
    star.style.setProperty('--y', `${Math.sin(angle) * (48 + distance * 17)}px`);
    star.style.setProperty('--hue', String(hues[index % hues.length]));
    burst.append(star);
  }

  burst.addEventListener('animationend', () => burst.remove(), { once: true });
  block.closest('.game')!.append(burst);
}

function renderHome(moveFocus = false) {
  stopAnswerSound();
  screen++;
  document.body.classList.remove('playing');
  app.innerHTML = `
    <section class="home">
      <h1 class="logo" tabindex="-1" aria-label="ブロック 81">
        <span aria-hidden="true">ブ</span><span aria-hidden="true">ロ</span><span aria-hidden="true">ッ</span><span aria-hidden="true">ク</span><strong aria-hidden="true">81</strong>
      </h1>
      <div class="brand-example">
        <div class="brand-blocks solid" role="img" aria-label="たてに 3 こずつ、よこに 4 れつの ブロック。12 こ">${blocks(3, 4)}</div>
        <p class="equation"><span class="first">3</span> <span>×</span> <span class="unknown">?</span> <span>=</span> <span>12</span></p>
      </div>
      <div class="stage-picker">
        <h2 id="stage-label">どの だんで あそぶ？</h2>
        <div class="stages" role="group" aria-labelledby="stage-label">
          ${factors.map(stage => `<button type="button" data-stage="${stage}" aria-label="${stage} × ?（${stage} のだん）"><strong>${stage}</strong> <span>× ?</span></button>`).join('')}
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
  stopAnswerSound();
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
  const unknown = app.querySelector<HTMLElement>('.unknown')!;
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
    const durationMultiplier = result === 'correct' ? settings.durationMultiplier : 1;
    attempts.push({ selected: choice, correct: result === 'correct' });
    const overflowColumns = Math.max(0, choice - answer);
    const source = button.querySelector<HTMLElement>('.choice-blocks')!;
    const placed = source.cloneNode(true) as HTMLElement;
    placed.className = 'placed solid';
    if (result === 'correct') placed.classList.add('correct-placement');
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
        duration: reduced.matches ? 0 : 330 * durationMultiplier,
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

    async function revealAnswer() {
      if (!reduced.matches) {
        await flyAnswerNumber(button.querySelector('strong')!, unknown, 250 * durationMultiplier);
      }
      if (currentScreen === screen) unknown.textContent = String(answer);
    }

    await Promise.all([move(true), result === 'correct' && revealAnswer()]);
    if (currentScreen !== screen) return;
    if (result === 'correct') {
      saveMultiplicationCompletion(base, question, attempts, startedAt);
      correct++;
      app.querySelector('.score strong')!.textContent = String(correct);
      if (!reduced.matches) {
        const interval = answer === 1 ? 0 : Math.min(75, 360 / (answer - 1)) * durationMultiplier;
        const delays = Array.from({ length: answer }, (_, index) => index * interval);
        playColumns(delays);
        const colorStart = document.timeline.currentTime;
        await Promise.all([...placed.children].map((column, index) => {
          const color = document.createElement('span');
          color.className = 'column-color';
          color.style.backgroundSize = `${answer * 100}% 100%`;
          color.style.backgroundPositionX = answer === 1 ? '0%' : `${index * 100 / (answer - 1)}%`;
          column.prepend(color);
          const animation = color.animate([{ opacity: 0 }, { opacity: 1 }], {
            delay: columnAudioLeadMs + delays[index],
            duration: 100 * durationMultiplier,
            easing: 'ease-out',
            fill: 'backwards',
          });
          if (colorStart !== null) animation.startTime = colorStart;
          return animation.finished;
        }));
        if (currentScreen !== screen) return;
      }
      if (answer > 1 && !reduced.matches) {
        board.classList.add('merging');
        await placed.animate([
          { columnGap: 'var(--column-gap)' },
          { columnGap: '0px' },
        ], { duration: 180 * durationMultiplier, easing: 'ease-in-out', fill: 'forwards' }).finished;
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
        ], { duration: 350 * durationMultiplier, easing: 'ease-out' }).finished;
        if (currentScreen !== screen) return;
      }
      choicesPanel.hidden = true;
      success.hidden = false;
      next.hidden = false;
      if (!settings.open) next.focus();
      if (!reduced.matches) burstCompletion(rainbow, durationMultiplier);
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
  initializeOffline(base);
}
