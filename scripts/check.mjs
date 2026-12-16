// Check that the portfolio still says what the project repositories say.
//
// Every number on the page sits in an element with `data-repo` (the repository) and `data-quote`
// (a phrase copied from that repository's README). The check fails when:
// - a quote is no longer in the README (the number changed, or the sentence was rewritten);
// - the number shown is not part of its own quote (a typo on this page);
// - a GIF copied from a repository (`data-source`) differs from the file on that repository's main;
// - an absolute link does not answer with a 2xx/3xx status.
//
// Usage: node scripts/check.mjs            (exit 0 when in sync, 1 otherwise)
//        node scripts/check.mjs --offline  (only the checks that need no network)

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** GitHub account that owns the repositories. */
export const OWNER = 'chri-loco';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/**
 * Turn HTML or Markdown text into comparable plain text: decode the few entities the page uses,
 * drop Markdown emphasis, code ticks and blockquote markers, collapse whitespace.
 *
 * @param {string} text - HTML or Markdown.
 * @returns {string} Plain text on one line.
 */
export function normalise(text) {
  return text
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name) => ENTITIES[name])
    .replace(/ /g, ' ')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Read the attributes of one tag.
 *
 * @param {string} source - The text between the tag name and `>`.
 * @returns {Record<string, string>} Attribute values by name.
 */
function attributes(source) {
  const out = {};
  for (const match of source.matchAll(/([\w-]+)="([^"]*)"/g)) {
    out[match[1]] = match[2];
  }
  return out;
}

/**
 * The quoted numbers of a page.
 *
 * @param {string} html - The page.
 * @returns {{ repo: string, quote: string, text: string }[]} One entry per element with
 *   `data-quote`; quote and text are normalised.
 */
export function claims(html) {
  const found = [];
  for (const match of html.matchAll(/<(\w+)\s([^>]*\bdata-quote="[^"]*"[^>]*)>([^<]*)<\/\1\s*>/g)) {
    const attrs = attributes(match[2]);
    found.push({
      repo: attrs['data-repo'] ?? '',
      quote: normalise(attrs['data-quote'] ?? ''),
      text: normalise(match[3]),
    });
  }
  return found;
}

/**
 * The media files copied from a repository.
 *
 * @param {string} html - The page.
 * @returns {{ repo: string, source: string, src: string }[]} One entry per element with
 *   `data-source`: the repository, the path there, and the path on this site.
 */
export function media(html) {
  const found = [];
  for (const match of html.matchAll(/<\w+\s([^>]*\bdata-source="[^"]*"[^>]*)>/g)) {
    const attrs = attributes(match[1]);
    found.push({ repo: attrs['data-repo'] ?? '', source: attrs['data-source'] ?? '', src: attrs.src ?? '' });
  }
  return found;
}

/**
 * The absolute links of a page, without fragments, each once.
 *
 * @param {string} html - The page.
 * @returns {string[]} The URLs in order of first appearance.
 */
export function links(html) {
  const urls = [...html.matchAll(/href="(https?:\/\/[^"#]+)(?:#[^"]*)?"/g)].map((m) => m[1]);
  return [...new Set(urls)];
}

/**
 * Raw URL of a file on a repository's main branch.
 *
 * @param {string} repo - Repository name.
 * @param {string} path - Path in the repository.
 * @returns {string} The URL.
 */
export function rawUrl(repo, path) {
  return `https://raw.githubusercontent.com/${OWNER}/${repo}/main/${path}`;
}

/**
 * SHA-256 of some bytes.
 *
 * @param {Uint8Array} bytes - The bytes.
 * @returns {string} Hex digest.
 */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Every disagreement between the page and the repositories.
 *
 * @param {string} html - The page.
 * @param {object} deps - Where data comes from.
 * @param {(repo: string) => Promise<string>} deps.readme - A repository's README.
 * @param {(repo: string, path: string) => Promise<Uint8Array>} deps.remoteFile - A file on a
 *   repository's main.
 * @param {(src: string) => Promise<Uint8Array>} deps.localFile - A file of this site.
 * @param {((url: string) => Promise<number>) | null} deps.status - HTTP status of a URL, or
 *   `null` to skip the link check.
 * @returns {Promise<string[]>} Problems, empty when in sync.
 */
export async function check(html, deps) {
  const problems = [];
  const found = claims(html);
  if (found.length === 0) {
    problems.push('no data-quote elements found on the page');
  }
  const readmes = new Map();
  for (const { repo, quote, text } of found) {
    if (!readmes.has(repo)) {
      readmes.set(repo, normalise(await deps.readme(repo)));
    }
    if (!quote.includes(text)) {
      problems.push(`${repo}: "${text}" is not part of its quote "${quote}"`);
    }
    if (!readmes.get(repo).includes(quote)) {
      problems.push(`${repo}: README no longer says "${quote}"`);
    }
  }
  for (const { repo, source, src } of media(html)) {
    const [remote, local] = await Promise.all([deps.remoteFile(repo, source), deps.localFile(src)]);
    if (sha256(remote) !== sha256(local)) {
      problems.push(`${repo}: ${src} differs from ${source} on main`);
    }
  }
  if (deps.status !== null) {
    for (const url of links(html)) {
      const code = await deps.status(url);
      if (code < 200 || code >= 400) {
        problems.push(`link ${url} answered ${code}`);
      }
    }
  }
  return problems;
}

/**
 * Fetch a URL.
 *
 * @param {string} url - The URL.
 * @returns {Promise<Response>} The response, after checking it is OK.
 * @throws {Error} When the status is not 2xx.
 */
async function get(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return response;
}

/**
 * HTTP status of a URL, retried while the answer looks temporary (a network error, 429 or 5xx),
 * so a passing hiccup on github.com does not block a deploy.
 *
 * @param {(url: string) => Promise<number>} fetchStatus - One attempt; may throw.
 * @param {string} url - The URL.
 * @param {number} [tries] - Attempts in all.
 * @param {(ms: number) => Promise<void>} [wait] - Pause between attempts (1 s, then 2 s, ...).
 * @returns {Promise<number>} The last status, 0 when every attempt threw.
 */
export async function statusWithRetry(
  fetchStatus,
  url,
  tries = 3,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  let status = 0;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      status = await fetchStatus(url);
    } catch {
      status = 0;
    }
    if (status !== 0 && status !== 429 && status < 500) {
      return status;
    }
    if (attempt < tries) {
      await wait(1000 * attempt);
    }
  }
  return status;
}

/**
 * Run the check on `site/index.html`.
 *
 * @param {string[]} argv - Command-line arguments (`--offline` skips the link check).
 * @param {string} root - Repository root.
 * @returns {Promise<number>} Exit code.
 */
export async function main(argv, root) {
  const html = await readFile(join(root, 'site', 'index.html'), 'utf8');
  const problems = await check(html, {
    readme: async (repo) => (await get(rawUrl(repo, 'README.md'))).text(),
    remoteFile: async (repo, path) => new Uint8Array(await (await get(rawUrl(repo, path))).arrayBuffer()),
    localFile: async (src) => new Uint8Array(await readFile(join(root, 'site', src))),
    status: argv.includes('--offline')
      ? null
      : (url) => statusWithRetry(async (u) => (await fetch(u, { redirect: 'follow' })).status, url),
  });
  for (const problem of problems) {
    console.error(`✗ ${problem}`);
  }
  if (problems.length === 0) {
    console.log(`portfolio in sync: ${claims(html).length} numbers, ${media(html).length} media files checked`);
  }
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), join(dirname(fileURLToPath(import.meta.url)), '..'));
}
