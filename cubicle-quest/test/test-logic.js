// 打工大富翁 · 纯逻辑测试（node test/test-logic.js）
// 从 index.html 中抽取 <script id="logic"> 块，在 node 的 vm 里执行。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const htmlPath = path.join(__dirname, '..', 'index.html');
const ENDING_IDS = ['halfdead', 'slackking', 'rich', 'broke', 'smooth', 'grind'];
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

const { MODES, TILES, ENDINGS, SAMPLE } = MG;

test('3 modes with names, icons, stats and hashtags', () => {
  assert.strictEqual(MODES.length, 3);
  assert.strictEqual(MODES.map(m => m.id).join(','), 'bigcorp,smallco,remote');
  for (const m of MODES) {
    assert.ok(m.name && m.desc && m.icon, m.id);
    assert.ok(m.tag && m.tag.startsWith('#'), m.id);
    for (const k of ['energy', 'slack', 'money']) assert.ok(Number.isFinite(m[k]), k);
  }
});

test('20 tiles: ids 1..20, short labels, tone colors, title + text; 5 choice tiles', () => {
  assert.strictEqual(TILES.length, 20);
  assert.strictEqual(TILES.map(t => t.id).join(','), Array.from({ length: 20 }, (_, i) => i + 1).join(','));
  let choiceCount = 0;
  for (const t of TILES) {
    assert.ok(t.name.length >= 1 && t.name.length <= 4, t.id + ':' + t.name);
    assert.ok(/^#[0-9A-Fa-f]{6}$/.test(t.tone), t.tone);
    assert.ok(t.icon && t.title && t.text, t.id);
    if (t.choices) {
      choiceCount++;
      assert.ok(Array.isArray(t.choices) && t.choices.length >= 2, t.id);
      for (const c of t.choices) {
        assert.ok(c.label && c.reply && c.effects, t.id);
      }
    } else {
      assert.ok(t.effects && typeof t.effects === 'object', t.id);
    }
  }
  assert.ok(choiceCount >= 4, 'expected at least 4 choice tiles, got ' + choiceCount);
  assert.ok(TILES[0].name === '打卡' && TILES[19].name === '下班');
});

test('6 endings: numbered 01–06, distinct names/subs/colors, full share copy', () => {
  assert.strictEqual(ENDINGS.length, 6);
  assert.strictEqual(ENDINGS.map(e => e.id).join(','), ENDING_IDS.join(','));
  assert.strictEqual(ENDINGS.map(e => e.no).join(','), '1,2,3,4,5,6');
  for (const e of ENDINGS) {
    assert.ok(e.name && e.sub && e.tagline && e.yi && e.ji && e.blessing, e.id);
    assert.ok(Array.isArray(e.desc) && e.desc.length === 2 && e.desc.every(Boolean), e.id);
    for (const k of ['color', 'light', 'burst']) assert.ok(/^#[0-9A-Fa-f]{6}$/.test(e[k]), e.id + ':' + k);
  }
  assert.strictEqual(new Set(ENDINGS.map(e => e.name)).size, 6);
  assert.strictEqual(new Set(ENDINGS.map(e => e.color)).size, 6);
});

test('createRun applies the work-mode start stats and the 打卡 tile', () => {
  const big = MG.createRun('bigcorp');
  assert.strictEqual(big.pos, 1);
  assert.strictEqual(big.energy, 45);
  assert.strictEqual(big.slack, 20);
  assert.strictEqual(big.money, 120);
  assert.strictEqual(big.log.length, 1);
  assert.strictEqual(big.visited.join(','), '1');
  assert.strictEqual(big.ended, false);
  const small = MG.createRun('smallco');
  assert.deepStrictEqual([small.energy, small.slack, small.money], [55, 40, 90]);
  const remote = MG.createRun('remote');
  assert.deepStrictEqual([remote.energy, remote.slack, remote.money], [67, 30, 110]);
});

test('advance moves, records rolls, de-dupes visited, caps at 20 and clamps die to 1..6', () => {
  const run = MG.createRun('bigcorp'); // pos 1
  const a = MG.advance(run, 3);
  assert.deepStrictEqual([a.from, a.to, a.die], [1, 4, 3]);
  assert.strictEqual(run.pos, 4);
  assert.strictEqual(run.rolls.join(','), '3');
  assert.strictEqual(run.visited.join(','), '1,4');
  MG.advance(run, 99);                 // clamped to 6 → 10
  assert.strictEqual(run.pos, 10);
  assert.strictEqual(run.rolls[1], 6);
  MG.advance(run, 6);                  // 16
  MG.advance(run, 99);                 // capped at 20
  assert.strictEqual(run.pos, 20);
  assert.strictEqual(run.rolls[3], 6);
  MG.advance(run, 0);                  // clamped to 1, stays at 20, no duplicate visited
  assert.strictEqual(run.pos, 20);
  assert.strictEqual(run.rolls[4], 1);
  assert.strictEqual(run.visited.join(','), '1,4,10,16,20');
});

test('resolveTile applies a choice with exact effects + reply + log entry', () => {
  const run = MG.createRun('bigcorp'); // 45 / 20 / 120
  const res = MG.resolveTile(run, 3, 0); // 早餐 加蛋加肠: money -10, energy +18
  assert.strictEqual(run.money, 110);
  assert.strictEqual(run.energy, 63);
  assert.ok(res.reply.length > 0);
  assert.strictEqual(res.actual.money, -10);
  assert.strictEqual(res.actual.energy, 18);
  assert.strictEqual(run.log.length, 2);
  assert.strictEqual(run.log[1].title, MG.tileAt(3).title);
  assert.strictEqual(run.choices.join(','), '0');
});

test('stats clamp to 0..100 for energy/slack and never go below 0 money', () => {
  const run = MG.createRun('bigcorp');
  run.energy = 96;
  const r1 = MG.resolveTile(run, 3, 0);
  assert.strictEqual(run.energy, 100);
  assert.strictEqual(r1.actual.energy, 4);
  run.slack = 5;
  const r2 = MG.resolveTile(run, 7, 0); // 老板: energy -8, slack -12
  assert.strictEqual(run.slack, 0);
  assert.strictEqual(r2.actual.slack, -5);
  run.money = 4;
  const r3 = MG.resolveTile(run, 3, 0); // money -10
  assert.strictEqual(run.money, 0);
  assert.strictEqual(r3.actual.money, -4);
});

test('tile 7 increments caught', () => {
  const run = MG.createRun('bigcorp');
  MG.resolveTile(run, 7, 0);
  assert.strictEqual(run.caught, 1);
  MG.resolveTile(run, 7, 0);
  assert.strictEqual(run.caught, 2);
});

test('pickEnding: ordered deterministic rules with precedence', () => {
  const P = (energy, slack, money) => MG.pickEnding({ energy, slack, money });
  assert.strictEqual(P(30, 90, 500), 'halfdead');
  assert.strictEqual(P(31, 75, 500), 'slackking');
  assert.strictEqual(P(31, 74, 170), 'rich');
  assert.strictEqual(P(31, 74, 169), 'smooth');
  assert.strictEqual(P(31, 49, 120), 'grind');
  assert.strictEqual(P(31, 60, 75), 'broke');
  assert.strictEqual(P(31, 60, 76), 'smooth');
  assert.strictEqual(P(31, 90, 60), 'slackking');
  assert.strictEqual(P(31, 40, 170), 'rich');
});

test('SAMPLE: every ending is reachable from a real dice path', () => {
  assert.strictEqual(Object.keys(SAMPLE).sort().join(','), [...ENDING_IDS].sort().join(','));
  for (const id of ENDING_IDS) {
    const s = SAMPLE[id];
    const run = MG.simulate(s.modeId, s.rolls, s.choices || []);
    assert.strictEqual(run.pos, 20, id + ' did not reach tile 20');
    assert.strictEqual(run.ended, true, id);
    assert.strictEqual(MG.pickEnding(run), id, id);
  }
});

test('simulate is deterministic and pins the rich reference path', () => {
  const a = MG.simulate('bigcorp', [3, 4, 1, 6, 5], [1, 0]);
  const b = MG.simulate('bigcorp', [3, 4, 1, 6, 5], [1, 0]);
  for (const k of ['pos', 'energy', 'slack', 'money', 'caught']) assert.strictEqual(a[k], b[k], k);
  assert.deepStrictEqual([a.energy, a.slack, a.money], [40, 20, 198]);
  assert.strictEqual(a.visited.join(','), '1,4,8,9,15,20');
  assert.strictEqual(a.rolls.join(','), '3,4,1,6,5');
  assert.strictEqual(a.choices.join(','), '1,0');
  assert.strictEqual(MG.pickEnding(a), 'rich');
});

test('routeOf + highlightOf describe the run', () => {
  const run = MG.simulate('bigcorp', [3, 4, 1, 6, 5], [1, 0]);
  const route = MG.routeOf(run);
  assert.strictEqual(route.length, run.visited.length);
  assert.strictEqual(route[0], '打卡');
  assert.strictEqual(route[route.length - 1], '下班');
  const hl = MG.highlightOf(run);
  assert.ok(hl.startsWith('今日之最'), hl);
  assert.ok(hl.length > 6);
});

test('buildCaption: mode, ending, stats, route, rolls, url, hashtags + mode tag', () => {
  const run = MG.simulate('bigcorp', [3, 4, 1, 6, 5], [1, 0]);
  const cap = MG.buildCaption({
    modeId: 'bigcorp', endingId: 'rich',
    stats: { energy: run.energy, slack: run.slack, money: run.money },
    rolls: run.rolls, route: MG.routeOf(run),
    url: 'https://example.test/cubicle-quest/?from=bigcorp&p=rich'
  });
  for (const frag of ['打工大富翁', '大厂', '闷声搞钱型', '搞钱系', '元气 40', '摸鱼 20', '余额 ¥198', '打卡 → 晨会 → 改稿 → 午饭 → 办公室 → 下班', '骰点 3·4·1·6·5', '#打工大富翁', '#大厂打工人', 'https://example.test/cubicle-quest/?from=bigcorp&p=rich', '今日宜']) {
    assert.ok(cap.includes(frag), 'missing ' + frag + '\n' + cap);
  }
});

test('seeded random playthroughs: all 6 endings occur, invariants hold', () => {
  let seed = 20261230;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const counts = {};
  for (let i = 0; i < 500; i++) {
    const mode = MODES[Math.floor(rnd() * MODES.length)].id;
    const rolls = [];
    let guard = 0;
    while (guard++ < 30) {
      rolls.push(1 + Math.floor(rnd() * 6));
      if (rolls.reduce((a, b) => a + b, 0) >= 19) break;
    }
    const choices = Array.from({ length: 8 }, () => (rnd() < 0.5 ? 0 : 1));
    const run = MG.simulate(mode, rolls, choices);
    assert.strictEqual(run.pos, 20);
    assert.ok(run.energy >= 0 && run.energy <= 100, 'energy ' + run.energy);
    assert.ok(run.slack >= 0 && run.slack <= 100, 'slack ' + run.slack);
    assert.ok(run.money >= 0, 'money ' + run.money);
    assert.strictEqual(run.log.length, run.visited.length);
    const id = MG.pickEnding(run);
    counts[id] = (counts[id] || 0) + 1;
  }
  for (const id of ENDING_IDS) assert.ok(counts[id] >= 1, 'ending never reached: ' + id + ' ' + JSON.stringify(counts));
  console.log('     distribution:', JSON.stringify(counts));
});

test('unknown ids are rejected', () => {
  assert.strictEqual(MG.modeById('nope'), null);
  assert.strictEqual(MG.tileAt(0), null);
  assert.strictEqual(MG.tileAt(21), null);
  assert.strictEqual(MG.endingById('nope'), null);
});

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exit(1);
