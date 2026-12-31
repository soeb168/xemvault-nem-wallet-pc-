/**
 * Web Audio API synthesizer for distinct coin IN / OUT notification sounds.
 * Zero external audio files required — works offline in browser & Electron.
 */

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

function resumeIfSuspended(ctx: AudioContext): void {
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Autoplay blocked until next user interaction
    });
  }
}

export function bindAudioAutoUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx) resumeIfSuspended(ctx);
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: false });
  window.addEventListener('keydown', unlock, { passive: true, once: false });
}

interface ToneSpec {
  freq: number;
  startOffsetSec: number;
  durationSec: number;
  type: OscillatorType;
  peakGain: number;
}

function playSequence(tones: ToneSpec[]): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  resumeIfSuspended(ctx);
  if (ctx.state !== 'running') return;

  const baseTime = ctx.currentTime + 0.015;
  for (const t of tones) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = t.type;
      osc.frequency.setValueAtTime(t.freq, baseTime + t.startOffsetSec);

      const start = baseTime + t.startOffsetSec;
      const end = start + t.durationSec;

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(t.peakGain, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch {
      // Ignore Web Audio scheduling errors on restricted devices
    }
  }
}

export const TxSoundNotifier = {
  /**
   * Bright ascending crystalline chime for incoming coins (XEM received).
   */
  playCoinIn(): void {
    playSequence([
      { freq: 1046.5, startOffsetSec: 0.0, durationSec: 0.16, type: 'sine', peakGain: 0.22 }, // C6
      { freq: 1318.5, startOffsetSec: 0.11, durationSec: 0.18, type: 'sine', peakGain: 0.24 }, // E6
      { freq: 1568.0, startOffsetSec: 0.22, durationSec: 0.34, type: 'triangle', peakGain: 0.2 }, // G6
    ]);
  },

  /**
   * Warm smooth descending confirmation tone for outgoing coins (XEM sent).
   */
  playCoinOut(): void {
    playSequence([
      { freq: 784.0, startOffsetSec: 0.0, durationSec: 0.15, type: 'sine', peakGain: 0.18 }, // G5
      { freq: 587.3, startOffsetSec: 0.12, durationSec: 0.28, type: 'sine', peakGain: 0.16 }, // D5
    ]);
  },
};
