/* 触屏热区对照件 —— SVG 地图、明细表、v1/v2 几何对照 */
(function () {
  'use strict';
  const E = window.RainEngine;
  const KEYS = ['rain-hotzones.v1', 'rain-hotzones.v2'];
  const W = 1280, H = 720;
  const params = new URLSearchParams(location.search);

  const materials = Object.assign({}, window.RAIN_MATERIALS || {});
  let currentKey = KEYS.includes(params.get('material')) ? params.get('material') : 'rain-hotzones.v1';
  let showAnswers = params.get('hideAnswers') !== '1';
  let showOverlap = true;
  let showCompare = false;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg) {
    const box = $('#toast-container');
    const el = document.createElement('div');
    el.className = 'cmp-toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function rectPx(r) { return { x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H }; }
  function fmtRect(r) { return 'x' + r.x.toFixed(3) + ' y' + r.y.toFixed(3) + ' w' + r.w.toFixed(3) + ' h' + r.h.toFixed(3); }

  const KIND_STYLE = {
    'grip-band': { fill: 'rgba(148,163,184,0.14)', stroke: '#94a3b8', dash: null },
    'cymbal': { fill: 'url(#cymbalGrad)', stroke: '#fbbf24', dash: null },
    'drum-pad': { fill: 'rgba(56,189,248,0.22)', stroke: '#38bdf8', dash: null },
    'ambiguous-overlap': { fill: 'rgba(251,191,36,0.20)', stroke: '#fbbf24', dash: '10 7' },
    'foot-port': { fill: 'rgba(52,211,153,0.18)', stroke: '#34d399', dash: '4 5' }
  };

  function svgEl(name, attrs, text) {
    const el = document.createElementNS(SVG_NS, name);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    if (text != null) el.textContent = text;
    return el;
  }

  function buildSvg(m, other) {
    const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': m.name + '热区地图' });
    const defs = svgEl('defs');
    defs.innerHTML =
      '<linearGradient id="screenBg" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#0a1830"/><stop offset="1" stop-color="#0c1f3d"/></linearGradient>' +
      '<radialGradient id="cymbalGrad" cx="42%" cy="38%" r="75%">' +
      '<stop offset="0" stop-color="#fff7d6"/><stop offset=".2" stop-color="#fde68a"/><stop offset=".45" stop-color="#fbbf24"/><stop offset=".75" stop-color="#d97706"/><stop offset="1" stop-color="#92400e"/></radialGradient>';
    svg.appendChild(defs);

    svg.appendChild(svgEl('rect', { x: 6, y: 6, width: W - 12, height: H - 12, rx: 28, class: 'screen-frame' }));
    svg.appendChild(svgEl('text', { x: 34, y: 44, class: 'map-title-text' }, m.materialKey + ' · ' + m.name + '（设计稿 ' + W + '×' + H + '）'));

    // 对照材料叠加（虚线紫框）
    if (showCompare && other) {
      other.zones.forEach((z) => {
        const p = rectPx(z.rect);
        svg.appendChild(svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 14, class: 'compare-rect' }));
        svg.appendChild(svgEl('text', {
          x: Math.min(W - 150, Math.max(10, p.x + 6)), y: Math.max(18, p.y - 6), class: 'compare-label'
        }, '对照 ' + other.shortName + ' · ' + z.id));
      });
    }

    m.zones.forEach((z) => {
      const p = rectPx(z.rect);
      const st = KIND_STYLE[z.kind] || { fill: 'rgba(148,163,184,.15)', stroke: '#94a3b8' };
      const isAmb = z.kind === 'ambiguous-overlap';
      const g = svgEl('g', { 'data-zone': z.id });
      const rect = svgEl('rect', {
        x: p.x, y: p.y, width: p.w, height: p.h, rx: z.kind === 'cymbal' ? Math.min(p.w, p.h) / 2 : 16,
        class: 'zone-rect' + (isAmb && !showOverlap ? ' dimmed' : ''),
        fill: st.fill, stroke: st.stroke, 'stroke-width': isAmb ? 3 : 2
      });
      if (st.dash) rect.setAttribute('stroke-dasharray', st.dash);
      g.appendChild(rect);

      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      const narrow = p.w < 90;
      if (narrow) {
        const label = svgEl('text', { x: cx, y: cy, class: 'zone-label', 'text-anchor': 'middle', transform: 'rotate(-90 ' + cx + ' ' + cy + ')' }, z.label);
        g.appendChild(label);
      } else {
        const label = svgEl('text', { x: cx, y: cy - (z.kind === 'cymbal' ? 6 : 10), class: 'zone-label', 'text-anchor': 'middle' }, z.label);
        g.appendChild(label);
        const idText = svgEl('text', { x: cx, y: cy + 16, class: 'zone-id-text', 'text-anchor': 'middle' }, z.id);
        g.appendChild(idText);
      }
      if (showAnswers && z.answer && z.answer.referenceOnset && !narrow) {
        const ans = svgEl('text', { x: cx, y: p.y + p.h - 12, class: 'zone-sublabel', 'text-anchor': 'middle' }, '参照：' + z.answer.referenceOnset);
        g.appendChild(ans);
      }
      svg.appendChild(g);
    });

    // 脚注：共触 dilemma
    const amb = m.zones.find((z) => z.kind === 'ambiguous-overlap');
    if (amb) {
      const p = rectPx(amb.rect);
      svg.appendChild(svgEl('text', { x: W - 34, y: H - 26, 'text-anchor': 'end', class: 'zone-sublabel' },
        '共触区检查点：后半拍 ' + Math.round(m.halfBeatMs || m.bpm / 2 * 1000 / m.bpm) + 'ms 仲裁'));
    }
    return svg;
  }

  function renderTabs() {
    const wrap = $('#material-tabs');
    wrap.innerHTML = '';
    KEYS.forEach((key) => {
      const m = materials[key];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mat-tab' + (key === currentKey ? ' active' : '');
      b.dataset.testid = 'material-tab-' + key.replace('.', '-');
      b.textContent = m ? m.shortName : key;
      b.addEventListener('click', () => { currentKey = key; syncUrl(); renderAll(); });
      wrap.appendChild(b);
    });
  }

  function renderMap() {
    const m = materials[currentKey];
    const otherKey = KEYS.find((k) => k !== currentKey);
    const other = showCompare ? materials[otherKey] : null;
    const wrap = $('#svg-wrap');
    wrap.innerHTML = '';
    wrap.appendChild(buildSvg(m, other));

    const legend = $('#legend');
    legend.innerHTML = [
      ['雨钹热区', '#fbbf24'], ['雨滴鼓热区', '#38bdf8'], ['握屏边缘带', '#94a3b8'],
      ['共触区（前半拍相同）', '#fbbf24'], ['脚踏拍口', '#34d399'],
      ...(showCompare ? [['叠加对照：' + other.shortName, '#a78bfa']] : [])
    ].map(([name, color], i) => {
      const dash = i === 3 ? 'border-style:dashed;' : (i === 5 ? 'border:2px dashed #a78bfa;background:transparent;' : 'background:' + color + ';');
      return '<span class="legend-item"><span class="legend-swatch" style="' + dash + (i < 5 && i !== 3 ? 'background:' + color : '') + '"></span>' + esc(name) + '</span>';
    }).join('');

    $('#map-foot').innerHTML = '当前材料：<b>' + esc(m.materialKey) + '</b>（' + esc(m.name) + '），BPM ' + m.bpm +
      '，每拍 ' + (60000 / m.bpm).toFixed(1) + 'ms、后半拍 ' + (30000 / m.bpm).toFixed(1) + 'ms；共触位于' + (m.edgeSide === 'left' ? '左缘' : '右缘') + '。' +
      (showCompare ? '紫色虚线为另一份材料 ' + esc(other.materialKey) + ' 的同名热区几何。' : '');
    $('#open-in-rehearsal').href = '../rain-rehearsal/index.html?material=' + encodeURIComponent(currentKey);
  }

  function answerHtml(z) {
    const a = z.answer || {};
    const parts = [];
    if (a.gesture) parts.push('触迹：' + a.gesture);
    if (a.traceFirstHalf) parts.push('前半拍：' + a.traceFirstHalf);
    if (a.resolution) parts.push('后半拍判据：' + a.resolution);
    if (a.instrument) parts.push('参照声部：' + a.instrument);
    if (a.referenceOnset) parts.push('参照答案：' + a.referenceOnset);
    if (a.dilemma) parts.push('两难：' + a.dilemma);
    if (a.purpose) parts.push('用途：' + a.purpose + '；' + a.use);
    return '<span class="answer-text">' + parts.map(esc).join('<br>') + '</span>' +
      '<span class="answer-hidden-note">（参照答案已隐去）</span>';
  }

  function renderTable() {
    const m = materials[currentKey];
    const tb = $('#zone-tbody');
    tb.innerHTML = '';
    m.zones.forEach((z) => {
      const tr = document.createElement('tr');
      tr.dataset.testid = 'zone-row-' + z.id;
      tr.innerHTML =
        '<td><div class="zt-name">' + esc(z.label) + '</div><div class="zt-id">' + esc(z.id) + '</div></td>' +
        '<td class="zt-rect">' + fmtRect(z.rect) + (z.side ? '<br>side=' + z.side : '') + '</td>' +
        '<td>' + esc(z.kind === 'ambiguous-overlap' ? '重叠区：' + (z.overlapOf || []).join(' × ') :
          (z.answer && (z.answer.traceFirstHalf || z.answer.resolution) ? '见参照答案列的触迹与判据' : '—')) + '</td>' +
        '<td class="answer-col">' + answerHtml(z) + '</td>';
      tb.appendChild(tr);
    });
    document.body.classList.toggle('answers-hidden', !showAnswers);
  }

  function renderDiff() {
    const v1 = materials['rain-hotzones.v1'];
    const v2 = materials['rain-hotzones.v2'];
    const wrap = $('#diff-table');
    wrap.innerHTML = '';

    const top = document.createElement('div');
    top.className = 'diff-row';
    top.innerHTML =
      '<div class="diff-cell diff-zone">材料级差异<code>material</code></div>' +
      '<div class="diff-cell dv"><b>v1 右缘共触</b><br>bpm=' + v1.bpm + '；edgeSide=' + v1.edgeSide + '；version=' + v1.version + '</div>' +
      '<div class="diff-cell dv2"><b>v2 左缘共触</b><br>bpm=' + v2.bpm + '；edgeSide=' + v2.edgeSide + '；version=' + v2.version + '</div>';
    wrap.appendChild(top);

    const ids = v1.zones.map((z) => z.id);
    ids.forEach((id) => {
      const a = v1.zones.find((z) => z.id === id);
      const b = v2.zones.find((z) => z.id === id);
      if (!b) return;
      const changes = [];
      ['x', 'y', 'w', 'h'].forEach((k) => {
        if (Math.abs(a.rect[k] - b.rect[k]) > 1e-6) changes.push(k);
      });
      if (a.side !== b.side) changes.push('side');
      const changedHtml = changes.length
        ? '<span class="changed">变化字段：' + changes.join(', ') + '</span>'
        : '<span class="same">几何一致</span>';
      const row = document.createElement('div');
      row.className = 'diff-row';
      row.dataset.testid = 'diff-row-' + id;
      row.innerHTML =
        '<div class="diff-cell diff-zone">' + esc(a.label) + '<code>' + id + '</code>' + changedHtml + '</div>' +
        '<div class="diff-cell dv">' + fmtRect(a.rect) + (a.side ? '<br>side=' + a.side : '') + '</div>' +
        '<div class="diff-cell dv2">' + fmtRect(b.rect) + (b.side ? '<br>side=' + b.side : '') + '</div>';
      wrap.appendChild(row);
    });
  }

  function renderProvenance() {
    const wrap = $('#prov-cards');
    wrap.innerHTML = '';
    KEYS.forEach((key) => {
      const m = materials[key];
      const hash = E.fnv1a(E.stableStringify(m));
      const card = document.createElement('div');
      card.className = 'prov-card';
      card.dataset.testid = 'prov-card-' + key;
      card.innerHTML =
        '<h3>' + esc(m.name) + '</h3>' +
        '文件：<code>rain-rehearsal/materials/' + key + '.json</code><br>' +
        '版本：' + esc(m.version) + ' ｜ BPM：' + m.bpm + ' ｜ 热区数：' + m.zones.length + ' ｜ 段落：' + m.sections.length + '<br>' +
        '指纹：<span class="prov-hash">' + hash + '</span><br>' +
        '<a class="btn btn-primary btn-small" href="../rain-rehearsal/index.html?material=' + encodeURIComponent(key) + '">用这份材料进入排练</a> ' +
        '<a class="btn btn-ghost btn-small" href="../index.html#check">回试映台核验</a>';
      wrap.appendChild(card);
    });
  }

  function syncUrl() {
    const u = new URL(location.href);
    u.searchParams.set('material', currentKey);
    history.replaceState(null, '', u.toString());
  }

  function renderAll() {
    renderTabs();
    renderMap();
    renderTable();
    renderDiff();
    renderProvenance();
  }

  $('#toggle-answers').addEventListener('change', (e) => { showAnswers = e.target.checked; renderTable(); renderMap(); });
  $('#toggle-overlap').addEventListener('change', (e) => { showOverlap = e.target.checked; renderMap(); });
  $('#toggle-compare').addEventListener('change', (e) => { showCompare = e.target.checked; renderMap(); toast(showCompare ? '已叠加另一份材料的同名热区虚线对照' : '已关闭材料叠加对照'); });

  // 拉取 JSON 覆盖内嵌镜像（http 环境下保证与磁盘文件一致）
  (async function init() {
    await Promise.all(KEYS.map(async (key) => {
      try {
        const res = await fetch('../rain-rehearsal/materials/' + key + '.json', { cache: 'no-cache' });
        if (res.ok) materials[key] = await res.json();
      } catch (e) {}
    }));
    if (!materials[currentKey]) currentKey = KEYS[0];
    $('#toggle-answers').checked = showAnswers;
    renderAll();
  })();
})();
