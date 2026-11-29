import { storagePrefix } from './storage';

const motionDurations = new Map([
  ['normal', 1],
  ['quicker', .85],
  ['fast', .7],
]);
const defaultSpeed = 'normal';

export function initializeSettings(base: string, onSoundChange: (enabled: boolean) => void) {
  const key = `${storagePrefix(base)}.settings`;
  const open = document.querySelector<HTMLButtonElement>('#settings-open')!;
  const dialog = document.querySelector<HTMLDialogElement>('#settings')!;
  const sound = dialog.querySelector<HTMLButtonElement>('#sound')!;
  const soundState = sound.querySelector('#sound-state')!;
  const speeds = dialog.querySelectorAll<HTMLInputElement>('input[name="motion-speed"]');
  const reset = dialog.querySelector<HTMLButtonElement>('#reset-open')!;
  const confirmation = document.querySelector<HTMLDialogElement>('#reset-settings')!;
  let soundEnabled = true;
  let speed = defaultSpeed;

  try {
    const stored: { sound?: unknown; speed?: unknown } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof stored?.sound === 'boolean') soundEnabled = stored.sound;
    if (typeof stored?.speed === 'string' && motionDurations.has(stored.speed)) speed = stored.speed;
  } catch {}

  function reflect() {
    sound.setAttribute('aria-pressed', String(soundEnabled));
    soundState.textContent = soundEnabled ? 'オン' : 'オフ';
    for (const option of speeds) option.checked = option.value === speed;
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ sound: soundEnabled, speed }));
    } catch {
      return;
    }
  }

  reflect();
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
  for (const option of speeds) {
    option.onchange = () => {
      speed = option.value;
      save();
    };
  }
  reset.onclick = () => {
    reset.focus({ preventScroll: true });
    confirmation.showModal();
  };
  confirmation.querySelector<HTMLButtonElement>('#reset-confirm')!.onclick = () => {
    soundEnabled = true;
    speed = defaultSpeed;
    reflect();
    save();
  };

  return {
    get open() { return dialog.open; },
    get soundEnabled() { return soundEnabled; },
    get durationMultiplier() { return motionDurations.get(speed)!; },
  };
}
