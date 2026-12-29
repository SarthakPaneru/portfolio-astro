import { expect } from 'vitest';
import type { Fetcher } from '../../src/auth.ts';
import { gitBlobSha } from '../../src/github.ts';

/** An in-memory repo behind the few GitHub endpoints the app uses. */
export class FakeGitHub {
  private readonly name: string;
  private readonly token: string;
  isPrivate = true;
  status = 200;
  truncate = false;
  commits = 1;
  requests = 0;
  files = new Map<string, string | Uint8Array>([['README.md', 'hello']]);
  uploads = new Map<string, Uint8Array>();
  onCommit = async () => {};
  private pending = new Map<string, string | Uint8Array>();

  constructor(name = 'owner/notes-backup', token = 'github-token') {
    this.name = name;
    this.token = token;
  }

  fetcher: Fetcher = async (input, init) => {
    this.requests += 1;
    const path = String(input).replace('https://api.github.com', '').replace(`/repos/${this.name}`, '');
    if (this.status !== 200) return Response.json({}, { status: this.status });
    expect(new Headers(init!.headers).get('authorization')).toBe(`Bearer ${this.token}`);
    const shas = async () => Promise.all([...this.files].map(async ([p, text]) => [p, await gitBlobSha(text), text] as const));
    const head = `commit-${this.commits}`;

    if (path === '') return Response.json({ private: this.isPrivate });
    if (path === '/git/ref/heads/main') return Response.json({ object: { sha: head } });
    if (path === `/git/commits/${head}`) return Response.json({ tree: { sha: 'tree' } });
    if (path === '/git/trees/tree?recursive=1') {
      return Response.json({ tree: (await shas()).map(([path, sha]) => ({ path, type: 'blob', sha })), truncated: false });
    }
    if (path.startsWith('/git/blobs/')) {
      const file = (await shas()).find(([, sha]) => path.endsWith(sha))![2];
      const bytes = typeof file === 'string' ? new TextEncoder().encode(file) : file;
      // GitHub wraps base64 in lines.
      return Response.json({ content: bytes.toBase64().replace(/(.{60})/g, '$1\n') });
    }

    const body = JSON.parse(String(init!.body));
    if (path === '/graphql') {
      expect(body.variables).toEqual({ owner: 'owner', name: this.name.split('/')[1] });
      const known = new Map((await shas()).map(([, sha, text]) => [sha, String(text)]));
      const fields = [...body.query.matchAll(/(f\d+): object\(oid: "(\w+)"\)/g)].map(([, name, sha]) => [
        name,
        { text: this.truncate ? known.get(sha)!.slice(0, 5) : known.get(sha), isTruncated: this.truncate },
      ]);
      return Response.json({ data: { repository: Object.fromEntries(fields) } });
    }
    if (path === '/git/blobs') {
      expect(body.encoding).toBe('base64');
      const bytes = Uint8Array.fromBase64(body.content);
      this.uploads.set(await gitBlobSha(bytes), bytes);
      return Response.json({});
    }
    if (path === '/git/trees') {
      this.pending = new Map(this.files);
      for (const { path, content, sha } of body.tree) {
        if (sha === null) this.pending.delete(path);
        else if (content !== undefined) this.pending.set(path, content);
        else if (this.uploads.has(sha)) this.pending.set(path, this.uploads.get(sha)!);
        else return Response.json({}, { status: 422 });
      }
      return Response.json({ sha: 'new-tree' });
    }
    if (path === '/git/commits') {
      await this.onCommit();
      return Response.json({ sha: `commit-${this.commits + 1}` });
    }
    expect([init!.method, path, body.force]).toEqual(['PATCH', '/git/refs/heads/main', false]);
    this.files = this.pending;
    this.commits += 1;
    return Response.json({});
  };

  /** Someone edits a file on github.com. */
  edit(path: string, change: (text: string) => string) {
    this.files.set(path, change(this.files.get(path) as string));
    this.commits += 1;
  }
}
