import type { Fetcher } from './auth.ts';

/** Messages are shown in the app, so they must never include note text or credentials. */
export class SyncError extends Error {
  /** Set when the repo and the app disagree and the owner has to decide. */
  readonly repoChanged: boolean;

  constructor(message: string, repoChanged = false) {
    super(message);
    this.repoChanged = repoChanged;
  }
}

/** New text, a blob uploaded earlier, or null to delete the file. */
export type FileChange = { path: string } & ({ content: string } | { sha: string | null });
type Blob = { text: string | null; isTruncated: boolean } | null;

const HINTS: Record<number, string> = {
  401: 'the token is invalid or expired',
  403: 'the token lacks access',
  404: 'the repository or branch was not found',
  409: 'the repository is empty',
  422: 'the repository changed at the same moment; try again',
};
const FILES_PER_QUERY = 50;

/** The backup repo at its latest commit. */
export class Repo {
  private readonly env: Env;
  private readonly fetcher: Fetcher;
  private treeSha = '';
  head = '';
  /** Path to blob SHA, for every file in the repo. */
  files = new Map<string, string>();

  private constructor(env: Env, fetcher: Fetcher) {
    this.env = env;
    this.fetcher = fetcher;
  }

  /** Checks access and privacy only. Use `open` to see or change files. */
  static async connect(env: Env, fetcher: Fetcher): Promise<Repo> {
    if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_BACKUP_REPO) || !env.GITHUB_BACKUP_TOKEN) {
      throw new SyncError('GitHub sync is not configured.');
    }
    const repo = new Repo(env, fetcher);

    // Checked every time, so making the repo public by mistake stops further uploads.
    const { private: isPrivate } = await repo.rest<{ private: boolean }>('GET', '');
    if (isPrivate !== true) throw new SyncError('The GitHub repository is not private. Nothing was synced.');
    return repo;
  }

  static async open(env: Env, fetcher: Fetcher): Promise<Repo> {
    const repo = await Repo.connect(env, fetcher);
    const ref = await repo.rest<{ object: { sha: string } }>('GET', `/git/ref/heads/${env.BACKUP_BRANCH}`);
    repo.head = ref.object.sha;
    repo.treeSha = (await repo.rest<{ tree: { sha: string } }>('GET', `/git/commits/${repo.head}`)).tree.sha;

    type Tree = { tree: { path: string; type: string; sha: string }[]; truncated: boolean };
    const tree = await repo.rest<Tree>('GET', `/git/trees/${repo.treeSha}?recursive=1`);
    if (tree.truncated) throw new SyncError('The GitHub repository has too many files to compare.');
    repo.files = new Map(tree.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]));
    return repo;
  }

  /** Reads many files with few requests, because the free plan limits requests per run. */
  async read(shas: string[]): Promise<Map<string, string>> {
    const texts = new Map<string, string>();
    for (let start = 0; start < shas.length; start += FILES_PER_QUERY) {
      const batch = shas.slice(start, start + FILES_PER_QUERY);
      const fields = batch.map((sha, i) => `f${i}: object(oid: "${sha}") { ... on Blob { text isTruncated } }`);
      const [owner, name] = this.env.GITHUB_BACKUP_REPO.split('/');
      const { data } = await this.request<{ data?: { repository?: Record<string, Blob> } }>('POST', '/graphql', {
        query: `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(' ')} } }`,
        variables: { owner, name },
      });
      for (const [i, sha] of batch.entries()) {
        const blob = data?.repository?.[`f${i}`];
        texts.set(sha, blob && !blob.isTruncated && blob.text !== null ? blob.text : await this.readLarge(sha));
      }
    }
    return texts;
  }

  private readonly readLarge = async (sha: string) => new TextDecoder().decode(await this.readBytes(sha));

  async readBytes(sha: string): Promise<Uint8Array<ArrayBuffer>> {
    const { content } = await this.rest<{ content: string }>('GET', `/git/blobs/${sha}`);
    return Uint8Array.fromBase64(content);
  }

  /** Uploads a file without committing it. A later `commit` can refer to it by its SHA. */
  async upload(base64: string): Promise<void> {
    await this.rest('POST', '/git/blobs', { content: base64, encoding: 'base64' });
  }

  /** Adds one commit. GitHub refuses it if the branch moved since `open`. */
  async commit(message: string, changes: FileChange[]): Promise<string> {
    const tree = await this.rest<{ sha: string }>('POST', '/git/trees', {
      base_tree: this.treeSha,
      tree: changes.map((change) => ({ mode: '100644', type: 'blob', ...change })),
    });
    const commit = await this.rest<{ sha: string }>('POST', '/git/commits', { message, tree: tree.sha, parents: [this.head] });
    await this.rest('PATCH', `/git/refs/heads/${this.env.BACKUP_BRANCH}`, { sha: commit.sha, force: false });
    return commit.sha;
  }

  private rest<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.request(method, `/repos/${this.env.GITHUB_BACKUP_REPO}${path}`, body);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetcher(`https://api.github.com${path}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${this.env.GITHUB_BACKUP_TOKEN}`,
          'user-agent': 'sarthak-notes-sync',
          'x-github-api-version': '2022-11-28',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new SyncError('Could not reach GitHub.');
    }
    if (!response.ok) {
      throw new SyncError(`GitHub returned ${response.status}: ${HINTS[response.status] ?? 'unexpected response'}.`);
    }
    return response.json();
  }
}

/** The SHA git gives a file's contents, so files can be compared without downloading them. */
export async function gitBlobSha(content: string | Uint8Array): Promise<string> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const blob = new Uint8Array(header.length + bytes.length);
  blob.set(header);
  blob.set(bytes, header.length);
  return new Uint8Array(await crypto.subtle.digest('SHA-1', blob)).toHex();
}
