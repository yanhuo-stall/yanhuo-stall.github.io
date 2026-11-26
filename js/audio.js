// Cozy Web Audio synthesizer for breakfast stall sound effects

class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.playClick();
    }
    return this.enabled;
  }

  playTone(freq, duration = 0.1, type = 'sine', volume = 0.12, slideTo = null) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playClick() {
    this.playTone(540, 0.06, 'triangle', 0.1, 680);
  }

  playCook() {
    this.playTone(320, 0.09, 'triangle', 0.1, 460);
    setTimeout(() => this.playTone(480, 0.1, 'sine', 0.08, 620), 60);
  }

  playServe() {
    this.playTone(587.33, 0.08, 'sine', 0.12);
    setTimeout(() => this.playTone(880, 0.14, 'sine', 0.12), 55);
  }

  playCoin() {
    this.playTone(987.77, 0.09, 'sine', 0.12);
    setTimeout(() => this.playTone(1318.51, 0.18, 'sine', 0.13), 75);
  }

  playVip() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.16, 'triangle', 0.12), idx * 80);
    });
  }

  playMeow() {
    this.playTone(620, 0.16, 'triangle', 0.09, 860);
    setTimeout(() => this.playTone(840, 0.22, 'sine', 0.09, 540), 120);
  }

  playError() {
    this.playTone(240, 0.12, 'sawtooth', 0.06, 170);
  }
}

export const sfx = new SoundManager();
