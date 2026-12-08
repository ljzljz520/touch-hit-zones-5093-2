/*
 * 雨点合奏的触屏排练 —— 引擎确定性核验（Node，无浏览器依赖）
 * 运行：node tools/verify-engine.cjs
 * 覆盖：
 *  A. v1 全程自动示范（seed=42）：19 谱面拍点 / 20 录入音头 / 半拍迟入 /
 *     中途 L→I 契约切换 / 握屏误触发提前音头并打断长音 / 脚踏 16 拍回归 / 99 分 S
 *  B. v2 左缘材料 + 开局前调换分工：镜像几何同样成立，归属随调换交换
 *  C. 聚焦契约场景：I 下握屏提前音头 + 打断 + 豁免；L 下先辨后奏迟半拍；
 *     脚踏拍口不足/抖动回归；运行中调换
 *  D. 材料 JSON 与自动生成的 UMD 镜像一致；报告可 JSON 序列化（postMessage/localStorage 安全）
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const E = require(path.join(ROOT, 'rain-rehearsal', 'engine.js'));
const m1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'rain-rehearsal', 'materials', 'rain-hotzones.v1.json'), 'utf8'));
const m2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'rain-rehearsal', 'materials', 'rain-hotzones.v2.json'), 'utf8'));
const embed1 = require(path.join(ROOT, 'rain-rehearsal', 'materials', 'rain-hotzones.v1.js'));
const embed2 = require(path.join(ROOT, 'rain-rehearsal', 'materials', 'rain-hotzones.v2.js'));

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failures.push({ name, message: err && err.message ? err.message : String(err) });
    console.log('  ✗ ' + name + '\n    ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n    ') : err));
  }
}
function eq(name, actual, expected) {
  check(name + ' （实际=' + JSON.stringify(actual) + '，期望=' + JSON.stringify(expected) + '）', () => assert.strictEqual(actual, expected));
}
function approx(name, actual, expected, eps) {
  check(name + ' （实际=' + actual + '，期望≈' + expected + '）', () => assert.ok(Math.abs(actual - expected) <= eps, '|' + actual + '-' + expected + '| > ' + eps));
}

/* 虚拟时钟跑一轮；返回引擎与报告 */
function runVirtual(material, opts) {
  opts = opts || {};
  let now = 0;
  const engine = new E.RehearsalEngine({ now: () => now });
  engine.setMaterial(material);
  const events = { falseAttack: 0, interrupt: 0, gripResolved: 0, contract: [] };
  engine.on('false-attack', () => { events.falseAttack++; });
  engine.on('interrupt', () => { events.interrupt++; });
  engine.on('grip-resolved', () => { events.gripResolved++; });
  engine.on('contract', (c) => events.contract.push(c));

  if (opts.beforeSwap) engine.swapRoles();
  engine.start({
    contractId: opts.contractId || E.CONTRACT.LENIENT_MISSED,
    shuffleEnabled: opts.shuffle !== false,
    shuffleSeed: opts.seed != null ? opts.seed : 42
  });
  if (opts.demo !== false) engine.startDemo();

  const step = opts.step || 10;
  const limit = opts.limitMs || 20000;
  for (let t = 0; t <= limit; t += step) {
    now = t;
    engine.tick(t);
    if (engine.finished) break;
  }
  if (!engine.finished) {
    now = limit;
    engine.finish('harness-timeout');
  }
  return { engine, report: engine.getReport(), events };
}

console.log('\n== D. 材料与镜像 ==');
check('v1 UMD 镜像与 JSON 深度一致', () => assert.deepStrictEqual(embed1, m1));
check('v2 UMD 镜像与 JSON 深度一致', () => assert.deepStrictEqual(embed2, m2));
eq('引擎导出标题', E.TITLE, '雨点合奏的触屏排练');
eq('fnv1a 已知向量（空串）', E.fnv1a(''), '811c9dc5');
eq('v1 指纹计算稳定', E.fnv1a(E.stableStringify(m1)), m1 && E.fnv1a(E.stableStringify(embed1)));

console.log('\n== A. v1 全程自动示范（seed=42，默认分工） ==');
const A = runVirtual(m1, { seed: 42 });
const r = A.report;
const sc = r.scoring;

eq('报告 schema', r.schema, 'rain-rehearsal.report/v1');
eq('报告标题逐字', r.title, '雨点合奏的触屏排练');
eq('材料 key', r.material.materialKey, 'rain-hotzones.v1');
eq('材料版本', r.material.version, '1.0.0');
eq('报告指纹 = fnv1a(stableStringify(材料))', r.material.fingerprint, E.fnv1a(E.stableStringify(m1)));
check('出场顺序是四个段落的一个排列', () => {
  const got = r.sectionOrder.map((s) => s.id).sort();
  const want = m1.sections.map((s) => s.id).sort();
  assert.deepStrictEqual(got, want);
});
eq('打乱种子写入报告', r.config.shuffle.seed, 42);
check('同种子重跑顺序确定', () => {
  const A2 = runVirtual(m1, { seed: 42 });
  assert.deepStrictEqual(A2.report.sectionOrder.map((s) => s.id), r.sectionOrder.map((s) => s.id));
});
check('不同种子大概率产生不同顺序（seed 7 vs 42）', () => {
  const A7 = runVirtual(m1, { seed: 7 });
  assert.notDeepStrictEqual(A7.report.sectionOrder.map((s) => s.id), r.sectionOrder.map((s) => s.id));
});

eq('谱面拍点行数 19', sc.counts.cues, 19);
eq('录入音头总数 20', r.notes.length, 20);
eq('雨滴鼓音头 15', r.notes.filter((n) => n.kind === 'drum').length, 15);
eq('雨钹音头 5（含 1 个提前误判）', r.notes.filter((n) => n.kind === 'cymbal-start').length, 5);
eq('共触区触迹 3 条', sc.counts.ambiguousTraces, 3);
eq('仲裁为握屏 2 条', sc.counts.gripResolved, 2);
eq('引擎 false-attack 事件 1 次', A.events.falseAttack, 1);
eq('引擎 interrupt 事件 1 次', A.events.interrupt, 1);
eq('结算 falseAttack 计数', sc.counts.falseAttack, 1);
eq('结算 interrupt 计数', sc.counts.interrupt, 1);
eq('契约豁免事件 2 个（误触 + 误打断）', sc.counts.waivedEvents, 2);
eq('罚分合计 0（两项均豁免）', sc.penaltyPoints, 0);
eq('拍点得分合计 1885', sc.cuePoints, 1885);
eq('总分 99', sc.score100, 99);
eq('等级 S', sc.grade, 'S');
eq('脚踏复核分 99', sc.footScore100, 99);
eq('完美 18（15 鼓 + 3 钹）', sc.counts.perfect, 18);
eq('半拍 1（迟半拍辨识的雨钹）', sc.counts.halfbeat, 1);
eq('漏拍 0', sc.counts.missed, 0);

const waitNote = r.notes.find((n) => n.strategy === 'wait-halfbeat');
check('存在 wait-halfbeat 雨钹音头且落在第 4.5 拍（+300ms）', () => {
  assert.ok(waitNote, 'wait note missing');
  assert.strictEqual(Math.round(waitNote.beat * 1000) / 1000, 4.5);
  assert.strictEqual(waitNote.relMs, 2700);
  assert.strictEqual(waitNote.arbitration, 'cymbal');
});
const falseNote = r.notes.find((n) => n.strategy === 'commit-early');
check('提前录入的误触音头仲裁为 grip 且保留在报告中', () => {
  assert.ok(falseNote, 'commit-early note missing');
  assert.strictEqual(falseNote.arbitration, 'grip');
  assert.strictEqual(falseNote.contractId, E.CONTRACT.FORGIVE_INTERRUPT);
  const cymTrack = r.tracks.find((t) => t.partId === 'part-cymbal');
  assert.ok(cymTrack.events.some((e) => e.noteId === falseNote.id && e.arbitration === 'grip'));
});
eq('打断记录 1 条且属于 I 契约', r.interruptions.length === 1 && r.interruptions[0].contractId === E.CONTRACT.FORGIVE_INTERRUPT ? 1 : 0, 1);
check('被打断的长音记录了 interruptedRel=6000', () => {
  const pos2 = r.notes.find((n) => n.id === r.interruptions[0].interruptedNoteId);
  assert.ok(pos2);
  const ev = r.tracks.find((t) => t.partId === 'part-cymbal').events.find((e) => e.noteId === pos2.id);
  assert.strictEqual(ev.interruptedRel, 6000);
  assert.strictEqual(ev.releasedRel, null);
});

check('契约分段为 L(0→8) 与 I(8→结束)', () => {
  assert.strictEqual(r.contractSegments.length, 2);
  assert.strictEqual(r.contractSegments[0].contractId, E.CONTRACT.LENIENT_MISSED);
  assert.strictEqual(r.contractSegments[0].fromBeat, 0);
  assert.strictEqual(r.contractSegments[0].toBeat, 8);
  assert.strictEqual(r.contractSegments[1].contractId, E.CONTRACT.FORGIVE_INTERRUPT);
  assert.strictEqual(r.contractSegments[1].fromBeat, 8);
  assert.strictEqual(r.contractSegments[1].toBeat, null);
});
check('按契约分段结算（seed42 顺序 初雨→雨歇→骤雨→雨帘，L=9/I=10）', () => {
  const L = sc.byContract[E.CONTRACT.LENIENT_MISSED];
  const I = sc.byContract[E.CONTRACT.FORGIVE_INTERRUPT];
  assert.ok(L && I);
  const orderIds = r.sectionOrder.map((s) => s.id);
  const cueCountOf = (id) => m1.sections.find((s) => s.id === id).cues.length;
  // 契约切换固定在绝对第 8 拍；位置 0/1 的段落完全落在 L 段，位置 2/3 落在 I 段
  const expL = cueCountOf(orderIds[0]) + cueCountOf(orderIds[1]);
  const expI = cueCountOf(orderIds[2]) + cueCountOf(orderIds[3]);
  assert.strictEqual(expL, 9);
  assert.strictEqual(expI, 10);
  assert.strictEqual(L.cues, expL);
  assert.strictEqual(I.cues, expI);
  assert.strictEqual(L.halfbeat, 1);
  assert.strictEqual(L.perfect, expL - 1);
  assert.strictEqual(L.cuePoints, 100 * (expL - 1) + 85); // 唯一迟半拍钹按契约计 85
  assert.strictEqual(L.score100, 98);
  assert.strictEqual(I.perfect, expI);
  assert.strictEqual(I.cuePoints, expI * 100);
  assert.strictEqual(I.score100, 100);
  assert.strictEqual(I.waivedEvents, 2);
});

console.log('\n== A0. 材料原始顺序（不打乱）锁定 L=10 / I=9 分段 ==');
const A0 = runVirtual(m1, { shuffle: false });
const r0 = A0.report;
const L0 = r0.scoring.byContract[E.CONTRACT.LENIENT_MISSED];
const I0 = r0.scoring.byContract[E.CONTRACT.FORGIVE_INTERRUPT];
eq('A0 顺序为材料原序', r0.sectionOrder.map((s) => s.id).join(','), m1.sections.map((s) => s.id).join(','));
eq('A0 L 段 10 拍点 / 99 分 / 半拍 1', L0.cues + '/' + L0.score100 + '/' + L0.halfbeat, '10/99/1');
eq('A0 I 段 9 拍点 / 100 分 / 豁免 2', I0.cues + '/' + I0.score100 + '/' + I0.waivedEvents, '9/100/2');
eq('A0 全程仍为 99 分 S', r0.scoring.score100 + '/' + r0.scoring.grade, '99/S');
check('脚踏回归成立：16 拍、β=600ms、中位残差 0', () => {
  const f = r.footVerification;
  assert.strictEqual(f.verified, true);
  assert.strictEqual(f.count, 16);
  assert.ok(Math.abs(f.betaMs - 600) < 1e-6);
  assert.strictEqual(f.medianAbsMs, 0);
});
check('两声部回放轨道齐全（鼓 15 事件 / 钹 5 事件）', () => {
  assert.strictEqual(r.tracks.length, 2);
  const drum = r.tracks.find((t) => t.partId === 'part-drum');
  const cym = r.tracks.find((t) => t.partId === 'part-cymbal');
  assert.strictEqual(drum.events.length, 15);
  assert.strictEqual(cym.events.length, 5);
  assert.strictEqual(drum.playerId, 'P1');
  assert.strictEqual(cym.playerId, 'P2');
});
check('报告可 JSON 序列化且不含回归函数（postMessage/localStorage 安全）', () => {
  const json = JSON.stringify(r);
  const parsed = JSON.parse(json);
  assert.strictEqual(typeof parsed.footVerification.gridTimeAtBeat, 'undefined');
  assert.strictEqual(parsed.scoring.rows.length, 19);
});

console.log('\n== B. v2 左缘材料 + 开局前交换分工（seed=7） ==');
const B = runVirtual(m2, { seed: 7, beforeSwap: true });
const rb = B.report;
eq('B 指纹对应 v2', rb.material.fingerprint, E.fnv1a(E.stableStringify(m2)));
eq('B setupSwaps=1 且运行期 swaps=0', rb.setupSwaps.length === 1 && rb.swaps.length === 0 ? 1 : 0, 1);
eq('B 调换后 P1 负责雨钹', rb.config.assignment.P1.partId, 'part-cymbal');
eq('B 调换后 P2 负责雨滴鼓', rb.config.assignment.P2.partId, 'part-drum');
eq('B 雨钹轨道归属 P1', rb.tracks.find((t) => t.partId === 'part-cymbal').playerId, 'P1');
eq('B 鼓轨道归属 P2', rb.tracks.find((t) => t.partId === 'part-drum').playerId, 'P2');
eq('B 全程同样 99 分 S', rb.scoring.score100 + '/' + rb.scoring.grade, '99/S');
eq('B 脚踏 16 拍回归 β≈652.17ms（92 BPM）', Math.round(rb.footVerification.betaMs * 100) / 100, Math.round(60000 / 92 * 100) / 100);
eq('B 同样 1 次误打断 + 2 豁免', rb.scoring.counts.interrupt + '/' + rb.scoring.counts.waivedEvents, '1/2');
check('B 左缘镜像仲裁：静止最外缘=握屏，内收=雨钹', () => {
  const amb = rb.traces.filter((t) => t.ambiguous);
  assert.strictEqual(amb.length, 3);
  assert.strictEqual(rb.scoring.counts.gripResolved, 2);
  assert.ok(rb.notes.some((n) => n.strategy === 'wait-halfbeat'));
  assert.ok(rb.notes.some((n) => n.strategy === 'commit-early' && n.arbitration === 'grip'));
});

console.log('\n== C. 聚焦契约与脚踏场景 ==');

/* C1：I 契约下，握屏提前音头打断正在持续的雨钹 */
(function scenarioC1() {
  let now = 0;
  const eng = new E.RehearsalEngine({ now: () => now });
  eng.setMaterial(m1);
  let falseHits = 0, interrupts = 0;
  eng.on('false-attack', () => falseHits++);
  eng.on('interrupt', () => interrupts++);
  eng.start({ contractId: E.CONTRACT.FORGIVE_INTERRUPT, shuffleEnabled: false });

  eng.pointerDown({ pointerId: 'c1', x: 0.915, y: 0.5, zoneId: 'cymbal-edge', t: 0 });
  const n0 = eng.notes[0];
  eng.pointerDown({ pointerId: 'g1', x: 0.9838, y: 0.5, zoneId: 'ambiguity-edge', t: 1200 });
  const n1 = eng.notes[1];
  check('C1 提前发声立即录入音头（无等待）', () => {
    assert.strictEqual(eng.notes.length, 2);
    assert.strictEqual(n1.strategy, 'commit-early');
    assert.strictEqual(n1.arbitration, 'pending');
  });
  eq('C1 新音头立即打断旧长音', eng.interruptions.length, 1);
  eq('C1 interrupt 事件发出', interrupts, 1);
  eq('C1 旧音被标记 interruptedAt=1200', n0.interruptedAt, 1200);

  now = 1500; eng.tick(1500); // 后半拍检查点
  check('C1 检查点仲裁为握屏并发出 false-attack', () => {
    assert.strictEqual(n1.arbitration, 'grip');
    assert.strictEqual(falseHits, 1);
  });
  eng.pointerUp({ pointerId: 'g1', t: 1800 });
  eng.pointerUp({ pointerId: 'c1', t: 2400 });
  eq('C1 已打断的旧长音不再走 release', n0.releasedAt, null);
  for (let k = 0; k < 8; k++) eng.footTap({ t: k * 600, source: 'test' });

  now = 3000;
  const rep = eng.finish('scenario-c1');
  const pe = rep.scoring.penaltyEvents;
  check('C1 两类罚分均按 I 契约豁免且事件保留', () => {
    assert.strictEqual(pe.length, 2);
    assert.ok(pe.every((e) => e.waived === true && e.appliedPenalty === 0 && e.contractId === E.CONTRACT.FORGIVE_INTERRUPT));
    assert.strictEqual(rep.scoring.counts.waivedEvents, 2);
  });
  eq('C1 仅 beat0 钹命中，总分 5（D）', rep.scoring.score100 + '/' + rep.scoring.grade, '5/D');
  check('C1 观众回放仍含被仲裁为握屏的提前音头', () => {
    const cym = rep.tracks.find((t) => t.partId === 'part-cymbal');
    assert.ok(cym.events.some((e) => e.noteId === n1.id && e.arbitration === 'grip'));
  });
})();

/* C2：L 契约下先辨后奏——检查点前无声，检查点处迟半拍录入 */
(function scenarioC2() {
  let now = 0;
  const eng = new E.RehearsalEngine({ now: () => now });
  eng.setMaterial(m1);
  eng.start({ contractId: E.CONTRACT.LENIENT_MISSED, shuffleEnabled: false });

  eng.pointerDown({ pointerId: 's1', x: 0.9838, y: 0.5, zoneId: 'ambiguity-edge', t: 0 });
  eq('C2 挂起阶段不产生音头', eng.notes.length, 0);
  eng.pointerMove({ pointerId: 's1', x: 0.915, y: 0.5, t: 120 });
  now = 299; eng.tick(299);
  eq('C2 299ms 仍未到检查点', eng.notes.length, 0);
  now = 300; eng.tick(300);
  check('C2 300ms 检查点仲裁为雨钹并以 +0.5 拍录入', () => {
    assert.strictEqual(eng.notes.length, 1);
    const n = eng.notes[0];
    assert.strictEqual(n.strategy, 'wait-halfbeat');
    assert.strictEqual(n.t, 300);
    assert.strictEqual(n.beat, 0.5);
  });
  eng.pointerUp({ pointerId: 's1', t: 3600 });

  eng.pointerDown({ pointerId: 'g2', x: 0.9838, y: 0.35, zoneId: 'ambiguity-edge', t: 600 });
  now = 900; eng.tick(900);
  check('C2 静止边缘长按仲裁为握屏、不发声', () => {
    assert.strictEqual(eng.notes.length, 1);
    const tr = eng.traces[eng.traces.length - 1];
    assert.strictEqual(tr.classification, 'grip');
    assert.strictEqual(tr.consequence, 'rejected-grip');
  });

  for (let k = 0; k < 4; k++) eng.footTap({ t: k * 600, source: 'test' });
  now = 10000;
  const rep = eng.finish('scenario-c2');
  const halfRow = rep.scoring.rows.find((row) => row.grade === 'halfbeat');
  check('C2 迟半拍行按 L 契约计 85 分并附契约结算语', () => {
    assert.ok(halfRow);
    assert.strictEqual(halfRow.points, 85);
    assert.ok(halfRow.settlement.indexOf('允许漏起音') >= 0);
  });
  eq('C2 半拍计数 1 / 漏拍 18', rep.scoring.counts.halfbeat + '/' + rep.scoring.counts.missed, '1/18');
  eq('C2 总分 4（85/1900 四舍五入）', rep.scoring.score100, 4);
  eq('C2 脚踏 4 拍成立', rep.footVerification.verified, true);
})();

/* C3：脚踏回归的充分性与抖动 */
(function scenarioC3() {
  let now = 0;
  const eng = new E.RehearsalEngine({ now: () => now });
  eng.setMaterial(m1);
  eng.start({ contractId: E.CONTRACT.LENIENT_MISSED, shuffleEnabled: false });
  eng.footTap({ t: 0 }); eng.footTap({ t: 600 });
  const few = eng.verifyFoot();
  check('C3 少于 4 拍判定为未复核', () => {
    assert.strictEqual(few.verified, false);
    assert.strictEqual(few.reason, 'insufficient-taps');
    assert.strictEqual(few.count, 2);
  });

  const eng2 = new E.RehearsalEngine({ now: () => 0 });
  eng2.setMaterial(m1);
  eng2.start({ contractId: E.CONTRACT.LENIENT_MISSED, shuffleEnabled: false });
  for (let k = 0; k < 16; k++) {
    const jitter = ((k * 37) % 17) - 8; // 确定性 ±8ms
    eng2.footTap({ t: k * 600 + jitter });
  }
  const jf = eng2.verifyFoot();
  check('C3 ±8ms 抖动下回归仍成立且中位残差 ≤12ms', () => {
    assert.strictEqual(jf.verified, true);
    assert.ok(jf.medianAbsMs <= 12, 'medianAbs=' + jf.medianAbsMs);
    assert.ok(Math.abs(jf.betaMs - 600) < 1);
  });
})();

/* C4：运行中调换分工进入 report.swaps */
(function scenarioC4() {
  let now = 0;
  const eng = new E.RehearsalEngine({ now: () => now });
  eng.setMaterial(m1);
  eng.start({ contractId: E.CONTRACT.LENIENT_MISSED, shuffleEnabled: false });
  eng.swapRoles({ t: 1000 });
  eq('C4 运行期调换记录 1 条', eng.swaps.length, 1);
  eq('C4 记录相位 run', eng.swaps[0].phase, 'run');
  now = 5000;
  const rep = eng.finish('scenario-c4');
  eq('C4 report.swaps=1 / setupSwaps=0', rep.swaps.length + '/' + rep.setupSwaps.length, '1/0');
  eq('C4 调换后 P1 持雨钹', rep.config.assignment.P1.partId, 'part-cymbal');
})();

/* C5：真实鼠标 pointerId 恒为 1 —— 先点雨滴鼓、再在共触区拖曳时，
   pointermove/up 必须路由到当前未结束的触迹（浏览器冒烟实测抓到的回归） */
(function scenarioC5() {
  let now = 0;
  const eng = new E.RehearsalEngine({ now: () => now });
  eng.setMaterial(m1);
  eng.start({ contractId: E.CONTRACT.LENIENT_MISSED, shuffleEnabled: false });
  const amb = m1.zones.find((z) => z.id === 'ambiguity-edge');
  const cym = m1.zones.find((z) => z.id === 'cymbal-edge');
  const d1 = m1.zones.find((z) => z.id === 'droplet-1');
  const d1c = d1.center || { x: d1.rect.x + d1.rect.w / 2, y: d1.rect.y + d1.rect.h / 2 };
  const ic = cym.center || { x: cym.rect.x + cym.rect.w / 2, y: cym.rect.y + cym.rect.h / 2 };

  eng.pointerDown({ pointerId: 1, x: d1c.x, y: d1c.y, zoneId: 'droplet-1', t: 1000 });
  eng.pointerUp({ pointerId: 1, t: 1012 });
  eq('C5 鼓点击录入 1 条 drum 音头', eng.notes.filter((n) => n.kind === 'drum').length, 1);

  const ex = { x: amb.rect.x + amb.rect.w * 0.72, y: amb.rect.y + amb.rect.h / 2 };
  eng.pointerDown({ pointerId: 1, x: ex.x, y: ex.y, zoneId: amb.id, t: 2000 });
  const drag = eng.traces[eng.traces.length - 1];
  eq('C5 同一 pointerId=1 的两次鼠标会话形成 2 条触迹', eng.traces.filter((t) => t.pointerId === '1').length, 2);
  eq('C5 按下后路由解析到新拖曳触迹', eng.traceForPointer(1).id, drag.id);

  eng.pointerMove({ pointerId: 1, x: ex.x - 0.02, y: ex.y, t: 2100 });
  eng.pointerMove({ pointerId: 1, x: (ex.x + ic.x) / 2, y: 0.5, t: 2140 });
  eng.pointerMove({ pointerId: 1, x: ic.x, y: ic.y, t: 2180 });
  eq('C5 拖曳的 4 个采样全部记入新触迹', drag.samples.length, 4);

  now = 2400;
  eng.tick(2400);
  eq('C5 越过后半拍后仲裁为 cymbal', drag.classification, 'cymbal');
  check('C5 拖曳漂移超过 cymbal 阈值（drift>0.022），实际=' + drag.driftNorm.toFixed(3), () => {
    assert.ok(drag.driftNorm > 0.022, 'drift=' + drag.driftNorm);
  });

  eng.pointerUp({ pointerId: 1, t: 2600 });
  const waitNotes = eng.notes.filter((n) => n.strategy === 'wait-halfbeat');
  eq('C5 L 契约迟半拍录入 1 条 wait-halfbeat 钹音', waitNotes.length, 1);
  eq('C5 迟入音头类型为 cymbal-start', waitNotes[0] && waitNotes[0].kind, 'cymbal-start');
  eq('C5 迟入音头挂在拖曳触迹上', waitNotes[0] && waitNotes[0].traceId, drag.id);
  eq('C5 迟入音头 relMs=2300（后半拍仲裁时刻）', waitNotes[0] && waitNotes[0].relMs, 2300);
  eq('C5 抬手指后钹音已释放', waitNotes[0] && waitNotes[0].releasedAt != null, true);
})();

/* 写出机器可读核验产物 */
const artifact = {
  generatedAt: new Date().toISOString(),
  tool: 'tools/verify-engine.cjs',
  engineTitle: E.TITLE,
  materialFingerprints: {
    'rain-hotzones.v1': E.fnv1a(E.stableStringify(m1)),
    'rain-hotzones.v2': E.fnv1a(E.stableStringify(m2))
  },
  passed,
  failed: failures.length,
  failures,
  scenarioA: { seed: 42, score: A.report.scoring.score100, grade: A.report.scoring.grade, footScore: A.report.scoring.footScore100, report: A.report },
  scenarioB: { seed: 7, score: B.report.scoring.score100, grade: B.report.scoring.grade }
};
const outDir = path.join(ROOT, 'reports');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'verification-session.json'), JSON.stringify(artifact, null, 2), 'utf8');
console.log('\n== 结果 ==');
console.log('通过 ' + passed + ' 项，失败 ' + failures.length + ' 项');
console.log('核验产物已写入 reports/verification-session.json');
if (failures.length) {
  console.error('核验失败：');
  failures.forEach((f) => console.error(' - ' + f.name + ': ' + f.message));
  process.exit(1);
}
console.log('ENGINE VERIFY OK');
