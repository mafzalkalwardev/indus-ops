import type { Readers, Reader } from './readers';

const byteLimit = 128 * 1024;

// Fetch only pre-bound GET resources. Never accept an agent-selected origin,
// path, credential, redirect, pagination link or response-supplied command.
function aggregate(
  url: string,
  token: string | undefined,
  count: (payload: unknown) => number,
  request: typeof fetch,
): Reader {
  let next = 0;
  return async (signal) => {
    const now = Date.now();
    if (now < next) throw Error('Reader rate limited');
    next = now + 1500;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const response = await request(url, { method: 'GET', headers, signal, redirect: 'error' });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403 || response.status === 404) return null;
      throw Error('Provider failed');
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > byteLimit) {
        await reader.cancel();
        throw Error('Response too large');
      }
      chunks.push(Buffer.from(value));
    }
    const value = count(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid aggregate');
    return { value, observed: Date.now(), source: 'api' };
  };
}

export function businessReaders(env: NodeJS.ProcessEnv, request: typeof fetch = fetch): Readers {
  const readers: Readers = new Map();
  if (env.INDUS_ALLOW_BUSINESS_READS !== '1') return readers;
  const repo = env.INDUS_AGENCY_GITHUB_REPO;
  if (repo && /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_][a-z\d_.-]{0,99}$/i.test(repo)) {
    readers.set(
      'agency:github-open',
      aggregate(
        'https://api.github.com/repos/' + repo,
        env.INDUS_AGENCY_GITHUB_READ_TOKEN,
        (body) => {
          const row = body as { full_name: string; open_issues_count: number };
          if (row.full_name?.toLowerCase() !== repo.toLowerCase()) throw Error('Wrong repository');
          return row.open_issues_count;
        },
        request,
      ),
    );
  }
  const origin = env.INDUS_AGENCY_MAILFORGE_ORIGIN;
  const token = env.INDUS_AGENCY_MAILFORGE_READ_TOKEN;
  if (origin && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) && token) {
    readers.set(
      'agency:mailforge',
      aggregate(
        origin + '/api/history/bulk-jobs',
        token,
        (body) => {
          const list = Array.isArray(body) ? body : (body as { jobs?: unknown })?.jobs;
          if (!Array.isArray(list) || list.some((row) => typeof row?._id !== 'string')) throw Error('Invalid job list');
          return list.length;
        },
        request,
      ),
    );
  }
  return readers;
}
