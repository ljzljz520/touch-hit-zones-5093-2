/* 雨点合奏的触屏排练 —— 浏览器应用装配（DOM / 指针 / 视图 / 回放 / 交付） */
(function () {
  'use strict';
  const E = window.RainEngine;
  const TITLE = E.TITLE;
  const MATERIAL_KEYS = ['rain-hotzones.v1', 'rain-hotzones.v2'];
  const REPORT_KEY = 'rain-rehearsal:lastReport';
  const SETTINGS_KEY = 'rain-rehearsal:settings';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const params = new URLSearchParams(location.search);
  const isEmbed = params.get('embed') === '1';
  if (isEmbed) document.body.classList.add('embed');

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveSettings(patch) {
    const s = Object.assign(loadSettings(), patch);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }

  /* ---------------- 材料装载（fetch 优先，内嵌镜像兜底 file://） ---------------- */
  async function loadMaterials() {
    const byKey = Object.assign({}, window.RAIN_MATERIALS || {});
    await Promise.all(MATERIAL_KEYS.map(async (key) => {
      try {
        const res = await fetch('materials/' + key + '.json', { cache: 'no-cache' });
        if (res.ok) byKey[key] = await res.json();
      } catch (e) { /* 使用内嵌镜像 */ }
    }));
    return byKey;
  }

  const materials = {};
  let selectedKey = params.get('material') || loadSettings().materialKey || 'rain-hotzones.v1';
  let currentContract = E.CONTRACT.LENIENT_MISSED;
  let currentSeed = (loadSettings().shuffleSeed || 20261208) >>> 0;

  const engine = new E.RehearsalEngine({ now: () => performance.now() });
  const audio = new window.RainAudio();
  let takeState = 'idle';
  let lastReport = null;

  /* ---------------- Toast / 读回 / 朗读 ---------------- */
  function showToast(message, kind, ms) {
    const box = $('#toast-container');
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' t-' + kind : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms || 3200);
  }

  function speakTitle() {
    try {
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(TITLE);
      u.lang = 'zh-CN'; u.rate = 0.95; u.pitch = 1.05;
      const voices = speechSynthesis.getVoices().filter((v) => /zh|Chinese|中文/i.test(v.lang + v.name));
      if (voices.length) u.voice = voices[0];
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function flashReadback() {
    const card = $('#readback-card');
    $('#readback-text').textContent = TITLE;
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    speakTitle();
    showToast('调换人后读回：' + TITLE, 'amber');
  }

  /* ---------------- 视图切换 ---------------- */
  function showView(name) {
    ['setup', 'run', 'result'].forEach((v) => {
      $('#view-' + v).classList.toggle('hidden', v !== name);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 准备页渲染 ---------------- */
  function contractById(id) {
    return (engine.material && engine.material.contracts || []).find((c) => c.id === id);
  }
  function partName(partId) {
    const p = engine.material.parts.find((x) => x.id === partId);
    return p ? p.name : partId;
  }
  function playerName(pid) {
    const a = engine.assignment && engine.assignment[pid];
    return a ? a.name : pid;
  }

  function renderMaterialOptions() {
    const wrap = $('#material-options');
    wrap.innerHTML = '';
    MATERIAL_KEYS.forEach((key) => {
      const m = materials[key];
      if (!m) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'material-option' + (key === selectedKey ? ' selected' : '');
      btn.dataset.testid = 'material-option-' + key.replace(/\./g, '-');
      btn.dataset.materialKey = key;
      btn.setAttribute('aria-pressed', key === selectedKey ? 'true' : 'false');
      btn.innerHTML =
        '<div class="mo-name"><span class="mo-tag">' + esc(m.shortName) + '</span>' + esc(m.name) + '</div>' +
        '<div class="mo-key">' + esc(m.materialKey) + ' · v' + esc(m.version) + ' · ' + m.bpm + ' BPM · 共触在' + (m.edgeSide === 'left' ? '左缘' : '右缘') + '</div>' +
        '<div class="mo-desc">' + esc(m.description) + '</div>';
      btn.addEventListener('click', () => selectMaterial(key, true));
      wrap.appendChild(btn);
    });
    const refLink = $('a.link-row');
    if (refLink) refLink.href = '../reference/index.html?material=' + encodeURIComponent(selectedKey);
    $('#material-badge').textContent = materials[selectedKey]
      ? materials[selectedKey].shortName + ' · ' + selectedKey + ' · 指纹 ' + engine.materialFingerprint()
      : '材料缺失';
  }

  function selectMaterial(key, userAction) {
    if (!materials[key]) return;
    selectedKey = key;
    engine.setMaterial(materials[key]);
    currentContract = loadSettings().contractId || E.CONTRACT.LENIENT_MISSED;
    engine.setContract(currentContract);
    const seed = currentSeed;
    engine.previewShuffle(seed);
    saveSettings({ materialKey: key });
    renderMaterialOptions();
    renderContractOptions();
    renderAssignment();
    renderQueuePreview();
    buildStage();
    syncContractUI(currentContract);
    $('#bpm-label').textContent = engine.material.bpm + ' BPM';
    if (userAction) showToast('已选用对照材料：' + materials[key].name, 'cyan');
  }

  function renderContractOptions() {
    const wrap = $('#contract-options');
    wrap.innerHTML = '';
    engine.material.contracts.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'contract-option' + (c.id === currentContract ? ' selected-c' : '');
      btn.dataset.contract = c.id;
      btn.dataset.testid = 'setup-contract-' + c.id;
      btn.setAttribute('aria-pressed', c.id === currentContract ? 'true' : 'false');
      btn.innerHTML =
        '<div class="co-head">' + esc(c.label) + '<span class="co-strategy">' + esc(c.short) + '</span></div>' +
        '<div class="co-rule">' + esc(c.rule) + '</div>';
      btn.addEventListener('click', () => {
        currentContract = c.id;
        engine.setContract(c.id);
        saveSettings({ contractId: c.id });
        renderContractOptions();
        syncContractUI(c.id);
      });
      wrap.appendChild(btn);
    });
  }

  function syncContractUI(id) {
    currentContract = id;
    $$('.seg-btn').forEach((b) => b.setAttribute('aria-selected', b.dataset.contract === id ? 'true' : 'false'));
    $$('.contract-option').forEach((b) => b.classList.toggle('selected-c', b.dataset.contract === id));
    const c = contractById(id);
    $('#contract-rule').textContent = c ? c.label + '：' + c.rule : '';
    $('#run-hint').textContent = c ? '当前契约「' + c.label + '」——' + c.errorTolerated + '；合奏中途切换会按拍点分段结算。' : '';
  }

  function renderAssignment() {
    const wrap = $('#role-assignment');
    wrap.innerHTML = '';
    ['P1', 'P2'].forEach((pid) => {
      const a = engine.assignment[pid];
      const part = engine.material.parts.find((p) => p.id === a.partId);
      const row = document.createElement('div');
      row.className = 'assign-row';
      row.dataset.testid = 'assign-row-' + pid;
      row.innerHTML =
        '<div class="player-avatar" style="background:' + esc(a.color) + '">' + esc(a.name.slice(-1)) + '</div>' +
        '<div class="assign-main"><div class="p-name">' + esc(a.name) + '（' + pid + '）</div>' +
        '<div class="p-role">' + (a.side === 'left' ? '左手位 · 左台' : '右手位 · 右台') + ' · 负责 ' + esc(part ? part.name : a.partId) + '</div></div>' +
        '<span class="assign-part" style="color:' + esc(a.color) + ';background:' + esc(a.color) + '22;border:1px solid ' + esc(a.color) + '66">' +
        (a.instrument === 'rain-cymbal' ? '雨钹' : '雨滴鼓') + '</span>';
      wrap.appendChild(row);
    });
    renderPlayerLanes();
  }

  function renderQueuePreview() {
    const wrap = $('#queue-preview');
    const shuffleOn = $('#shuffle-toggle').checked;
    const orderIds = shuffleOn ? (engine.shuffle ? engine.shuffle.order : engine.material.sections.map((s) => s.id))
      : engine.material.sections.map((s) => s.id);
    wrap.innerHTML = '';
    orderIds.forEach((id, i) => {
      const sec = engine.material.sections.find((s) => s.id === id);
      const chip = document.createElement('div');
      chip.className = 'queue-chip';
      chip.dataset.testid = 'queue-chip-' + i;
      chip.innerHTML = '<span class="q-pos">' + (i + 1) + '</span>' +
        '<span><span class="q-name">' + esc(sec.name) + '</span> <span class="q-motif">' + esc(sec.motif) + '</span></span>' +
        '<span class="q-motif">' + (i === 0 ? '先出场' : '第 ' + (i + 1) + ' 段') + '</span>';
      wrap.appendChild(chip);
    });
    $('#shuffle-seed').textContent = 'seed: ' + (shuffleOn ? engine.setup.shuffleSeed : 'off');
  }

  /* ---------------- 舞台热区构建 ---------------- */
  const DROPLET_SVG = '<svg class="droplet-svg" viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1C12 1 2 15 2 22a10 10 0 0 0 20 0C22 15 12 1 12 1z" fill="currentColor"/><ellipse cx="9" cy="21" rx="2.4" ry="3.4" fill="rgba(255,255,255,.55)"/></svg>';

  function answerText(z) {
    const a = z.answer || {};
    if (z.kind === 'drum-pad') return [a.instrument, a.gesture, a.referenceOnset].filter(Boolean).join(' · ');
    if (z.kind === 'cymbal') return [a.instrument, a.referenceOnset, '后半拍判据：' + a.resolution].filter(Boolean).join('｜');
    if (z.kind === 'grip-band') return [a.gesture, '判据：' + a.resolution].filter(Boolean).join('｜');
    if (z.kind === 'ambiguous-overlap') return a.dilemma + '（检查点 ' + a.checkpointMs + 'ms）';
    if (z.kind === 'foot-port') return [a.purpose, a.use].filter(Boolean).join(' · ');
    return '';
  }

  function buildStage() {
    const stage = $('#stage');
    stage.innerHTML = '';
    // 装饰雨丝
    for (let i = 0; i < 16; i++) {
      const s = document.createElement('span');
      s.className = 'rain-streak';
      s.style.left = (Math.random() * 100).toFixed(2) + '%';
      s.style.height = (18 + Math.random() * 46).toFixed(0) + 'px';
      s.style.animationDuration = (0.7 + Math.random() * 1.1).toFixed(2) + 's';
      s.style.animationDelay = (-Math.random() * 2).toFixed(2) + 's';
      stage.appendChild(s);
    }

    engine.material.zones.forEach((z) => {
      if (z.kind === 'foot-port') return; // 脚踏拍口是控件位，不在舞台内重复
      const el = document.createElement('div');
      el.className = 'zone zone-' + z.kind + (z.id === 'cymbal-edge' ? ' cymbal-zone' : '') + (z.id === 'ambiguity-edge' ? ' ambiguity-overlay' : '') + (z.kind === 'drum-pad' ? ' drum-pad' : '');
      el.dataset.zone = z.id;
      el.dataset.zoneEl = z.id;
      el.style.left = (z.rect.x * 100) + '%';
      el.style.top = (z.rect.y * 100) + '%';
      el.style.width = (z.rect.w * 100) + '%';
      el.style.height = (z.rect.h * 100) + '%';
      if (z.side) el.dataset.side = z.side;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', z.label);

      if (z.kind === 'cymbal') {
        el.innerHTML = '<span class="cymbal-cap" aria-hidden="true"></span>' +
          '<span data-zone-label>' + esc(z.label) + '</span>' +
          '<span class="answer-tag" data-answer>' + esc(answerText(z)) + '</span>';
      } else if (z.kind === 'drum-pad') {
        el.innerHTML = DROPLET_SVG +
          '<span data-zone-label>' + esc(z.label) + '</span>' +
          '<span class="answer-tag" data-answer>' + esc(answerText(z)) + '</span>';
      } else if (z.kind === 'grip-band') {
        el.innerHTML = '<span class="grip-grip-icon" aria-hidden="true">▮</span>' +
          '<span data-zone-label>' + esc(z.label) + '</span>' +
          '<span class="answer-tag" data-answer>' + esc(answerText(z)) + '</span>';
      } else if (z.kind === 'ambiguous-overlap') {
        el.innerHTML = '<span data-zone-label>共触区<br>前半拍相同</span>' +
          '<span class="answer-tag" data-answer>' + esc(answerText(z)) + '</span>';
      } else {
        el.innerHTML = '<span data-zone-label>' + esc(z.label) + '</span>' +
          '<span class="answer-tag" data-answer>' + esc(answerText(z)) + '</span>';
      }
      stage.appendChild(el);
    });
  }

  /* ---------------- 指针路由（真实 Pointer Events，支持多点） ---------------- */
  function stagePoint(e) {
    const r = $('#stage').getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  $('#stage').addEventListener('pointerdown', (e) => {
    if (!engine.running) return;
    const zoneEl = e.target.closest('[data-zone]');
    const p = stagePoint(e);
    audio.ensure();
    engine.pointerDown({
      pointerId: e.pointerId,
      x: p.x, y: p.y,
      pressure: e.pressure && e.pressure > 0 ? e.pressure : 0.5,
      pointerType: e.pointerType || 'mouse',
      zoneId: zoneEl ? zoneEl.dataset.zone : undefined
    });
    try { e.preventDefault(); } catch (err) {}
  });

  window.addEventListener('pointermove', (e) => {
    if (!engine.running) return;
    const p = stagePoint(e);
    engine.pointerMove({ pointerId: e.pointerId, x: p.x, y: p.y, pressure: e.pressure || 0.5 });
  }, { passive: true });

  function endPointer(e) {
    if (!engine.running) return;
    engine.pointerUp({ pointerId: e.pointerId });
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  $('#stage').addEventListener('contextmenu', (e) => e.preventDefault());

  /* ---------------- 玩家泳道 ---------------- */
  function renderPlayerLanes() {
    const wrap = $('#player-lanes');
    if (!engine.assignment) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = '';
    ['P1', 'P2'].forEach((pid) => {
      const a = engine.assignment[pid];
      const lane = document.createElement('div');
      lane.className = 'player-lane';
      lane.dataset.playerLane = pid;
      lane.style.setProperty('--lane-color', a.color);
      lane.dataset.testid = 'player-lane-' + pid;
      lane.innerHTML =
        '<div class="pl-avatar" style="background:' + esc(a.color) + '">' + esc(a.name.slice(-1)) + '</div>' +
        '<div class="pl-info"><div class="pl-name">' + esc(a.name) + ' · ' + (a.side === 'left' ? '左手位' : '右手位') + '</div>' +
        '<div class="pl-role">' + esc(partName(a.partId)) + '（' + (a.instrument === 'rain-cymbal' ? '按住持续发声' : '点按发声') + '）</div></div>' +
        '<div class="pl-activity" data-activity></div>';
      wrap.appendChild(lane);
    });
  }

  function flashLane(pid, text) {
    const lane = $('[data-player-lane="' + pid + '"]');
    if (!lane) return;
    lane.classList.add('flash');
    const act = $('[data-activity]', lane);
    if (act) act.textContent = text;
    clearTimeout(lane._flashTimer);
    lane._flashTimer = setTimeout(() => lane.classList.remove('flash'), 420);
  }

  function flashZone(zoneId) {
    const el = $('[data-zone-el="' + zoneId + '"]');
    if (!el) return;
    el.classList.add('active');
    clearTimeout(el._hitTimer);
    el._hitTimer = setTimeout(() => { if (!el._held) el.classList.remove('active'); }, 240);
  }

  /* ---------------- 引擎事件 → 声音 / UI ---------------- */
  engine.on('start', () => {
    showView('run');
    renderPlayerLanes();
    renderSectionProgress();
    syncContractUI(engine.contractId);
    $('#foot-count').textContent = '0';
    $('#cue-section-name').textContent = '第 1 段';
    $('#cue-motif').textContent = '';
    $('#cue-progress-fill').style.width = '0%';
    $$('.beat-dot').forEach((d) => d.classList.remove('on', 'accent'));
    setTraceReadout('待命：在虚线共触区落下触迹，前半拍将挂起辨识。', 'idle');
  });

  engine.on('grid', (g) => {
    if (g.h % 2 === 0) {
      const dots = $$('.beat-dot');
      dots.forEach((d) => d.classList.toggle('on', Number(d.dataset.beat) === g.beatInBar));
      const cur = dots[g.beatInBar];
      if (cur) cur.classList.toggle('accent', g.beatInBar === 0);
      if ($('#metro-toggle').getAttribute('aria-pressed') === 'true') audio.playMetro(g.beatInBar === 0);
    }
    const pct = Math.min(100, (g.beat / engine.totalBeats) * 100);
    $('#cue-progress-fill').style.width = pct + '%';
  });

  engine.on('section', (s) => {
    $$('.sec-chip').forEach((chip, i) => {
      chip.classList.toggle('active', i === s.index);
      chip.classList.toggle('done', i < s.index);
    });
    $('#cue-section-name').textContent = '第 ' + (s.index + 1) + ' 段 · ' + s.name;
    $('#cue-motif').textContent = s.motif;
  });

  engine.on('note', (n) => {
    if (n.kind === 'drum') {
      audio.playDrum({ frequency: n.frequency, velocity: n.velocity });
      flashZone(n.zoneId);
      flashLane(n.playerId, '雨滴鼓 音头');
    } else {
      audio.startCymbal(n.id, { velocity: n.velocity });
      flashZone('cymbal-edge');
      flashLane(n.playerId, n.strategy === 'commit-early' ? '雨钹 提前音头' : '雨钹 音头');
    }
  });

  engine.on('note-release', (ev) => audio.releaseCymbal(ev.noteId));
  engine.on('interrupt', (intr) => {
    audio.interruptCymbal(intr.interruptedNoteId);
    showToast('误打断：新音头切断了' + partName('part-cymbal') + '持续中的长音（第 ' + intr.beat.toFixed(2) + ' 拍）', 'rose', 4200);
  });

  engine.on('foot', (tap) => {
    audio.playFootTap();
    $('#foot-count').textContent = String(tap.seq);
    const pad = $('#foot-port-btn');
    pad.classList.add('pressed');
    setTimeout(() => pad.classList.remove('pressed'), 120);
  });

  engine.on('contract', (c) => {
    syncContractUI(c.contractId);
    if (engine.running) {
      const ct = contractById(c.contractId);
      showToast('合奏中途切换契约 →「' + (ct ? ct.label : c.contractId) + '」，自第 ' + c.beat.toFixed(2) + ' 拍起分段结算',
        c.contractId === E.CONTRACT.FORGIVE_INTERRUPT ? 'rose' : 'teal', 4200);
    }
  });

  engine.on('swap', () => {
    renderAssignment();
    flashReadback();
  });

  engine.on('trace', (ev) => {
    const t = ev.trace;
    const el = $('[data-zone-el="' + t.zoneId + '"]');
    if (ev.phase === 'start') {
      if (el) { el.classList.add('active'); el._held = t.ambiguous || t.zoneId === 'cymbal-edge' || t.zoneId === 'grip-edge'; }
      if (t.ambiguous) {
        const strategy = engine.contractId === E.CONTRACT.FORGIVE_INTERRUPT ? '已按「先奏后辨」立即录入音头' : '按「先辨后奏」挂起，等待后半拍';
        setTraceReadout('共触区触迹 ' + t.id.slice(-4) + '：两种触迹前半拍相同……' + strategy + '（后半拍 ' + Math.round(engine.halfMs) + 'ms 后仲裁）', 'pending', t.resolutionAt);
      }
      return;
    }
    if (ev.phase === 'end') {
      if (el) { el._held = false; setTimeout(() => el.classList.remove('active'), 120); }
      return;
    }
    if (ev.phase === 'resolved' && t.ambiguous) {
      if (t.classification === 'grip') {
        if (t.committedNoteId) {
          setTraceReadout('后半拍仲裁：握屏长按。提前发声的雨钹音头已录入、无法抽回；若它切断了长音即记为误打断（本契约豁免罚分，回放保留）。', 'warn');
        } else {
          setTraceReadout('后半拍仲裁：握屏（停在最外缘、漂移 ' + (t.driftNorm * 100).toFixed(1) + '% 屏宽）→ 不进入两声部。', 'grip');
        }
      } else if (t.classification === 'cymbal') {
        setTraceReadout('后半拍仲裁：雨钹（半拍内收漂移 ' + (t.driftNorm * 100).toFixed(1) + '%）→ 迟半拍录入音头，重拍已过，契约计为接受。', 'cymbal');
      } else {
        setTraceReadout('后半拍仲裁：未确定手势（' + t.classification + '），按契约保守处理。', 'pending');
      }
    }
  });

  engine.on('false-attack', () => {
    setTraceReadout('仲裁结果为握屏，但早期音头留在已录声部中——这正是“提前发声无法抽回音头”的结算证据。', 'warn');
  });

  engine.on('demo', (d) => {
    const btn = $('#auto-demo-btn');
    if (d.phase === 'start') { btn.textContent = '✦ 自动示范进行中…'; btn.disabled = true; }
    if (d.phase === 'done') { btn.textContent = '✦ 自动示范全程（真实触迹脚本）'; btn.disabled = false; }
  });

  engine.on('finish', ({ report }) => {
    lastReport = report;
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(report)); } catch (e) {}
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ source: 'rain-rehearsal', kind: 'report', report }, '*'); } catch (e) {}
    }
    renderResult(report);
    showView('result');
    showToast('全程走完，结算完成：' + report.scoring.score100 + ' 分（' + report.scoring.grade + '）', 'teal', 4200);
  });

  function setTraceReadout(text, kind, pendingUntil) {
    const box = $('#trace-readout');
    $('#trace-readout-text').textContent = text;
    box.className = 'trace-readout' + (kind && kind !== 'idle' ? ' ' + kind : '');
    box._pendingUntil = pendingUntil || null;
    box._baseText = text;
  }

  /* rAF：驱动引擎时钟 + 辨识倒计时 */
  function frame() {
    const now = performance.now();
    engine.tick(now);
    const box = $('#trace-readout');
    if (engine.running && box && box._pendingUntil) {
      const remain = box._pendingUntil - now;
      if (remain > 0 && box._baseText) {
        $('#trace-readout-text').textContent = box._baseText + ' 倒计时 ' + Math.ceil(remain / 16) + ' 帧 / ' + Math.round(remain) + 'ms';
      } else { box._pendingUntil = null; }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------------- 合奏页控件 ---------------- */
  function renderSectionProgress() {
    const wrap = $('#section-progress');
    wrap.innerHTML = '';
    engine.queue.forEach((s, i) => {
      const chip = document.createElement('span');
      chip.className = 'sec-chip' + (i === 0 ? ' active' : '');
      chip.dataset.testid = 'section-chip-' + i;
      chip.textContent = (i + 1) + ' ' + s.name;
      wrap.appendChild(chip);
    });
  }

  $('#contract-lenient').addEventListener('click', () => engine.setContract(E.CONTRACT.LENIENT_MISSED));
  $('#contract-interrupt').addEventListener('click', () => engine.setContract(E.CONTRACT.FORGIVE_INTERRUPT));

  $('#metro-toggle').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = '节拍器：' + (on ? '开' : '关');
    audio.setMetronome(on);
  });
  $('#rain-toggle').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = '雨声床：' + (on ? '开' : '关');
    audio.ensure(); audio.setRainBed(on);
  });
  $('#foot-port-btn').addEventListener('click', () => { audio.ensure(); engine.footTap({ source: 'button' }); });
  $('#finish-btn').addEventListener('click', () => engine.finish('manual'));

  $('#hide-answers-toggle').addEventListener('change', (e) => {
    document.body.classList.toggle('answers-hidden', e.target.checked);
    saveSettings({ hideAnswers: e.target.checked ? '1' : '0' });
    showToast(e.target.checked ? '已隐去触屏热区中的参照答案，可前往游戏界面试映台检验' : '已显示热区参照答案', 'cyan');
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.code === 'KeyF' && engine.running && !e.repeat) { audio.ensure(); engine.footTap({ source: 'keyboard' }); }
    if (/^Digit[123]$/.test(e.code) && engine.running && !e.repeat) {
      const idx = Number(e.code.slice(-1)) - 1;
      const z = engine.getZone('droplet-' + (idx + 1));
      if (!z || !z.center) return;
      const pid = 'key-drum-' + e.code + '-' + Date.now();
      const t = performance.now();
      engine.pointerDown({ pointerId: pid, x: z.center.x, y: z.center.y, zoneId: z.id, pressure: 0.75, pointerType: 'keyboard', t });
      engine.pointerUp({ pointerId: pid, t: t + 12 });
    }
  });

  /* ---------------- 准备页控件 ---------------- */
  $('#swap-roles-btn').addEventListener('click', () => engine.swapRoles());
  $('#read-aloud-btn').addEventListener('click', speakTitle);

  $('#shuffle-now').addEventListener('click', () => {
    currentSeed = (Math.floor(Math.random() * 999999999) + 1) >>> 0;
    engine.setShuffleEnabled(true);
    $('#shuffle-toggle').checked = true;
    engine.previewShuffle(currentSeed);
    saveSettings({ shuffleSeed: currentSeed });
    renderQueuePreview();
    showToast('已打乱段落出现顺序，seed=' + currentSeed, 'cyan');
  });
  $('#shuffle-toggle').addEventListener('change', (e) => {
    engine.setShuffleEnabled(e.target.checked);
    if (e.target.checked) engine.previewShuffle(currentSeed);
    renderQueuePreview();
  });

  function beginRun(withDemo) {
    audio.ensure();
    const shuffleOn = $('#shuffle-toggle').checked;
    engine.setShuffleEnabled(shuffleOn);
    engine.start({
      contractId: currentContract,
      shuffleEnabled: shuffleOn,
      shuffleSeed: currentSeed
    });
    if (withDemo) engine.startDemo();
  }
  $('#start-btn').addEventListener('click', () => beginRun(false));
  $('#auto-demo-btn').addEventListener('click', () => beginRun(true));

  /* ---------------- 结算渲染 ---------------- */
  const GRADE_COLOR = { S: '#34d399', A: '#38bdf8', B: '#fbbf24', C: '#fb923c', D: '#fb7185' };

  function animateScore(target) {
    const el = $('#score-value');
    const t0 = performance.now();
    const dur = 900;
    function step(t) {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = String(Math.round(target * eased));
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function renderResult(report) {
    const sc = report.scoring;
    const C = 2 * Math.PI * 52;
    const fg = $('#score-ring-fg');
    fg.style.strokeDasharray = String(C);
    fg.style.strokeDashoffset = String(C * (1 - sc.score100 / 100));
    fg.style.stroke = GRADE_COLOR[sc.grade] || '#38bdf8';
    $('#grade-badge').textContent = sc.grade + ' 级';
    $('#grade-badge').style.color = GRADE_COLOR[sc.grade] || '#fbbf24';
    animateScore(sc.score100);

    $('#result-meta').innerHTML =
      '材料：<b>' + esc(report.material.name) + '</b>（' + esc(report.material.materialKey) + '，指纹 ' + esc(report.material.fingerprint) + '）<br>' +
      report.material.bpm + ' BPM · 全程 ' + (report.durationMs / 1000).toFixed(1) + 's · 调换分工 ' +
      (report.swaps.length + report.setupSwaps.length) + ' 次 · 契约切换 ' + report.contractSwitches.length + ' 次 · 出场种子 ' +
      (report.config.shuffle && report.config.shuffle.seed != null ? report.config.shuffle.seed : '顺序');

    // 契约分段
    const cb = $('#contract-breakdown');
    cb.innerHTML = '';
    const labels = {};
    engine.material.contracts.forEach((c) => { labels[c.id] = c.label; });
    const rangeBy = {};
    report.contractSegments.forEach((s) => {
      (rangeBy[s.contractId] = rangeBy[s.contractId] || []).push('第 ' + s.fromBeat.toFixed(1) + ' 拍起' + (s.toBeat != null ? ' → ' + s.toBeat.toFixed(1) : ' → 结束'));
    });
    Object.values(sc.byContract).forEach((c) => {
      const color = c.contractId === E.CONTRACT.FORGIVE_INTERRUPT ? 'var(--rose)' : 'var(--teal)';
      const row = document.createElement('div');
      row.className = 'cb-row';
      row.dataset.testid = 'contract-row-' + c.contractId;
      row.innerHTML =
        '<div class="cb-head"><span class="cb-name">' + esc(labels[c.contractId] || c.contractId) + '</span>' +
        '<span class="cb-range">' + esc((rangeBy[c.contractId] || []).join('；')) + '</span>' +
        '<span class="cb-score" style="color:' + color + '">' + c.score100 + '</span></div>' +
        '<div class="cb-bar"><span style="width:' + c.score100 + '%;background:' + color + '"></span></div>' +
        '<div class="cb-counts">' +
        '<span class="tag">谱面拍点 ' + c.cues + '</span><span class="tag">完美 ' + c.perfect + '</span><span class="tag">良好 ' + c.good + '</span>' +
        '<span class="tag">半拍偏差 ' + c.halfbeat + '</span><span class="tag">漏拍 ' + c.missed + '</span>' +
        '<span class="tag">罚分 ' + c.penaltyPoints + '</span>' + (c.waivedEvents ? '<span class="tag" style="color:#c4b5fd">豁免误打断 ×' + c.waivedEvents + '</span>' : '') +
        '</div>';
      cb.appendChild(row);
    });

    // 计数
    const counts = [
      ['perfect', sc.counts.perfect, '完美入拍', 'cc-perfect'],
      ['good', sc.counts.good, '良好', 'cc-good'],
      ['halfbeat', sc.counts.halfbeat, '迟/早半拍', 'cc-half'],
      ['missed', sc.counts.missed, '漏起音', 'cc-missed'],
      ['false', sc.counts.falseAttack, '误触音头', 'cc-false'],
      ['interrupt', sc.counts.interrupt, '误打断', 'cc-interrupt'],
      ['waived', sc.counts.waivedEvents, '契约豁免', 'cc-waived'],
      ['foot', sc.footScore100, '脚踏复核分', 'cc-foot']
    ];
    $('#score-counts').innerHTML = counts.map(([id, num, label, cls]) =>
      '<div class="count-chip ' + cls + '" data-testid="count-' + id + '"><div class="cc-num">' + num + '</div><div class="cc-label">' + label + '</div></div>').join('');

    // 时间线
    const tl = $('#cue-timeline');
    tl.innerHTML = '';
    sc.rows.forEach((r) => {
      const zone = engine.getZone(r.zoneId);
      const badge = rowBadge(r);
      const el = document.createElement('div');
      el.className = 'tl-row';
      el.dataset.testid = 'timeline-row-' + r.key.replace(':', '-');
      el.innerHTML =
        '<div class="tl-section">' + esc(r.sectionName) + '<br>拍 ' + r.expectedBeat.toFixed(1) + '</div>' +
        '<div class="tl-main"><div class="tl-cue">' + esc(partName(r.partId)) + ' · ' + esc(zone ? zone.label : r.zoneId) + '</div>' +
        '<div class="tl-settle">' + esc(r.settlement) + (r.offsetMs != null ? '；时钟偏差 ' + (r.offsetMs >= 0 ? '+' : '') + Math.round(r.offsetMs) + 'ms' : '') +
        (r.footOffsetMs != null ? '；脚踏网格偏差 ' + (r.footOffsetMs >= 0 ? '+' : '') + Math.round(r.footOffsetMs) + 'ms' : '') + '</div></div>' +
        '<span class="tl-badge ' + badge.cls + '">' + badge.text + '</span>';
      tl.appendChild(el);
    });

    // 仲裁记录
    const log = $('#trace-log');
    const ambTraces = report.traces.filter((t) => t.ambiguous);
    if (!ambTraces.length) {
      log.innerHTML = '<p class="panel-note">本次没有经过共触区的触迹。在虚线共触区（握屏带 × 雨钹重叠处）落下长按即可复现前半拍相同的两种触迹。</p>';
    } else {
      log.innerHTML = '';
      ambTraces.forEach((t) => {
        const cls = t.classification || 'pending';
        const clsLabel = { grip: '握屏', cymbal: '雨钹', unknown: '未确定', pending: '辨识中' }[cls] || cls;
        const row = document.createElement('div');
        row.className = 'tl-trace';
        row.dataset.testid = 'trace-row-' + t.id.slice(-6);
        row.innerHTML =
          '<div class="tt-head"><span class="tt-class tt-' + cls + '">' + clsLabel + '</span>' +
          '<b>共触区触迹 ' + esc(t.id.slice(-4)) + '</b>' +
          '<span class="tt-meta">契约：' + esc(contractLabel(t.contractId)) + ' · 漂移 ' + (t.driftNorm * 100).toFixed(1) + '% 屏宽 · ' +
          (t.sampleCount) + ' 采样</span></div>' +
          '<div class="tt-meta" style="margin-top:5px">' + esc(t.consequence || (t.committedNoteId ? '早期音头已录入声部' : '挂起等待后半拍')) + '</div>';
        log.appendChild(row);
      });
    }

    renderFootCard(report);
    renderTakeLanes(report);
    resetTakeTransport();
  }

  function contractLabel(id) {
    const c = (engine.material.contracts || []).find((x) => x.id === id);
    return c ? c.label : id;
  }

  function rowBadge(r) {
    if (r.status === 'missed') return { cls: 'badge-missed', text: r.contractId === E.CONTRACT.LENIENT_MISSED ? '允许漏起' : '漏起音' };
    const map = {
      perfect: ['badge-perfect', '完美 ' + Math.round(Math.abs(r.offsetMs)) + 'ms'],
      good: ['badge-good', '良好 ' + Math.round(Math.abs(r.offsetMs)) + 'ms'],
      halfbeat: ['badge-halfbeat', (r.offsetMs >= 0 ? '迟' : '早') + '半拍'],
      off: ['badge-off', '偏差']
    };
    const b = map[r.grade] || ['badge-off', r.grade];
    return { cls: b[0], text: b[1] };
  }

  function renderFootCard(report) {
    const f = report.footVerification;
    const box = $('#foot-summary');
    if (!f || f.count < 3) {
      box.innerHTML = '<div class="foot-status"><span class="foot-pill foot-no">脚踏拍点不足（' + (f ? f.count : 0) + '）</span></div>' +
        '<p class="panel-note">合奏中用屏幕脚踏拍口或 F 键每拍踩下（建议 ≥4 拍），即可回归出真正的入拍网格。本次结算沿用节拍器网格。</p>';
      return;
    }
    box.innerHTML =
      '<div class="foot-status"><span class="foot-pill ' + (f.verified ? 'foot-ok' : 'foot-no') + '">' +
      (f.verified ? '✓ 脚踏网格复核成立 · ' + f.count + ' 拍' : '拍点离散偏大 · 仅供参考 · ' + f.count + ' 拍') + '</span></div>' +
      '<div class="foot-stats">' +
      '<div class="foot-stat"><b>' + f.count + '</b><span>脚踏拍点</span></div>' +
      '<div class="foot-stat"><b>' + Math.round(f.betaMs) + 'ms</b><span>回归拍长（节拍器 ' + Math.round(f.clockBeatMs) + 'ms）</span></div>' +
      '<div class="foot-stat"><b>' + f.medianAbsMs + 'ms</b><span>拍点中位残差</span></div>' +
      '<div class="foot-stat"><b>' + (f.tempoDiffPct >= 0 ? '+' : '') + f.tempoDiffPct.toFixed(1) + '%</b><span>与节拍器速度差</span></div>' +
      '</div>' +
      '<div class="foot-score-line">时钟网格结算 <b>' + report.scoring.score100 + '</b> 分 → 脚踏真拍复核 <b style="color:#a5f3fc">' + report.scoring.footScore100 + '</b> 分</div>';
  }

  $('#reverify-foot-btn').addEventListener('click', () => {
    if (!lastReport) return;
    const foot = engine.reverifyFoot();
    lastReport.footVerification = foot;
    lastReport.scoring.footScore100 = engine.settle().footScore100;
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(lastReport)); } catch (e) {}
    renderFootCard(lastReport);
    showToast(foot.verified ? '已用脚踏拍点重新回归复核真正入拍点' : '脚踏拍点仍不足或离散过大', foot.verified ? 'teal' : 'rose');
  });

  /* ---------------- 观众端两声部回放 ---------------- */
  function renderTakeLanes(report) {
    const wrap = $('#take-lanes');
    wrap.innerHTML = '';
    report.tracks.forEach((tr) => {
      const drums = tr.events.filter((e) => e.type === 'drum').length;
      const cyms = tr.events.filter((e) => e.type === 'cymbal').length;
      const pname = report.config.assignment[tr.playerId] ? report.config.assignment[tr.playerId].name : tr.playerId;
      const lane = document.createElement('div');
      lane.className = 'take-lane';
      lane.dataset.testid = 'take-lane-' + tr.partId;
      lane.style.setProperty('--lane-color', tr.color);
      const bars = Array.from({ length: 26 }, (_, i) => {
        const h = 5 + Math.round((Math.sin(i * 1.7 + tr.events.length) * 0.5 + 0.5) * 18 + ((i * 7) % 5));
        return '<i style="height:' + h + 'px;background:' + tr.color + '"></i>';
      }).join('');
      lane.innerHTML =
        '<span class="take-color" style="background:' + tr.color + '"></span>' +
        '<div><div class="take-name">' + esc(tr.name) + ' · ' + esc(pname) + '</div>' +
        '<div class="take-meta">录制事件：雨滴 ' + drums + ' · 雨钹 ' + cyms + '（含已录入音头）</div></div>' +
        '<span class="take-wave" aria-hidden="true">' + bars + '</span>' +
        '<button type="button" class="take-mute" data-part="' + tr.partId + '" data-testid="mute-' + tr.partId + '" aria-pressed="false">静音</button>';
      wrap.appendChild(lane);
    });
    $$('.take-mute').forEach((btn) => {
      btn.addEventListener('click', () => {
        const muted = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(muted));
        btn.textContent = muted ? '取消静音' : '静音';
        audio.setPartMuted(btn.dataset.part, muted);
      });
    });
  }

  function resetTakeTransport() {
    takeState = 'idle';
    $('#take-play-btn').textContent = '▶ 播放两声部';
    $('#take-progress-fill').style.width = '0%';
    $('#take-time').textContent = '0.0s';
    audio.stopTake();
  }

  $('#take-play-btn').addEventListener('click', () => {
    if (!lastReport) return;
    if (takeState === 'playing') {
      audio.pauseTake(); takeState = 'paused';
      $('#take-play-btn').textContent = '▶ 继续';
      return;
    }
    if (takeState === 'paused') {
      audio.resumeTake(); takeState = 'playing';
      $('#take-play-btn').textContent = '⏸ 暂停';
      return;
    }
    audio.ensure();
    audio.playTake(lastReport, {
      onProgress: (ratio, pos) => {
        $('#take-progress-fill').style.width = (ratio * 100).toFixed(1) + '%';
        $('#take-time').textContent = (pos / 1000).toFixed(1) + 's';
      },
      onEnd: () => {
        takeState = 'ended';
        $('#take-play-btn').textContent = '▶ 重新播放';
        $('#take-progress-fill').style.width = '100%';
      }
    });
    takeState = 'playing';
    $('#take-play-btn').textContent = '⏸ 暂停';
  });
  $('#take-stop-btn').addEventListener('click', resetTakeTransport);

  /* ---------------- 报告导出 / 再来一轮 ---------------- */
  $('#export-report-btn').addEventListener('click', () => {
    if (!lastReport) return;
    const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '雨点合奏的触屏排练-结算报告-' + lastReport.reportId + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('结算报告 JSON 已导出，内含所用材料指纹与全部触迹', 'cyan');
  });

  $('#again-btn').addEventListener('click', () => beginRun(false));
  $('#swap-rerun-btn').addEventListener('click', () => {
    engine.swapRoles();
    currentSeed = (Math.floor(Math.random() * 999999999) + 1) >>> 0;
    engine.previewShuffle(currentSeed);
    $('#shuffle-toggle').checked = true;
    renderQueuePreview();
    beginRun(true);
  });

  /* ---------------- 隐去答案初始化 ----------------
     URL 上的 hideAnswers 是本次打开的明确指令（试映台内嵌窗据此控制），
     优先于本机持久化设置；仅当 URL 未带该参数时才回退到已保存偏好。 */
  const hideSaved = loadSettings().hideAnswers;
  const urlHide = params.get('hideAnswers');
  const hideOn = urlHide !== null ? urlHide === '1' : hideSaved === '1';
  if (urlHide !== null && hideSaved !== (hideOn ? '1' : '0')) {
    saveSettings({ hideAnswers: hideOn ? '1' : '0' });
  }
  $('#hide-answers-toggle').checked = hideOn;
  document.body.classList.toggle('answers-hidden', hideOn);

  /* ---------------- 启动 ---------------- */
  async function init() {
    const loaded = await loadMaterials();
    Object.assign(materials, loaded);
    if (!materials[selectedKey]) selectedKey = MATERIAL_KEYS[0];
    engine.setMaterial(materials[selectedKey]);
    currentContract = loadSettings().contractId || E.CONTRACT.LENIENT_MISSED;
    engine.setContract(currentContract);
    engine.previewShuffle(currentSeed);
    renderMaterialOptions();
    renderContractOptions();
    renderAssignment();
    renderQueuePreview();
    buildStage();
    syncContractUI(currentContract);
    $('#bpm-label').textContent = engine.material.bpm + ' BPM';
    if (params.get('autodemo') === '1') setTimeout(() => beginRun(true), 400);
  }
  init();

  /* ---------------- 对外检验 API（试映台 / 自动化） ---------------- */
  window.RainRehearsal = {
    TITLE,
    engine,
    audio,
    materials,
    start: (withDemo) => beginRun(!!withDemo),
    footTap: () => { audio.ensure(); return engine.footTap({ source: 'api' }); },
    setContract: (id) => engine.setContract(id),
    swap: () => engine.swapRoles(),
    shuffle: (seed) => { currentSeed = seed >>> 0; engine.previewShuffle(currentSeed); renderQueuePreview(); return engine.shuffle.order; },
    selectMaterial: (key) => selectMaterial(key, false),
    finish: () => engine.finish('api'),
    getReport: () => engine.getReport(),
    speakTitle
  };
})();
