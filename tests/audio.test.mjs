import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeAudio, columnAudioLeadMs } from '../src/audio.ts';

class Gain {
  envelope = [];
  gain = Object.fromEntries([
    'setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime',
  ].map(method => [method, (...args) => this.envelope.push([method, ...args])]));

  connect(output) { return this.output = output; }
  disconnect() { this.disconnected = true; }
}

class Tone {
  frequency = {};
  stops = [];

  constructor(context) { this.context = context; }
  setPeriodicWave(wave) {
    assert.equal(wave.context, this.context);
    this.wave = wave;
  }
  connect(gain) { return this.gain = gain; }
  disconnect() { this.disconnected = true; }
  start(at) { this.started = at; }
  stop(at) { this.stops.push(at); }
}

function setup(t) {
  const contexts = [];
  let now = 0;
  let enabled = true;
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const view = new EventTarget();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => now);

  class Context {
    state = 'running';
    destination = {};
    tones = [];

    constructor() { contexts.push(this); }
    get currentTime() { return 1 + now / 1000; }
    createGain() { return new Gain(); }
    createOscillator() {
      const tone = new Tone(this);
      this.tones.push(tone);
      return tone;
    }
    createPeriodicWave(real, imaginary) { return { context: this, real, imaginary }; }
    async resume() { this.state = 'running'; }
  }

  for (const [key, value] of Object.entries({ document: page, window: view, AudioContext: Context })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    });
  }

  const audio = initializeAudio(() => enabled);
  return {
    audio, contexts, page, view,
    async advance(ms) {
      now += ms;
      t.mock.timers.tick(ms);
      await new Promise(setImmediate);
    },
    settingsChanged(value) {
      enabled = value;
      audio.settingsChanged(value);
    },
  };
}

function assertStopped(tone) {
  assert.equal(tone.stops.at(-1), undefined);
  assert.ok(tone.disconnected);
  assert.ok(tone.gain.disconnected);
  assert.ok(tone.gain.output.disconnected);
  assert.equal(tone.onended, null);
}

test('column timing, pitch, timbre and envelope are preserved on a running context', t => {
  const { audio, contexts } = setup(t);
  assert.equal(contexts.length, 0);
  assert.equal(columnAudioLeadMs, 32);
  audio.playColumns(audio.beginAnswer(), [0, 45, 90]);
  const [context] = contexts;
  const start = context.currentTime + .032;
  assert.deepEqual(context.tones.map(tone => tone.started), [start, start + .045, start + .09]);
  const [first, second, third] = context.tones;
  assert.deepEqual(context.tones.map(tone => tone.frequency.value),
    [60, 62, 64].map(note => 440 * 2 ** ((note - 69) / 12)));
  assert.equal(first.wave, second.wave);
  assert.equal(first.wave, third.wave);
  assert.deepEqual(first.wave.real, new Float32Array(6));
  assert.deepEqual(first.wave.imaginary, Float32Array.of(0, 1, .26, .14, .07, .04));
  assert.deepEqual(first.gain.envelope, [
    ['setValueAtTime', 0, start],
    ['linearRampToValueAtTime', .072, start + .004],
    ['exponentialRampToValueAtTime', .011, start + .023],
    ['exponentialRampToValueAtTime', .0002, start + .18],
  ]);
  assert.deepEqual(first.stops, [start + .19]);
});

test('new answers keep playing tones and cancel stops all scheduled tones', t => {
  const { audio, contexts } = setup(t);
  const old = audio.beginAnswer();
  audio.playWrongAnswer(old);
  const answer = audio.beginAnswer();
  audio.playWrongAnswer(old);
  audio.playCompletion(answer);
  const [{ tones }] = contexts;
  assert.deepEqual(tones.map(tone => tone.frequency.value), [440, 329.63, 523.25, 659.25, 783.99, 1046.5]);
  assert.deepEqual(tones.map(tone => tone.started), [1, 1 + .08, 1, 1 + .06, 1 + .12, 1 + .18]);
  assert.ok(tones.every(tone => tone.stops.length === 1));
  audio.cancel();
  tones.forEach(assertStopped);
  audio.playColumns(answer, [0]);
  assert.equal(tones.length, 6);
});

test('resume drops expired columns and earlier answers, then restores normal column timing', async t => {
  const { audio, contexts, advance } = setup(t);
  audio.playColumns(audio.beginAnswer(), [0]);
  const [context] = contexts;
  context.state = 'suspended';
  audio.playWrongAnswer(audio.beginAnswer());
  const answer = audio.beginAnswer();
  audio.playColumns(answer, [0]);
  audio.playCompletion(answer);
  await advance(0);
  assertStopped(context.tones[0]);
  await advance(59);
  assert.equal(context.tones.length, 1);
  await advance(1);
  assert.deepEqual(context.tones.slice(1).map(tone => tone.frequency.value), [523.25, 659.25, 783.99, 1046.5]);
  audio.playColumns(audio.beginAnswer(), [0, 45]);
  assert.deepEqual(context.tones.slice(5).map(tone => tone.started),
    [context.currentTime + .032, context.currentTime + .032 + .045]);
});

test('a column queued late in recovery subtracts its elapsed wait from the lead', async t => {
  const { audio, contexts, advance, view } = setup(t);
  audio.beginAnswer();
  view.dispatchEvent(new Event('pagehide'));
  view.dispatchEvent(new Event('pageshow'));
  await advance(40);
  audio.playColumns(audio.beginAnswer(), [0, 45]);
  await advance(20);
  const [context] = contexts;
  const start = context.currentTime + .012;
  assert.deepEqual(context.tones.map(tone => tone.started), [start, start + .045]);
});

test('feedback past 150 ms is discarded after a delayed resume', async t => {
  const { audio, contexts, advance } = setup(t);
  audio.beginAnswer();
  const [context] = contexts;
  context.state = 'suspended';
  let resume;
  context.resume = () => new Promise(resolve => {
    resume = () => { context.state = 'running'; resolve(); };
  });
  const answer = audio.beginAnswer();
  audio.playWrongAnswer(answer);
  audio.playCompletion(answer);
  await advance(100);
  resume();
  await advance(0);
  await advance(60);
  assert.equal(context.tones.length, 0);
  audio.playWrongAnswer(audio.beginAnswer());
  assert.equal(context.tones.length, 2);
});

test('muting and hiding release playback, and visibility recovery drops stale audio', async t => {
  const { audio, contexts, advance, page, settingsChanged } = setup(t);
  audio.playColumns(audio.beginAnswer(), [0]);
  const [context] = contexts;
  settingsChanged(false);
  assertStopped(context.tones[0]);
  audio.playCompletion(audio.beginAnswer());
  assert.equal(context.tones.length, 1);
  settingsChanged(true);
  await advance(60);
  const answer = audio.beginAnswer();
  audio.playWrongAnswer(answer);
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  context.tones.forEach(assertStopped);
  audio.playCompletion(audio.beginAnswer());
  page.visibilityState = 'visible';
  page.dispatchEvent(new Event('visibilitychange'));
  audio.playCompletion(answer);
  await advance(60);
  assert.equal(context.tones.length, 3);
  audio.playColumns(audio.beginAnswer(), [0]);
  assert.equal(context.tones.at(-1).wave, context.tones[0].wave);
});

test('a replacement context rebuilds the output and periodic wave', async t => {
  const { audio, contexts, advance } = setup(t);
  audio.playColumns(audio.beginAnswer(), [0]);
  const [previous] = contexts;
  previous.state = 'closed';
  const answer = audio.beginAnswer();
  audio.playColumns(answer, [0]);
  await advance(0);
  const replacement = contexts[1];
  assertStopped(previous.tones[0]);
  const [tone] = replacement.tones;
  assert.equal(tone.wave.context, replacement);
  assert.notEqual(tone.wave, previous.tones[0].wave);
  assert.equal(tone.gain.output.output, replacement.destination);
});
