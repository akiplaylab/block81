import { compareAnswer, factors, makeQuestion, type Factor } from './game';
import { saveMultiplicationCompletion, type Attempt } from './storage';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const base = import.meta.env.BASE_URL;
const audioCheck = import.meta.env.MODE === 'pages-test'
  ? new URLSearchParams(location.search).get('audio-check')
  : null;
const isolatedColumnSound = audioCheck === 'column' || audioCheck === 'sine';
let correct = 0;
let screen = 0;
let audio: AudioContext | undefined;
let answerSound: GainNode | undefined;
let columnTimbre: PeriodicWave | undefined;
let correctDurationScale = 1;
let columnNotes = [60, 62, 64, 65, 67, 69, 71, 72, 74];

if (import.meta.env.MODE === 'pages-test') {
  const scales: Record<string, number[]> = {
    major: columnNotes,
    pentatonic: [60, 62, 64, 67, 69, 72, 74, 76, 79],
    repeated: Array(9).fill(60),
  };
  const comparison = document.createElement('details');
  comparison.className = 'preview-comparison';
  comparison.innerHTML = `
    <summary class="utility">演出比較</summary>
    <div class="preview-presets">
      <label>速度
        <select name="speed">
          <option value="1">現在</option>
          <option value=".85">少し速い</option>
          <option value=".7">速い</option>
        </select>
      </label>
      <label>光沢
        <select name="gloss">
          <option value="1">現在</option>
          <option value=".6">控えめ</option>
          <option value=".3">かなり控えめ</option>
          <option value="block10" selected>B案・Block10</option>
        </select>
      </label>
      <label>効果音
        <select name="sound">
          <option value="major">通常（ハ長調）</option>
          <option value="pentatonic" selected>ペンタトニック</option>
          <option value="repeated">同じ音</option>
        </select>
      </label>
    </div>`;
  const speed = comparison.querySelector<HTMLSelectElement>('[name="speed"]')!;
  const gloss = comparison.querySelector<HTMLSelectElement>('[name="gloss"]')!;
  const sound = comparison.querySelector<HTMLSelectElement>('[name="sound"]')!;
  speed.onchange = () => { correctDurationScale = Number(speed.value); };
  function applyGloss() {
    const block10 = gloss.value === 'block10';
    app.classList.toggle('block10-gloss', block10);
    app.style.setProperty('--block-gloss', block10 ? '1' : gloss.value);
  }
  gloss.onchange = applyGloss;
  sound.onchange = () => { columnNotes = scales[sound.value]; };
  applyGloss();
  columnNotes = scales[sound.value];
  if (isolatedColumnSound) {
    comparison.classList.add('preview-audio-check');
    comparison.open = true;
    const listen = document.createElement('button');
    listen.type = 'button';
    listen.className = 'utility';
    listen.textContent = '列音を1音だけ鳴らす';
    listen.onclick = async () => {
      listen.disabled = true;
      const currentScreen = screen;
      await prepareSound();
      if (currentScreen === screen) {
        stopAnswerSound();
        playColumns(columnNotes, [0], audioCheck === 'sine');
      }
      listen.disabled = false;
    };
    comparison.querySelector('.preview-presets')!.append(listen);
  }
  app.before(comparison);
}

function prepareSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') return audio.resume().catch(() => undefined);
  } catch {
    return;
  }
}

function playSuccess() {
  if (!audio || audio.state !== 'running') return;
  const context = audio;
  const output = answerSoundOutput(context);
  const start = context.currentTime;
  [587.33, 739.99, 880].forEach((frequency, index) => {
    const at = start + index * 0.075;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.09, at + 0.012);
    volume.gain.linearRampToValueAtTime(0, at + 0.15);
    tone.connect(volume).connect(output);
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
}

function playColumns(notes: number[], delays: number[], sine = false) {
  if (!audio || audio.state !== 'running') return 0;
  const context = audio;
  const output = answerSoundOutput(context);
  const timbre = sine ? undefined : columnTimbre ??= context.createPeriodicWave(
    new Float32Array(6), Float32Array.of(0, 1, .26, .14, .07, .04)
  );
  const voices = delays.map((_, index) => {
    const frequency = 440 * 2 ** ((notes[index] - 69) / 12);
    const tone = context.createOscillator();
    const volume = context.createGain();
    if (timbre) tone.setPeriodicWave(timbre);
    tone.frequency.value = frequency;
    tone.connect(volume).connect(output);
    return { tone, gain: volume.gain };
  });
  const leadMs = 32;
  const start = context.currentTime + leadMs / 1000;
  voices.forEach(({ tone, gain }, index) => {
    const at = start + delays[index] / 1000;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(.072, at + .004);
    gain.exponentialRampToValueAtTime(.011, at + .023);
    gain.exponentialRampToValueAtTime(.0002, at + .18);
    tone.start(at);
    tone.stop(at + .19);
  });
  return leadMs;
}

function blocks(rows: number, columns: number) {
  return Array.from({ length: columns }, () =>
    `<span class="column">${'<span class="tile"></span>'.repeat(rows)}</span>`
  ).join('');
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
    void prepareSound();
    for (const item of buttons) item.setAttribute('aria-disabled', 'true');

    const choice = Number(button.dataset.choice) as Factor;
    const result = compareAnswer(choice, answer);
    const durationScale = result === 'correct' ? correctDurationScale : 1;
    const notes = columnNotes;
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
        duration: reduced.matches ? 0 : 330 * durationScale,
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
      saveMultiplicationCompletion(base, question, attempts, startedAt);
      correct++;
      app.querySelector('.unknown')!.textContent = String(answer);
      app.querySelector('.score strong')!.textContent = String(correct);
      if (!reduced.matches) {
        const interval = answer === 1 ? 0 : Math.min(75, 360 / (answer - 1));
        const delays = Array.from({ length: answer }, (_, index) => index * interval * durationScale);
        const lead = playColumns(notes, delays, audioCheck === 'sine');
        const colorStart = document.timeline.currentTime;
        await Promise.all([...placed.children].map((column, index) => {
          const color = document.createElement('span');
          color.className = 'column-color';
          color.style.backgroundSize = `${answer * 100}% 100%`;
          color.style.backgroundPositionX = answer === 1 ? '0%' : `${index * 100 / (answer - 1)}%`;
          column.prepend(color);
          const animation = color.animate([{ opacity: 0 }, { opacity: 1 }], {
            delay: lead + delays[index],
            duration: 100 * durationScale,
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
        ], { duration: 180 * durationScale, easing: 'ease-in-out', fill: 'forwards' }).finished;
        if (currentScreen !== screen) return;
      }
      const mergedColumn = placed.firstElementChild!.getBoundingClientRect();
      placed.remove();
      board.classList.remove('merging');
      board.classList.add('completed');
      board.setAttribute('aria-label', `たて ${stage}、よこ ${answer} の にじのブロック。 ${product}`);
      rainbow.hidden = false;
      if (!isolatedColumnSound) playSuccess();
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
        ], { duration: 350 * durationScale, easing: 'ease-out' }).finished;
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
