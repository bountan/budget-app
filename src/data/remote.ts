// Storage of sync files. Any service that offers these two operations can replace GitHub.

export class Conflict extends Error {}
export class Offline extends Error {}
// New text, a file that exists already under another path, or null for removal
export type Content = string | { id: string } | null
export interface Snapshot { head: string; files: Map<string, string> }
export interface Remote {
  // Current version and a content id per file
  list(): Promise<Snapshot>
  read(id: string): Promise<string>
  // Writes all files in one step on top of the given version. Throws Conflict when another device was faster.
  write(head: string, files: Map<string, Content>): Promise<Snapshot>
}

const blobId = async (text: string) => {
  const b = new TextEncoder().encode(text), h = new TextEncoder().encode(`blob ${b.length}\0`), all = new Uint8Array(h.length + b.length)
  all.set(h); all.set(b, h.length)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(x => x.toString(16).padStart(2, '0')).join('')
}

export class GitHubRemote implements Remote {
  private branch = ''
  private last: (Snapshot & { tree: string }) | null = null
  constructor(readonly repo: string, private token: string, private get: typeof fetch = (...a) => fetch(...a), private api = 'https://api.github.com') {}

  private async call(method: string, path: string, body?: unknown, allow: number[] = []) {
    const content = body ? JSON.stringify(body) : ''
    let res: Response
    try {
      // A connection that hangs, for example after the phone was asleep, is given up. Large uploads get more time.
      // Without no-store, Safari could answer from its cache for up to a minute
      res = await this.get(`${this.api}/repos/${this.repo}${path}`, { method, cache: 'no-store', signal: AbortSignal.timeout(30000 + Math.round(content.length / 50)), headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: content || undefined })
    } catch { throw new Offline('GitHub cannot be reached. Changes stay on this device and are sent later.') }
    if (res.ok || allow.includes(res.status)) return { status: res.status, json: await res.json().catch(() => null) as any }
    const text: string = (await res.json().catch(() => null))?.message ?? ''
    if (res.status === 401) throw new Error('GitHub rejected the token. It may have expired.')
    if (res.status === 404) throw new Error('The repository was not found, or the token has no access to it.')
    if (res.status === 429 || (res.status === 403 && /rate limit/i.test(text))) throw new Error('GitHub request limit reached. The next attempt follows later.')
    if (res.status === 403) throw new Error('The token needs the permission Contents: Read and write.')
    throw new Error(`GitHub answered with status ${res.status}. ${text}`)
  }
  private async prepare() {
    if (this.branch) return
    const { json } = await this.call('GET', '')
    if (json.private !== true) throw new Error('This repository is public. Sync requires a private repository.')
    this.branch = json.default_branch || 'main'
  }
  async list(): Promise<Snapshot> {
    await this.prepare()
    const ref = `/git/ref/heads/${this.branch}`
    let r = await this.call('GET', ref, undefined, [404, 409])
    if (r.status !== 200) {
      // A repository without any commit needs a first file before the Git interface works
      await this.call('PUT', '/contents/README.md', { message: 'Create data repository', content: btoa('# Budget data\n\nEncrypted sync files of the budget app.\n'), branch: this.branch }, [409, 422])
      r = await this.call('GET', ref)
    }
    const head = r.json.object.sha
    if (this.last?.head === head) return this.last!
    const tree = (await this.call('GET', `/git/commits/${head}`)).json.tree.sha, t = (await this.call('GET', `/git/trees/${tree}?recursive=1`)).json
    if (t.truncated) throw new Error('The data repository contains too many files.')
    this.last = { head, tree, files: new Map(t.tree.filter((x: any) => x.type === 'blob').map((x: any) => [x.path, x.sha])) }
    return this.last
  }
  async read(id: string) { return atob((await this.call('GET', `/git/blobs/${id}`)).json.content.replace(/\s/g, '')) }
  async write(head: string, files: Map<string, Content>): Promise<Snapshot> {
    if (this.last?.head !== head) throw new Conflict()
    const tree = (await this.call('POST', '/git/trees', { base_tree: this.last.tree, tree: [...files].map(([path, content]) => ({ path, mode: '100644', type: 'blob', ...(typeof content === 'string' ? { content } : { sha: content && content.id }) })) })).json.sha
    const commit = (await this.call('POST', '/git/commits', { message: 'Update budget data', tree, parents: [head] })).json.sha
    // A branch that has moved on cannot be fast-forwarded
    const moved = await this.call('PATCH', `/git/refs/heads/${this.branch}`, { sha: commit, force: false }, [409, 422])
    if (moved.status !== 200) throw new Conflict()
    const all = new Map(this.last.files)
    for (const [p, c] of files) if (c === null) all.delete(p); else all.set(p, typeof c === 'string' ? await blobId(c) : c.id)
    this.last = { head: commit, tree, files: all }
    return this.last
  }
}
