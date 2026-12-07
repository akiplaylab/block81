import { AudioLifecycle } from '@akiplaylab/web-common/audio';

const columnNotes = [60, 62, 64, 67, 69, 72, 74, 76, 79];
export const columnAudioLeadMs = 32;
const completionNotes = [523.25, 659.25, 783.99, 1046.5];

export function initializeAudio(enabled: () => boolean) {
  let answerSound: GainNode | undefined;
  let columnTimbre: PeriodicWave | undefined;
  const answerTones = new Map<OscillatorNode, GainNode>();
  const lifecycle = new AudioLifecycle({ enabled, release: stopAnswerSound });
  lifecycle.bindPageEvents();

  return {
    beginAnswer: () => lifecycle.begin('pending'),
    settingsChanged(enabled: boolean) {
      if (enabled) lifecycle.prepare();
      else lifecycle.mute();
    },
    cancel: () => lifecycle.cancel('stop'),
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

  function stopAnswerSound(reason: 'stop' | 'replace') {
    answerSound?.disconnect();
    answerSound = undefined;
    for (const [tone, volume] of answerTones) {
      try { tone.stop(); } catch {}
      releaseTone(tone, volume);
    }
    if (reason === 'replace') columnTimbre = undefined;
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
