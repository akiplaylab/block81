import { storagePrefix } from './storage';
import { factors, type Factor } from './game';

const defaultRandomStages = [2, 5, 9] as const;

export function initializeSettings(base: string, onSoundChange: (enabled: boolean) => void, onRandomStagesChange: () => void) {
  const key = `${storagePrefix(base)}.settings`;
  const open = document.querySelector<HTMLButtonElement>('#settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#settings')!;
  const sound = dialog.querySelector<HTMLButtonElement>('#sound')!;
  const soundState = sound.querySelector('#sound-state')!;
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-open')!;
  const confirmation = document.querySelector<HTMLDialogElement>('#reset-settings')!;
  let soundEnabled = true;
  let randomStages: readonly Factor[] = defaultRandomStages;

  try {
    const stored: { sound?: unknown; randomStages?: unknown } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof stored?.sound === 'boolean') soundEnabled = stored.sound;
    const stages = stored?.randomStages;
    if (Array.isArray(stages)) {
      const valid = factors.filter(stage => stages.includes(stage));
      if (valid.length && valid.length === stages.length) randomStages = valid;
    }
  } catch {}

  function reflect() {
    sound.setAttribute('aria-pressed', String(soundEnabled));
    soundState.textContent = soundEnabled ? 'オン' : 'オフ';
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ sound: soundEnabled, randomStages }));
    } catch {
      return;
    }
  }

  reflect();
  function setRandomStages(stages: readonly Factor[]) {
    randomStages = stages;
    save();
    onRandomStagesChange();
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
    soundEnabled = true;
    reflect();
    setRandomStages(defaultRandomStages);
  };

  return {
    get open() { return dialog.open; },
    get soundEnabled() { return soundEnabled; },
    get randomStages() { return randomStages; },
    get playableStages() { return randomStages.length ? randomStages : defaultRandomStages; },
    toggleRandomStage(stage: Factor) {
      setRandomStages(factors.filter(candidate => randomStages.includes(candidate) !== (candidate === stage)));
    },
    finishRandomEdit() {
      if (!randomStages.length) setRandomStages(defaultRandomStages);
    },
  };
}
