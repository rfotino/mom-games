import type { Cue, Settings } from './types';

interface Mixer {
  context: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
  cards?: Promise<AudioBuffer | undefined>;
  activeCard?: GainNode;
  cardEvent: number;
  lastTake: number;
  nextCard: number;
  specialUntil: number;
}
let mixer: Mixer | undefined;
let engaged = false;

function makeMixer(settings: Settings): Mixer {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const master = context.createGain();
  master.gain.value = settings.volume;
  master.connect(context.destination);
  const noise = context.createBuffer(1, Math.ceil(context.sampleRate * .4), context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const next: Mixer = { context, master, noise, nextCard: 0, specialUntil: 0, cardEvent: 0, lastTake: -1 };
  void loadCards(next);
  return next;
}

function loadCards(m: Mixer): Promise<AudioBuffer | undefined> {
  m.cards ??= fetch(new URL('audio/card.ogg', document.baseURI))
    .then(response => {
      if (!response.ok) throw new Error('Card audio unavailable');
      return response.arrayBuffer();
    })
    .then(bytes => m.context.decodeAudioData(bytes))
    .catch(() => {
      m.cards = undefined;
      return undefined;
    });
  return m.cards;
}

function fadeCard(m: Mixer, at: number) {
  m.activeCard?.gain.setTargetAtTime(0, at, .008);
}

function playCard(m: Mixer, at: number, level: number, rate: number) {
  if (at < m.nextCard || at < m.specialUntil) return;
  m.nextCard = at + .085;
  const event = ++m.cardEvent;
  const requested = performance.now();
  void loadCards(m).then(buffer => {
    if (!buffer || event !== m.cardEvent || document.hidden || !m.master.gain.value ||
        performance.now() - requested > 250) return;

    const start = Math.max(at, m.context.currentTime);
    fadeCard(m, start);
    const source = m.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = m.context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(m.master);
    m.activeCard = gain;
    source.onended = () => {
      if (m.activeCard === gain) m.activeCard = undefined;
      source.disconnect();
      gain.disconnect();
    };
    const takeCount = 3;
    const take = m.lastTake < 0 ? Math.floor(Math.random() * takeCount)
      : (m.lastTake + 1 + Math.floor(Math.random() * (takeCount - 1))) % takeCount;
    m.lastTake = take;
    source.start(start, take * .32, .28);
  });
}

function activate(settings: Settings) {
  if (settings.muted || settings.volume <= 0) return;
  try {
    mixer ??= makeMixer(settings);
    if (mixer.context.state !== 'running') void mixer.context.resume().catch(() => {});
    return mixer;
  } catch {
    return;
  }
}

export function listenForSound(getSettings: () => Settings) {
  const unlock = (event: Event) => {
    if (!event.isTrusted) return;
    engaged = true;
    if (mixer?.context.state !== 'running') activate(getSettings());
  };
  const events = ['pointerdown', 'pointerup', 'keydown', 'click'];
  for (const event of events) window.addEventListener(event, unlock, true);
  return () => {
    for (const event of events) window.removeEventListener(event, unlock, true);
  };
}

export function setSoundLevel(settings: Settings) {
  if (!mixer) return;
  const level = settings.muted ? 0 : settings.volume;
  mixer.master.gain.setValueAtTime(level, mixer.context.currentTime);
  if (level === 0) {
    mixer.cardEvent++;
    fadeCard(mixer, mixer.context.currentTime);
  }
}

function envelope(m: Mixer, at: number, duration: number, level: number) {
  const gain = m.context.createGain();
  gain.gain.setValueAtTime(.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + .006);
  gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
  gain.connect(m.master);
  return gain;
}

export function playSound(cue: Cue, settings: Settings) {
  if (document.hidden || (!engaged && !navigator.userActivation?.hasBeenActive)) return;
  const m = activate(settings);
  if (m) playCue(m, cue);
}

function playCue(m: Mixer, cue: Cue) {
  const { context } = m;
  let now = context.currentTime + .012;
  if (cue === 'hearts' || cue === 'queen') {
    m.cardEvent++;
    fadeCard(m, now);
    now = Math.max(now, m.specialUntil);
    m.specialUntil = now + .23;
  }
  function tone(startHz: number, endHz: number, length: number, level: number, delay = 0, type: OscillatorType = 'sine') {
    const at = now + delay;
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(startHz, at);
    source.frequency.exponentialRampToValueAtTime(endHz, at + length);
    const gain = envelope(m, at, length, level);
    source.connect(gain);
    source.onended = () => { source.disconnect(); gain.disconnect() };
    source.start(at);
    source.stop(at + length);
  }
  function rumble() {
    const source = context.createBufferSource();
    source.buffer = m.noise;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 850;
    filter.Q.value = .55;
    const gain = envelope(m, now, .34, .19);
    source.connect(filter).connect(gain);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() };
    source.start(now);
    source.stop(now + .34);
  }
  switch (cue) {
    case 'tap':
      tone(620, 265, .065, .055, 0, 'triangle');
      break;
    case 'shuffle':
      for (const [i, hz] of [510, 390, 580].entries())
        tone(hz, hz / 2, .06, .050, i * .044, 'triangle');
      break;
    case 'good':
      tone(523, 523, .14, .085);
      tone(784, 784, .20, .08, .076);
      break;
    case 'bad':
      tone(285, 190, .17, .083, 0, 'triangle');
      break;
    case 'win':
      for (const [i, hz] of [392, 494, 587, 784].entries())
        tone(hz, hz, i === 3 ? .28 : .16, .12, i * .078);
      break;
    case 'card':
      playCard(m, now, .083, 1);
      break;
    case 'draw':
      playCard(m, now, .085, .97);
      break;
    case 'foundation':
      playCard(m, now, .070, 1);
      tone(587, 587, .13, .085, .02);
      tone(880, 880, .17, .075, .08);
      break;
    case 'reserve':
      playCard(m, now, .075, 1.02);
      break;
    case 'trick':
      playCard(m, now, .078, .93);
      break;
    case 'hearts':
      tone(440, 466, .11, .095);
      tone(554, 587, .16, .083, .065);
      break;
    case 'queen':
      tone(370, 349, .105, .096, 0, 'triangle');
      tone(247, 233, .17, .085, .055, 'triangle');
      break;
    case 'reveal':
      tone(450, 810, .075, .05);
      break;
    case 'flag':
      tone(1100, 840, .048, .050, 0, 'triangle');
      tone(680, 540, .065, .052, .034);
      break;
    case 'blast':
      rumble();
      tone(145, 48, .34, .13);
      break;
  }
}
