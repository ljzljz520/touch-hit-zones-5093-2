/*
 * 雨点合奏的触屏排练 —— WebAudio 雨声乐器与两声部回放
 * 经典脚本，挂到 window.RainAudio；无外部音频资源。
 */
(function (root) {
  'use strict';

  class RainAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.busDrum = null;
      this.busCymbal = null;
      this.busMetro = null;
      this.rainGain = null;
      this.rainNodes = null;
      this.cymbalVoices = new Map(); // noteId -> {stop(t)}
      this.muted = { 'part-drum': false, 'part-cymbal': false };
      this.metronomeOn = true;
      this.rainBedOn = true;
      this._noiseBuffer = null;
      this._take = null;
    }

    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
      }
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.busDrum = ctx.createGain(); this.busDrum.gain.value = 0.9; this.busDrum.connect(this.master);
      this.busCymbal = ctx.createGain(); this.busCymbal.gain.value = 0.85; this.busCymbal.connect(this.master);
      this.busMetro = ctx.createGain(); this.busMetro.gain.value = 0.5; this.busMetro.connect(this.master);

      this._noiseBuffer = this.makeNoiseBuffer(2.5);
      this.startRainBed();
      return ctx;
    }

    makeNoiseBuffer(seconds) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02; // 轻微棕化，更像雨声
        data[i] = white * 0.6 + last * 3.2;
      }
      return buf;
    }

    startRainBed() {
      if (!this.ctx || this.rainNodes) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      const g = ctx.createGain(); g.gain.value = this.rainBedOn ? 0.05 : 0;
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(this.master);
      src.start();
      this.rainGain = g;
      this.rainNodes = { src };
    }

    setRainBed(on) {
      this.rainBedOn = on;
      if (this.rainGain && this.ctx) {
        this.rainGain.gain.setTargetAtTime(on ? 0.05 : 0, this.ctx.currentTime, 0.15);
      }
    }

    setMetronome(on) { this.metronomeOn = on; }

    setPartMuted(partId, muted) {
      this.muted[partId] = !!muted;
      const bus = partId === 'part-drum' ? this.busDrum : this.busCymbal;
      if (bus && this.ctx) bus.gain.setTargetAtTime(muted ? 0 : (partId === 'part-drum' ? 0.9 : 0.85), this.ctx.currentTime, 0.02);
    }

    /* 雨滴鼓：音高快速下坠的水滴 + 细碎噪声 splash */
    playDrum(opts) {
      const ctx = this.ensure();
      if (!ctx) return;
      const t0 = ctx.currentTime + (opts.delay || 0);
      const freq = opts.frequency || 523.25;
      const vel = opts.velocity != null ? opts.velocity : 0.75;
      const bus = this.muted['part-drum'] ? ctx.createGain() : this.busDrum;
      if (this.muted['part-drum']) { bus.gain.value = 0; bus.connect(this.master); }

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 1.9, t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.55 * vel + 0.12, t0 + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
      osc.connect(og); og.connect(bus);
      osc.start(t0); osc.stop(t0 + 0.4);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2.02, t0);
      osc2.frequency.exponentialRampToValueAtTime(freq * 1.01, t0 + 0.07);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t0);
      g2.gain.exponentialRampToValueAtTime(0.18 * vel, t0 + 0.006);
      g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      osc2.connect(g2); g2.connect(bus);
      osc2.start(t0); osc2.stop(t0 + 0.2);

      const noise = ctx.createBufferSource();
      noise.buffer = this._noiseBuffer;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq * 3.2; bp.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.16 * vel, t0);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
      noise.connect(bp); bp.connect(ng); ng.connect(bus);
      noise.start(t0, Math.random() * 1.5); noise.stop(t0 + 0.16);
    }

    /* 雨钹：高通噪声雨幕 + 金属分音，起音快、长尾；返回可截断句柄 */
    startCymbal(noteId, opts) {
      const ctx = this.ensure();
      if (!ctx) return null;
      const t0 = ctx.currentTime + (opts.delay || 0);
      const vel = opts.velocity != null ? opts.velocity : 0.8;
      const bus = this.busCymbal;

      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, t0);
      out.gain.exponentialRampToValueAtTime(0.5 * vel + 0.12, t0 + 0.012);
      out.gain.exponentialRampToValueAtTime(0.22 * vel + 0.05, t0 + 0.5);
      out.gain.setTargetAtTime(0.16 * vel + 0.04, t0 + 0.5, 0.6);
      out.connect(bus);

      const noise = ctx.createBufferSource();
      noise.buffer = this._noiseBuffer;
      noise.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4200;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 7600; bp.Q.value = 0.6;
      const ng = ctx.createGain(); ng.gain.value = 0.9;
      noise.connect(hp); hp.connect(bp); bp.connect(ng); ng.connect(out);
      noise.start(t0);

      const partials = [523.25, 784.0, 1046.5, 1568.0, 2093.0];
      const oscs = partials.map((f, i) => {
        const o = ctx.createOscillator();
        o.type = i % 2 ? 'square' : 'sine';
        o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
        const g = ctx.createGain();
        const peak = (0.05 / (i + 1)) * vel;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak + 0.004, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.2 + i * 0.25);
        o.connect(g); g.connect(out);
        o.start(t0); o.stop(t0 + 3.2);
        return o;
      });

      const voice = {
        release: (when) => {
          const t = when || ctx.currentTime;
          try {
            out.gain.cancelScheduledValues(t);
            out.gain.setTargetAtTime(0.0001, t, 0.18);
            noise.stop(t + 0.9);
            oscs.forEach((o) => { try { o.stop(t + 1); } catch (e) {} });
          } catch (e) {}
        },
        interrupt: () => {
          const t = ctx.currentTime;
          try {
            out.gain.cancelScheduledValues(t);
            out.gain.setValueAtTime(out.gain.value, t);
            out.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
            noise.stop(t + 0.12);
            oscs.forEach((o) => { try { o.stop(t + 0.1); } catch (e) {} });
          } catch (e) {}
        }
      };
      this.cymbalVoices.set(noteId, voice);
      return voice;
    }

    releaseCymbal(noteId) {
      const v = this.cymbalVoices.get(noteId);
      if (v) { v.release(); this.cymbalVoices.delete(noteId); }
    }

    interruptCymbal(noteId) {
      const v = this.cymbalVoices.get(noteId);
      if (v) { v.interrupt(); this.cymbalVoices.delete(noteId); }
    }

    playMetro(accent) {
      if (!this.metronomeOn) return;
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = accent ? 1320 : 880;
      const g = ctx.createGain();
      g.gain.setValueAtTime(accent ? 0.5 : 0.28, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g); g.connect(this.busMetro);
      o.start(t); o.stop(t + 0.09);
    }

    playFootTap() {
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.14);
    }

    /* ---------- 观众端：已录两声部回放（事件式重放，真实发声） ---------- */

    playTake(report, handlers) {
      this.stopTake();
      const ctx = this.ensure();
      if (!ctx) return null;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const startCtx = ctx.currentTime + 0.08;
      const maxRel = Math.max.apply(null, report.tracks.flatMap((tr) => tr.events.map((e) => (e.releasedRel != null ? e.releasedRel : e.relMs + 400))).concat([0]));
      const durationMs = Math.max(report.durationMs || 0, maxRel + 600);
      const player = {
        report, startCtx, durationMs, paused: false, stopped: false,
        timer: null, scheduled: new Set(), handlers: handlers || {},
        muted: { 'part-drum': this.muted['part-drum'], 'part-cymbal': this.muted['part-cymbal'] }
      };
      this._take = player;

      const scheduleEvent = (ev, track) => {
        const when = startCtx + ev.relMs / 1000;
        if (ev.type === 'drum') {
          this.playDrum({ delay: Math.max(0, when - ctx.currentTime), frequency: ev.frequency, velocity: ev.velocity });
        } else if (ev.type === 'cymbal') {
          const voice = this.startCymbal(`take-${ev.noteId}`, { delay: Math.max(0, when - ctx.currentTime), velocity: 0.8 });
          if (ev.interruptedRel != null) {
            const cutAt = startCtx + ev.interruptedRel / 1000;
            const ms = Math.max(0, (cutAt - ctx.currentTime) * 1000);
            root.setTimeout(() => { if (voice) voice.interrupt(); }, ms);
          } else if (ev.releasedRel != null) {
            const relAt = startCtx + ev.releasedRel / 1000;
            const ms = Math.max(0, (relAt - ctx.currentTime) * 1000);
            root.setTimeout(() => { if (voice) voice.release(); }, ms);
          } else {
            root.setTimeout(() => { if (voice) voice.release(); }, (ev.relMs + 2200) / 1000 * 1000);
          }
        }
      };

      // 用前瞻调度器保证时序
      player.timer = root.setInterval(() => {
        if (player.stopped || player.paused) return;
        const nowPos = (ctx.currentTime - startCtx) * 1000;
        for (const tr of report.tracks) {
          if (this.muted[tr.partId]) continue;
          for (const ev of tr.events) {
            const key = tr.partId + ':' + ev.noteId + ':' + ev.relMs;
            if (player.scheduled.has(key)) continue;
            if (ev.relMs <= nowPos + 250) {
              player.scheduled.add(key);
              scheduleEvent(ev, tr);
            }
          }
        }
        if (nowPos >= durationMs && !player.endFired) {
          player.endFired = true;
          if (player.handlers.onEnd) player.handlers.onEnd();
        }
        if (player.handlers.onProgress) player.handlers.onProgress(clamp01(nowPos / durationMs), nowPos, durationMs);
      }, 80);

      return player;
    }

    pauseTake() {
      if (!this._take || !this.ctx) return;
      this._take.paused = true;
      this.ctx.suspend().catch(() => {});
    }

    resumeTake() {
      if (!this._take || !this.ctx) return;
      this._take.paused = false;
      this.ctx.resume().catch(() => {});
      // 暂停期间调度器仍在跑但被 paused 挡住；恢复后已排事件集合可能错过，简单处理：重建回放由 UI 控制
    }

    stopTake() {
      if (this._take) {
        this._take.stopped = true;
        if (this._take.timer) clearInterval(this._take.timer);
        this._take = null;
      }
      this.cymbalVoices.forEach((v) => { try { v.interrupt(); } catch (e) {} });
      this.cymbalVoices.clear();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }
  }

  function clamp01(v) { return Math.min(1, Math.max(0, v)); }

  root.RainAudio = RainAudio;
})(typeof self !== 'undefined' ? self : this);
