import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// egg.js is a classic browser script: run it in a sandbox without `document` and take its object.
const sandbox = {};
runInNewContext(
  `${readFileSync(new URL('../site/egg.js', import.meta.url), 'utf8')}\nglobalThis.egg = DontClick;`,
  sandbox,
);
const { DODGES, pickSpot, START, step } = sandbox.egg;

/**
 * Copy a value made in the sandbox into a plain object of this realm, for strict comparisons.
 *
 * @param {unknown} value - The value.
 * @returns {unknown} The copy.
 */
const plain = (value) => JSON.parse(JSON.stringify(value));

/**
 * Feed events in order.
 *
 * @param {string[]} events - The events.
 * @param {object} [from] - Starting state.
 * @returns {{ state: object, actions: (string | null)[] }} Final state and every action.
 */
function run(events, from = START) {
  let state = from;
  const actions = [];
  for (const event of events) {
    const next = step(state, event);
    state = next.state;
    actions.push(next.action);
  }
  return { state, actions };
}

test('click, three dodges, two questions, collapse, then OK puts everything back', () => {
  const { state, actions } = run(['click', 'approach', 'approach', 'approach', 'approach', 'yes', 'yes', 'ok']);
  assert.equal(DODGES, 3);
  assert.deepEqual(actions, ['warn', 'dodge', 'dodge', 'dodge', 'ask', 'ask-again', 'collapse', 'reset']);
  assert.deepEqual(state, START);
});

test('a keyboard click counts as an approach once warned', () => {
  assert.deepEqual(run(['click', 'click']).actions, ['warn', 'dodge']);
});

test('no at either question starts over', () => {
  const ready = ['click', 'approach', 'approach', 'approach', 'approach'];
  assert.deepEqual(run([...ready, 'no']).state, START);
  assert.deepEqual(run([...ready, 'yes', 'no']), {
    state: START,
    actions: ['warn', 'dodge', 'dodge', 'dodge', 'ask', 'ask-again', 'reset'],
  });
});

test('events that do not apply change nothing', () => {
  assert.deepEqual(run(['approach', 'yes', 'ok']), { state: START, actions: [null, null, null] });
  assert.deepEqual(run(['click', 'yes']).actions, ['warn', null]);
  assert.deepEqual(run(['click', 'approach', 'approach', 'approach', 'approach', 'approach']).actions.at(-1), null);
  const collapsed = run(['click', 'approach', 'approach', 'approach', 'approach', 'yes', 'yes']).state;
  assert.deepEqual(run(['click', 'no', 'approach'], collapsed), { state: collapsed, actions: [null, null, null] });
});

test('pickSpot stays inside the viewport and away from the points to avoid', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const view = { width: 1280, height: 800 };
  const size = { width: 120, height: 40 };
  for (let i = 0; i < 200; i++) {
    const avoid = [{ x: random() * 1280, y: random() * 800 }];
    const { left, top } = pickSpot(random, view, size, avoid);
    assert.ok(left >= 16 && left + size.width <= view.width - 16, `left ${left}`);
    assert.ok(top >= 16 && top + size.height <= view.height - 16, `top ${top}`);
    const d = Math.hypot(avoid[0].x - (left + 60), avoid[0].y - (top + 20));
    assert.ok(d >= 240, `too close: ${d}`);
  }
});

test('pickSpot falls back to the farthest try when nothing is far enough', () => {
  const tiny = plain(pickSpot(() => 0.5, { width: 100, height: 60 }, { width: 80, height: 40 }, [{ x: 50, y: 30 }]));
  assert.deepEqual(tiny, { left: 16, top: 16 });
  const sequence = [0, 0, 0.99, 0.99];
  let i = 0;
  const spot = pickSpot(() => sequence[i++ % 4], { width: 400, height: 400 }, { width: 10, height: 10 }, [
    { x: 21, y: 21 },
    { x: 379, y: 379 },
  ]);
  assert.ok(spot.left === 16 || spot.left > 300);
});
