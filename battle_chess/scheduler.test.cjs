// Run with node --test battle_chess/scheduler.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(__dirname + '/app.js', 'utf8');

// Run the actual turn logic and click handlers without loading WebGL.
function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, start);
  return source.slice(first, last);
}

async function capture(t, timedMode = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const animation = Promise.withResolvers();
  const noop = () => {};
  const button = () => ({ addEventListener(_, fn) { this.click = fn; } });
  let moves = 0;
  const state = {
    CPU_MOVE_DELAY_MS: Number(source.match(/CPU_MOVE_DELAY_MS = (\d+)/)[1]),
    cpuEnabled: true, cpuColor: 'w', cpuThinking: false, cpuTurnToken: 0,
    cpuTimer: null, captureAnimating: false, pendingPromotion: null,
    timedMode, timedOutColor: null, clockMs: { w: 5000, b: 100 }, lastClockTick: 0,
    performance: { now: () => 0 }, window: { setTimeout }, clearTimeout,
    settings: { battleAnimations: true }, reducedMotion: false,
    cpuSideBtn: button(), cpuModeBtn: button(), undoBtn: {}, resetBtn: {}, flipBtn: {},
    sceneHost: { setAttribute: noop, removeAttribute: noop },
    game: {
      turn: () => moves % 2 ? 'b' : 'w', isGameOver: () => false, get: noop,
      move: m => ({ ...m, captured: ++moves === 1 }),
      undo: () => moves--, history: () => Array(moves),
    },
    playBattleCapture: () => animation.promise,
    chooseCpuMove: t.mock.fn(() => ({ from: 'e4', to: 'd5' })),
    saveCpuPreferences: noop, cancelSelection: noop, syncCpuControls: noop,
    renderClock: noop, renderPieces: noop, updateStatus: noop, updateOverlays: noop,
    refreshLastMoveFromHistory: noop,
  };
  vm.runInNewContext([
    ...['isCpuTurn', 'cancelCpuTurn', 'scheduleCpuTurn', 'tickChessClock', 'completeMove', 'undoMove']
      .map(name => section((name === 'completeMove' ? 'async ' : '') + 'function ' + name + '(', '\n}') + '\n}'),
    section("cpuModeBtn.addEventListener('click'", 'checkmateNewGameBtn.addEventListener'),
  ].join('\n'), state);
  state.scheduleCpuTurn(0);
  t.mock.timers.tick(0);
  assert.equal(state.captureAnimating, true);
  state.cpuSideBtn.click();
  return { state, count: () => moves, async finish() {
    animation.resolve();
    await new Promise(setImmediate);
  } };
}

test('side switch during CPU capture waits for animation and plays once', async t => {
  const { state, count, finish } = await capture(t);
  t.mock.timers.tick(560);
  assert.equal(count(), 1);
  await finish();
  t.mock.timers.tick(1000);
  assert.equal(count(), 2);
  assert.equal(state.chooseCpuMove.mock.callCount(), 2);
  assert.equal(state.cpuTimer, null);
});

for (const control of ['cpuModeBtn', 'cpuSideBtn']) {
  test(control + ' cancels the pending reply when control returns to a human', async t => {
    const { state, count, finish } = await capture(t);
    state[control].click();
    await finish();
    t.mock.timers.tick(1000);
    assert.equal(count(), 1);
    assert.equal(state.cpuThinking, false);
  });
}

test('clock pauses during capture and timeout cancels the reply', async t => {
  const { state, count, finish } = await capture(t, true);
  state.tickChessClock(560);
  assert.equal(state.clockMs.b, 100);
  await finish();
  state.tickChessClock(101);
  assert.equal(state.timedOutColor, 'b');
  t.mock.timers.tick(1000);
  assert.equal(count(), 1);
});

test('undo is blocked during capture and cancels a queued reply afterwards', async t => {
  const { state, count, finish } = await capture(t);
  state.undoMove();
  assert.equal(count(), 1);
  await finish();
  state.undoMove();
  t.mock.timers.tick(1000);
  assert.equal(count(), 0);
});
