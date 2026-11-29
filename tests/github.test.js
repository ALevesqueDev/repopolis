import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRepoInput, fetchRepository, GitHubError } from '../src/github.js';

test('parses the different ways people paste a repository', () => {
  const expected = { owner: 'facebook', repo: 'react' };
  for (const input of [
    'facebook/react',
    ' facebook/react ',
    'github.com/facebook/react',
    'https://github.com/facebook/react',
    'https://www.github.com/facebook/react/tree/main/packages',
    'https://github.com/facebook/react.git',
    'git@github.com:facebook/react.git',
    'https://github.com/facebook/react?tab=readme',
  ]) {
    assert.deepEqual(parseRepoInput(input), expected, input);
  }
});

test('keeps dots and dashes in names', () => {
  assert.deepEqual(parseRepoInput('vercel/next.js'), { owner: 'vercel', repo: 'next.js' });
});

test('rejects input that is not a repository', () => {
  for (const input of ['', 'react', 'facebook/', 'face book/react', 'https://example.com', 'facebook/..', '../react', 'a/.']) {
    assert.throws(() => parseRepoInput(input), GitHubError, input);
  }
});

/** Minimal fake of fetch: maps URL substrings to responses. */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.includes(k));
    const { status = 200, body = {}, headers = {} } = routes[key];
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: async () => body,
    };
  };
  impl.calls = calls;
  return impl;
}

test('fetches metadata then the recursive tree, keeping only files', async () => {
  const fetchImpl = fakeFetch({
    '/git/trees/': { body: { truncated: false, tree: [
      { path: 'src', type: 'tree' },
      { path: 'src/a.js', type: 'blob', size: 120 },
      { path: 'README.md', type: 'blob', size: 40 },
    ] } },
    '/repos/acme/rocket': { body: { default_branch: 'trunk', description: 'Fast', stargazers_count: 42, name: 'rocket', owner: { login: 'acme' } } },
  });
  const result = await fetchRepository('acme', 'rocket', { fetchImpl, token: 'abc' });
  assert.equal(result.branch, 'trunk');
  assert.equal(result.stars, 42);
  assert.deepEqual(result.files, [['src/a.js', 120], ['README.md', 40]]);
  assert.match(fetchImpl.calls[1].url, /git\/trees\/trunk\?recursive=1$/);
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer abc');
});

test('explains a rate limit with the reset time', async () => {
  const fetchImpl = fakeFetch({ '/repos/': { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' } } });
  await assert.rejects(fetchRepository('a', 'b', { fetchImpl }), (error) => {
    assert.equal(error.rateLimited, true);
    assert.match(error.message, /60 requests per hour/);
    return true;
  });
});

test('explains a missing repository', async () => {
  const fetchImpl = fakeFetch({ '/repos/': { status: 404 } });
  await assert.rejects(fetchRepository('a', 'missing', { fetchImpl }), /a\/missing was not found/);
});

test('explains an empty repository', async () => {
  const fetchImpl = fakeFetch({
    '/git/trees/': { status: 409 },
    '/repos/a/empty': { body: { default_branch: 'main' } },
  });
  await assert.rejects(fetchRepository('a', 'empty', { fetchImpl }), /is empty/);
});

test('turns a network failure into a readable error', async () => {
  const fetchImpl = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(fetchRepository('a', 'b', { fetchImpl }), /Could not reach GitHub \(Failed to fetch\)/);
});
