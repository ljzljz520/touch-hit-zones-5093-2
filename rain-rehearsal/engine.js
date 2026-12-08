/*
 * 雨点合奏的触屏排练 —— 纯逻辑引擎（无 DOM 依赖）
 * 同时以 UMD 形式服务于浏览器 <script> 与 Node require()。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RainEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TITLE = '雨点合奏的触屏排练';
  const BOOTH_TITLE = '游戏界面试映台';

  const CONTRACT = {
    LENIENT_MISSED: 'allow-missed-onset',
    FORGIVE_INTERRUPT: 'allow-wrong-interrupt'
  };

  const MATCH_WINDOW_BEATS = 1.25;
  const PERFECT_MS = 90;
  const GOOD_MS = 200;
  const TAIL_MS = 2600;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const uid = (p) => p + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function stableStringify(obj) {
    if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) return '[' + obj.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
  }

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  }

  function median(nums) {
    if (!nums.length) return 0;
    const s = nums.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function pointInRect(p, r) {
    return !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  function defaultAssignment(material) {
    const a = {};
    (material.players || []).forEach((p) => {
      const part = (material.parts || []).find((pt) => pt.id === p.defaultPart);
      a[p.id] = {
        playerId: p.id,
        name: p.name,
        side: p.defaultSide,
        partId: p.defaultPart,
        instrument: part ? part.instrument : null,
        color: part ? part.color : '#94a3b8'
      };
    });
    return a;
  }

  class RehearsalEngine {
    constructor(options) {
      options = options || {};
      this.now = options.now || (typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now());
      this.listeners = new Map();
      this.material = null;
      this.setup = { contractId: CONTRACT.LENIENT_MISSED, shuffleEnabled: true, shuffleSeed: 20261208 };
      this.assignment = null;
      this.swaps = [];
      this.resetRunState();
    }

    resetRunState() {
      this.running = false;
      this.finished = false;
      this.report = null;
      this.runId = 0;
      this.startedAt = 0;
      this.beatMs = 600;
      this.halfMs = 300;
      this.totalBeats = 16;
      this.queue = [];
      this.shuffle = null;
      this.contractId = this.setup.contractId;
      this.contractSegments = [];
      this.contractSwitches = [];
      this.setupSwaps = [];
      this.traces = [];
      this.notes = [];
      this.footTaps = [];
      this.interruptions = [];
      this.resolutions = [];
      this.activeSustain = new Map();
      this.gridCursor = 0;
      this.demo = null;
      this._seq = 1;
      this._now = 0;
    }

    on(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      return () => this.listeners.get(type).delete(fn);
    }

    emit(type, data) {
      const set = this.listeners.get(type);
      if (set) for (const fn of Array.from(set)) { try { fn(data); } catch (e) { /* listener errors must not break engine */ } }
      const all = this.listeners.get('*');
      if (all) for (const fn of Array.from(all)) { try { fn({ type, data }); } catch (e) {} }
    }

    setMaterial(material) {
      this.material = material;
      if (!this.assignment) this.assignment = defaultAssignment(material);
      return material;
    }

    getZone(id) {
      return this.material && this.material.zones ? this.material.zones.find((z) => z.id === id) : null;
    }

    materialFingerprint() {
      return this.material ? fnv1a(stableStringify(this.material)) : null;
    }

    msToBeat(t) { return (t - this.startedAt) / this.beatMs; }
    beatToMs(b) { return this.startedAt + b * this.beatMs; }

    shuffleSections(seed) {
      const ids = this.material.sections.map((s) => s.id);
      const rnd = mulberry32(seed >>> 0);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
      }
      return ids;
    }

    previewShuffle(seed) {
      const s = (seed == null ? (Date.now() % 1000000000) : seed) >>> 0;
      const order = this.shuffleSections(s);
      this.setup.shuffleSeed = s;
      this.shuffle = { enabled: this.setup.shuffleEnabled !== false, seed: s, order };
      if (!this.running) this.queue = order.map((id) => this.material.sections.find((x) => x.id === id));
      return { seed: s, order };
    }

    setShuffleEnabled(enabled) {
      this.setup.shuffleEnabled = !!enabled;
      if (this.shuffle) this.shuffle.enabled = !!enabled;
    }

    setContract(id, opts) {
      if (!Object.values(CONTRACT).includes(id)) return;
      const t = opts && typeof opts.t === 'number' ? opts.t : (this._now || this.now());
      if (this.running) {
        const beat = this.msToBeat(t);
        const cur = this.contractSegments[this.contractSegments.length - 1];
        if (cur && cur.contractId === id) return;
        if (cur) cur.toBeat = beat;
        this.contractSegments.push({ contractId: id, fromBeat: beat, toBeat: null, switchedAtMs: t });
        this.contractSwitches.push({ from: this.contractId, to: id, atMs: t, beat });
      }
      this.contractId = id;
      this.setup.contractId = id;
      this.emit('contract', { contractId: id, t, beat: this.running ? this.msToBeat(t) : null });
    }

    swapRoles(opts) {
      if (!this.material) return null;
      if (!this.assignment) this.assignment = defaultAssignment(this.material);
      const t = opts && typeof opts.t === 'number' ? opts.t : (this._now || this.now());
      const before = JSON.parse(JSON.stringify(this.assignment));
      const A = this.assignment.P1;
      const B = this.assignment.P2;
      const tmp = { side: A.side, partId: A.partId, instrument: A.instrument, color: A.color };
      A.side = B.side; A.partId = B.partId; A.instrument = B.instrument; A.color = B.color;
      B.side = tmp.side; B.partId = tmp.partId; B.instrument = tmp.instrument; B.color = tmp.color;
      const rec = {
        id: uid('swap'),
        atMs: this.running ? t : null,
        beat: this.running ? this.msToBeat(t) : null,
        phase: this.running ? 'run' : 'setup',
        before,
        after: JSON.parse(JSON.stringify(this.assignment))
      };
      this.swaps.push(rec);
      this.emit('swap', { swap: rec, assignment: this.assignment });
      return rec;
    }

    ownerOfPart(partId) {
      const found = Object.values(this.assignment || {}).find((p) => p.partId === partId);
      return found ? found.playerId : null;
    }

    start(config) {
      if (!this.material) throw new Error('RehearsalEngine: material not loaded');
      const cfg = Object.assign({ contractId: this.setup.contractId, shuffleEnabled: this.setup.shuffleEnabled !== false }, config || {});
      this.setup = Object.assign({}, this.setup, cfg);

      const carriedSwaps = this.swaps.slice();
      this.resetRunState();
      this.swaps = [];
      this.runId = 1;
      this.running = true;
      this.startedAt = this.now();
      this.beatMs = 60000 / this.material.bpm;
      this.halfMs = this.beatMs / 2;
      this.totalBeats = this.material.sections.length * this.material.beatsPerBar;

      let orderIds;
      if (cfg.shuffleEnabled) {
        const seed = cfg.shuffleSeed != null ? (cfg.shuffleSeed >>> 0)
          : (this.shuffle && this.shuffle.seed != null ? this.shuffle.seed : (this.setup.shuffleSeed || 20261208));
        orderIds = this.shuffleSections(seed);
        this.shuffle = { enabled: true, seed, order: orderIds };
        this.setup.shuffleSeed = seed;
      } else {
        orderIds = this.material.sections.map((s) => s.id);
        this.shuffle = { enabled: false, seed: null, order: orderIds };
      }
      this.queue = orderIds.map((id) => this.material.sections.find((s) => s.id === id));
      if (!this.assignment) this.assignment = defaultAssignment(this.material);

      this.contractId = cfg.contractId || CONTRACT.LENIENT_MISSED;
      this.contractSegments = [{ contractId: this.contractId, fromBeat: 0, toBeat: null, switchedAtMs: this.startedAt }];
      this.setupSwaps = carriedSwaps;

      this.emit('start', {
        startedAt: this.startedAt,
        beatMs: this.beatMs,
        halfMs: this.halfMs,
        queue: this.queue.map((s) => ({ id: s.id, name: s.name })),
        contractId: this.contractId,
        shuffle: this.shuffle
      });
      return this.getState();
    }

    tick(nowMs) {
      const now = typeof nowMs === 'number' ? nowMs : this.now();
      this._now = now;
      if (!this.running) return;

      this.runDemoDue(now);

      while (this.resolutions.length && this.resolutions[0].atMs <= now) {
        const r = this.resolutions.shift();
        this.resolveTrace(r.traceId, r.atMs);
      }

      while (this.gridCursor <= this.totalBeats * 2) {
        const h = this.gridCursor;
        const t = this.startedAt + h * this.halfMs;
        if (t > now) break;
        const beat = h / 2;
        this.emit('grid', { h, beat, half: h % 2, tMs: t, bar: Math.floor(beat / this.material.beatsPerBar), beatInBar: Math.round(beat % this.material.beatsPerBar) });
        if (h % 2 === 0) {
          const qi = Math.floor(beat / this.material.beatsPerBar);
          const sec = this.queue[qi];
          if (sec && Math.round(beat) % this.material.beatsPerBar === 0) {
            this.emit('section', { index: qi, sectionId: sec.id, name: sec.name, motif: sec.motif, startBeat: qi * this.material.beatsPerBar });
          }
        }
        this.gridCursor++;
      }

      if (now >= this.startedAt + this.totalBeats * this.beatMs + TAIL_MS) {
        this.finish('complete');
      }
    }

    zoneAt(x, y) {
      const hits = (this.material.zones || []).filter((z) => pointInRect({ x, y }, z.rect));
      const priority = { 'ambiguous-overlap': 0, 'drum-pad': 1, 'cymbal': 2, 'grip-band': 3, 'foot-port': 4 };
      hits.sort((a, b) => (priority[a.kind] ?? 9) - (priority[b.kind] ?? 9) || (a.rect.w * a.rect.h - b.rect.w * b.rect.h));
      return hits[0] || null;
    }

    pointerDown(input) {
      if (!this.running) return null;
      const t = typeof input.t === 'number' ? input.t : this._now || this.now();
      const x = clamp(input.x, 0, 1);
      const y = clamp(input.y, 0, 1);
      const zone = input.zoneId ? this.getZone(input.zoneId) : this.zoneAt(x, y);
      const amb = (this.material.zones || []).find((z) => z.kind === 'ambiguous-overlap');
      const ambiguous = !!(amb && pointInRect({ x, y }, amb.rect));
      const trace = {
        id: uid('tr'),
        pointerId: input.pointerId != null ? String(input.pointerId) : 'p' + this._seq++,
        zoneId: zone ? zone.id : (amb ? amb.id : null),
        x0: x, y0: y,
        samples: [{ t, x, y, p: input.pressure != null ? input.pressure : 0.5 }],
        t0: t, tEnd: null,
        ambiguous,
        contractId: this.contractId,
        state: 'active',
        classification: null,
        driftNorm: 0,
        resolutionAt: ambiguous ? t + this.halfMs : null,
        committedNoteId: null,
        noteId: null,
        consequence: null
      };
      this.traces.push(trace);
      this.emit('trace', { trace, phase: 'start' });

      if (zone && zone.kind === 'drum-pad') {
        const note = this.commitDrumNote(trace, zone, t);
        trace.noteId = note.id;
        trace.state = 'resolved';
        trace.classification = 'drum';
        return trace;
      }

      if (ambiguous) {
        if (this.contractId === CONTRACT.FORGIVE_INTERRUPT) {
          const cymZone = this.getZone('cymbal-edge');
          const note = this.startCymbalNote(trace, { strategy: 'commit-early', arbitration: 'pending', t });
          trace.committedNoteId = note.id;
          trace.noteId = note.id;
          this.scheduleResolution(trace);
        } else {
          trace.state = 'pending';
          this.scheduleResolution(trace);
        }
        return trace;
      }

      if (zone && zone.kind === 'cymbal') {
        const note = this.startCymbalNote(trace, { strategy: 'clear', arbitration: 'cymbal-clear', t });
        trace.committedNoteId = note.id;
        trace.noteId = note.id;
        trace.classification = 'cymbal-clear';
        return trace;
      }

      if (zone && zone.kind === 'grip-band') {
        trace.state = 'resolved';
        trace.classification = 'grip';
        trace.consequence = 'edge-grip';
        this.emit('trace', { trace, phase: 'resolved' });
        return trace;
      }

      // 未命中任何热区：记为普通触迹
      trace.state = 'resolved';
      trace.classification = 'none';
      return trace;
    }

    scheduleResolution(trace) {
      this.resolutions.push({ atMs: trace.resolutionAt, traceId: trace.id });
      this.resolutions.sort((a, b) => a.atMs - b.atMs);
    }

    traceForPointer(pointerId) {
      const pid = String(pointerId);
      const matches = this.traces.filter((tr) => tr.pointerId === pid);
      if (!matches.length) return null;
      // 鼠标的 pointerId 恒为 1，一次点击与随后的拖曳会共用 id；
      // 多点触控中 id 也可能在抬起后复用。优先路由到尚未结束的那一条触迹。
      const open = matches.filter((tr) => tr.state === 'active' || tr.state === 'pending');
      return open.length ? open[open.length - 1] : matches[matches.length - 1];
    }

    pointerMove(input) {
      const trace = this.traceForPointer(input.pointerId);
      if (!trace) return null;
      const t = typeof input.t === 'number' ? input.t : this._now || this.now();
      trace.samples.push({ t, x: clamp(input.x, 0, 1), y: clamp(input.y, 0, 1), p: input.pressure != null ? input.pressure : 0.5 });
      if (trace.samples.length > 400) trace.samples.splice(1, trace.samples.length - 400);
      this.emit('trace', { trace, phase: 'move' });
      return trace;
    }

    pointerUp(input) {
      const trace = this.traceForPointer(input.pointerId);
      if (!trace) return null;
      const t = typeof input.t === 'number' ? input.t : this._now || this.now();
      trace.tEnd = t;
      if (trace.state === 'pending') {
        this.resolveTrace(trace.id, t);
      }
      trace.state = 'ended';
      if (trace.noteId) {
        const note = this.notes.find((n) => n.id === trace.noteId);
        if (note && !note.interruptedAt && note.releasedAt == null) {
          this.releaseCymbalNote(note.id, t);
        }
      }
      this.emit('trace', { trace, phase: 'end' });
      return trace;
    }

    classifyTrace(trace) {
      const a = this.material.traceArbitration || {};
      const pts = [{ x: trace.x0, y: trace.y0 }].concat(trace.samples.map((s) => ({ x: s.x, y: s.y })));
      let maxD = 0;
      for (const p of pts) maxD = Math.max(maxD, dist(p, { x: trace.x0, y: trace.y0 }));
      trace.driftNorm = maxD;

      if (this.material.edgeSide === 'left') {
        const extreme = trace.x0 <= (a.gripExtremeEdgeX != null ? a.gripExtremeEdgeX : 0.045);
        const settle = maxD >= (a.cymbalSettleMinDriftNorm != null ? a.cymbalSettleMinDriftNorm : 0.022)
          || pts.some((p) => p.x >= (a.cymbalInnerX != null ? a.cymbalInnerX : 0.07));
        if (extreme && maxD <= (a.gripMaxDriftNorm != null ? a.gripMaxDriftNorm : 0.012)) return 'grip';
        if (settle) return 'cymbal';
      } else {
        const extreme = trace.x0 >= (a.gripExtremeEdgeX != null ? a.gripExtremeEdgeX : 0.955);
        const settle = maxD >= (a.cymbalSettleMinDriftNorm != null ? a.cymbalSettleMinDriftNorm : 0.022)
          || pts.some((p) => p.x <= (a.cymbalInnerX != null ? a.cymbalInnerX : 0.93));
        if (extreme && maxD <= (a.gripMaxDriftNorm != null ? a.gripMaxDriftNorm : 0.012)) return 'grip';
        if (settle) return 'cymbal';
      }
      const cym = this.getZone('cymbal-edge');
      if (cym && pointInRect({ x: trace.x0, y: trace.y0 }, cym.rect)) return 'cymbal';
      return 'unknown';
    }

    resolveTrace(traceId, forcedAt) {
      const trace = this.traces.find((tr) => tr.id === traceId);
      if (!trace || trace.state === 'resolved') return trace;
      const t = typeof forcedAt === 'number' ? forcedAt : (trace.resolutionAt || this._now || this.now());
      const cls = this.classifyTrace(trace);
      trace.classification = cls;
      trace.state = 'resolved';
      trace.resolvedAt = t;
      this.emit('trace', { trace, phase: 'resolved' });

      if (trace.committedNoteId) {
        const note = this.notes.find((n) => n.id === trace.committedNoteId);
        if (note) note.arbitration = cls;
        if (cls === 'grip') this.emit('false-attack', { trace, note });
        return trace;
      }

      if (cls === 'cymbal') {
        const note = this.startCymbalNote(trace, { strategy: 'wait-halfbeat', arbitration: 'cymbal', t: trace.resolutionAt || t });
        trace.committedNoteId = note.id;
        trace.noteId = note.id;
      } else {
        trace.consequence = cls === 'grip' ? 'rejected-grip' : 'rejected-unknown';
        this.emit('grip-resolved', { trace, classification: cls });
      }
      return trace;
    }

    commitDrumNote(trace, zone, t) {
      const partId = zone.partId || 'part-drum';
      const note = {
        id: uid('note'),
        kind: 'drum',
        partId,
        instrument: 'rain-drum',
        zoneId: zone.id,
        playerId: this.ownerOfPart(partId),
        tone: zone.tone != null ? zone.tone : 0,
        frequency: zone.frequency || 523.25,
        velocity: trace.samples[0] ? clamp(trace.samples[0].p || 0.7, 0.2, 1) : 0.7,
        strategy: 'immediate',
        contractId: trace.contractId,
        traceId: trace.id,
        arbitration: 'drum',
        t,
        beat: this.msToBeat(t),
        relMs: t - this.startedAt,
        releasedAt: null,
        interruptedAt: null
      };
      this.notes.push(note);
      this.emit('note', note);
      return note;
    }

    startCymbalNote(trace, opts) {
      const zone = this.getZone('cymbal-edge') || { partId: 'part-cymbal' };
      const partId = zone.partId || 'part-cymbal';
      const t = opts.t;
      const existing = this.activeSustain.get(partId);
      if (existing && !existing.interruptedAt && existing.releasedAt == null) {
        const intrusion = {
          id: uid('int'),
          partId,
          interruptedNoteId: existing.id,
          byTraceId: trace.id,
          byNoteId: null,
          t,
          beat: this.msToBeat(t),
          contractId: this.contractId
        };
        existing.interruptedAt = t;
        existing.interruptedByTraceId = trace.id;
        this.interruptions.push(intrusion);
        this.emit('interrupt', intrusion);
      }
      const note = {
        id: uid('note'),
        kind: 'cymbal-start',
        partId,
        instrument: 'rain-cymbal',
        zoneId: 'cymbal-edge',
        playerId: this.ownerOfPart(partId),
        tone: 0,
        frequency: null,
        velocity: 0.8,
        strategy: opts.strategy || 'clear',
        contractId: trace.contractId,
        traceId: trace.id,
        arbitration: opts.arbitration || 'pending',
        t,
        beat: this.msToBeat(t),
        relMs: t - this.startedAt,
        releasedAt: null,
        interruptedAt: null
      };
      const intr = this.interruptions.find((i) => i.byTraceId === trace.id && i.byNoteId == null);
      if (intr) intr.byNoteId = note.id;
      this.notes.push(note);
      this.activeSustain.set(partId, note);
      this.emit('note', note);
      return note;
    }

    releaseCymbalNote(noteId, t) {
      const note = this.notes.find((n) => n.id === noteId);
      if (!note) return null;
      if (this.activeSustain.get(note.partId) && this.activeSustain.get(note.partId).id === noteId) {
        this.activeSustain.delete(note.partId);
      }
      note.releasedAt = t;
      this.emit('note-release', { noteId, t, relMs: t - this.startedAt });
      return note;
    }

    footTap(input) {
      if (!this.running) return null;
      const t = input && typeof input.t === 'number' ? input.t : (this._now || this.now());
      const tap = {
        seq: this.footTaps.length + 1,
        t,
        beat: this.msToBeat(t),
        source: (input && input.source) || 'button'
      };
      this.footTaps.push(tap);
      this.emit('foot', tap);
      return tap;
    }

    /* ---------------- 自动示范脚本（与手工触迹走同一套输入与结算） ---------------- */

    buildDemoActions() {
      const m = this.material;
      const bpb = m.beatsPerBar;
      const actions = [];
      const add = (a) => actions.push(a);
      const zone = (id) => m.zones.find((z) => z.id === id);
      const amb = zone('ambiguity-edge');
      const cym = zone('cymbal-edge');
      const cy = amb.rect.y + amb.rect.h / 2;
      const extreme = m.edgeSide === 'left'
        ? { x: amb.rect.x + amb.rect.w * 0.28, y: cy }
        : { x: amb.rect.x + amb.rect.w * 0.72, y: cy };
      const inner = { x: cym.center.x, y: cym.center.y };

      add({ atBeat: 0, kind: 'contract', id: CONTRACT.LENIENT_MISSED });
      for (let k = 0; k < this.totalBeats; k++) add({ atBeat: k, kind: 'foot' });

      let drumPid = 0;
      this.queue.forEach((sec, qi) => {
        const base = qi * bpb;
        sec.cues.forEach((c) => {
          if (c.partId !== 'part-drum') return;
          const z = zone(c.zoneId);
          const pt = z.center || { x: z.rect.x + z.rect.w / 2, y: z.rect.y + z.rect.h / 2 };
          const pid = 'demo-drum-' + (drumPid++);
          add({ atBeat: base + c.beat, kind: 'pointer-down', pid, x: pt.x, y: pt.y, zoneId: c.zoneId, pressure: 0.7 });
          add({ atBeat: base + c.beat + 0.02, kind: 'pointer-up', pid });
        });
      });

      add({ atBeat: 0, kind: 'pointer-down', pid: 'demo-cym-pos0', x: inner.x, y: inner.y, zoneId: 'cymbal-edge', pressure: 0.8 });
      add({ atBeat: 4, kind: 'pointer-up', pid: 'demo-cym-pos0' });

      const settlePid = 'demo-edge-settle';
      add({ atBeat: 4, kind: 'pointer-down', pid: settlePid, x: extreme.x, y: extreme.y, zoneId: 'ambiguity-edge', pressure: 0.5 });
      add({ atBeat: 4.18, kind: 'pointer-move', pid: settlePid, x: inner.x, y: inner.y, pressure: 0.62 });
      add({ atBeat: 6, kind: 'pointer-up', pid: settlePid });

      const gripLPid = 'demo-edge-grip-lenient';
      add({ atBeat: 6, kind: 'pointer-down', pid: gripLPid, x: extreme.x, y: extreme.y, zoneId: 'ambiguity-edge', pressure: 0.32 });
      add({ atBeat: 7, kind: 'pointer-up', pid: gripLPid });

      add({ atBeat: 8, kind: 'contract', id: CONTRACT.FORGIVE_INTERRUPT });

      add({ atBeat: 8, kind: 'pointer-down', pid: 'demo-cym-pos2', x: inner.x, y: inner.y, zoneId: 'cymbal-edge', pressure: 0.8 });
      add({ atBeat: 12, kind: 'pointer-up', pid: 'demo-cym-pos2' });

      const gripIPid = 'demo-edge-grip-interrupt';
      add({ atBeat: 10, kind: 'pointer-down', pid: gripIPid, x: extreme.x, y: extreme.y, zoneId: 'ambiguity-edge', pressure: 0.32 });
      add({ atBeat: 11.5, kind: 'pointer-up', pid: gripIPid });

      add({ atBeat: 12, kind: 'pointer-down', pid: 'demo-cym-pos3', x: inner.x, y: inner.y, zoneId: 'cymbal-edge', pressure: 0.8 });
      add({ atBeat: 16, kind: 'pointer-up', pid: 'demo-cym-pos3' });

      actions.forEach((a, i) => { a._i = i; });
      actions.sort((a, b) => (a.atBeat - b.atBeat) || (a._i - b._i));
      return actions;
    }

    startDemo() {
      if (!this.running) return false;
      this.demo = { actions: this.buildDemoActions(), idx: 0 };
      this.emit('demo', { phase: 'start', total: this.demo.actions.length });
      return true;
    }

    stopDemo() {
      this.demo = null;
    }

    runDemoDue(now) {
      if (!this.demo) return;
      const d = this.demo;
      while (d.idx < d.actions.length) {
        const a = d.actions[d.idx];
        const atMs = this.startedAt + a.atBeat * this.beatMs;
        if (atMs > now) break;
        d.idx++;
        this.execDemoAction(a, atMs);
      }
      if (d.idx >= d.actions.length) {
        this.demo = null;
        this.emit('demo', { phase: 'done' });
      }
    }

    execDemoAction(a, t) {
      switch (a.kind) {
        case 'contract': this.setContract(a.id, { t }); break;
        case 'foot': this.footTap({ t, source: 'demo' }); break;
        case 'pointer-down':
          this.pointerDown({ pointerId: a.pid, x: a.x, y: a.y, pressure: a.pressure, pointerType: 'touch', zoneId: a.zoneId, t });
          break;
        case 'pointer-move': this.pointerMove({ pointerId: a.pid, x: a.x, y: a.y, pressure: a.pressure, t }); break;
        case 'pointer-up': this.pointerUp({ pointerId: a.pid, t }); break;
        default: break;
      }
    }

    /* ---------------- 脚踏拍口复核 ---------------- */

    verifyFoot() {
      const taps = this.footTaps;
      if (taps.length < 3) {
        return { verified: false, reason: 'insufficient-taps', count: taps.length, taps: taps.map((t) => ({ seq: t.seq, beat: t.beat, t: t.t })) };
      }
      const pts = taps.map((t) => ({ k: Math.round(t.beat), t: t.t }));
      const n = pts.length;
      const mk = pts.reduce((s, p) => s + p.k, 0) / n;
      const mt = pts.reduce((s, p) => s + p.t, 0) / n;
      let num = 0, den = 0;
      for (const p of pts) { num += (p.k - mk) * (p.t - mt); den += (p.k - mk) * (p.k - mk); }
      let beta, alpha;
      if (den === 0) {
        const intervals = [];
        for (let i = 1; i < taps.length; i++) intervals.push(taps[i].t - taps[i - 1].t);
        beta = median(intervals.length ? intervals : [this.beatMs]);
        alpha = taps[0].t - Math.round(taps[0].beat) * beta;
      } else {
        beta = num / den;
        alpha = mt - beta * mk;
      }
      const residuals = pts.map((p) => p.t - (alpha + beta * p.k));
      const medianAbs = median(residuals.map((r) => Math.abs(r)));
      const verified = taps.length >= 4 && medianAbs <= 200 && beta > 200 && beta < 3000;
      return {
        verified,
        count: taps.length,
        alphaMs: alpha,
        betaMs: beta,
        clockBeatMs: this.beatMs,
        tempoDiffPct: ((beta - this.beatMs) / this.beatMs) * 100,
        residuals,
        medianAbsMs: Math.round(medianAbs),
        taps: taps.map((t) => ({ seq: t.seq, beat: Number(t.beat.toFixed(3)), t: t.t })),
        gridTimeAtBeat: (b) => alpha + beta * b
      };
    }

    /* ---------------- 结算 ---------------- */

    contractAtBeat(b) {
      let id = this.contractSegments[0] ? this.contractSegments[0].contractId : CONTRACT.LENIENT_MISSED;
      for (const seg of this.contractSegments) if (seg.fromBeat <= b + 1e-6) id = seg.contractId;
      return id;
    }

    gradeOffset(absMs) {
      if (absMs <= PERFECT_MS) return 'perfect';
      if (absMs <= GOOD_MS) return 'good';
      if (absMs <= this.halfMs + 120) return 'halfbeat';
      return 'off';
    }

    rawPointsForGrade(g) {
      return g === 'perfect' ? 100 : g === 'good' ? 85 : g === 'halfbeat' ? 55 : 25;
    }

    buildCueRows() {
      const rows = [];
      this.queue.forEach((sec, qi) => {
        const base = qi * this.material.beatsPerBar;
        sec.cues.forEach((c, ci) => {
          const expectedBeat = base + c.beat;
          rows.push({
            key: sec.id + ':' + ci,
            sectionId: sec.id,
            sectionName: sec.name,
            motif: sec.motif,
            partId: c.partId,
            zoneId: c.zoneId,
            cueKind: c.kind || 'onset',
            expectedBeat,
            contractId: this.contractAtBeat(expectedBeat),
            status: 'missed',
            matchedNoteId: null,
            offsetMs: null,
            footOffsetMs: null,
            grade: null,
            rawPoints: 0,
            points: 0,
            settlement: 'unplayed'
          });
        });
      });
      return rows;
    }

    settle() {
      const rows = this.buildCueRows();
      const used = new Set();

      (this.material.parts || []).forEach((part) => {
        const partRows = rows.filter((r) => r.partId === part.id).sort((a, b) => a.expectedBeat - b.expectedBeat);
        const partNotes = this.notes.filter((n) => n.partId === part.id).sort((a, b) => a.beat - b.beat);
        for (const row of partRows) {
          let best = null, bestD = Infinity;
          for (const n of partNotes) {
            if (used.has(n.id)) continue;
            const d = Math.abs(n.beat - row.expectedBeat);
            if (d < bestD) { bestD = d; best = n; }
          }
          if (best && bestD <= MATCH_WINDOW_BEATS) {
            used.add(best.id);
            row.status = 'played';
            row.matchedNoteId = best.id;
            row.offsetMs = (best.beat - row.expectedBeat) * this.beatMs;
            row.grade = this.gradeOffset(Math.abs(row.offsetMs));
            row.rawPoints = this.rawPointsForGrade(row.grade);
            row.points = row.rawPoints;
          }
        }
      });

      const unmatchedNotes = this.notes.filter((n) => !used.has(n.id));

      // 契约调整（时钟网格口径）
      for (const row of rows) this.applyContractAdjustment(row, 'clock');

      // 脚踏网格复核口径
      const foot = this.verifyFoot();
      const footTime = foot.verified && typeof foot.gridTimeAtBeat === 'function' ? foot.gridTimeAtBeat : (b) => this.beatToMs(b);
      let footCuePoints = 0;
      for (const row of rows) {
        if (row.matchedNoteId) {
          const n = this.notes.find((x) => x.id === row.matchedNoteId);
          row.footOffsetMs = n.t - footTime(row.expectedBeat);
          const fg = this.gradeOffset(Math.abs(row.footOffsetMs));
          const fp = this.rawPointsForGrade(fg);
          const fakeRow = { contractId: row.contractId, grade: fg, footGrade: fg, status: 'played', points: fp, settlement: '' };
          this.applyContractAdjustment(fakeRow, 'foot');
          row.footGrade = fg;
          row.footPoints = fakeRow.points;
          footCuePoints += fakeRow.points;
        } else {
          const fakeRow = { contractId: row.contractId, grade: null, status: 'missed', points: 0, settlement: '' };
          this.applyContractAdjustment(fakeRow, 'foot');
          row.footPoints = fakeRow.points;
          footCuePoints += fakeRow.points;
        }
      }

      // 额外事件罚分与契约豁免
      const penaltyEvents = [];
      for (const n of unmatchedNotes) {
        const isFalseGrip = n.arbitration === 'grip';
        penaltyEvents.push({
          id: uid('pe'),
          type: isFalseGrip ? 'false-attack' : 'stray',
          noteId: n.id,
          t: n.t, beat: n.beat,
          contractId: n.contractId,
          basePenalty: isFalseGrip ? -25 : -15,
          appliedPenalty: 0,
          waived: false,
          reason: isFalseGrip ? '提前录入的音头经后半拍仲裁为握屏' : '无对应谱面拍点的额外触音'
        });
      }
      for (const intr of this.interruptions) {
        penaltyEvents.push({
          id: uid('pe'),
          type: 'interrupt',
          interruptionId: intr.id,
          t: intr.t, beat: intr.beat,
          contractId: intr.contractId,
          basePenalty: -30,
          appliedPenalty: 0,
          waived: false,
          reason: '新音头打断了同一声部持续中的雨钹长音'
        });
      }
      for (const ev of penaltyEvents) {
        const waivable = ev.type === 'false-attack' || ev.type === 'interrupt';
        if (waivable && ev.contractId === CONTRACT.FORGIVE_INTERRUPT) {
          ev.appliedPenalty = 0;
          ev.waived = true;
          ev.settlement = '契约允许误打断（罚分豁免，音头保留在回放）';
        } else {
          ev.appliedPenalty = ev.basePenalty;
          ev.settlement = '计入结算罚分';
        }
      }

      const cuePoints = rows.reduce((s, r) => s + r.points, 0);
      const penaltyPoints = penaltyEvents.reduce((s, e) => s + e.appliedPenalty, 0);
      const maxPoints = rows.length * 100;
      const totalPoints = cuePoints + penaltyPoints;
      const score100 = clamp(Math.round((totalPoints / maxPoints) * 100), 0, 100);

      const footPenaltyPoints = penaltyEvents.reduce((s, e) => s + (e.waived ? 0 : e.appliedPenalty), 0);
      const footScore100 = clamp(Math.round(((footCuePoints + footPenaltyPoints) / maxPoints) * 100), 0, 100);

      const byContract = {};
      const ensure = (id) => (byContract[id] || (byContract[id] = {
        contractId: id, cues: 0, perfect: 0, good: 0, halfbeat: 0, off: 0, missed: 0,
        cuePoints: 0, penaltyPoints: 0, score100: 0, waivedEvents: 0
      }));
      for (const r of rows) {
        const c = ensure(r.contractId);
        c.cues++;
        c.cuePoints += r.points;
        if (r.status === 'missed') c.missed++;
        else if (r.grade === 'perfect') c.perfect++;
        else if (r.grade === 'good') c.good++;
        else if (r.grade === 'halfbeat') c.halfbeat++;
        else c.off++;
      }
      for (const e of penaltyEvents) {
        const c = ensure(e.contractId);
        c.penaltyPoints += e.appliedPenalty;
        if (e.waived) c.waivedEvents++;
      }
      Object.values(byContract).forEach((c) => {
        c.score100 = clamp(Math.round(((c.cuePoints + c.penaltyPoints) / (c.cues * 100)) * 100), 0, 100);
      });

      const counts = {
        cues: rows.length,
        perfect: rows.filter((r) => r.grade === 'perfect').length,
        good: rows.filter((r) => r.grade === 'good').length,
        halfbeat: rows.filter((r) => r.grade === 'halfbeat').length,
        off: rows.filter((r) => r.grade === 'off').length,
        missed: rows.filter((r) => r.status === 'missed').length,
        matched: rows.filter((r) => r.status === 'played').length,
        stray: penaltyEvents.filter((e) => e.type === 'stray').length,
        falseAttack: penaltyEvents.filter((e) => e.type === 'false-attack').length,
        interrupt: penaltyEvents.filter((e) => e.type === 'interrupt').length,
        waivedEvents: penaltyEvents.filter((e) => e.waived).length,
        traces: this.traces.length,
        ambiguousTraces: this.traces.filter((t) => t.ambiguous).length,
        gripResolved: this.traces.filter((t) => t.classification === 'grip').length
      };

      return {
        rows,
        penaltyEvents,
        counts,
        cuePoints,
        penaltyPoints,
        maxPoints,
        totalPoints,
        score100,
        grade: letterGrade(score100),
        footScore100,
        byContract
      };
    }

    applyContractAdjustment(row, basis) {
      if (row.contractId === CONTRACT.LENIENT_MISSED) {
        const g = basis === 'foot' ? row.footGrade : row.grade;
        const status = row.status;
        if (g === 'halfbeat') {
          row.points = 85;
          row.settlement = '契约「允许漏起音」：等后半拍辨识，迟半拍入拍计为接受';
        } else if (status === 'missed') {
          row.points = 0;
          row.settlement = '契约「允许漏起音」：该起音允许缺失，不计违约';
        } else {
          row.settlement = '按实际入拍偏差结算';
        }
      } else if (row.contractId === CONTRACT.FORGIVE_INTERRUPT) {
        row.settlement = '契约「允许误打断」：触迹先发声、音头已录入；误打断罚分在事件层豁免';
      } else {
        row.settlement = '按实际入拍偏差结算';
      }
    }

    buildReport(reason, finishedAt, foot, scoring) {
      const m = this.material;
      const tracks = (m.parts || []).map((p) => {
        const notes = this.notes.filter((n) => n.partId === p.id);
        return {
          partId: p.id,
          name: p.name,
          instrument: p.instrument,
          color: p.color,
          playerId: this.ownerOfPart(p.id),
          events: notes.map((n) => n.kind === 'drum' ? {
            type: 'drum',
            noteId: n.id,
            relMs: Math.round(n.relMs),
            zoneId: n.zoneId,
            tone: n.tone,
            frequency: n.frequency,
            velocity: Number(n.velocity.toFixed(2)),
            contractId: n.contractId
          } : {
            type: 'cymbal',
            noteId: n.id,
            relMs: Math.round(n.relMs),
            strategy: n.strategy,
            arbitration: n.arbitration,
            contractId: n.contractId,
            releasedRel: n.releasedAt != null ? Math.round(n.releasedAt - this.startedAt) : null,
            interruptedRel: n.interruptedAt != null ? Math.round(n.interruptedAt - this.startedAt) : null
          })
        };
      });

      return {
        schema: 'rain-rehearsal.report/v1',
        title: TITLE,
        boothTitle: BOOTH_TITLE,
        reportId: uid('RR'),
        reason,
        createdAt: new Date().toISOString(),
        material: {
          materialKey: m.materialKey,
          id: m.id,
          version: m.version,
          name: m.name,
          edgeSide: m.edgeSide,
          bpm: m.bpm,
          beatMs: Math.round(this.beatMs * 1000) / 1000,
          halfBeatMs: Math.round(this.halfMs * 1000) / 1000,
          fingerprint: this.materialFingerprint()
        },
        config: {
          contractId: this.contractId,
          shuffle: this.shuffle,
          assignment: JSON.parse(JSON.stringify(this.assignment))
        },
        startedAtMs: this.startedAt,
        finishedAtMs: finishedAt,
        durationMs: Math.round(finishedAt - this.startedAt),
        sectionOrder: this.queue.map((s) => ({ id: s.id, name: s.name, motif: s.motif })),
        swaps: this.swaps,
        setupSwaps: this.setupSwaps,
        contractSegments: this.contractSegments.map((s) => ({
          contractId: s.contractId,
          fromBeat: Number(s.fromBeat.toFixed(3)),
          toBeat: s.toBeat == null ? null : Number(s.toBeat.toFixed(3)),
          switchedAtMs: s.switchedAtMs
        })),
        contractSwitches: this.contractSwitches,
        footVerification: foot,
        scoring,
        tracks,
        notes: this.notes.map((n) => ({
          id: n.id, kind: n.kind, partId: n.partId, playerId: n.playerId, zoneId: n.zoneId,
          strategy: n.strategy, arbitration: n.arbitration, contractId: n.contractId,
          t: n.t, beat: Number(n.beat.toFixed(3)), relMs: Math.round(n.relMs),
          tone: n.tone, frequency: n.frequency,
          releasedAt: n.releasedAt, interruptedAt: n.interruptedAt, traceId: n.traceId
        })),
        traces: this.traces.map((t) => ({
          id: t.id, pointerId: t.pointerId, zoneId: t.zoneId, ambiguous: t.ambiguous,
          contractId: t.contractId, classification: t.classification, consequence: t.consequence,
          driftNorm: Number(t.driftNorm.toFixed(4)),
          x0: Number(t.x0.toFixed(4)), y0: Number(t.y0.toFixed(4)),
          t0: t.t0, tEnd: t.tEnd, resolvedAt: t.resolvedAt,
          committedNoteId: t.committedNoteId, noteId: t.noteId,
          sampleCount: t.samples.length
        })),
        interruptions: this.interruptions
      };
    }

    finish(reason) {
      if (!this.running) return this.report;
      const t = this.now();
      this.running = false;
      this.finished = true;
      this.demo = null;
      for (const note of this.activeSustain.values()) {
        if (!note.interruptedAt && note.releasedAt == null) {
          note.releasedAt = t;
          this.emit('note-release', { noteId: note.id, t, relMs: t - this.startedAt });
        }
      }
      this.activeSustain.clear();
      const foot = this.sanitizeFoot(this.verifyFoot());
      const scoring = this.settle();
      this.report = this.buildReport(reason || 'manual', t, foot, scoring);
      this.emit('finish', { report: this.report });
      return this.report;
    }

    sanitizeFoot(foot) {
      const out = Object.assign({}, foot);
      delete out.gridTimeAtBeat;
      return out;
    }

    reverifyFoot() {
      const foot = this.verifyFoot();
      if (this.report) this.report.footVerification = this.sanitizeFoot(foot);
      return foot;
    }

    getReport() { return this.report; }

    getState() {
      return {
        running: this.running,
        finished: this.finished,
        contractId: this.contractId,
        assignment: this.assignment ? JSON.parse(JSON.stringify(this.assignment)) : null,
        shuffle: this.shuffle ? JSON.parse(JSON.stringify(this.shuffle)) : null,
        queue: this.queue.map((s) => ({ id: s.id, name: s.name })),
        beatMs: this.beatMs,
        halfMs: this.halfMs,
        totalBeats: this.totalBeats,
        notes: this.notes.length,
        traces: this.traces.length,
        footTaps: this.footTaps.length,
        report: this.report
      };
    }
  }

  function letterGrade(score) {
    if (score >= 90) return 'S';
    if (score >= 80) return 'A';
    if (score >= 65) return 'B';
    if (score >= 50) return 'C';
    return 'D';
  }

  return {
    TITLE,
    BOOTH_TITLE,
    CONTRACT,
    RehearsalEngine,
    mulberry32,
    fnv1a,
    stableStringify,
    defaultAssignment,
    letterGrade
  };
});
