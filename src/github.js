/**
 * GitHub REST API client. A whole repository needs only two requests:
 *   1. GET /repos/{owner}/{repo}                              → default branch, description, stars
 *   2. GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1 → every file path with its size
 * Unauthenticated, GitHub allows 60 requests per hour per IP, so about 30 cities per hour.
 */

const API = 'https://api.github.com';
const NAME = /^[A-Za-z0-9_.-]+$/;

/** An error with a message written for the person using the app. */
export class GitHubError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, rateLimited?: boolean }} [details]
   */
  constructor(message, details = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = details.status ?? 0;
    this.rateLimited = Boolean(details.rateLimited);
  }
}

/**
 * Accept "owner/repo", "github.com/owner/repo" or a full URL (with /tree/..., .git, etc.).
 * @param {string} input
 * @returns {{ owner: string, repo: string }}
 */
export function parseRepoInput(input) {
  const cleaned = String(input || '')
    .trim()
    .replace(/^git@github\.com:/i, '')
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/[?#].*$/, '');
  const [owner, rawRepo] = cleaned.split('/');
  const repo = (rawRepo || '').replace(/\.git$/i, '');
  // "." and ".." are valid characters but would turn the API URL into a path traversal.
  const dotsOnly = (name) => /^\.+$/.test(name);
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo) || dotsOnly(owner) || dotsOnly(repo)) {
    throw new GitHubError('Enter a repository as owner/name, for example facebook/react.');
  }
  return { owner, repo };
}

/**
 * Turn a failed response into a clear GitHubError.
 * @param {Response} response
 * @param {string} fullName - "owner/repo"
 * @returns {Promise<GitHubError>}
 */
export async function describeFailure(response, fullName) {
  const remaining = response.headers.get('x-ratelimit-remaining');
  if ((response.status === 403 || response.status === 429) && remaining === '0') {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    const when = reset ? new Date(reset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'in a few minutes';
    return new GitHubError(`GitHub's limit of 60 requests per hour is reached. It resets at ${when}. Add a personal access token to keep exploring.`, { status: response.status, rateLimited: true });
  }
  if (response.status === 404) return new GitHubError(`${fullName} was not found. Check the spelling, or note that private repositories need a token.`, { status: 404 });
  if (response.status === 409) return new GitHubError(`${fullName} is empty: there are no files to build.`, { status: 409 });
  if (response.status === 401) return new GitHubError('GitHub rejected the token. Check that it is valid and not expired.', { status: 401 });
  let detail = '';
  try { detail = (await response.json()).message || ''; } catch (error) { detail = error.message; }
  return new GitHubError(`GitHub answered ${response.status}${detail ? `: ${detail}` : ''}.`, { status: response.status });
}

/**
 * Fetch a repository's metadata and its full file list.
 * @param {string} owner
 * @param {string} repo
 * @param {{ token?: string, signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{
 *   owner: string, repo: string, branch: string, description: string, stars: number,
 *   truncated: boolean, files: [string, number][]
 * }>} files are [path, sizeInBytes] pairs
 */
export async function fetchRepository(owner, repo, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  const headers = { Accept: 'application/vnd.github+json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const fullName = `${owner}/${repo}`;

  const get = async (url) => {
    let response;
    try {
      response = await fetchImpl(url, { headers, signal: options.signal });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new GitHubError(`Could not reach GitHub (${error.message}). Check your connection.`);
    }
    if (!response.ok) throw await describeFailure(response, fullName);
    return response.json();
  };

  const meta = await get(`${API}/repos/${owner}/${repo}`);
  const branch = meta.default_branch;
  const tree = await get(`${API}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const files = tree.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.size || 0]);
  if (!files.length) throw new GitHubError(`${fullName} has no files on its ${branch} branch.`);

  return {
    owner: meta.owner?.login || owner,
    repo: meta.name || repo,
    branch,
    description: meta.description || '',
    stars: meta.stargazers_count || 0,
    truncated: Boolean(tree.truncated),
    files,
  };
}
