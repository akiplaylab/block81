const resumeTimeoutMs = 220;
const clockSampleMs = 60;

type Recovery = { activated: boolean; context?: AudioContext; onReady?: () => void };
type ScheduleSound = (context: AudioContext, elapsed: number) => void;

async function resume(context: AudioContext) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      context.resume().then(() => context.state === 'running'),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), resumeTimeoutMs); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class AudioLifecycle {
  private context?: AudioContext;
  private recovery?: Recovery;
  private checkClock = false;
  private active = true;
  private generation = 0;
  private readonly enabled: () => boolean;
  private readonly release: (replacing: boolean) => void;
  private readonly createContext: () => AudioContext;

  constructor(
    enabled: () => boolean,
    release: (replacing: boolean) => void,
    createContext = () => new AudioContext(),
  ) {
    this.enabled = enabled;
    this.release = release;
    this.createContext = createContext;
  }

  beginAnswer() {
    this.prepare();
    return ++this.generation;
  }

  private get available() { return this.active && this.enabled(); }

  cancel() {
    this.generation++;
    this.release(false);
  }

  hide() {
    this.active = false;
    this.mute();
  }

  mute() {
    this.recovery = undefined;
    this.checkClock = true;
    this.cancel();
  }

  show() {
    this.active = true;
    if (this.context) this.prepare(false);
  }

  prepare(activated = true) {
    if (!this.available) return;
    if (this.recovery) {
      const { context } = this.recovery;
      if (activated && !this.recovery.activated) {
        this.recovery.activated = true;
        if (context && context.state !== 'running' && context.state !== 'closed') {
          void resume(context);
        }
      }
      return;
    }

    if (!this.context) {
      if (!activated) return;
      try {
        this.context = this.createContext();
        this.checkClock = false;
      } catch {
        return;
      }
    }
    if (this.context?.state === 'running' && !this.checkClock) return;
    const recovery: Recovery = { activated };
    this.recovery = recovery;
    void this.recover(this.context, recovery);
  }

  play(answer: number, maxDelay: number, schedule: ScheduleSound) {
    if (!this.available || answer !== this.generation) return;
    const requested = performance.now();
    const play = (elapsed: number) => {
      const context = this.context;
      if (this.available && answer === this.generation && !this.recovery && !this.checkClock && context?.state === 'running') {
        try { schedule(context, elapsed); } catch {}
      }
    };
    if (!this.recovery) {
      play(0);
      return;
    }
    this.recovery.onReady = () => {
      const elapsed = performance.now() - requested;
      if (elapsed <= maxDelay) play(elapsed);
    };
  }

  private async usable(context: AudioContext, recovery: Recovery, checkClock: boolean) {
    if (context.state === 'closed') return false;
    if (context.state !== 'running') {
      this.release(false);
      if (!await resume(context)) return false;
    }
    if (!checkClock) return true;

    const start = context.currentTime;
    for (let sample = 0; sample < 2; sample++) {
      await new Promise(resolve => setTimeout(resolve, clockSampleMs));
      if (!this.isCurrent(recovery) || context.state !== 'running') return false;
      if (context.currentTime > start) return true;
    }
    return false;
  }

  private isCurrent(recovery: Recovery) {
    return this.available && this.recovery === recovery;
  }

  private replaceContext() {
    const previous = this.context;
    this.context = undefined;
    if (previous) {
      this.release(true);
      if (previous.state !== 'closed') {
        try { void previous.close().catch(() => undefined); } catch {}
      }
    }
    return this.context = this.createContext();
  }

  private async recover(existing: AudioContext, recovery: Recovery) {
    let ready = false;
    try {
      const context = recovery.context = existing.state === 'closed' ? this.replaceContext() : existing;
      ready = await this.usable(context, recovery, this.checkClock);
      if (!ready && this.isCurrent(recovery) && context === existing) {
        const replacement = recovery.context = this.replaceContext();
        recovery.activated = false;
        ready = await this.usable(replacement, recovery, this.checkClock);
      }
    } catch {} finally {
      if (this.recovery === recovery) {
        this.recovery = undefined;
        this.checkClock = !ready;
        if (ready) recovery.onReady?.();
      }
    }
  }
}

const columnNotes = [60, 62, 64, 67, 69, 72, 74, 76, 79];
export const columnAudioLeadMs = 32;
const completionNotes = [523.25, 659.25, 783.99, 1046.5];

export function initializeAudio(enabled: () => boolean) {
  let answerSound: GainNode | undefined;
  let columnTimbre: PeriodicWave | undefined;
  const answerTones = new Map<OscillatorNode, GainNode>();
  const lifecycle = new AudioLifecycle(enabled, stopAnswerSound);
  const updateVisibility = () => {
    if (document.visibilityState === 'visible') lifecycle.show();
    else lifecycle.hide();
  };
  document.addEventListener('visibilitychange', updateVisibility);
  window.addEventListener('pagehide', () => lifecycle.hide());
  window.addEventListener('pageshow', updateVisibility);
  updateVisibility();

  return {
    beginAnswer: () => lifecycle.beginAnswer(),
    settingsChanged(enabled: boolean) {
      if (enabled) lifecycle.prepare();
      else lifecycle.mute();
    },
    cancel: () => lifecycle.cancel(),
    playColumns: (answer: number, delays: number[]) =>
      lifecycle.play(answer, columnAudioLeadMs, (context, elapsed) => columns(context, delays, elapsed)),
    playCompletion: (answer: number) =>
      lifecycle.play(answer, 150, context => feedback(context, completionNotes, .06, .108)),
    playWrongAnswer: (answer: number) =>
      lifecycle.play(answer, 150, context => feedback(context, [440, 329.63], .08, .0576)),
  };

  function feedback(context: AudioContext, notes: readonly number[], spacing: number, peak: number) {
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
      trackTone(tone, volume);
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

  function stopAnswerSound(replacing: boolean) {
    answerSound?.disconnect();
    answerSound = undefined;
    for (const [tone, volume] of answerTones) {
      try { tone.stop(); } catch {}
      releaseTone(tone, volume);
    }
    if (replacing) columnTimbre = undefined;
  }

  function releaseTone(tone: OscillatorNode, volume: GainNode) {
    tone.onended = null;
    tone.disconnect();
    volume.disconnect();
    answerTones.delete(tone);
  }

  function trackTone(tone: OscillatorNode, volume: GainNode) {
    answerTones.set(tone, volume);
    tone.onended = () => releaseTone(tone, volume);
  }

  function columns(context: AudioContext, delays: number[], elapsed: number) {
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
      return { tone, volume };
    });
    const start = context.currentTime + (columnAudioLeadMs - elapsed) / 1000;
    voices.forEach(({ tone, volume }, index) => {
      const at = start + delays[index] / 1000;
      const { gain } = volume;
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(.072, at + .004);
      gain.exponentialRampToValueAtTime(.011, at + .023);
      gain.exponentialRampToValueAtTime(.0002, at + .18);
      trackTone(tone, volume);
      tone.start(at);
      tone.stop(at + .19);
    });
  }
}
