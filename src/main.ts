import { compareAnswer, factors, makeQuestion, makeRandomQuestion, type Factor } from './game';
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
let reflectAnswerMethod: (() => void) | undefined;
let handleAnswerKey: ((event: KeyboardEvent) => void) | undefined;
let audio: AudioContext | undefined;
let answerSound: GainNode | undefined;
let columnTimbre: PeriodicWave | undefined;
const answerTones = new Set<OscillatorNode>();
const randomEditor = document.querySelector<HTMLDialogElement>('#random-editor')!;
const randomCount = randomEditor.querySelector<HTMLElement>('#random-count')!;
const randomEmpty = randomEditor.querySelector<HTMLElement>('#random-empty')!;
const settings = initializeSettings(base, enabled => {
  if (enabled) prepareSound();
  else stopAnswerSound();
}, reflectRandomStages, () => reflectAnswerMethod?.());

document.addEventListener('keydown', event => handleAnswerKey?.(event));
for (const preview of document.querySelectorAll<HTMLElement>('[data-preview-columns]')) {
  preview.innerHTML = blocks(2, Number(preview.dataset.previewColumns));
}

const randomStageButtons = factors.map(stage => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'utility';
  button.dataset.randomStage = String(stage);
  button.setAttribute('aria-label', `${stage} のだん`);
  button.textContent = String(stage);
  button.onclick = () => settings.toggleRandomStage(stage);
  return button;
});
randomEditor.querySelector('.random-stages')!.append(...randomStageButtons);

function reflectRandomStages() {
  const stages = settings.randomStages;
  app.querySelector('#random-chips')?.replaceChildren(...stages.map(stage => {
    const chip = document.createElement('span');
    chip.dataset.randomChip = String(stage);
    chip.textContent = String(stage);
    return chip;
  }));
  randomStageButtons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(stages.includes(factors[index])));
  });
  randomCount.textContent = `${stages.length} つ せんたくちゅう`;
  randomEmpty.hidden = stages.length > 0;
  if (randomEditor.open) positionRandomEditor();
}

function positionRandomEditor() {
  const card = app.querySelector<HTMLElement>('.random-card')!;
  const bounds = card.getBoundingClientRect();
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const edge = 12;
  const gap = 16;
  const above = bounds.top - gap;
  const below = height - bounds.bottom - gap;
  const placeAbove = above >= below;
  const center = bounds.left + bounds.width / 2;
  const left = Math.max(edge, Math.min(center - randomEditor.offsetWidth / 2, width - randomEditor.offsetWidth - edge));
  randomEditor.dataset.side = placeAbove ? 'above' : 'below';
  randomEditor.style.left = `${left}px`;
  randomEditor.style.setProperty('--editor-arrow', `${center - left}px`);
  randomEditor.style.setProperty('--editor-anchor', `${placeAbove ? height - above : bounds.bottom + gap}px`);
  randomEditor.style.setProperty('--editor-height', `${Math.max(0, Math.max(above, below) - edge - 4)}px`);
}

window.addEventListener('resize', () => {
  if (!randomEditor.open) return;
  app.querySelector('.random-card')?.scrollIntoView({ block: 'nearest' });
  positionRandomEditor();
});
window.addEventListener('scroll', () => {
  if (randomEditor.open) positionRandomEditor();
});
function preventPlayDefault(event: Event) {
  if (document.body.classList.contains('playing') && !settings.open) event.preventDefault();
}
document.addEventListener('contextmenu', preventPlayDefault);
document.addEventListener('dragstart', preventPlayDefault);
if (CSS.supports('-webkit-touch-callout', 'none')) {
  document.addEventListener('gesturestart', preventPlayDefault, { passive: false });
  document.addEventListener('gesturechange', preventPlayDefault, { passive: false });
}
randomEditor.addEventListener('close', () => {
  settings.finishRandomEdit();
  app.querySelector<HTMLButtonElement>('.random-edit')?.focus({ preventScroll: true });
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

function playFeedbackNotes(notes: readonly number[], spacing: number, peak: number) {
  if (!settings.soundEnabled || !audio || audio.state !== 'running') return;
  const context = audio;
  const output = answerSoundOutput(context);
  const start = context.currentTime;
  notes.forEach((frequency, index) => {
    const at = start + index * spacing;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(.00024, at);
    volume.gain.exponentialRampToValueAtTime(peak, at + .012);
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

function blocks(rows: number, columns: number, hasBase = false) {
  return Array.from({ length: columns }, (_, index) =>
    `<span class="column${hasBase && index === 0 ? ' base-column' : ''}">${'<span class="tile"></span>'.repeat(rows)}</span>`
  ).join('');
}

async function flyAnswerNumber(source: HTMLElement, destination: HTMLElement) {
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
    ], { duration: 175, easing: 'cubic-bezier(.24,.78,.24,1)', fill: 'both' }).finished.catch(() => undefined);
  } finally {
    flyer.remove();
    source.style.visibility = '';
  }
}

function burstCompletion(target: HTMLElement, spread?: 'around') {
  const bounds = target.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const viewport = document.documentElement;
  const inset = Math.max(18, Math.min(34, window.innerWidth * .04));
  const burst = document.createElement('span');
  burst.className = 'completion-burst';
  burst.setAttribute('aria-hidden', 'true');
  const hues = [44, 52, 326, 190, 268];
  const count = 12;

  for (let index = 0; index < count; index++) {
    const star = document.createElement('span');
    const angle = index * 2 * Math.PI / count;
    const variation = index % 3;
    star.textContent = index % 2 ? '✦' : '★';
    let x = Math.cos(angle) * bounds.width * (.4 + variation * .06);
    let y = Math.sin(angle) * (48 + variation * 17);
    let startX = centerX;
    let startY = centerY;
    if (spread === 'around') {
      const distance = 22 + variation * 9;
      x = Math.cos(angle) * (bounds.width / 2 + distance);
      y = Math.sin(angle) * (bounds.height / 2 + distance);
      x = Math.max(inset, Math.min(viewport.clientWidth - inset, centerX + x)) - centerX;
      y = Math.max(inset, Math.min(viewport.clientHeight - inset, centerY + y)) - centerY;
      startX += x * .72;
      startY += y * .72;
      x *= .28;
      y *= .28;
    }
    star.style.left = `${startX}px`;
    star.style.top = `${startY}px`;
    star.style.setProperty('--x', `${x}px`);
    star.style.setProperty('--y', `${y}px`);
    star.style.setProperty('--hue', String(hues[index % hues.length]));
    burst.append(star);
  }

  burst.addEventListener('animationend', () => burst.remove(), { once: true });
  target.closest('.game')!.append(burst);
}

function renderHome(moveFocus = false) {
  reflectAnswerMethod = undefined;
  handleAnswerKey = undefined;
  stopAnswerSound();
  screen++;
  document.body.classList.remove('playing');
  app.innerHTML = `
    <section class="home">
      <h1 class="logo" tabindex="-1" aria-label="ブロック 81">
        <span aria-hidden="true">ブ</span><span aria-hidden="true">ロ</span><span aria-hidden="true">ッ</span><span aria-hidden="true">ク</span><strong aria-hidden="true">81</strong>
      </h1>
      <div class="brand-example">
        <p class="equation"><span class="first">2</span> <span>×</span> <span class="unknown">?</span> <span>=</span> <span>10</span></p>
        <div class="brand-blocks" role="img" aria-label="たて 2 この あおい ブロック 1 れつと、ます 4 れつ。ぜんぶで 10 こ">${blocks(2, 5, true)}</div>
      </div>
      <div class="stage-picker">
        <h2 id="stage-label">どの だんで あそぶ？</h2>
        <div class="stages" role="group" aria-labelledby="stage-label">
          ${factors.map(stage => `<button type="button" data-stage="${stage}" aria-label="${stage} のだん"><strong>${stage}</strong><span class="stage-blocks solid" aria-hidden="true">${blocks(1, stage)}</span></button>`).join('')}
        </div>
      </div>
      <div class="random-card">
        <button type="button" class="random-play utility" aria-label="ランダム" aria-describedby="random-chips">ランダム<span id="random-chips" class="random-chips"></span></button>
        <button type="button" class="random-edit utility" aria-label="ランダムの だんを かえる" aria-haspopup="dialog" aria-controls="random-editor">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m4 16-1 5 5-1L21 7l-4-4zM14 6l4 4"/></svg>
        </button>
      </div>
    </section>`;
  reflectRandomStages();
  const edit = app.querySelector<HTMLButtonElement>('.random-edit')!;
  edit.onclick = () => {
    edit.closest('.random-card')!.scrollIntoView({ block: 'nearest' });
    edit.focus({ preventScroll: true });
    randomEditor.showModal();
    positionRandomEditor();
  };
  app.querySelector<HTMLButtonElement>('.random-play')!.onclick = () => {
    correct = 0;
    renderQuestion();
  };
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-stage]')) {
    button.onclick = () => {
      correct = 0;
      renderQuestion(Number(button.dataset.stage) as Factor);
    };
  }
  if (moveFocus) app.querySelector('h1')?.focus();
}

function renderQuestion(fixedStage?: Factor) {
  stopAnswerSound();
  const currentScreen = ++screen;
  document.body.classList.add('playing');
  const question = fixedStage === undefined ? makeRandomQuestion(settings.playableStages) : makeQuestion(fixedStage);
  const { stage, answer, product, choices } = question;
  const attempts: Attempt[] = [];
  const startedAt = performance.now();
  let locked = false;
  let trialShake: Animation | undefined;
  app.innerHTML = `
    <section class="game">
      <header>
        <button type="button" class="home-button utility"><span aria-hidden="true">⌂</span> ホーム</button>
        <span class="score" aria-live="polite">🌈 × <strong>${correct}</strong></span>
      </header>
      <h1 class="equation" tabindex="-1" aria-live="polite" aria-atomic="true"><span class="first">${stage}</span> <span>×</span> <span class="unknown">?</span> <span>=</span> <span>${product}</span></h1>
      <div class="reward">
        <div class="board-area">
          <div class="board" role="img" aria-label="たて ${stage} この あおい ブロック 1 れつ${answer > 1 ? `と、ます ${answer - 1} れつ` : ''}。ぜんぶで ${product} こ" style="--rows:${stage}; --columns:${answer}; --digits:${String(product).length}">
            ${blocks(stage, answer, true)}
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
          <strong>${choice}</strong><span class="choice-blocks solid" aria-hidden="true">${blocks(stage, choice, true)}</span>
        </button>`).join('')}
      </div>
      <div class="keypad" role="group" aria-label="すうじキー" hidden>
        ${factors.map(digit => `<button type="button" class="utility">${digit}</button>`).join('')}
      </div>
    </section>`;

  const game = app.querySelector<HTMLElement>('.game')!;
  const equation = app.querySelector<HTMLElement>('.equation')!;
  const board = app.querySelector<HTMLElement>('.board')!;
  const unknown = app.querySelector<HTMLElement>('.unknown')!;
  const boardArea = app.querySelector<HTMLElement>('.board-area')!;
  const rainbow = board.querySelector<HTMLElement>('.rainbow-block')!;
  const choicesPanel = app.querySelector<HTMLElement>('.choices')!;
  const buttons = [...app.querySelectorAll<HTMLButtonElement>('.choice')];
  const keypad = app.querySelector<HTMLElement>('.keypad')!;
  const keys = [...keypad.querySelectorAll('button')];
  const controls = [...buttons, ...keys];
  const status = app.querySelector<HTMLElement>('.feedback [role="status"]')!;
  const success = app.querySelector<HTMLElement>('.result')!;
  const next = app.querySelector<HTMLButtonElement>('.next')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let clearTrial: (() => void) | undefined;
  app.querySelector<HTMLButtonElement>('.home-button')!.onclick = () => {
    clearTrial?.();
    renderHome(true);
  };
  next.onclick = () => {
    clearTrial?.();
    renderQuestion(fixedStage);
  };
  equation.focus();

  function applyAnswerMethod() {
    if (locked || !next.hidden || trialShake || game.dataset.method === settings.answerMethod) return;
    clearTrial?.();
    const method = settings.answerMethod;
    game.dataset.method = method;
    boardArea.hidden = method !== 'blocks';
    choicesPanel.hidden = method === 'input';
    keypad.hidden = method !== 'input';
    for (const button of buttons) {
      const showBlocks = method === 'blocks';
      button.querySelector<HTMLElement>('.choice-blocks')!.hidden = !showBlocks;
      button.setAttribute('aria-label', showBlocks ? `${button.dataset.choice} まとまり` : button.dataset.choice!);
    }
  }

  function placeTrialBlocks(button: HTMLButtonElement, choice: Factor) {
    const overflowColumns = Math.max(0, choice - answer);
    const source = button.querySelector<HTMLElement>('.choice-blocks')!;
    const placed = source.cloneNode(true) as HTMLElement;
    placed.className = 'placed trial-placement solid';
    placed.firstElementChild!.remove();
    board.append(placed);
    source.style.visibility = 'hidden';

    async function moveToBoard() {
      const from = source.children[1].getBoundingClientRect();
      const fromRight = source.getBoundingClientRect().right;
      const to = placed.getBoundingClientRect();
      const fromPadding = getComputedStyle(boardArea).paddingRight;
      if (overflowColumns > 0) {
        boardArea.style.setProperty('--overflow-columns', String(overflowColumns));
      }
      if (reduced.matches) return;

      const translate = `${from.left - to.left}px ${from.top - to.top}px`;
      const scale = `${(fromRight - from.left) / to.width} ${from.height / to.height}`;

      const flight = { duration: 210, easing: 'cubic-bezier(.24,.78,.24,1)' };
      const position = placed.animate([{ translate }, { translate: '0 0' }], flight);
      const growth = placed.animate([{ scale }, { scale: '1', offset: .3 }, { scale: '1' }], {
        duration: 210,
        easing: 'ease-in-out',
      });
      const space = overflowColumns > 0 && boardArea.animate([
        { paddingRight: fromPadding },
        { paddingRight: getComputedStyle(boardArea).paddingRight },
      ], flight);
      await Promise.all([position.finished, growth.finished, space && space.finished]);
    }

    return {
      placed,
      moveToBoard,
      clear() {
        placed.remove();
        boardArea.style.removeProperty('--overflow-columns');
        source.style.visibility = '';
      },
    };
  }

  function setCompletedLayout(completed: boolean) {
    const showRainbow = completed && game.dataset.method === 'blocks';
    board.classList.toggle('completed', showRainbow);
    rainbow.hidden = !showRainbow;
    choicesPanel.hidden = completed || game.dataset.method === 'input';
    keypad.hidden = completed || game.dataset.method !== 'input';
    success.hidden = !completed;
    next.hidden = !completed;
  }

  function animateMerge(placed: HTMLElement, duration: number) {
    board.classList.add('merging');
    placed.style.columnGap = '0px';
    const origin = placed.getBoundingClientRect();
    const column = placed.firstElementChild!.getBoundingClientRect();
    placed.style.removeProperty('column-gap');

    setCompletedLayout(true);
    const target = rainbow.getBoundingClientRect();
    setCompletedLayout(false);

    const scaleX = target.width / (column.width * answer);
    const scaleY = target.height / column.height;
    const x = target.left - origin.left - (column.left - origin.left) * scaleX;
    const y = target.top - origin.top - (column.top - origin.top) * scaleY;
    return placed.animate([
      { columnGap: 'var(--column-gap)', translate: '0 0', scale: '1' },
      { columnGap: '0px', translate: `${x}px ${y}px`, scale: `${scaleX} ${scaleY}` },
    ], { duration, easing: 'ease-in-out', fill: 'forwards' });
  }

  async function expandAndMergeBlocks(placed: HTMLElement) {
    if (reduced.matches) return;
    const interval = answer === 1 ? 0 : Math.min(52.5, 252 / (answer - 1));
    const delays = Array.from({ length: answer }, (_, index) => index * interval);
    const colorDuration = 70;
    const columns = [...placed.children];
    const baseLeft = columns[0].getBoundingClientRect().left;
    playColumns(delays);
    const colorStart = document.timeline.currentTime;
    await Promise.all(columns.flatMap((column, index) => {
      const color = document.createElement('span');
      color.className = 'column-color';
      color.style.backgroundSize = `${answer * 100}% 100%`;
      color.style.backgroundPositionX = answer === 1 ? '0%' : `${index * 100 / (answer - 1)}%`;
      column.prepend(color);
      const animation = color.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: columnAudioLeadMs + delays[index],
        duration: colorDuration,
        easing: 'ease-out',
        fill: 'backwards',
      });
      const animations = [animation];
      if (index > 0) {
        const offset = baseLeft - column.getBoundingClientRect().left;
        animations.push(column.animate([
          { translate: `${offset}px 0`, opacity: 0 },
          { translate: '0 0', opacity: 1 },
        ], { delay: delays[index - 1], duration: columnAudioLeadMs + (delays[index] - delays[index - 1]),
          easing: 'ease-out', fill: 'backwards' }));
      }
      return animations.map(animation => {
        if (colorStart !== null) animation.startTime = colorStart;
        return animation.finished;
      });
    }));
    if (currentScreen === screen && answer > 1 && !reduced.matches) await animateMerge(placed, 126).finished;
  }

  function showCompletion(placed?: HTMLElement) {
    if (placed) {
      placed.remove();
      board.classList.remove('merging');
      board.setAttribute('aria-label', `たて ${stage}、よこ ${answer} の にじのブロック。 ${product}`);
    }
    setCompletedLayout(true);
    playFeedbackNotes(completionNotes, .06, .108);
    if (reduced.matches) return;
    if (placed) {
      burstCompletion(rainbow);
      rainbow.classList.add('popping');
    } else {
      burstCompletion(equation, 'around');
      equation.classList.add('celebrate');
    }
  }

  async function select(button: HTMLButtonElement, choice: Factor) {
    if (locked || !next.hidden || settings.open) return;
    if (clearTrial) {
      clearTrial();
      stopAnswerSound();
    }
    locked = true;
    prepareSound();
    for (const item of controls) item.setAttribute('aria-disabled', 'true');

    const result = compareAnswer(choice, answer);
    attempts.push({ selected: choice, correct: result === 'correct' });
    const showBlocks = game.dataset.method === 'blocks';
    const trial = showBlocks && result !== 'correct' && choice > 1 ? placeTrialBlocks(button, choice) : undefined;
    if (trial) await trial.moveToBoard();
    else if (!showBlocks && result === 'correct' && !reduced.matches) {
      await flyAnswerNumber(button.querySelector('strong') ?? button, unknown);
    }
    if (currentScreen !== screen) return;
    if (result === 'correct') {
      unknown.textContent = String(answer);
      saveMultiplicationCompletion(base, question, attempts, startedAt);
      correct++;
      game.querySelector('.score strong')!.textContent = String(correct);
      let placed: HTMLElement | undefined;
      if (showBlocks) {
        placed = document.createElement('span');
        placed.className = 'placed solid correct-placement';
        placed.innerHTML = blocks(stage, answer);
        board.append(placed);
        await expandAndMergeBlocks(placed);
      }
      if (currentScreen !== screen) return;
      showCompletion(placed);
      locked = false;
      if (!settings.open) next.focus({ preventScroll: true });
      return;
    }

    trial?.placed.classList.add('trial');
    status.textContent = result === 'short' ? 'ちょっと たりないね' : 'ちょっと おおいね';
    playFeedbackNotes([440, 329.63], .08, .0576);
    const shake = reduced.matches ? undefined : button.animate([
      { translate: '0' }, { translate: '-5px' }, { translate: '5px' },
      { translate: '-5px' }, { translate: '5px' }, { translate: '0' },
    ], { duration: 280, easing: 'ease-in-out' });

    const timer = window.setTimeout(() => clearTrial?.(), 950);
    clearTrial = () => {
      window.clearTimeout(timer);
      shake?.cancel();
      trialShake = undefined;
      trial?.clear();
      status.textContent = '';
      clearTrial = undefined;
    };
    for (const item of controls) item.removeAttribute('aria-disabled');
    locked = false;
    trialShake = shake;
    if (shake) {
      void shake.finished.then(() => {
        trialShake = undefined;
        applyAnswerMethod();
      }, () => undefined);
    }
    applyAnswerMethod();
  }

  reflectAnswerMethod = applyAnswerMethod;
  applyAnswerMethod();
  for (const button of buttons) button.onclick = () => void select(button, Number(button.dataset.choice) as Factor);
  for (const [index, key] of keys.entries()) key.onclick = () => void select(key, factors[index]);
  handleAnswerKey = event => {
    if (settings.open || keypad.hidden || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (!/^[1-9]$/.test(event.key)) return;
    event.preventDefault();
    if (!event.repeat) keys[Number(event.key) - 1].click();
  };
}

renderHome();
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  initializeOffline(base);
}
