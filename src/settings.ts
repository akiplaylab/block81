import { storagePrefix } from './storage';
import { factors, type Factor } from './game';

export function initializeSettings(base: string, onSoundChange: (enabled: boolean) => void) {
  const key = `${storagePrefix(base)}.settings`;
  const open = document.querySelector<HTMLButtonElement>('#settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#settings')!;
  const sound = dialog.querySelector<HTMLButtonElement>('#sound')!;
  const soundState = sound.querySelector('#sound-state')!;
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-open')!;
  const confirmation = document.querySelector<HTMLDialogElement>('#reset-settings')!;
  let soundEnabled = true;
  let randomStages: readonly Factor[] = factors;
  const stageButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-random-stage]')];
  const emptyNote = dialog.querySelector<HTMLElement>('#random-empty')!;

  try {
    const stored: { sound?: unknown; randomStages?: unknown } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof stored?.sound === 'boolean') soundEnabled = stored.sound;
    const stages = stored?.randomStages;
    if (Array.isArray(stages)) {
      const valid = factors.filter(stage => stages.includes(stage));
      if (valid.length) randomStages = valid;
    }
  } catch {}

  function reflect() {
    sound.setAttribute('aria-pressed', String(soundEnabled));
    soundState.textContent = soundEnabled ? 'オン' : 'オフ';
    for (const button of stageButtons) {
      button.setAttribute('aria-pressed', String(randomStages.includes(Number(button.dataset.randomStage) as Factor)));
    }
    emptyNote.hidden = randomStages.length > 0;
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ sound: soundEnabled, randomStages }));
    } catch {
      return;
    }
  }

  reflect();
  for (const button of stageButtons) {
    const stage = Number(button.dataset.randomStage) as Factor;
    button.onclick = () => {
      randomStages = factors.filter(candidate => candidate === stage
        ? !randomStages.includes(candidate)
        : randomStages.includes(candidate));
      reflect();
      save();
    };
  }
  dialog.addEventListener('close', () => {
    if (randomStages.length) return;
    randomStages = factors;
    reflect();
    save();
  });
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
    soundEnabled = true;
    randomStages = factors;
    reflect();
    save();
  };

  return {
    get open() { return dialog.open; },
    get soundEnabled() { return soundEnabled; },
    get randomStages() { return randomStages.length ? randomStages : factors; },
  };
}
