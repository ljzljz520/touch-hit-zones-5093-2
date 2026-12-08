// AUTO-GENERATED from rain-hotzones.v2.json by tools/build-material-embed.cjs — do not edit.
(function (root, factory) {
  var data = {
  "schema": "rain-rehearsal.material/v1",
  "id": "rain-hotzones",
  "materialKey": "rain-hotzones.v2",
  "version": "2.0.0",
  "name": "左缘共触版 · 雨钹热区对照材料",
  "shortName": "左缘共触 v2",
  "description": "对照件第二份材料：雨钹热区改压屏幕左缘握屏带，雨滴鼓三垫移至中右区。用于交付者回看排练实际选用的热区材料，并与 v1 做几何对照。",
  "designSize": { "width": 1280, "height": 720 },
  "edgeSide": "left",
  "bpm": 92,
  "beatsPerBar": 4,
  "halfBeatMs": 326.087,
  "traceArbitration": {
    "checkpoint": "halfBeat",
    "gripExtremeEdgeX": 0.045,
    "gripMaxDriftNorm": 0.012,
    "cymbalSettleMinDriftNorm": 0.022,
    "cymbalInnerX": 0.07,
    "note": "左缘镜像规则：后半拍检查点停在最左外缘握带内且漂移不超过屏宽 1.2% 判为握屏；半拍内向钹心（向右）微收或漂移超过 2.2% 判为雨钹。"
  },
  "contracts": [
    {
      "id": "allow-missed-onset",
      "label": "允许漏起音",
      "short": "先辨后奏",
      "strategy": "wait-halfbeat",
      "rule": "共触区触迹先挂起，等满后半拍仲裁为雨钹后才录入音头并发声；起音相对重拍迟约半拍，契约将迟半拍与漏起音计为允许。",
      "errorTolerated": "漏起音 / 迟半拍"
    },
    {
      "id": "allow-wrong-interrupt",
      "label": "允许误打断",
      "short": "先奏后辨",
      "strategy": "commit-early",
      "rule": "指针落下立即录入并发出雨钹音头，录入的音头不可撤回；后半拍若仲裁为握屏，该音头成为误触，并可能打断上一声部持续中的雨钹长音，契约豁免误打断罚分。",
      "errorTolerated": "误打断 / 误触音头"
    }
  ],
  "zones": [
    {
      "id": "grip-edge",
      "kind": "grip-band",
      "label": "左缘握屏带",
      "side": "left",
      "rect": { "x": 0.0, "y": 0.0, "w": 0.045, "h": 1.0 },
      "answer": {
        "gesture": "孩子握稳屏幕时拇指/掌缘长按左边缘",
        "traceFirstHalf": "pointerdown 后持续按住、几乎不漂移，与雨钹按住触迹前半拍相同",
        "resolution": "后半拍仍停在最左外缘带内且静止 → 判定 grip，不发声"
      }
    },
    {
      "id": "grip-opposite",
      "kind": "grip-band",
      "label": "右缘握屏带",
      "side": "right",
      "rect": { "x": 0.955, "y": 0.0, "w": 0.045, "h": 1.0 },
      "answer": {
        "gesture": "另一侧扶屏边缘",
        "traceFirstHalf": "边缘静止长按",
        "resolution": "判定 grip，不进入两声部"
      }
    },
    {
      "id": "cymbal-edge",
      "kind": "cymbal",
      "label": "雨钹（左缘）",
      "partId": "part-cymbal",
      "rect": { "x": 0.005, "y": 0.28, "w": 0.16, "h": 0.44 },
      "center": { "x": 0.085, "y": 0.5 },
      "answer": {
        "instrument": "雨钹声部（持续按住 = 长音雨帘）",
        "referenceOnset": "每段第 1 拍重拍落下音头",
        "traceFirstHalf": "在左缘附近持续按住，与握屏长按前半拍相同",
        "resolution": "后半拍内向钹心微收（向右）/ 压力持续 → 判定 cymbal"
      }
    },
    {
      "id": "ambiguity-edge",
      "kind": "ambiguous-overlap",
      "label": "共触区：握屏 × 雨钹",
      "overlapOf": ["grip-edge", "cymbal-edge"],
      "rect": { "x": 0.005, "y": 0.28, "w": 0.04, "h": 0.44 },
      "answer": {
        "dilemma": "等待后半拍能辨出手势，却丢掉重拍；提前发声，又无法抽回已经录入的音头。",
        "checkpointMs": 326
      }
    },
    {
      "id": "droplet-1",
      "kind": "drum-pad",
      "label": "雨滴鼓 · 宫",
      "partId": "part-drum",
      "tone": 0,
      "frequency": 523.25,
      "rect": { "x": 0.30, "y": 0.40, "w": 0.115, "h": 0.22 },
      "center": { "x": 0.3575, "y": 0.51 },
      "answer": { "instrument": "雨滴鼓声部", "gesture": "点按即响", "referenceOnset": "按段落谱面拍点" }
    },
    {
      "id": "droplet-2",
      "kind": "drum-pad",
      "label": "雨滴鼓 · 角",
      "partId": "part-drum",
      "tone": 1,
      "frequency": 587.33,
      "rect": { "x": 0.45, "y": 0.40, "w": 0.115, "h": 0.22 },
      "center": { "x": 0.5075, "y": 0.51 },
      "answer": { "instrument": "雨滴鼓声部", "gesture": "点按即响", "referenceOnset": "按段落谱面拍点" }
    },
    {
      "id": "droplet-3",
      "kind": "drum-pad",
      "label": "雨滴鼓 · 徵",
      "partId": "part-drum",
      "tone": 2,
      "frequency": 659.25,
      "rect": { "x": 0.60, "y": 0.40, "w": 0.115, "h": 0.22 },
      "center": { "x": 0.6575, "y": 0.51 },
      "answer": { "instrument": "雨滴鼓声部", "gesture": "点按即响", "referenceOnset": "按段落谱面拍点" }
    },
    {
      "id": "foot-port",
      "kind": "foot-port",
      "label": "脚踏拍口（预留复核口）",
      "rect": { "x": 0.44, "y": 0.925, "w": 0.12, "h": 0.06 },
      "answer": { "purpose": "外接脚踏 / 屏幕脚踏键 / F 键", "use": "合奏中每拍踩下，结算时用脚踏拍点回归出真正入拍网格，复核触屏音头。" }
    }
  ],
  "parts": [
    {
      "id": "part-drum",
      "name": "声部一 · 雨滴鼓",
      "instrument": "rain-drum",
      "color": "#38bdf8",
      "defaultPlayer": "P1",
      "zones": ["droplet-1", "droplet-2", "droplet-3"]
    },
    {
      "id": "part-cymbal",
      "name": "声部二 · 雨钹",
      "instrument": "rain-cymbal",
      "color": "#fbbf24",
      "defaultPlayer": "P2",
      "zones": ["cymbal-edge"]
    }
  ],
  "players": [
    { "id": "P1", "name": "孩子甲", "defaultSide": "left", "defaultPart": "part-drum" },
    { "id": "P2", "name": "孩子乙", "defaultSide": "right", "defaultPart": "part-cymbal" }
  ],
  "sections": [
    {
      "id": "sec-chu-yu",
      "name": "初雨",
      "motif": "稀疏落点",
      "cues": [
        { "partId": "part-drum", "beat": 0, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-drum", "beat": 1, "zoneId": "droplet-2", "tone": 1 },
        { "partId": "part-drum", "beat": 2, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-drum", "beat": 3, "zoneId": "droplet-3", "tone": 2 },
        { "partId": "part-cymbal", "beat": 0, "zoneId": "cymbal-edge", "kind": "hold-start", "durBeats": 4 }
      ]
    },
    {
      "id": "sec-zhou-yu",
      "name": "骤雨",
      "motif": "半拍切分",
      "cues": [
        { "partId": "part-drum", "beat": 0, "zoneId": "droplet-2", "tone": 1 },
        { "partId": "part-drum", "beat": 1.5, "zoneId": "droplet-3", "tone": 2 },
        { "partId": "part-drum", "beat": 2, "zoneId": "droplet-2", "tone": 1 },
        { "partId": "part-drum", "beat": 3.5, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-cymbal", "beat": 0, "zoneId": "cymbal-edge", "kind": "hold-start", "durBeats": 4 }
      ]
    },
    {
      "id": "sec-yu-lian",
      "name": "雨帘",
      "motif": "三连涟漪",
      "cues": [
        { "partId": "part-drum", "beat": 0, "zoneId": "droplet-3", "tone": 2 },
        { "partId": "part-drum", "beat": 1, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-drum", "beat": 2, "zoneId": "droplet-2", "tone": 1 },
        { "partId": "part-drum", "beat": 3, "zoneId": "droplet-3", "tone": 2 },
        { "partId": "part-cymbal", "beat": 0, "zoneId": "cymbal-edge", "kind": "hold-start", "durBeats": 4 }
      ]
    },
    {
      "id": "sec-yu-xie",
      "name": "雨歇",
      "motif": "渐疏收尾",
      "cues": [
        { "partId": "part-drum", "beat": 0, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-drum", "beat": 2, "zoneId": "droplet-2", "tone": 1 },
        { "partId": "part-drum", "beat": 3, "zoneId": "droplet-1", "tone": 0 },
        { "partId": "part-cymbal", "beat": 0, "zoneId": "cymbal-edge", "kind": "hold-start", "durBeats": 4 }
      ]
    }
  ]
};
  if (typeof module === 'object' && module.exports) { module.exports = data; }
  if (root) { root.RAIN_MATERIALS = root.RAIN_MATERIALS || {}; root.RAIN_MATERIALS['rain-hotzones.v2'] = data; }
})(typeof self !== 'undefined' ? self : typeof global !== 'undefined' ? global : this);
