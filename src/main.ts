import { columnAudioLeadMs, initializeAudio } from './audio';
import { compareAnswer, divideBlocks, divisionPoolWidth, factors, formatEquation, makeQuestion, type Factor, type Operation } from './game';
import { initializeOffline } from './offline';
import { initializeSettings } from './settings';
import { readLastStage, saveLastStage, saveCompletion, type Attempt } from './storage';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const base = import.meta.env.BASE_URL;
let correct = 0;
let screen = 0;
let reflectAnswerMethod: (() => void) | undefined;
let handleAnswerKey: ((event: KeyboardEvent) => void) | undefined;
const audio: ReturnType<typeof initializeAudio> = initializeAudio(() => settings.soundEnabled);
const settings = initializeSettings(base, audio.settingsChanged, () => reflectAnswerMethod?.(), () => {
  renderSettingsBlocks();
  renderHome();
});
const stagePicker = document.querySelector<HTMLDialogElement>('#stage-picker')!;
let selectedStage: Factor = 2;
const stageButtons = factors.map(stage => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'utility';
  button.dataset.stage = String(stage);
  button.textContent = String(stage);
  button.setAttribute('aria-label', `${stage} のだん`);
  button.onclick = () => selectStage(stage);
  return button;
});
stagePicker.querySelector('.stages')!.replaceChildren(...stageButtons);
stagePicker.querySelector<HTMLButtonElement>('#play-selected')!.onclick = () => {
  if (!stagePicker.open) return;
  stagePicker.close();
  startStage(selectedStage);
  saveLastStage(base, selectedStage);
};

function selectStage(stage: Factor) {
  selectedStage = stage;
  stageButtons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(factors[index] === stage));
  });
}

function startStage(stage: Factor) {
  correct = 0;
  renderQuestion(stage, settings.operation);
}

document.addEventListener('keydown', event => handleAnswerKey?.(event));
renderSettingsBlocks();

function preventPlayDefault(event: Event) {
  if (document.body.classList.contains('playing') && !settings.open) event.preventDefault();
}
document.addEventListener('contextmenu', preventPlayDefault);
document.addEventListener('dragstart', preventPlayDefault);
if (CSS.supports('-webkit-touch-callout', 'none')) {
  document.addEventListener('gesturestart', preventPlayDefault, { passive: false });
  document.addEventListener('gesturechange', preventPlayDefault, { passive: false });
}
function blocks(rows: number, columns: number) {
  return Array.from({ length: columns }, () =>
    `<span class="column">${'<span class="tile"></span>'.repeat(rows)}</span>`
  ).join('');
}

function divisionPool(total: number) {
  const width = divisionPoolWidth(total);
  return Array.from({ length: width }, (_, column) => blocks(Math.ceil((total - column) / width), 1)).join('');
}

function renderSettingsBlocks() {
  const division = settings.operation === 'division';
  for (const preview of document.querySelectorAll<HTMLElement>('[data-preview-columns]')) {
    const columns = Number(preview.dataset.previewColumns);
    preview.innerHTML = division && preview.classList.contains('preview-board')
      ? divisionPool(10)
      : blocks(division ? 1 : 2, columns);
  }
}

function equationMarkup(operation: Operation, stage: Factor, product: number) {
  const { first, operator, result } = formatEquation(operation, stage, product);
  return `<span class="first">${first}</span> <span>${operator}</span> <span class="unknown">?</span> <span>=</span> <span>${result}</span>`;
}

function blockDescription(operation: Operation, rows: number, columns: number) {
  const kind = operation === 'division' ? 'ブロック' : 'ます';
  return `たてに ${rows} こずつ、よこに ${columns} れつの ${kind}。${rows * columns} こ`;
}

function pause(duration: number) {
  return new Promise(resolve => window.setTimeout(resolve, duration));
}

function flyDivisionPiece(piece: HTMLElement, from: DOMRect, to: DOMRect, duration: number) {
  return piece.animate([
    { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
    { transform: 'none' },
  ], { duration, easing: 'ease-in-out' }).finished;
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
  audio.cancel();
  screen++;
  document.body.classList.remove('playing');
  const operation = settings.operation;
  app.innerHTML = `
    <section class="home">
      <h1 class="logo" tabindex="-1" aria-label="ブロック 81">
        <span aria-hidden="true">ブ</span><span aria-hidden="true">ロ</span><span aria-hidden="true">ッ</span><span aria-hidden="true">ク</span><strong aria-hidden="true">81</strong>
      </h1>
      <div class="brand-example">
        <p class="equation">${equationMarkup(operation, 2, 10)}</p>
        <div class="brand-blocks${operation === 'division' ? ' division-supply blue-blocks' : ''}" role="img" aria-label="${operation === 'division' ? '10 こ の ブロック' : blockDescription(operation, 2, 5)}">${operation === 'division' ? divisionPool(10) : blocks(2, 5)}</div>
      </div>
      <div class="home-actions">
        <button id="play-two" class="primary" type="button" aria-label="2 のだんで あそぶ">あそぶ</button>
        <button id="select-stage" class="utility" type="button" aria-haspopup="dialog">ほかの だんで あそぶ</button>
      </div>
    </section>`;
  app.querySelector<HTMLButtonElement>('#play-two')!.onclick = () => startStage(2);
  app.querySelector<HTMLButtonElement>('#select-stage')!.onclick = () => {
    selectStage(readLastStage(base));
    stagePicker.showModal();
  };
  if (moveFocus) app.querySelector('h1')?.focus();
}

function renderQuestion(selectedStage: Factor, operation: Operation) {
  audio.cancel();
  const currentScreen = ++screen;
  document.body.classList.add('playing');
  const question = makeQuestion(selectedStage);
  const { stage, answer, product, choices } = question;
  const division = operation === 'division';
  const choiceLabel = (choice: number | string) => `${choice} ${division ? 'れつ' : 'まとまり'}`;
  const attempts: Attempt[] = [];
  const startedAt = performance.now();
  let locked = false;
  let trialShake: Animation | undefined;
  app.innerHTML = `
    <section class="game" data-operation="${operation}">
      <header>
        <button type="button" class="home-button utility"><span aria-hidden="true">⌂</span> ホーム</button>
        <span class="score" aria-live="polite">🌈 × <strong>${correct}</strong></span>
      </header>
      <h1 class="equation" tabindex="-1" aria-live="polite" aria-atomic="true">${equationMarkup(operation, stage, product)}</h1>
      <div class="reward">
        <div class="board-area">
          <div class="board${division ? ' division-supply blue-blocks' : ''}" role="img" aria-label="${division ? `${product} こ の ブロック` : blockDescription(operation, stage, answer)}" style="--rows:${stage}; --columns:${answer}; --digits:${String(product).length}">
            ${division ? divisionPool(product) : blocks(stage, answer)}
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
        ${choices.map(choice => `<button type="button" class="choice" data-choice="${choice}" aria-label="${choiceLabel(choice)}">
          <strong>${choice}</strong><span class="choice-blocks${division ? ' division-slots blue-blocks' : ' solid'}" aria-hidden="true">${blocks(stage, choice)}</span>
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
    renderQuestion(selectedStage, operation);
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
      button.setAttribute('aria-label', showBlocks ? choiceLabel(button.dataset.choice!) : button.dataset.choice!);
    }
  }

  function placeBlocks(button: HTMLButtonElement, choice: Factor, result: ReturnType<typeof compareAnswer>) {
    const overflowColumns = Math.max(0, choice - answer);
    const source = button.querySelector<HTMLElement>('.choice-blocks')!;
    const placed = source.cloneNode(true) as HTMLElement;
    placed.className = 'placed solid';
    if (result === 'correct') placed.classList.add('correct-placement');
    board.append(placed);
    source.style.visibility = 'hidden';

    async function moveToBoard() {
      const from = source.getBoundingClientRect();
      const to = placed.getBoundingClientRect();
      const fromPadding = getComputedStyle(boardArea).paddingRight;
      if (overflowColumns > 0) {
        boardArea.style.setProperty('--overflow-columns', String(overflowColumns));
      }
      if (reduced.matches) return;

      const translate = `${from.left - to.left}px ${from.top - to.top}px`;
      const scale = `${from.width / to.width} ${from.height / to.height}`;
      if (result === 'correct') {
        await placed.animate([
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
          { transform: 'none' },
        ], { duration: 231, easing: 'ease-in-out' }).finished;
        return;
      }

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
      move: moveToBoard,
      complete: (soundAnswer: number) => mergePlacedBlocks(placed, soundAnswer),
      clear() {
        placed.remove();
        boardArea.style.removeProperty('--overflow-columns');
        source.style.visibility = '';
      },
    };
  }

  function distributeBlocks(button: HTMLButtonElement, choice: Factor) {
    const equationTop = equation.getBoundingClientRect().top;
    const tray = button.querySelector<HTMLElement>('.choice-blocks')!;
    const columns = [...tray.querySelectorAll<HTMLElement>(':scope > .column')];
    const supply = [...board.querySelectorAll<HTMLElement>(':scope > .column')];
    const { quotient, remainder } = divideBlocks(product, choice);
    const extraRows = Math.max(0, quotient - stage);
    const count = product - remainder;
    const sources = Array.from({ length: product }, (_, index) =>
      supply[index % supply.length].children[Math.floor(index / supply.length)] as HTMLElement);
    const remaining = sources.slice(count);
    if (quotient > 9) {
      const width = Math.ceil(Math.sqrt(extraRows));
      tray.style.setProperty('--tray-width', String(width));
      tray.style.setProperty('--tray-cells', String(width * choice));
      button.classList.add('expanded-trial');
      choicesPanel.classList.add('expanded-tray');
      columns.forEach((column, index) =>
        column.style.setProperty('--template-offset', String(((choice - 1) / 2 - index) * (width - 1))));
    }
    for (const column of columns) {
      column.insertAdjacentHTML('beforeend', '<span class="tile extra-slot"></span>'.repeat(extraRows));
    }
    const flightDuration = 300;
    const distributionDuration = 480;
    const rowInterval = Math.min(100, (distributionDuration - flightDuration) / Math.max(1, quotient - 1));
    const transfers = Array.from({ length: count }, (_, index) => {
      const source = sources[index];
      const slot = columns[index % choice].children[Math.floor(index / choice)] as HTMLElement;
      const piece = document.createElement('span');
      piece.className = 'division-piece';
      return { source, slot, piece };
    });

    return {
      placed: null,
      async move() {
        const animate = !reduced.matches;
        const bounds = animate ? transfers.map(({ source, slot }) => ({
          from: source.getBoundingClientRect(),
          to: slot.getBoundingClientRect(),
        })) : [];
        await Promise.all(Array.from({ length: quotient }, async (_, row) => {
          if (animate && row > 0) await pause(row * rowInterval);
          if (currentScreen !== screen) return;
          const start = row * choice;
          await Promise.all(transfers.slice(start, start + choice).map(async ({ source, slot, piece }, column) => {
            source.style.visibility = 'hidden';
            slot.append(piece);
            if (animate) {
              const { from, to } = bounds[start + column];
              await flyDivisionPiece(piece, from, to, flightDuration);
            }
            if (currentScreen === screen) slot.classList.add('filled-slot');
          }));
        }));
      },
      showTrial() {
        tray.style.setProperty('--template-rows', String(stage));
        tray.style.setProperty('--template-columns', String(choice));
        button.classList.add('division-trial');
        board.classList.toggle('division-remainder', remainder > 0);
        const poolWidth = supply.length;
        const centerRow = (Math.ceil(product / poolWidth) - Math.ceil(remainder / poolWidth)) / 2;
        remaining.forEach((tile, index) => {
          const row = Math.floor(index / poolWidth);
          const rowWidth = Math.min(poolWidth, remainder - row * poolWidth);
          const column = index % poolWidth + (poolWidth - rowWidth) / 2;
          tile.style.setProperty('--remainder-x', String(column - (count + index) % poolWidth));
          tile.style.setProperty('--remainder-y', String(centerRow + row - Math.floor((count + index) / poolWidth)));
        });
        const description = `${choiceLabel(choice)}に わけると ${quotient} こずつ。みほんは ${stage} こずつ。のこり ${remainder} こ。`;
        button.setAttribute('aria-label', description);
        board.setAttribute('aria-label', `${remainder} こ のこり`);
        return description;
      },
      async complete(soundAnswer: number) {
        if (!reduced.matches) {
          await pause(160);
          if (currentScreen !== screen) return;
        }
        const group = document.createElement('span');
        group.className = 'division-rainbow solid blue-blocks';
        for (const { slot, piece } of transfers) {
          piece.remove();
          slot.classList.remove('filled-slot');
        }
        group.append(...columns);
        tray.replaceChildren(group);
        if (!reduced.matches) {
          await group.animate([{ gap: 'var(--column-gap)' }, { gap: 'var(--rainbow-gap)' }],
            { duration: 115, easing: 'ease-out' }).finished;
          if (currentScreen !== screen) return;
        }
        group.classList.add('joined');
        for (const column of columns) {
          const label = document.createElement('span');
          label.className = 'quotient';
          label.textContent = String(stage);
          column.append(label);
        }
        await colorColumns(columns, soundAnswer);
        if (currentScreen !== screen) return;
        await settleDivisionReward(group, equationTop);
      },
      clear() {
        transfers.forEach(({ source }) => { source.style.visibility = ''; });
        remaining.forEach(tile => {
          tile.style.removeProperty('--remainder-x');
          tile.style.removeProperty('--remainder-y');
        });
        tray.style.removeProperty('--template-rows');
        tray.style.removeProperty('--template-columns');
        tray.style.removeProperty('--tray-width');
        tray.style.removeProperty('--tray-cells');
        button.classList.remove('expanded-trial', 'division-trial');
        choicesPanel.classList.remove('expanded-tray');
        board.classList.remove('division-remainder');
        tray.innerHTML = blocks(stage, choice);
        button.setAttribute('aria-label', choiceLabel(choice));
        board.setAttribute('aria-label', `${product} こ の ブロック`);
      },
    };
  }

  async function settleDivisionReward(group: HTMLElement, equationTop: number) {
    group.setAttribute('role', 'img');
    group.setAttribute('aria-label', `${stage} こずつ、${answer} れつの にじのブロック。${product} こ`);
    choicesPanel.removeAttribute('aria-label');
    choicesPanel.replaceChildren(group, success);
    boardArea.hidden = true;
    game.classList.add('division-completed', 'settling-division');
    setCompletedLayout(true);
    const offset = Math.max(0, equationTop - equation.getBoundingClientRect().top);
    const bottom = Math.max(choicesPanel.getBoundingClientRect().bottom, next.getBoundingClientRect().bottom);
    const paddingBottom = parseFloat(getComputedStyle(game).paddingBottom);
    game.style.setProperty('--division-equation-offset', `${offset}px`);
    game.style.setProperty('--division-required-height', `${bottom + paddingBottom}px`);
    if (reduced.matches) return;
    await group.animate([
      { opacity: .65, scale: .94 },
      { opacity: 1, scale: 1 },
    ], { duration: 120, easing: 'ease-out' }).finished;
  }

  function setCompletedLayout(completed: boolean) {
    const showRainbow = !division && completed && game.dataset.method === 'blocks';
    board.classList.toggle('completed', showRainbow);
    rainbow.hidden = !showRainbow;
    choicesPanel.hidden = completed ? !game.classList.contains('division-completed') : game.dataset.method === 'input';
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

  async function colorColumns(columns: readonly Element[], soundAnswer: number, merge?: Animation) {
    const interval = answer === 1 ? 0 : Math.min(52.5, 252 / (answer - 1));
    const delays = Array.from({ length: answer }, (_, index) => index * interval);
    const colorDuration = 70;
    if (!reduced.matches) audio.playColumns(soundAnswer, delays);
    const colorStart = document.timeline.currentTime;
    if (merge && colorStart !== null) merge.startTime = colorStart;
    await Promise.all([
      merge?.finished,
      ...columns.map((column, index) => {
        const color = document.createElement('span');
        color.className = 'column-color';
        color.style.backgroundSize = `${answer * 100}% 100%`;
        color.style.backgroundPositionX = answer === 1 ? '0%' : `${index * 100 / (answer - 1)}%`;
        column.prepend(color);
        if (reduced.matches) return;
        const animation = color.animate([{ opacity: 0 }, { opacity: 1 }], {
          delay: columnAudioLeadMs + delays[index],
          duration: colorDuration,
          easing: 'ease-out',
          fill: 'backwards',
        });
        if (colorStart !== null) animation.startTime = colorStart;
        return animation.finished;
      }),
    ]);
  }

  async function mergePlacedBlocks(placed: HTMLElement, soundAnswer: number) {
    if (reduced.matches) return;
    const merge = answer === 1 ? animateMerge(placed, columnAudioLeadMs + 70) : undefined;
    await colorColumns([...placed.children], soundAnswer, merge);
    if (currentScreen === screen && answer > 1 && !reduced.matches) await animateMerge(placed, 126).finished;
  }

  function showCompletion(soundAnswer: number, placed?: HTMLElement) {
    if (placed) {
      placed.remove();
      board.classList.remove('merging');
      board.setAttribute('aria-label', `たて ${stage}、よこ ${answer} の にじのブロック。 ${product}`);
    }
    setCompletedLayout(true);
    game.classList.remove('settling-division');
    audio.playCompletion(soundAnswer);
    if (reduced.matches) return;
    const blockReward = placed ? rainbow : choicesPanel.querySelector<HTMLElement>('.division-rainbow');
    if (blockReward) {
      burstCompletion(blockReward, division ? 'around' : undefined);
      blockReward.classList.add('popping');
    } else {
      burstCompletion(equation, 'around');
      equation.classList.add('celebrate');
    }
  }

  async function select(button: HTMLButtonElement, choice: Factor) {
    if (locked || !next.hidden || settings.open) return;
    if (clearTrial) {
      clearTrial();
      audio.cancel();
    }
    locked = true;
    const soundAnswer = audio.beginAnswer();
    for (const item of controls) item.setAttribute('aria-disabled', 'true');

    const result = compareAnswer(choice, answer);
    attempts.push({ selected: choice, correct: result === 'correct' });
    const distribution = game.dataset.method === 'blocks' && division ? distributeBlocks(button, choice) : undefined;
    const placement = game.dataset.method === 'blocks' ? distribution ?? placeBlocks(button, choice, result) : undefined;
    if (placement) await placement.move();
    else if (result === 'correct' && !reduced.matches) {
      await flyAnswerNumber(button.querySelector('strong') ?? button, unknown);
    }
    if (currentScreen !== screen) return;
    if (result === 'correct') {
      unknown.textContent = String(answer);
      saveCompletion(base, operation, question, attempts, startedAt);
      correct++;
      game.querySelector('.score strong')!.textContent = String(correct);
      if (placement) await placement.complete(soundAnswer);
      if (currentScreen !== screen) return;
      showCompletion(soundAnswer, placement?.placed ?? undefined);
      locked = false;
      if (!settings.open) next.focus({ preventScroll: true });
      return;
    }

    placement?.placed?.classList.add('trial');
    status.textContent = distribution?.showTrial() ??
      (result === 'short' ? 'ちょっと たりないね' : 'ちょっと おおいね');
    audio.playWrongAnswer(soundAnswer);
    const shake = reduced.matches ? undefined : button.animate([
      { translate: '0' }, { translate: '-5px' }, { translate: '5px' },
      { translate: '-5px' }, { translate: '5px' }, { translate: '0' },
    ], { duration: 280, easing: 'ease-in-out' });

    const timer = window.setTimeout(() => clearTrial?.(), distribution ? 1800 : 950);
    clearTrial = () => {
      window.clearTimeout(timer);
      shake?.cancel();
      trialShake = undefined;
      placement?.clear();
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
