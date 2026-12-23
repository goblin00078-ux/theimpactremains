/**
 * Studio-grade synthesized paper page-flip foley engine (Web Audio API).
 * Features 3 realistic acoustic layers with spatial stereo panning:
 *   1. Fingertip corner-lift crinkle (crisp high-band paper separation)
 *   2. Curved paper sheet swoosh panning smoothly left<->right across the ears
 *   3. Soft cushioned landing flutter + subtle wooden spine resonance
 */
class PageFlipAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crinkleBuffer: AudioBuffer | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.noiseBuffer) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.9);
      const buf = this.ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      // Warm pink-tinted fiber grain
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        d[i] = (b0 + b1 + b2 + b3 + w * 0.25) * 0.22;
      }
      this.noiseBuffer = buf;
    }
    if (this.ctx && !this.crinkleBuffer) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.22);
      const buf = this.ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      // Sparse micro-impulses simulate crisp matte paper fibers flexing
      for (let i = 0; i < len; i++) {
        const spike = Math.random() > 0.986 ? (Math.random() * 2 - 1) * 1.4 : 0;
        const grain = (Math.random() * 2 - 1) * 0.18;
        d[i] = (grain + spike) * Math.exp(-i / (sr * 0.07));
      }
      this.crinkleBuffer = buf;
    }
    return this.ctx;
  }

  public playFlip(direction: 'next' | 'prev' = 'next', heavy = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.crinkleBuffer) return;

    const now = ctx.currentTime;
    const duration = heavy ? 0.56 : 0.44 + Math.random() * 0.06;

    // Master stereo panner sweeps left -> right (forward in Arabic RTL) or right -> left (prev)
    const panner =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      const startPan = direction === 'next' ? -0.58 : 0.58;
      const endPan = direction === 'next' ? 0.58 : -0.58;
      panner.pan.setValueAtTime(startPan, now);
      panner.pan.linearRampToValueAtTime(endPan, now + duration);
      panner.connect(ctx.destination);
    }
    const out: AudioNode = panner ?? ctx.destination;

    // Subtle master dynamics compression prevents harsh clipping on mobile speakers
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(heavy ? 1.1 : 0.92, now);
    masterGain.connect(out);

    // Layer 1: Crisp fingertip lift crinkle (0ms - 140ms)
    const crinkleSrc = ctx.createBufferSource();
    crinkleSrc.buffer = this.crinkleBuffer;
    const crinkleFilter = ctx.createBiquadFilter();
    crinkleFilter.type = 'bandpass';
    crinkleFilter.frequency.setValueAtTime(heavy ? 2400 : 3600 + Math.random() * 500, now);
    crinkleFilter.Q.setValueAtTime(1.4, now);
    const crinkleGain = ctx.createGain();
    crinkleGain.gain.setValueAtTime(0.0001, now);
    crinkleGain.gain.linearRampToValueAtTime(heavy ? 0.24 : 0.2, now + 0.018);
    crinkleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    crinkleSrc.connect(crinkleFilter);
    crinkleFilter.connect(crinkleGain);
    crinkleGain.connect(masterGain);
    crinkleSrc.start(now);

    // Layer 2: Organic sweeping curved paper body swoosh
    const bodySrc = ctx.createBufferSource();
    bodySrc.buffer = this.noiseBuffer;

    const bodyHp = ctx.createBiquadFilter();
    bodyHp.type = 'highpass';
    bodyHp.frequency.setValueAtTime(heavy ? 190 : 340, now);

    const bodyBp = ctx.createBiquadFilter();
    bodyBp.type = 'bandpass';
    const f0 = heavy ? 620 : direction === 'next' ? 860 : 780;
    const fPeak = heavy ? 1650 : 2550 + Math.random() * 350;
    const fEnd = heavy ? 480 : 760;
    bodyBp.frequency.setValueAtTime(f0, now);
    bodyBp.frequency.exponentialRampToValueAtTime(fPeak, now + duration * 0.44);
    bodyBp.frequency.exponentialRampToValueAtTime(fEnd, now + duration);
    bodyBp.Q.setValueAtTime(heavy ? 0.72 : 0.85, now);

    const bodyGain = ctx.createGain();
    const peak = heavy ? 0.56 : 0.42;
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(peak * 0.42, now + duration * 0.12);
    bodyGain.gain.exponentialRampToValueAtTime(peak, now + duration * 0.42);
    bodyGain.gain.exponentialRampToValueAtTime(peak * 0.3, now + duration * 0.78);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    bodySrc.connect(bodyHp);
    bodyHp.connect(bodyBp);
    bodyBp.connect(bodyGain);
    bodyGain.connect(masterGain);
    bodySrc.start(now, Math.random() * 0.25, duration + 0.05);

    // Layer 3: High airy friction whisper (gives tactile matte-paper feel)
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.noiseBuffer;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'highpass';
    airFilter.frequency.setValueAtTime(heavy ? 2100 : 3200, now);
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(heavy ? 0.08 : 0.11, now + duration * 0.36);
    airGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.88);
    airSrc.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(masterGain);
    airSrc.start(now + 0.03, Math.random() * 0.2, duration);

    // Layer 4: Soft cushioned settle onto opposite stack + wooden hardcover thump
    const settleAt = now + duration * 0.74;
    const flutterSrc = ctx.createBufferSource();
    flutterSrc.buffer = this.crinkleBuffer;
    const flutterFilter = ctx.createBiquadFilter();
    flutterFilter.type = 'lowpass';
    flutterFilter.frequency.setValueAtTime(heavy ? 950 : 1750, settleAt);
    const flutterGain = ctx.createGain();
    flutterGain.gain.setValueAtTime(0.0001, settleAt);
    flutterGain.gain.linearRampToValueAtTime(heavy ? 0.22 : 0.14, settleAt + 0.02);
    flutterGain.gain.exponentialRampToValueAtTime(0.0001, settleAt + 0.14);
    flutterSrc.connect(flutterFilter);
    flutterFilter.connect(flutterGain);
    flutterGain.connect(masterGain);
    flutterSrc.start(settleAt);

    // Warm spine resonance thud (deeper on hardcover cover open/close)
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(heavy ? 105 : 142, settleAt + 0.01);
    thudOsc.frequency.exponentialRampToValueAtTime(heavy ? 38 : 54, settleAt + 0.11);
    thudGain.gain.setValueAtTime(0.0001, settleAt + 0.01);
    thudGain.gain.linearRampToValueAtTime(heavy ? 0.095 : 0.032, settleAt + 0.025);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, settleAt + 0.13);
    thudOsc.connect(thudGain);
    thudGain.connect(masterGain);
    thudOsc.start(settleAt + 0.01);
    thudOsc.stop(settleAt + 0.14);
  }
}

export const pageFlipAudio = new PageFlipAudioEngine();
