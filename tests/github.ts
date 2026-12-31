import { createHash } from 'node:crypto'

// Minimal GitHub server with the documented behavior of the endpoints in use
export function github(isPrivate = true) {
  const sha = (t: string) => createHash('sha1').update(t).digest('hex'), blobs = new Map<string, string>(), trees = new Map<string, Map<string, string>>(), commits = new Map<string, { tree: string }>()
  const s = { head: '', writes: 0, online: true, beforePatch: null as null | (() => Promise<void>), trees, commits, blobs }
  const blob = (c: string) => { const id = sha(`blob ${Buffer.byteLength(c)}\0${c}`); blobs.set(id, c); return id }, tree = (m: Map<string, string>) => { const id = sha(JSON.stringify([...m].sort())); trees.set(id, m); return id }
  const commit = (t: string, parent: string) => { const id = sha(t + parent + commits.size); commits.set(id, { tree: t }); return id }
  const get = async (url: any, init: any) => {
    if (!s.online) throw new TypeError('Failed to fetch')
    const p = String(url).replace('https://api.github.com/repos/o/data', ''), body = init.body ? JSON.parse(init.body) : null, m = init.method, r = (status: number, j: unknown) => new Response(JSON.stringify(j), { status })
    if (init.headers.Authorization !== 'Bearer good') return r(401, { message: 'Bad credentials' })
    if (p === '') return r(200, { private: isPrivate, default_branch: 'main' })
    if (p === '/git/ref/heads/main') return s.head ? r(200, { object: { sha: s.head } }) : r(409, { message: 'Git Repository is empty.' })
    if (m === 'PUT') { s.head = commit(tree(new Map([['README.md', blob(atob(body.content))]])), ''); return r(201, {}) }
    if (p.startsWith('/git/commits/')) return r(200, { tree: { sha: commits.get(p.slice(13))!.tree } })
    if (m === 'GET' && p.startsWith('/git/trees/')) return r(200, { truncated: false, tree: [...trees.get(p.slice(11).split('?')[0])!].map(([path, x]) => ({ path, sha: x, type: 'blob' })) })
    if (p.startsWith('/git/blobs/')) return r(200, { content: Buffer.from(blobs.get(p.slice(11))!).toString('base64').replace(/(.{60})/g, '$1\n') })
    if (p === '/git/trees') { const t = new Map(trees.get(body.base_tree)); for (const x of body.tree) if (x.sha === null) { if (!t.delete(x.path)) return r(422, { message: 'Path does not exist' }) } else if (x.sha) { if (!blobs.has(x.sha)) return r(422, { message: 'Object does not exist' }); t.set(x.path, x.sha) } else t.set(x.path, blob(x.content)); return r(201, { sha: tree(t) }) }
    if (p === '/git/commits') { const id = commit(body.tree, body.parents[0]); (commits.get(id) as any).parent = body.parents[0]; return r(201, { sha: id }) }
    if (m === 'PATCH') { const f = s.beforePatch; s.beforePatch = null; await f?.(); if ((commits.get(body.sha) as any).parent !== s.head) return r(422, { message: 'Update is not a fast forward' }); s.head = body.sha; s.writes++; return r(200, {}) }
    return r(404, { message: 'Not Found' })
  }
  // Commit made outside the app. Files below the prefix that are not given are removed.
  const put = (files: Map<string, string>, prefix: string) => { const t = new Map([...trees.get(commits.get(s.head)!.tree)!].filter(([p]) => !p.startsWith(prefix))); for (const [p, c] of files) t.set(p, blob(c)); s.head = commit(tree(t), s.head) }
  return Object.assign(s, { get: get as typeof fetch, put })
}
