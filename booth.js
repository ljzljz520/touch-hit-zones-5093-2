/* 游戏界面试映台 —— 条目登记、报告核验、材料指纹对照、内嵌试映窗 */
(function () {
  'use strict';
  const E = window.RainEngine;
  const REPORT_KEY = 'rain-rehearsal:lastReport';
  const MATERIAL_KEYS = ['rain-hotzones.v1', 'rain-hotzones.v2'];

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const materials = {};
  let currentReport = null;

  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'booth-toast';
    if (kind === 'rose') el.style.borderLeftColor = '#fb7185';
    if (kind === 'amber') el.style.borderLeftColor = '#fbbf24';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 3600);
  }

  async function loadMaterials() {
    const byKey = Object.assign({}, window.RAIN_MATERIALS || {});
    await Promise.all(MATERIAL_KEYS.map(async (key) => {
      try {
        const res = await fetch('rain-rehearsal/materials/' + key + '.json', { cache: 'no-cache' });
        if (res.ok) byKey[key] = await res.json();
      } catch (e) { /* 内嵌镜像兜底 */ }
    }));
    Object.assign(materials, byKey);
  }

  function fingerprintOf(m) {
    return E && E.fnv1a && E.stableStringify ? E.fnv1a(E.stableStringify(m)) : null;
  }

  function gradeColor(g) {
    return { S: '#34d399', A: '#38bdf8', B: '#fbbf24', C: '#fb923c', D: '#fb7185' }[g] || '#38bdf8';
  }

  function renderMaterialList() {
    const wrap = $('#booth-material-list');
    const usedKey = currentReport && currentReport.material ? currentReport.material.materialKey : null;
    wrap.innerHTML = '';
    MATERIAL_KEYS.forEach((key) => {
      const m = materials[key];
      if (!m) return;
      const hash = fingerprintOf(m);
      const isUsed = usedKey === key;
      let flag = '<span class="mc-flag idle">未被最近报告使用</span>';
      if (isUsed) {
        const repHash = currentReport.material.fingerprint;
        const match = hash === repHash;
        flag = '<span class="mc-flag ' + (match ? 'match' : 'mismatch') + '">' +
          (match ? '✓ 报告所用材料 · 指纹一致' : '⚠ 报告指纹与当前文件不一致') + '</span>';
      }
      const item = document.createElement('div');
      item.className = 'mc-item';
      item.dataset.testid = 'material-check-' + key;
      item.innerHTML =
        '<div><div class="mc-name">' + esc(m.name) + '</div>' +
        '<div class="mc-key">' + esc(m.materialKey) + ' · v' + esc(m.version) + ' · ' + m.bpm + ' BPM · 共触' + (m.edgeSide === 'left' ? '左缘' : '右缘') + '</div></div>' +
        flag +
        '<div class="mc-hash">指纹 fnv1a=' + esc(hash) + (isUsed ? ' ｜ 报告记录=' + esc(currentReport.material.fingerprint) : '') + '</div>';
      wrap.appendChild(item);
    });
  }

  function renderReport(report, sourceLabel) {
    currentReport = report;
    renderMaterialList();
    const box = $('#booth-report-detail');
    if (!report || report.schema !== 'rain-rehearsal.report/v1') {
      box.innerHTML = '<p class="empty-hint">报告格式无法识别。</p>';
      return;
    }
    const sc = report.scoring || {};
    const foot = report.footVerification || {};
    const mat = report.material || {};
    const matchMat = materials[mat.materialKey];
    const hashOk = matchMat ? fingerprintOf(matchMat) === mat.fingerprint : null;
    const swapCount = (report.swaps || []).length + (report.setupSwaps || []).length;
    const seed = report.config && report.config.shuffle ? report.config.shuffle.seed : null;
    const contractLabels = { 'allow-missed-onset': '允许漏起音', 'allow-wrong-interrupt': '允许误打断' };
    const contractPills = (report.contractSegments || []).map((s) =>
      '<span class="rd-pill ' + (s.contractId === 'allow-wrong-interrupt' ? 'warn' : 'ok') + '">' +
      esc(contractLabels[s.contractId] || s.contractId) + ' · 第' + s.fromBeat.toFixed(1) + '拍起</span>').join('');

    box.innerHTML =
      '<div class="rd-head" data-testid="booth-report-head">' +
      '<span class="rd-title">读回：' + esc(report.title || '雨点合奏的触屏排练') + '</span>' +
      '<span class="rd-grade" style="background:' + gradeColor(sc.grade) + '22;color:' + gradeColor(sc.grade) + ';border:1px solid ' + gradeColor(sc.grade) + '66">' + esc(sc.grade || '–') + ' 级</span>' +
      '<span class="rd-score" style="color:' + gradeColor(sc.grade) + '">' + (sc.score100 != null ? sc.score100 : '–') + '</span>' +
      '</div>' +
      '<div class="rd-pill-row">' + contractPills +
      '<span class="rd-pill">脚踏复核分 ' + (sc.footScore100 != null ? sc.footScore100 : '–') + '</span>' +
      '<span class="rd-pill ' + (foot.verified ? 'ok' : 'warn') + '">脚踏' + (foot.verified ? '已复核' : '未充分复核') + ' · ' + (foot.count || 0) + ' 拍</span>' +
      '</div>' +
      '<div class="rd-grid">' +
      '<div class="rd-stat"><b>' + esc(mat.name || '—') + '</b><span>所用对照材料</span></div>' +
      '<div class="rd-stat"><b>' + esc(mat.materialKey || '—') + ' / ' + esc(mat.version || '—') + '</b><span>材料版本</span></div>' +
      '<div class="rd-stat"><b>' + esc(mat.fingerprint || '—') + '</b><span>材料指纹（fnv1a）</span></div>' +
      '<div class="rd-stat"><b>' + (report.durationMs ? (report.durationMs / 1000).toFixed(1) + 's' : '—') + '</b><span>全程时长</span></div>' +
      '<div class="rd-stat"><b>' + swapCount + ' 次</b><span>调换左右手 / 分工</span></div>' +
      '<div class="rd-stat"><b>seed=' + (seed == null ? '顺序' : seed) + '</b><span>出场打乱种子</span></div>' +
      '</div>' +
      '<div class="rd-checkline" data-testid="booth-material-checkline">' +
      '材料核验：' + (hashOk === true ? '<span class="ok-text">✓ 报告使用的 ' + esc(mat.materialKey) + ' 与当前对照件文件指纹完全一致，交付材料可回看。</span>'
        : hashOk === false ? '<span class="bad-text">⚠ 报告材料指纹与当前文件不一致，可能材料已更新；请以报告指纹为准回看历史材料。</span>'
        : '<span>对照件文件尚未装载（通过 HTTP 打开本台可自动核验）；报告记录指纹为 ' + esc(mat.fingerprint) + '。</span>') +
      (sourceLabel ? '<br>报告来源：' + esc(sourceLabel) : '') +
      '</div>' +
      '<div class="rd-pill-row">' +
      '<span class="rd-pill">完美 ' + ((sc.counts || {}).perfect || 0) + '</span>' +
      '<span class="rd-pill">良好 ' + ((sc.counts || {}).good || 0) + '</span>' +
      '<span class="rd-pill">半拍 ' + ((sc.counts || {}).halfbeat || 0) + '</span>' +
      '<span class="rd-pill">漏拍 ' + ((sc.counts || {}).missed || 0) + '</span>' +
      '<span class="rd-pill warn">误触 ' + ((sc.counts || {}).falseAttack || 0) + '</span>' +
      '<span class="rd-pill warn">误打断 ' + ((sc.counts || {}).interrupt || 0) + '</span>' +
      '<span class="rd-pill ok">契约豁免 ' + ((sc.counts || {}).waivedEvents || 0) + '</span>' +
      '</div>';
  }

  function readStoredReport() {
    try {
      const raw = localStorage.getItem(REPORT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  $('#booth-refresh-report').addEventListener('click', () => {
    const r = readStoredReport();
    if (r) { renderReport(r, '本机 localStorage 自动留存'); toast('已读取最近一次排练报告'); }
    else { toast('本机还没有排练报告，请先完成一次排练结算', 'amber'); }
  });

  $('#booth-clear-report').addEventListener('click', () => {
    try { localStorage.removeItem(REPORT_KEY); } catch (e) {}
    currentReport = null;
    $('#booth-report-detail').innerHTML = '<p class="empty-hint" data-testid="booth-report-empty">本机报告记录已清除。完成新的排练结算后会自动重新留存。</p>';
    renderMaterialList();
    toast('已清除本机排练报告记录');
  });

  $('#booth-import-report').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const r = JSON.parse(String(reader.result));
        if (r.schema !== 'rain-rehearsal.report/v1') throw new Error('bad schema');
        renderReport(r, '导入文件：' + file.name);
        try { localStorage.setItem(REPORT_KEY, JSON.stringify(r)); } catch (err) {}
        toast('报告已导入并核验：' + (r.scoring ? r.scoring.score100 + ' 分' : ''), 'teal');
      } catch (err) {
        toast('报告文件无法识别，请选择排练导出的 JSON', 'rose');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // 内嵌试映窗回传
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.source === 'rain-rehearsal' && d.kind === 'report' && d.report) {
      renderReport(d.report, '内嵌试映窗实时回传');
      toast('内嵌试映窗完成结算，报告已回传核验台', 'teal');
    }
  });

  // 内嵌窗口
  const iframeFrame = $('#iframe-frame');
  function openIframe() {
    const hide = $('#iframe-hide-answers').checked ? '1' : '0';
    const src = 'rain-rehearsal/index.html?embed=1&hideAnswers=' + hide;
    let iframe = $('#booth-iframe', iframeFrame);
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'booth-iframe';
      iframe.dataset.testid = 'booth-iframe';
      iframe.title = '雨点合奏的触屏排练（试映台内嵌）';
      iframeFrame.innerHTML = '';
      iframeFrame.appendChild(iframe);
    }
    iframe.src = src;
    $('#iframe-newtab').href = 'rain-rehearsal/index.html' + (hide === '1' ? '?hideAnswers=1' : '');
    toast('已在试映台内打开排练' + (hide === '1' ? '（热区参照答案已隐去）' : ''));
  }
  $('#iframe-open').addEventListener('click', openIframe);
  $('#iframe-hide-answers').addEventListener('change', () => {
    if ($('#booth-iframe')) openIframe();
  });

  // 启动：装载材料并尝试自动读取报告
  (async function init() {
    await loadMaterials();
    renderMaterialList();
    const r = readStoredReport();
    if (r) renderReport(r, '本机 localStorage 自动留存');
  })();
})();
