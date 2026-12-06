export type ChessSoundKind = 'move' | 'capture' | 'check' | 'castle' | 'success' | 'error';

const SOUND_STORAGE_KEY = 'chesscoach:sound_enabled:v1';

let audioCtx: AudioContext | null = null;
let cachedEnabled: boolean | null = null;

export function isSoundEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    cachedEnabled = raw === null ? true : raw === 'true';
  } catch {
    cachedEnabled = true;
  }
  return cachedEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

export function soundKindFromSan(san: string): ChessSoundKind {
  if (san.includes('+') || san.includes('#')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playWoodTap(ctx: AudioContext, startTime: number, freqStart: number, freqEnd: number, gainPeak: number, duration: number) {
  // Warm wooden body thud (triangle + lowpass)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freqStart, startTime);
  osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + duration);

  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.01);

  // Subtle transient click for tactile wood contact
  const bufferSize = Math.floor(ctx.sampleRate * 0.018);
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
  }

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1150, startTime);
  filter.Q.setValueAtTime(1.6, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(gainPeak * 0.65, startTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.018);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(startTime);
}

export function playChessSound(kind: ChessSoundKind): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  switch (kind) {
    case 'move': {
      playWoodTap(ctx, now, 210, 92, 0.28, 0.065);
      break;
    }
    case 'capture': {
      playWoodTap(ctx, now, 280, 105, 0.34, 0.075);
      playWoodTap(ctx, now + 0.014, 175, 78, 0.2, 0.055);
      break;
    }
    case 'castle': {
      playWoodTap(ctx, now, 215, 95, 0.26, 0.055);
      playWoodTap(ctx, now + 0.075, 240, 102, 0.28, 0.065);
      break;
    }
    case 'check': {
      playWoodTap(ctx, now, 235, 98, 0.3, 0.07);
      const ping = ctx.createOscillator();
      const pingGain = ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(880, now + 0.01);
      ping.frequency.exponentialRampToValueAtTime(660, now + 0.14);
      pingGain.gain.setValueAtTime(0.001, now + 0.01);
      pingGain.gain.exponentialRampToValueAtTime(0.11, now + 0.02);
      pingGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);
      ping.connect(pingGain);
      pingGain.connect(ctx.destination);
      ping.start(now + 0.01);
      ping.stop(now + 0.16);
      break;
    }
    case 'success': {
      const notes = [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.08;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.18);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.19);
      });
      break;
    }
    case 'error': {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.12);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(0.14, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
      break;
    }
  }
}
