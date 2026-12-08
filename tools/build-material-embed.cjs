#!/usr/bin/env node
/* 从 materials/*.json 生成同名 .js 内嵌镜像，保证 file:// 直接打开时也能读到对照材料。 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'rain-rehearsal', 'materials');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
let changed = 0;
for (const file of files) {
  const jsonPath = path.join(dir, file);
  const key = file.replace(/\.json$/, '');
  const json = fs.readFileSync(jsonPath, 'utf8');
  JSON.parse(json); // 校验
  const content = `// AUTO-GENERATED from ${file} by tools/build-material-embed.cjs — do not edit.\n` +
    `(function (root, factory) {\n` +
    `  var data = ${json.trim()};\n` +
    `  if (typeof module === 'object' && module.exports) { module.exports = data; }\n` +
    `  if (root) { root.RAIN_MATERIALS = root.RAIN_MATERIALS || {}; root.RAIN_MATERIALS['${key}'] = data; }\n` +
    `})(typeof self !== 'undefined' ? self : typeof global !== 'undefined' ? global : this);\n`;
  const jsPath = path.join(dir, key + '.js');
  const old = fs.existsSync(jsPath) ? fs.readFileSync(jsPath, 'utf8') : null;
  if (old !== content) { fs.writeFileSync(jsPath, content); changed++; console.log('wrote', path.relative(path.join(__dirname, '..'), jsPath)); }
}
console.log('material embeds up to date, changed:', changed);
