import { formatEquation, type Operation } from './game';
import { storagePrefix } from './storage';

const answerMethods = ['blocks', 'choices', 'input'] as const;
export type AnswerMethod = typeof answerMethods[number];

export function initializeSettings(
  base: string,
  onSoundChange: (enabled: boolean) => void,
  onAnswerMethodChange: () => void,
  onOperationChange: () => void,
) {
  const key = `${storagePrefix(base)}.settings`;
  const open = document.querySelector<HTMLButtonElement>('#settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#settings')!;
  const sound = dialog.querySelector<HTMLButtonElement>('#sound')!;
  const soundState = sound.querySelector('#sound-state')!;
  const answerOptions = [...dialog.querySelectorAll<HTMLInputElement>('[name="answer-method"]')];
  const operations = dialog.querySelector<HTMLFieldSetElement>('.operation-settings')!;
  const operationOptions = [...operations.querySelectorAll('input')];
  const previewEquations = dialog.querySelectorAll('.method-preview > span:first-child');
  const previewBoard = dialog.querySelector('.preview-board')!;
  const previewChoices = dialog.querySelectorAll('.preview-blocks');
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-open')!;
  const confirmation = document.querySelector<HTMLDialogElement>('#reset-settings')!;
  let soundEnabled = true;
  let answerMethod: AnswerMethod = 'blocks';
  let operation: Operation = 'multiplication';

  try {
    const stored: { sound?: unknown; answerMethod?: unknown; operation?: unknown } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof stored?.sound === 'boolean') soundEnabled = stored.sound;
    answerMethod = answerMethods.find(method => method === stored?.answerMethod) ?? answerMethod;
    if (stored?.operation === 'division') operation = stored.operation;
  } catch {}

  function reflect() {
    sound.setAttribute('aria-pressed', String(soundEnabled));
    soundState.textContent = soundEnabled ? 'オン' : 'オフ';
    for (const option of answerOptions) option.checked = option.value === answerMethod;
    for (const option of operationOptions) option.checked = option.value === operation;
    const { first, operator, result } = formatEquation(operation, 2, 10);
    for (const equation of previewEquations) equation.textContent = `${first} ${operator} ? = ${result}`;
    const division = operation === 'division';
    previewBoard.classList.toggle('division-supply', division);
    previewBoard.classList.toggle('blue-blocks', division);
    for (const choice of previewChoices) {
      choice.classList.toggle('solid', !division);
      choice.classList.toggle('division-slots', division);
    }
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ sound: soundEnabled, answerMethod, operation }));
    } catch {
      return;
    }
  }

  reflect();
  for (const option of operationOptions) {
    option.onchange = () => {
      if (!option.checked || operations.hidden) return;
      operation = option.value === 'division' ? 'division' : 'multiplication';
      reflect();
      save();
      onOperationChange();
    };
  }
  for (const option of answerOptions) {
    option.onchange = () => {
      const method = answerMethods.find(candidate => candidate === option.value);
      if (!option.checked || !method) return;
      answerMethod = method;
      save();
      onAnswerMethodChange();
    };
  }
  open.onclick = () => {
    const playing = document.body.classList.contains('playing');
    reset.hidden = playing;
    operations.hidden = playing;
    open.focus({ preventScroll: true });
    dialog.showModal();
  };
  sound.onclick = () => {
    soundEnabled = !soundEnabled;
    onSoundChange(soundEnabled);
    reflect();
    save();
  };
  reset.onclick = () => {
    reset.focus({ preventScroll: true });
    confirmation.showModal();
  };
  confirmation.querySelector<HTMLButtonElement>('#reset-confirm')!.onclick = () => {
    const soundWasOff = !soundEnabled;
    soundEnabled = true;
    answerMethod = 'blocks';
    const operationChanged = operation !== 'multiplication';
    operation = 'multiplication';
    if (soundWasOff) onSoundChange(soundEnabled);
    reflect();
    save();
    onAnswerMethodChange();
    if (operationChanged) onOperationChange();
  };

  return {
    get open() { return dialog.open; },
    get soundEnabled() { return soundEnabled; },
    get answerMethod() { return answerMethod; },
    get operation() { return operation; },
  };
}
