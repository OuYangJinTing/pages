// 情绪扭蛋机 · 纯逻辑测试（node test/test-logic.js）
// 从 index.html 中抽取 <script id="logic"> 块，在 node 的 vm 里执行。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const htmlPath = path.join(__dirname, '..', 'index.html');
const ids = ['oneshot', 'rapid', 'comeback', 'tester', 'twostroke', 'rhythm'];
let MG = null;
const failures = [];
let passed = 0;

function loadLogic() {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const m = html.match(/<script id="logic">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('logic block <script id="logic"> not found in index.html');
  const mod = { exports: {} };
  vm.runInNewContext(m[1], { module: mod, exports: mod.exports }, { filename: 'logic.js' });
  return mod.exports;
}

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok   ' + name);
  } catch (err) {
    failures.push([name, err]);
    console.log('FAIL ' + name + '\n     ' + (err && err.message));
  }
}

try {
  MG = loadLogic();
} catch (err) {
  console.log('FAIL load logic — ' + err.message);
  process.exit(1);
}

test('6 inputs: unique ids, labels ≤4 chars, distinct flavors, non-empty tags', () => {
  assert.strictEqual(MG.INPUTS.length, 6);
  assert.strictEqual(new Set(MG.INPUTS.map(i => i.id)).size, 6);
  assert.strictEqual(new Set(MG.INPUTS.map(i => i.flavor)).size, 6);
  for (const i of MG.INPUTS) {
    assert.ok(i.label.length >= 2 && i.label.length <= 4, i.label);
    assert.ok(i.flavor.length >= 2, i.flavor);
    assert.ok(i.tag.startsWith('#'), i.tag);
  }
  // vm 里创建的数组原型与宿主不同，用字符串比较避免 deepStrictEqual 的原型误报
  assert.strictEqual(MG.INPUTS.map(i => i.id).join(','), 'zaoba,jiaban,lunwen,yidu,gaigao,zhouyi');
  assert.strictEqual(MG.INPUTS.find(i => i.id === 'jiaban').flavor, '焦糖黑巧');
});

test('6 personas: numbered 01–06, distinct names/textures/colors, full share copy', () => {
  assert.strictEqual(MG.PERSONAS.length, 6);
  assert.strictEqual(MG.PERSONAS.map(p => p.id).join(','), ids.join(','));
  assert.strictEqual(MG.PERSONAS.map(p => p.no).join(','), '1,2,3,4,5,6');
  for (const p of MG.PERSONAS) {
    assert.ok(p.name && p.name.endsWith('型'), p.name);
    assert.ok(p.texture && p.tagline && p.blessing && p.yi && p.ji, p.id);
    assert.ok(Array.isArray(p.desc) && p.desc.length === 2 && p.desc.every(Boolean), p.id);
    assert.ok(/^#[0-9A-Fa-f]{6}$/.test(p.color), p.color);
  }
  assert.strictEqual(new Set(MG.PERSONAS.map(p => p.name)).size, 6);
  assert.strictEqual(new Set(MG.PERSONAS.map(p => p.texture)).size, 6);
  assert.strictEqual(MG.HOLD_MS, 5000);
});

test('single uninterrupted hold → oneshot', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 1, firstHold: 5000, maxGap: 0, longestHold: 5000, elapsed: 5000 }), 'oneshot');
});

test('7+ presses → rapid', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 7, firstHold: 700, maxGap: 120, longestHold: 800, elapsed: 5800 }), 'rapid');
  assert.strictEqual(MG.pickPersona({ pressCount: 12, firstHold: 300, maxGap: 90, longestHold: 600, elapsed: 6000 }), 'rapid');
});

test('a pause of 1.5s+ (2–6 presses) → comeback', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 2, firstHold: 1400, maxGap: 1500, longestHold: 3600, elapsed: 6000 }), 'comeback');
  assert.strictEqual(MG.pickPersona({ pressCount: 4, firstHold: 900, maxGap: 3000, longestHold: 1500, elapsed: 7500 }), 'comeback');
});

test('short first tap then long hold → tester', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 2, firstHold: 300, maxGap: 200, longestHold: 4700, elapsed: 5300 }), 'tester');
  assert.strictEqual(MG.pickPersona({ pressCount: 3, firstHold: 350, maxGap: 500, longestHold: 3000, elapsed: 5500 }), 'tester');
});

test('two long holds, short gap → twostroke', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 2, firstHold: 2300, maxGap: 400, longestHold: 2700, elapsed: 5400 }), 'twostroke');
});

test('3–6 steady holds with short gaps → rhythm', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 3, firstHold: 1200, maxGap: 300, longestHold: 1800, elapsed: 5700 }), 'rhythm');
  assert.strictEqual(MG.pickPersona({ pressCount: 6, firstHold: 700, maxGap: 1400, longestHold: 1000, elapsed: 6050 }), 'rhythm');
});

test('rule precedence: rapid > comeback > tester > twostroke > rhythm', () => {
  assert.strictEqual(MG.pickPersona({ pressCount: 8, firstHold: 100, maxGap: 2400, longestHold: 900, elapsed: 9000 }), 'rapid');
  assert.strictEqual(MG.pickPersona({ pressCount: 2, firstHold: 100, maxGap: 2000, longestHold: 4900, elapsed: 7000 }), 'comeback');
  assert.strictEqual(MG.pickPersona({ pressCount: 2, firstHold: 100, maxGap: 200, longestHold: 4900, elapsed: 5300 }), 'tester');
});

test('all six personas reachable from SAMPLE metrics', () => {
  assert.deepStrictEqual(Object.keys(MG.SAMPLE).sort(), [...ids].sort());
  for (const id of ids) assert.strictEqual(MG.pickPersona(MG.SAMPLE[id]), id, id);
});

test('computeStats: integers 0–100, derived from metrics', () => {
  const a = MG.computeStats(MG.SAMPLE.oneshot);
  const b = MG.computeStats(MG.SAMPLE.rapid);
  for (const k of ['stress', 'speed', 'chill']) {
    for (const s of [a, b]) {
      assert.ok(Number.isInteger(s[k]) && s[k] >= 0 && s[k] <= 100, k + '=' + s[k]);
    }
  }
  assert.ok(a.stress > b.stress, 'one long hold should out-stress rapid taps');
  assert.ok(b.speed > a.speed, 'many presses should out-speed one press');
  assert.ok(MG.computeStats(MG.SAMPLE.comeback).chill > a.chill, 'a long pause should raise chill');
});

test('candyName: flavor + texture, all 36 combos unique', () => {
  const seen = new Set();
  for (const i of MG.INPUTS) {
    for (const p of MG.PERSONAS) {
      const n = MG.candyName(i.id, p.id);
      assert.ok(n.includes(i.flavor) && n.includes(p.texture), n);
      assert.ok(!seen.has(n), 'duplicate ' + n);
      seen.add(n);
    }
  }
  assert.strictEqual(MG.candyName('jiaban', 'comeback'), '焦糖黑巧夹心糖');
  assert.strictEqual(MG.candyName('zaoba', 'oneshot'), '燕麦拿铁硬糖');
});

test('buildCaption: input, candy, persona, stats, url, hashtags incl. input tag', () => {
  const metrics = MG.SAMPLE.comeback;
  const url = 'https://example.test/mood-gacha/?from=jiaban&p=comeback';
  const cap = MG.buildCaption({ inputId: 'jiaban', personaId: 'comeback', metrics, url });
  for (const frag of ['加班', '焦糖黑巧夹心糖', '间歇努力型', '抗压', '手速', '松弛', '理直气壮歇一会', '骂自己拖延', url, '#情绪扭蛋机', '#解压小游戏', '#打工人日常']) {
    assert.ok(cap.includes(frag), 'missing ' + frag + '\n' + cap);
  }
  const st = MG.computeStats(metrics);
  assert.ok(cap.includes(st.stress + '%') && cap.includes(st.speed + '%') && cap.includes(st.chill + '%'));
  assert.ok((cap.match(/#/g) || []).length >= 5, 'at least 5 hashtags');
});

test('inputById / personaById reject unknown ids', () => {
  assert.strictEqual(MG.inputById('nope'), null);
  assert.strictEqual(MG.personaById('nope'), null);
  assert.strictEqual(MG.inputById('yidu').label, '已读不回');
});

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exit(1);
