import { storagePrefix } from './storage';

const answerMethods = ['blocks', 'choices', 'input'] as const;
export type AnswerMethod = typeof answerMethods[number];

export function initializeSettings(
  base: string,
  onSoundChange: (enabled: boolean) => void,
  onAnswerMethodChange: () => void,
) {
  const key = `${storagePrefix(base)}.settings`;
  const open = document.querySelector<HTMLButtonElement>('#settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#settings')!;
  const sound = dialog.querySelector<HTMLButtonElement>('#sound')!;
  const soundState = sound.querySelector('#sound-state')!;
  const answerOptions = [...dialog.querySelectorAll<HTMLInputElement>('[name="answer-method"]')];
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-open')!;
  const confirmation = document.querySelector<HTMLDialogElement>('#reset-settings')!;
  let soundEnabled = true;
  let answerMethod: AnswerMethod = 'blocks';

  try {
    const stored: { sound?: unknown; answerMethod?: unknown } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof stored?.sound === 'boolean') soundEnabled = stored.sound;
    answerMethod = answerMethods.find(method => method === stored?.answerMethod) ?? answerMethod;
  } catch {}

  function reflect() {
    sound.setAttribute('aria-pressed', String(soundEnabled));
    soundState.textContent = soundEnabled ? 'オン' : 'オフ';
    for (const option of answerOptions) option.checked = option.value === answerMethod;
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ sound: soundEnabled, answerMethod }));
    } catch {
      return;
    }
  }

  reflect();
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
    reset.hidden = document.body.classList.contains('playing');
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
    if (soundWasOff) onSoundChange(soundEnabled);
    reflect();
    save();
    onAnswerMethodChange();
  };

  return {
    get open() { return dialog.open; },
    get soundEnabled() { return soundEnabled; },
    get answerMethod() { return answerMethod; },
  };
}
