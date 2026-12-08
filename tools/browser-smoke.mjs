/*
 * 雨点合奏的触屏排练 —— Playwright 浏览器端到端冒烟与视觉取证
 * 前置：node tools/verify-engine.cjs 已通过；静态服务器在 127.0.0.1:8123
 *   python3 -m http.server 8123 --directory /workspace   （或 npm run serve）
 * 运行：npm run smoke   （或 node tools/browser-smoke.mjs）
 * 结果：reports/browser-smoke.json；截图 reports/shots/；导出件 reports/downloads/
 * 极简 Linux 容器若缺 Chromium 系统库，可把解包的依赖根目录放到
 *   /tmp/chrome-deps/root（或设 CHROME_DEPS_PREFIX），脚本会自动追加库路径。
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* 极简容器里 Chromium 可能缺系统库：若此前用用户态前缀解包过 Debian 依赖
   （如 /tmp/chrome-deps/root），则在启动浏览器前把库目录加入 LD_LIBRARY_PATH。
   其它环境（自带系统库）下这些目录不存在，本段为无操作。 */
const DEPS_PREFIX = process.env.CHROME_DEPS_PREFIX || '/tmp/chrome-deps/root';
try {
  const extra = [
    path.join(DEPS_PREFIX, 'lib/aarch64-linux-gnu'),
    path.join(DEPS_PREFIX, 'usr/lib/aarch64-linux-gnu')
  ].filter((d) => fs.existsSync(d));
  if (extra.length) {
    process.env.LD_LIBRARY_PATH = extra.join(':') + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '');
  }
} catch (e) { /* 忽略环境探测失败 */ }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:8123';
const SHOT_DIR = path.join(ROOT, 'reports', 'shots');
const DL_DIR = path.join(ROOT, 'reports', 'downloads');
fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.mkdirSync(DL_DIR, { recursive: true });

const checks = [];
const consoleErrors = [];
function check(name, cond, extra) {
  const ok = !!cond;
  checks.push({ name, ok, extra: extra === undefined ? null : extra });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== undefined && !ok ? ' :: ' + JSON.stringify(extra) : ''));
  if (!ok) process.exitCode = 1;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 自定义开关：原生 input 被样式隐藏、轨道/拇指覆盖在其上，点击 label 内轨道触发切换 */
async function toggleSwitch(scope, inputTestid, shouldCheck) {
  const input = scope.locator(`[data-testid=${JSON.stringify(inputTestid)}]`);
  if ((await input.isChecked()) !== shouldCheck) {
    const id = await input.getAttribute('id');
    await scope.click(`#${id} ~ .switch-track`);
  }
  await scope.waitForFunction(
    ([tid, want]) => {
      const el = document.querySelector(`[data-testid="${tid}"]`);
      return el ? el.checked === want : false;
    },
    [inputTestid, shouldCheck],
    { timeout: 5000 }
  );
}

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage']
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') {
    const t = m.text();
    if (!/favicon/i.test(t)) consoleErrors.push(t);
  }
});
page.on('pageerror', (e) => consoleErrors.push('PAGEERROR: ' + (e && e.stack ? e.stack : e.message)));

const shot = (name) => page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: false }).catch(() => {});
const SHOT_TITLE = '雨点合奏的触屏排练';

try {
  /* ================= 1. 游戏界面试映台门户 ================= */
  console.log('\n== 1. 试映台门户 ==');
  await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=booth-title]', { timeout: 10000 });
  check('试映台标题', (await page.textContent('[data-testid=booth-title]')).includes('游戏界面试映台'));
  const entryHref = await page.getAttribute('[data-testid=entry-rain-rehearsal]', 'href');
  check('主入口指向排练页', entryHref === 'rain-rehearsal/index.html', entryHref);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="material-check-"]').length === 2, { timeout: 10000 });
  check('试映台列出两份材料指纹卡', await page.locator('[data-testid^="material-check-"]').count() === 2);
  await shot('01-booth.png');

  /* ================= 2. 排练准备页：标题读回 / 调换分工 / 打乱 / 隐答案 / 换材料 ================= */
  console.log('\n== 2. 排练准备页 ==');
  await page.goto(BASE + '/rain-rehearsal/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=app-title]', { timeout: 10000 });
  await page.waitForFunction(() => window.RainRehearsal && Object.keys(window.RainRehearsal.materials || {}).length === 2, { timeout: 15000 });
  const readback0 = (await page.textContent('[data-testid=readback-text]')).trim();
  check('准备页读回标题逐字正确', readback0 === SHOT_TITLE, readback0);
  check('P1 默认负责雨滴鼓', (await page.textContent('[data-testid=assign-row-P1]')).includes('雨滴鼓'));
  check('P2 默认负责雨钹', (await page.textContent('[data-testid=assign-row-P2]')).includes('雨钹'));
  await shot('02-setup.png');

  await page.click('[data-testid=swap-roles]');
  await page.waitForSelector('#readback-card.flash', { timeout: 3000 });
  await sleep(300);
  const readbackSwap = (await page.textContent('[data-testid=readback-text]')).trim();
  check('调换人后读回 exact 标题', readbackSwap === SHOT_TITLE, readbackSwap);
  check('调换后 P1 负责雨钹', (await page.textContent('[data-testid=assign-row-P1]')).includes('雨钹'));
  check('调换后 P2 负责雨滴鼓', (await page.textContent('[data-testid=assign-row-P2]')).includes('雨滴鼓'));
  check('setup 阶段调换记录 1 条', await page.evaluate(() => window.RainRehearsal.engine.swaps.length) === 1);

  const order42 = await page.evaluate(() => window.RainRehearsal.shuffle(42));
  check('seed=42 打乱顺序与引擎核验一致', JSON.stringify(order42) === JSON.stringify(['sec-chu-yu', 'sec-yu-xie', 'sec-zhou-yu', 'sec-yu-lian']), order42);
  await page.waitForSelector('[data-testid=queue-chip-3]');
  check('出场队列 4 段且首段为初雨', (await page.textContent('[data-testid=queue-chip-0]')).includes('初雨'));
  check('seed 文本显示 42', (await page.textContent('[data-testid=shuffle-seed]')).includes('42'));

  await toggleSwitch(page, 'hide-answers-toggle', true);
  await page.waitForFunction(() => document.body.classList.contains('answers-hidden'));
  const ansDisplay = await page.$eval('.answer-tag', (el) => getComputedStyle(el).display);
  check('勾选隐去答案后 .answer-tag 计算 display=none', ansDisplay === 'none', ansDisplay);

  await page.click('[data-testid=material-option-rain-hotzones-v2]');
  await page.waitForFunction(() => document.querySelector('[data-testid=material-badge]').textContent.includes('rain-hotzones.v2'));
  const ambLeft = await page.$eval('[data-zone=ambiguity-edge]', (el) => el.style.left);
  check('切到 v2 后共触区贴左缘（left≈0.5%）', ambLeft === '0.5%', ambLeft);
  await page.click('[data-testid=material-option-rain-hotzones-v1]');
  await page.waitForFunction(() => document.querySelector('[data-testid=material-badge]').textContent.includes('rain-hotzones.v1'));
  const ambRight = await page.$eval('[data-zone=ambiguity-edge]', (el) => el.style.left);
  check('切回 v1 后共触区贴右缘（left=95.5%）', ambRight === '95.5%', ambRight);
  await shot('03-setup-swapped-shuffled-hidden.png');

  /* ================= 3. 自动示范走完全程 → 真实结算 ================= */
  console.log('\n== 3. 自动示范全程（约 13s 真实时钟） ==');
  const demoStart = Date.now();
  await page.click('[data-testid=auto-demo-start]');
  await page.waitForSelector('[data-testid=view-run]:not(.hidden)', { timeout: 10000 });
  await sleep(3200);
  await shot('04-run-demo.png');
  await page.waitForSelector('[data-testid=view-result]:not(.hidden)', { timeout: 60000 });
  const elapsed = Date.now() - demoStart;
  check('自动示范在 12–20s 内走完并进入结算', elapsed > 11000 && elapsed < 22000, elapsed + 'ms');
  await sleep(2600); // 结果动画/渲染稳定
  await shot('05-result.png');

  await page.waitForFunction(() => document.querySelector('[data-testid=score-value]').textContent === '99', { timeout: 4000 });
  const report = await page.evaluate(() => window.RainRehearsal.getReport());
  check('报告标题', report.title === SHOT_TITLE);
  check('浏览器全程总分 99 / S', report.scoring.score100 === 99 && report.scoring.grade === 'S', report.scoring.score100 + '/' + report.scoring.grade);
  check('19 拍点 / 20 音头', report.scoring.counts.cues === 19 && report.notes.length === 20);
  check('误触 1 / 误打断 1 / 豁免 2 / 半拍 1',
    report.scoring.counts.falseAttack === 1 && report.scoring.counts.interrupt === 1 &&
    report.scoring.counts.waivedEvents === 2 && report.scoring.counts.halfbeat === 1,
    JSON.stringify(report.scoring.counts));
  check('脚踏 16 拍回归成立', report.footVerification.verified === true && report.footVerification.count === 16,
    JSON.stringify({ v: report.footVerification.verified, c: report.footVerification.count }));
  check('契约两段 L→I', report.contractSegments.length === 2 &&
    report.contractSegments[0].contractId === 'allow-missed-onset' &&
    report.contractSegments[1].contractId === 'allow-wrong-interrupt');
  check('开局调换被带入报告 setupSwaps=1', report.setupSwaps.length === 1 && report.swaps.length === 0);
  check('调换后雨钹轨道归属 P1', report.tracks.find((t) => t.partId === 'part-cymbal').playerId === 'P1');
  check('两声部事件数 15 鼓 / 5 钹', report.tracks[0] &&
    report.tracks.find((t) => t.partId === 'part-drum').events.length === 15 &&
    report.tracks.find((t) => t.partId === 'part-cymbal').events.length === 5);
  const fpExpected = await page.evaluate(() => window.RainEngine.fnv1a(window.RainEngine.stableStringify(window.RainRehearsal.materials['rain-hotzones.v1'])));
  check('报告材料指纹与当前 v1 文件一致', report.material.fingerprint === fpExpected, report.material.fingerprint + ' vs ' + fpExpected);
  const stored = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('rain-rehearsal:lastReport')); } catch (e) { return null; } });
  check('报告已写入 localStorage（供试映台读取）', !!stored && stored.schema === 'rain-rehearsal.report/v1' && stored.scoring.score100 === 99);
  check('结算页等级徽章 S', (await page.textContent('[data-testid=grade-badge]')).includes('S'));
  check('契约分解两行', await page.locator('[data-testid^=contract-row-]').count() === 2);
  check('时间线 19 行', await page.locator('[data-testid^=timeline-row-]').count() === 19);
  check('共触仲裁日志 3 条', await page.locator('[data-testid^=trace-row-]').count() === 3);
  check('脚踏卡片显示复核成立', (await page.textContent('[data-testid=foot-summary]')).includes('脚踏网格复核成立'));
  check('观众回放两条泳道', await page.locator('[data-testid^=take-lane-]').count() === 2);
  await page.evaluate(() => window.scrollTo(0, 0));

  /* 运行中截图（示范进行到中段需要回到 run 视图——结果页已切换，改在下面手动轮截图） */

  /* ================= 4. 观众端回放 / 静音 / 脚踏复核 / 导出 ================= */
  console.log('\n== 4. 回放与交付控件 ==');
  await page.click('[data-testid=take-play]');
  await page.waitForFunction(() => {
    const w = document.querySelector('[data-testid=take-progress]').style.width;
    const t = document.querySelector('#take-time');
    return w && w !== '0%' && t && t.textContent !== '0.0s';
  }, { timeout: 6000 });
  await sleep(400);
  const progW = await page.$eval('[data-testid=take-progress]', (el) => el.style.width);
  const takeTime = await page.textContent('#take-time');
  check('两声部回放进度真实推进', parseFloat(progW) > 0 && parseFloat(takeTime) > 0, progW + ' / ' + takeTime);
  await page.waitForFunction(() => window.RainRehearsal.audio.ctx && window.RainRehearsal.audio.ctx.state === 'running', { timeout: 4000 });
  check('WebAudio 上下文 running（真实发声链路）', await page.evaluate(() => window.RainRehearsal.audio.ctx.state) === 'running');

  await page.click('[data-testid=mute-part-drum]');
  await sleep(150);
  check('单声部静音生效', await page.evaluate(() => window.RainRehearsal.audio.muted['part-drum'] === true));
  await page.click('[data-testid=mute-part-drum]');
  await page.click('[data-testid=take-stop]');

  await page.click('[data-testid=reverify-foot]');
  await sleep(500);
  const reReport = await page.evaluate(() => window.RainRehearsal.getReport());
  check('脚踏重新复核后仍 16 拍成立', reReport.footVerification.verified === true && reReport.footVerification.count === 16);

  const exportPath = path.join(DL_DIR, 'smoke-exported-report.json');
  const downloadPromise = page.waitForEvent('download', { timeout: 8000 });
  await page.click('[data-testid=export-report]');
  const download = await downloadPromise;
  await download.saveAs(exportPath);
  const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
  check('导出 JSON 报告合法且含指纹', exported.schema === 'rain-rehearsal.report/v1' && !!exported.material.fingerprint, download.suggestedFilename());

  /* 保存优秀报告副本，供试映台导入核验 */
  const goodReport = report;

  /* ================= 5. 独立上下文：真实鼠标 Pointer Events 仲裁 + F 键脚踏 ================= */
  console.log('\n== 5. 真实浏览器输入（鼠标拖曳共触区 / 点鼓 / F 脚踏） ==');
  const touchCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, hasTouch: true, deviceScaleFactor: 1 });
  const tpage = await touchCtx.newPage();
  const tErrors = [];
  tpage.on('pageerror', (e) => tErrors.push(e.message));
  await tpage.goto(BASE + '/rain-rehearsal/index.html?smoke=mouse', { waitUntil: 'domcontentloaded' });
  await tpage.waitForFunction(() => window.RainRehearsal && Object.keys(window.RainRehearsal.materials || {}).length === 2, { timeout: 15000 });
  await tpage.click('[data-testid=start-rehearsal]');
  await tpage.waitForSelector('[data-testid=view-run]:not(.hidden)');
  await tpage.locator('#stage').scrollIntoViewIfNeeded();
  await sleep(300);

  const geo = await tpage.evaluate(() => {
    const r = document.querySelector('#stage').getBoundingClientRect();
    const m = window.RainRehearsal.materials['rain-hotzones.v1'];
    const amb = m.zones.find((z) => z.id === 'ambiguity-edge');
    const cym = m.zones.find((z) => z.id === 'cymbal-edge');
    const d1 = m.zones.find((z) => z.id === 'droplet-1');
    return {
      left: r.left, top: r.top, w: r.width, h: r.height,
      ex: { x: amb.rect.x + amb.rect.w * 0.72, y: amb.rect.y + amb.rect.h / 2 },
      inner: { x: cym.center.x, y: cym.center.y },
      drum1: { x: d1.center ? d1.center.x : d1.rect.x + d1.rect.w / 2, y: d1.center ? d1.center.y : d1.rect.y + d1.rect.h / 2 }
    };
  });

  // 真实鼠标点雨滴鼓
  await tpage.mouse.click(geo.left + geo.drum1.x * geo.w, geo.top + geo.drum1.y * geo.h);
  await sleep(250);
  const drumHit = await tpage.evaluate(() => {
    const n = window.RainRehearsal.engine.notes.filter((x) => x.kind === 'drum').length;
    const tr = window.RainRehearsal.engine.traces[window.RainRehearsal.engine.traces.length - 1];
    return { n, cls: tr ? tr.classification : null };
  });
  check('真实鼠标点按雨滴鼓 → 引擎立即录入鼓音头', drumHit.n === 1 && drumHit.cls === 'drum', JSON.stringify(drumHit));

  // 真实鼠标在共触区外缘按下、半拍内向钹心拖曳 → L 契约下仲裁为雨钹（迟半拍）
  const sx = geo.left + geo.ex.x * geo.w, sy = geo.top + geo.ex.y * geo.h;
  const ix = geo.left + geo.inner.x * geo.w, iy = geo.top + geo.inner.y * geo.h;
  await tpage.mouse.move(sx, sy);
  await tpage.mouse.down();
  await sleep(140);
  await tpage.mouse.move(ix, iy, { steps: 5 });
  await sleep(520); // 超过 300ms 检查点，rAF 驱动仲裁
  await tpage.mouse.up();
  await sleep(250);
  const arb = await tpage.evaluate(() => {
    const amb = window.RainRehearsal.engine.traces.filter((t) => t.ambiguous);
    const last = amb[amb.length - 1];
    const wait = window.RainRehearsal.engine.notes.filter((n) => n.strategy === 'wait-halfbeat');
    return { cls: last ? last.classification : null, drift: last ? Number(last.driftNorm.toFixed(3)) : null, wait: wait.length };
  });
  check('真实拖曳经 DOM Pointer Events 路由 → 后半拍仲裁为雨钹并迟录', arb.cls === 'cymbal' && arb.wait === 1, JSON.stringify(arb));

  // F 键脚踏 + 屏幕脚踏拍口
  await tpage.keyboard.press('KeyF');
  await sleep(120);
  await tpage.keyboard.press('KeyF');
  await tpage.click('[data-testid=foot-tap]');
  await sleep(200);
  const footN = await tpage.evaluate(() => window.RainRehearsal.engine.footTaps.length);
  check('F 键与脚踏拍口都进入脚踏回归序列（3 拍）', footN === 3, String(footN));
  await tpage.screenshot({ path: path.join(SHOT_DIR, '11-touch-manual.png') });
  check('真实输入轮无未捕获页面错误', tErrors.length === 0, tErrors.join(' | '));
  await touchCtx.close();

  /* ================= 6. 试映台核验：localStorage 报告 / 导入 / 材料指纹 / iframe 回传 ================= */
  console.log('\n== 6. 试映台交付核验 ==');
  await page.goto(BASE + '/index.html#check', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=booth-report-head]', { timeout: 10000 });
  const boothText1 = await page.textContent('[data-testid=booth-report-detail]');
  check('试映台自动读到最近报告（99 / v1）', boothText1.includes('99') && boothText1.includes('rain-hotzones.v1'), boothText1.slice(0, 120));
  check('试映台显示材料指纹一致核验', (await page.textContent('[data-testid="material-check-rain-hotzones.v1"]')).includes('指纹一致'));
  await page.click('[data-testid=booth-refresh-report]');
  await sleep(400);
  check('手动刷新报告仍在', (await page.textContent('[data-testid=booth-report-detail]')).includes('读回：雨点合奏的触屏排练'));
  await page.setInputFiles('[data-testid=booth-import-report]', exportPath);
  await page.waitForFunction(() => document.querySelector('[data-testid=booth-report-detail]').textContent.includes('导入文件：smoke-exported-report.json'), { timeout: 6000 });
  check('文件导入报告并核验来源标注', true);
  await shot('06-booth-check.png', );

  // 内嵌试映窗（先显示答案）
  await page.locator('[data-testid=iframe-open]').scrollIntoViewIfNeeded();
  await page.click('[data-testid=iframe-open]');
  await page.waitForSelector('[data-testid=booth-iframe]', { timeout: 8000 });
  let iframe = page.frames().find((f) => f.url().includes('rain-rehearsal/index.html'));
  await iframe.waitForSelector('[data-testid=app-title]', { timeout: 15000 });
  const iframeSrc0 = await page.getAttribute('[data-testid=booth-iframe]', 'src');
  check('内嵌窗默认不隐答案（hideAnswers=0）', iframeSrc0.includes('hideAnswers=0'), iframeSrc0);
  const iframeHidden0 = await iframe.evaluate(() => document.body.classList.contains('answers-hidden'));
  check('内嵌窗答案可见', iframeHidden0 === false);

  // 勾选隐去答案 → 内嵌窗以 hideAnswers=1 重载
  await page.check('[data-testid=iframe-hide-answers]');
  await sleep(300);
  await page.waitForFunction(() => {
    const f = document.querySelector('[data-testid=booth-iframe]');
    return f && f.src.includes('hideAnswers=1');
  }, { timeout: 6000 });
  iframe = page.frames().find((f) => f.url().includes('rain-rehearsal/index.html'));
  await iframe.waitForFunction(() => window.RainRehearsal && Object.keys(window.RainRehearsal.materials || {}).length === 2, { timeout: 15000 });
  const iframeHidden1 = await iframe.evaluate(() => document.body.classList.contains('answers-hidden'));
  check('内嵌窗 hideAnswers=1 时热区答案隐去', iframeHidden1 === true);

  // 在内嵌窗里跑完整一轮 → postMessage 回传试映台
  await iframe.evaluate(() => window.RainRehearsal.start(true));
  await page.waitForFunction(() => document.querySelector('[data-testid=booth-report-detail]').textContent.includes('内嵌试映窗实时回传'), { timeout: 60000 });
  const boothIframeText = await page.textContent('[data-testid=booth-report-detail]');
  check('内嵌窗全程结算后 postMessage 回传并渲染 99 分', boothIframeText.includes('内嵌试映窗实时回传') && boothIframeText.includes('99'));
  await page.locator('[data-testid=booth-iframe-frame]').scrollIntoViewIfNeeded();
  await sleep(800);
  await shot('07-booth-iframe.png');

  /* ================= 7. 触屏热区对照件 ================= */
  console.log('\n== 7. 对照件（SVG 地图 / 明细表 / v1↔v2 对照 / 出处） ==');
  await page.goto(BASE + '/reference/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=hotzone-svg-wrap] svg', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^=zone-row-]').length === 8, { timeout: 10000 });
  check('对照件 SVG 地图渲染', await page.locator('[data-testid=hotzone-svg-wrap] svg rect.zone-rect').count() === 8);
  check('明细表 8 个热区行', await page.locator('[data-testid^=zone-row-]').count() === 8);
  check('出处卡 2 份材料', await page.locator('[data-testid^=prov-card-]').count() === 2);
  await shot('08-reference-v1.png');

  await page.click('[data-testid=material-tab-rain-hotzones-v2]');
  await page.waitForFunction(() => document.querySelector('#map-foot').textContent.includes('左缘'));
  check('切换 v2 后地图脚注为左缘共触', (await page.textContent('#map-foot')).includes('左缘'));
  await toggleSwitch(page, 'toggle-compare', true);
  await sleep(300);
  check('对照叠加 8 个 v1 虚线几何框', await page.locator('svg .compare-rect').count() === 8);
  check('v1/v2 差异表 8 个热区行（data-testid）', await page.locator('[data-testid^=diff-row-]').count() === 8);
  check('差异表共 9 行（材料级 + 8 热区）', await page.locator('#diff-table .diff-row').count() === 9);
  await shot('09-reference-v2-compare.png');

  await toggleSwitch(page, 'toggle-answers', false);
  await sleep(200);
  const refAnsDisplay = await page.$eval('.answer-text', (el) => getComputedStyle(el).display);
  check('对照件关闭答案开关后答案隐藏', refAnsDisplay === 'none', refAnsDisplay);

  await page.goto(BASE + '/reference/index.html?hideAnswers=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=zone-table]', { timeout: 10000 });
  await page.waitForFunction(() => document.body.classList.contains('answers-hidden'));
  const hiddenByParam = await page.$eval('.answer-text', (el) => getComputedStyle(el).display);
  check('对照件 ?hideAnswers=1 首屏即隐去参考答案', hiddenByParam === 'none', hiddenByParam);
  await shot('10-reference-hidden.png');

  /* ================= 收尾 ================= */
  console.log('\n== 8. 控制台错误 ==');
  const pageErrors = consoleErrors.filter((e) => /PAGEERROR|Uncaught|TypeError|ReferenceError|SyntaxError/i.test(e));
  check('主页面无未捕获脚本错误', pageErrors.length === 0, pageErrors.slice(0, 5).join('\n'));
  if (consoleErrors.length) console.log('  （其它 console.error 共 ' + consoleErrors.length + ' 条，已写入报告）');

  const summary = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    total: checks.length,
    passed: checks.filter((c) => c.ok).length,
    failed: checks.filter((c) => !c.ok).length,
    checks,
    consoleErrors
  };
  fs.writeFileSync(path.join(ROOT, 'reports', 'browser-smoke.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('\n浏览器冒烟：通过 ' + summary.passed + '/' + summary.total + '；截图在 reports/shots/');
  if (summary.failed > 0) {
    console.error('BROWSER SMOKE FAILED');
    process.exit(1);
  }
  console.log('BROWSER SMOKE OK');
} catch (err) {
  console.error('SMOKE HARNESS ERROR:', err);
  fs.writeFileSync(path.join(ROOT, 'reports', 'browser-smoke.json'), JSON.stringify({ fatal: String(err && err.stack || err), checks, consoleErrors }, null, 2), 'utf8');
  process.exit(2);
} finally {
  await browser.close();
}
