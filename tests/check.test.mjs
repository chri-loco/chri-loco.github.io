import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { check, claims, links, media, normalise, rawUrl, sha256, statusWithRetry } from '../scripts/check.mjs';

const PAGE = `
<p><strong data-repo="alpha" data-quote="wins 54.2% of 1 800 matches">54.2%</strong>
<span>of <span data-repo="alpha" data-quote="wins 54.2% of 1 800 matches">1&nbsp;800</span></span>
<img src="media/a.gif" data-repo="alpha" data-source="docs/a.gif" alt="" />
<a href="https://example.com/x#part">x</a> <a href="https://example.com/x">again</a>
<a href="#local">local</a></p>`;

const README = '> **The best network\n> wins 54.2% of 1 800 matches** against `bots`.';

/**
 * Dependencies that answer from memory.
 *
 * @param {object} [over] - Overrides.
 * @returns {object} The deps for `check`.
 */
function deps(over = {}) {
  return {
    readme: async () => README,
    remoteFile: async () => new Uint8Array([1, 2, 3]),
    localFile: async () => new Uint8Array([1, 2, 3]),
    status: async () => 200,
    ...over,
  };
}

test('normalise drops markdown, entities and line breaks', () => {
  assert.equal(normalise(README), 'The best network wins 54.2% of 1 800 matches against bots.');
  assert.equal(normalise('a&amp;b&nbsp;c &#39;d&#39;'), "a&b c 'd'");
});

test('claims, media and links are read from the page', () => {
  assert.deepEqual(claims(PAGE), [
    { repo: 'alpha', quote: 'wins 54.2% of 1 800 matches', text: '54.2%' },
    { repo: 'alpha', quote: 'wins 54.2% of 1 800 matches', text: '1 800' },
  ]);
  assert.deepEqual(media(PAGE), [{ repo: 'alpha', source: 'docs/a.gif', src: 'media/a.gif' }]);
  assert.deepEqual(links(PAGE), ['https://example.com/x']);
  assert.equal(rawUrl('alpha', 'README.md'), 'https://raw.githubusercontent.com/chri-loco/alpha/main/README.md');
  assert.equal(sha256(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('a page in sync has no problems', async () => {
  assert.deepEqual(await check(PAGE, deps()), []);
});

test('a number that drifted in the README is caught', async () => {
  const problems = await check(PAGE, deps({ readme: async () => 'wins 55.0% of 1 800 matches' }));
  assert.equal(problems.length, 2);
  assert.match(problems[0], /README no longer says "wins 54.2% of 1 800 matches"/);
});

test('a number that is not in its own quote is caught', async () => {
  const page = '<b data-repo="alpha" data-quote="wins 54.2% of 1 800 matches">45.2%</b>';
  assert.deepEqual(await check(page, deps()), ['alpha: "45.2%" is not part of its quote "wins 54.2% of 1 800 matches"']);
});

test('a stale media copy and a broken link are caught; links can be skipped', async () => {
  const problems = await check(
    PAGE,
    deps({ localFile: async () => new Uint8Array([9]), status: async () => 404 }),
  );
  assert.deepEqual(problems, [
    'alpha: media/a.gif differs from docs/a.gif on main',
    'link https://example.com/x answered 404',
  ]);
  assert.deepEqual(await check(PAGE, deps({ status: null })), []);
});

test('a page without quotes fails', async () => {
  assert.deepEqual(await check('<p>nothing</p>', deps()), ['no data-quote elements found on the page']);
});

test('the real page quotes every number it shows', async () => {
  const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
  const found = claims(html);
  assert.ok(found.length > 0, 'no claims');
  // Every project card names its repository, and every number in it is quoted.
  const cards = [...html.matchAll(/<article class="card" id="([\w.-]+)"/g)].map((m) => m[1]);
  assert.ok(cards.length > 0, 'no project cards');
  for (const { repo, quote, text } of found) {
    assert.ok(cards.includes(repo), `${repo} has no card`);
    assert.ok(quote.includes(text), `${text} not in ${quote}`);
  }
  for (const { repo } of media(html)) {
    assert.ok(cards.includes(repo), `${repo} has no card`);
  }
});

test('a temporary failure is retried, a real answer is not', async () => {
  const waits = [];
  const wait = async (ms) => {
    waits.push(ms);
  };
  const answers = (list) => {
    let i = 0;
    return async () => {
      const next = list[i++];
      if (next instanceof Error) {
        throw next;
      }
      return next;
    };
  };
  assert.equal(await statusWithRetry(answers([504, new Error('reset'), 200]), 'u', 3, wait), 200);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(await statusWithRetry(answers([404]), 'u', 3, wait), 404);
  assert.equal(await statusWithRetry(answers([429, 503, 502]), 'u', 3, wait), 502);
  assert.equal(await statusWithRetry(answers([new Error('x'), new Error('y')]), 'u', 2, wait), 0);
  assert.equal(await statusWithRetry(answers([301]), 'u', 1, wait), 301);
});
