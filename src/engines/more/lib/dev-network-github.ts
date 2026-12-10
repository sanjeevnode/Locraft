// GitHub URL parsing for the dev-network batch. Offline string work only: nothing checks that a repository,
// branch or file exists. Pure functions, unit tested.
import { clip } from './dev-network';

export type GhKind = 'repo' | 'file' | 'folder' | 'raw' | 'blame' | 'commit' | 'commits' | 'pull' | 'issue' | 'release' | 'asset'
  | 'releases' | 'archive' | 'compare' | 'gist' | 'user' | 'section';

export interface GhParts {
  kind: GhKind;
  owner: string;
  repo?: string;
  ref?: string;
  path?: string;
  number?: string;
  sha?: string;
  lines?: string;
  tag?: string;
  asset?: string;
  gist?: string;
  file?: string;
  base?: string;
  head?: string;
  section?: string;
  notes: string[];
}

export const KIND_LABEL: Record<GhKind, string> = {
  repo: 'Repository', file: 'File', folder: 'Folder', raw: 'Raw file', blame: 'Blame view', commit: 'Commit', commits: 'Commit list',
  pull: 'Pull request', issue: 'Issue', release: 'Release', asset: 'Release file', releases: 'Releases', archive: 'Archive download',
  compare: 'Comparison', gist: 'Gist', user: 'User or organisation', section: 'Repository page',
};

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{7,40}$/i;
const NOT_OWNERS = new Set(['about', 'apps', 'blog', 'codespaces', 'collections', 'contact', 'customer-stories', 'enterprise', 'events', 'explore', 'features',
  'login', 'logout', 'marketplace', 'new', 'notifications', 'orgs', 'organizations', 'pricing', 'pulls', 'issues', 'search', 'security', 'settings', 'signup',
  'site', 'sponsors', 'stars', 'topics', 'trending', 'watching', 'dashboard', 'copilot', 'readme', 'team']);
const SECTIONS = new Set(['tags', 'branches', 'actions', 'wiki', 'discussions', 'security', 'pulse', 'graphs', 'network', 'settings', 'projects', 'milestones', 'labels', 'forks', 'stargazers', 'watchers', 'activity', 'deployments', 'packages']);

const fail = (error: string) => ({ error });
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

function checkNames(owner: string, repo: string | undefined, notes: string[]): string | null {
  if (!OWNER.test(owner) || owner.endsWith('-')) {
    if (!/^[A-Za-z0-9-]{1,39}$/.test(owner)) return `"${clip(owner)}" cannot be a GitHub user or organisation name: those use letters, digits and single hyphens, up to 39 characters.`;
    notes.push(`"${clip(owner)}" does not follow GitHub's current naming rules (no leading, trailing or double hyphens), though some old accounts do.`);
  }
  if (repo !== undefined && (!REPO.test(repo) || repo === '.' || repo === '..')) return `"${clip(repo)}" cannot be a repository name: those use letters, digits, ".", "-" and "_", up to 100 characters.`;
  return null;
}

const lineRange = (hash: string) => {
  const m = /^#L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$/.exec(hash);
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]) : undefined;
};

function fromGithubPath(segs: string[], hash: string, notes: string[]): GhParts | { error: string } {
  if (!segs.length) return fail('This is the GitHub home page, not a repository, file or user.');
  const [owner, repoRaw, kind, ...rest] = segs;
  if (NOT_OWNERS.has(owner.toLowerCase())) {
    if (owner === 'orgs' && repoRaw) return { kind: 'user', owner: repoRaw, notes };
    if (owner === 'sponsors' && repoRaw) return { kind: 'user', owner: repoRaw, notes };
    return fail(`github.com/${owner} is a GitHub page, not a repository or a user.`);
  }
  if (!repoRaw) {
    const bad = checkNames(owner, undefined, notes);
    return bad ? fail(bad) : { kind: 'user', owner, notes };
  }
  const repo = repoRaw.replace(/\.git$/, '');
  const bad = checkNames(owner, repo, notes);
  if (bad) return fail(bad);
  const base = { owner, repo, notes };
  if (!kind) return { kind: 'repo', ...base };
  const slashNote = () => notes.push('A branch name can contain "/", so the split between branch and path is a guess: the first part after the view is taken as the branch.');
  switch (kind) {
    case 'blob': case 'tree': case 'raw': case 'blame': case 'edit': {
      const [ref, ...path] = rest;
      if (!ref) return kind === 'tree' ? { kind: 'repo', ...base } : fail('The URL ends before the branch name.');
      // GitHub's own form for raw links: /raw/refs/heads/main/path.
      let r = ref, p = path;
      if (ref === 'refs' && (path[0] === 'heads' || path[0] === 'tags') && path[1]) { r = path[1]; p = path.slice(2); }
      if (p.length > 1 && !SHA.test(r)) slashNote();
      const k: GhKind = kind === 'tree' ? 'folder' : kind === 'raw' ? 'raw' : kind === 'blame' ? 'blame' : 'file';
      if (k !== 'folder' && !p.length) return fail('This file URL has a branch but no file path.');
      return { kind: k, ...base, ref: r, path: p.join('/') || undefined, lines: lineRange(hash), sha: SHA.test(r) && r.length === 40 ? r : undefined };
    }
    case 'commit': {
      const sha = rest[0];
      if (!sha || !SHA.test(sha)) return fail('A commit URL ends with the commit\'s hash (7 to 40 hex characters).');
      return { kind: 'commit', ...base, sha };
    }
    case 'commits': return { kind: 'commits', ...base, ref: rest[0] };
    case 'pull': case 'issues': {
      const n = rest[0];
      if (!n) return { kind: 'section', ...base, section: kind === 'pull' ? 'pulls' : 'issues' };
      if (!/^\d+$/.test(n)) return fail(`"${clip(n)}" is not a ${kind === 'pull' ? 'pull request' : 'issue'} number.`);
      return { kind: kind === 'pull' ? 'pull' : 'issue', ...base, number: n };
    }
    case 'pulls': return { kind: 'section', ...base, section: 'pulls' };
    case 'releases': {
      if (rest[0] === 'tag' && rest[1]) return { kind: 'release', ...base, tag: rest.slice(1).join('/') };
      if (rest[0] === 'download' && rest.length >= 3) return { kind: 'asset', ...base, tag: rest.slice(1, -1).join('/'), asset: rest[rest.length - 1] };
      if (rest[0] === 'latest') return rest[1] === 'download' && rest[2] ? { kind: 'asset', ...base, tag: 'latest', asset: rest[2] } : { kind: 'release', ...base, tag: 'latest' };
      return { kind: 'releases', ...base };
    }
    case 'archive': {
      let file = rest.join('/');
      file = file.replace(/^refs\/(heads|tags)\//, '');
      const m = /^(.+?)\.(zip|tar\.gz)$/.exec(file);
      if (!m) return fail('An archive URL ends with the branch, tag or commit and .zip or .tar.gz.');
      return { kind: 'archive', ...base, ref: m[1] };
    }
    case 'compare': {
      const spec = rest.join('/');
      const m = /^(.+?)\.{2,3}(.+)$/.exec(spec);
      return m ? { kind: 'compare', ...base, base: m[1], head: m[2] } : { kind: 'compare', ...base, head: spec || undefined };
    }
    default:
      if (SECTIONS.has(kind)) return { kind: 'section', ...base, section: kind };
      return { kind: 'section', ...base, section: kind };
  }
}

/** Reads a GitHub URL (or owner/repo, git@github.com:owner/repo.git). Returns the parts, or a reason it cannot. */
export function parseGitHub(input: string): GhParts | { error: string } {
  let t = input.trim().replace(/^<|>$/g, '');
  const notes: string[] = [];
  if (!t) return fail('Enter a GitHub URL.');
  // SSH remotes: git@github.com:owner/repo.git and ssh://git@github.com/owner/repo.git
  const ssh = /^(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::443)?[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(t);
  if (ssh) {
    const bad = checkNames(ssh[1], ssh[2], notes);
    return bad ? fail(bad) : { kind: 'repo', owner: ssh[1], repo: ssh[2], notes };
  }
  // npm and shorthand forms: github:owner/repo, owner/repo, owner/repo#ref
  const short = /^(?:github:|gh:)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:#(.+))?$/.exec(t);
  if (short && !/\./.test(short[1])) {
    const bad = checkNames(short[1], short[2], notes);
    if (bad) return fail(bad);
    return { kind: 'repo', owner: short[1], repo: short[2], ref: short[3], notes };
  }
  t = t.replace(/^git\+/, '').replace(/^git:\/\//, 'https://');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`;
  let u: URL;
  try { u = new URL(t); } catch { return fail('This is not a URL. Paste a full GitHub link, such as https://github.com/owner/repo.'); }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!host.includes('.')) return fail('This is not a URL. Paste a full GitHub link, such as https://github.com/owner/repo.');
  const segs = u.pathname.split('/').filter(Boolean).map(dec);
  if (host === 'github.com') return fromGithubPath(segs, u.hash, notes);
  if (host === 'raw.githubusercontent.com') {
    const [owner, repo, ...rest] = segs;
    if (!owner || !repo || rest.length < 2) return fail('A raw link has the owner, repository, branch and file path after raw.githubusercontent.com.');
    let ref = rest[0], path = rest.slice(1);
    if (ref === 'refs' && (rest[1] === 'heads' || rest[1] === 'tags') && rest[2]) { ref = rest[2]; path = rest.slice(3); }
    const bad = checkNames(owner, repo, notes);
    if (bad) return fail(bad);
    if (path.length > 1 && !SHA.test(ref)) notes.push('A branch name can contain "/", so the split between branch and path is a guess: the first part is taken as the branch.');
    return { kind: 'raw', owner, repo, ref, path: path.join('/'), sha: SHA.test(ref) && ref.length === 40 ? ref : undefined, notes };
  }
  if (host === 'gist.github.com' || host === 'gist.githubusercontent.com') {
    const raw = host === 'gist.githubusercontent.com';
    const [a, b, c, ...rest] = segs;
    if (!a) return fail('This gist URL has no gist ID.');
    const isId = (s?: string) => !!s && /^[0-9a-f]{5,40}$/i.test(s.replace(/\.git$/, ''));
    if (isId(a) && !b) return { kind: 'gist', owner: '', gist: a.replace(/\.git$/, ''), notes };
    if (!isId(b)) return b ? fail(`"${clip(b)}" is not a gist ID.`) : { kind: 'user', owner: a, notes };
    const file = raw && c === 'raw' ? rest[rest.length - 1] : undefined;
    const sha = raw && c === 'raw' && rest.length > 1 ? rest[0] : undefined;
    return { kind: 'gist', owner: a, gist: b.replace(/\.git$/, ''), file, sha, notes };
  }
  if (host === 'api.github.com') {
    const [scope, owner, repo, kind, x, ...rest] = segs;
    if (scope === 'users' && owner) return { kind: 'user', owner, notes };
    if (scope === 'gists' && owner) return { kind: 'gist', owner: '', gist: owner, notes };
    if (scope !== 'repos' || !owner || !repo) return fail('This API URL is not about a repository, user or gist.');
    const base = { owner, repo, notes };
    if (kind === 'pulls' && x) return { kind: 'pull', ...base, number: x };
    if (kind === 'issues' && x) return { kind: 'issue', ...base, number: x };
    if (kind === 'commits' && x) return { kind: 'commit', ...base, sha: x };
    if (kind === 'contents') return { kind: 'file', ...base, path: [x, ...rest].filter(Boolean).join('/'), ref: u.searchParams.get('ref') ?? undefined };
    if (kind === 'releases' && x === 'tags' && rest[0]) return { kind: 'release', ...base, tag: rest[0] };
    return { kind: 'repo', ...base };
  }
  if (host === 'codeload.github.com') {
    const [owner, repo, fmt, ...rest] = segs;
    if (!owner || !repo || !fmt) return fail('This download link is missing the owner, repository or format.');
    return { kind: 'archive', owner, repo, ref: rest.join('/').replace(/^refs\/(heads|tags)\//, '') || undefined, notes };
  }
  const pages = /^([a-z0-9-]+)\.github\.io$/.exec(host);
  if (pages) {
    notes.push('A GitHub Pages site. The repository is usually named after the first part of the path, or is owner.github.io itself, but a site can be built from any repository.');
    return { kind: 'repo', owner: pages[1], repo: segs[0] ?? `${pages[1]}.github.io`, notes };
  }
  // Name the host as it was typed (the URL parser turns non-English names into xn--… form).
  const typed = /^[a-z][\w+.-]*:\/\/(?:[^@/]*@)?([^/?#:]+)/i.exec(t)?.[1] ?? u.hostname;
  return fail(`${clip(typed)} is not a GitHub address. Use a link on github.com, raw.githubusercontent.com, gist.github.com or api.github.com.`);
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** Every useful URL that can be built from the parts. */
export function githubLinks(p: GhParts): [label: string, url: string][] {
  const out: [string, string][] = [];
  if (p.kind === 'gist') {
    const page = `https://gist.github.com/${p.owner ? `${p.owner}/` : ''}${p.gist}`;
    out.push(['Gist page', page]);
    out.push(['Clone (HTTPS)', `https://gist.github.com/${p.gist}.git`]);
    out.push(['Clone (SSH)', `git@gist.github.com:${p.gist}.git`]);
    if (p.owner) out.push(['Raw (latest version)', `https://gist.githubusercontent.com/${p.owner}/${p.gist}/raw${p.file ? `/${enc(p.file)}` : ''}`]);
    out.push(['Download ZIP', `https://gist.github.com/${p.owner ? `${p.owner}/` : ''}${p.gist}/archive/${p.sha ?? 'HEAD'}.zip`]);
    out.push(['Embed script', `<script src="${page}.js"></script>`]);
    out.push(['API', `https://api.github.com/gists/${p.gist}`]);
    return out;
  }
  if (p.kind === 'user') {
    out.push(['Profile', `https://github.com/${p.owner}`]);
    out.push(['Avatar image', `https://github.com/${p.owner}.png`]);
    out.push(['Repositories', `https://github.com/${p.owner}?tab=repositories`]);
    out.push(['API', `https://api.github.com/users/${p.owner}`]);
    out.push(['GitHub Pages site', `https://${p.owner.toLowerCase()}.github.io`]);
    return out;
  }
  const r = `${p.owner}/${p.repo}`;
  const web = `https://github.com/${r}`;
  const api = `https://api.github.com/repos/${r}`;
  const ref = p.ref ?? p.sha;
  out.push(['Repository page', web]);
  if (p.path && ref) {
    const isFile = p.kind !== 'folder';
    out.push([isFile ? 'File on GitHub' : 'Folder on GitHub', `${web}/${isFile ? 'blob' : 'tree'}/${enc(ref)}/${enc(p.path)}${p.lines ? `#L${p.lines.replace('-', '-L')}` : ''}`]);
    if (isFile) {
      out.push(['Raw file', `https://raw.githubusercontent.com/${r}/${enc(ref)}/${enc(p.path)}`]);
      out.push(['jsDelivr CDN (third party)', `https://cdn.jsdelivr.net/gh/${r}@${enc(ref)}/${enc(p.path)}`]);
      out.push(['History of this file', `${web}/commits/${enc(ref)}/${enc(p.path)}`]);
    }
    out.push(['API (contents)', `${api}/contents/${enc(p.path)}?ref=${encodeURIComponent(ref)}`]);
  } else if (p.kind === 'file' && p.path) {
    out.push(['API (contents)', `${api}/contents/${enc(p.path)}`]);
  }
  if (p.kind === 'commit' && p.sha) {
    out.push(['Commit', `${web}/commit/${p.sha}`], ['Patch', `${web}/commit/${p.sha}.patch`], ['Diff', `${web}/commit/${p.sha}.diff`], ['API', `${api}/commits/${p.sha}`]);
  }
  if (p.kind === 'pull' && p.number) {
    out.push(['Pull request', `${web}/pull/${p.number}`], ['Changed files', `${web}/pull/${p.number}/files`], ['Patch', `${web}/pull/${p.number}.patch`], ['Diff', `${web}/pull/${p.number}.diff`],
      ['Check out with Git', `git fetch origin pull/${p.number}/head:pr-${p.number}`], ['Check out with GitHub CLI', `gh pr checkout ${p.number} --repo ${r}`], ['API', `${api}/pulls/${p.number}`]);
  }
  if (p.kind === 'issue' && p.number) out.push(['Issue', `${web}/issues/${p.number}`], ['API', `${api}/issues/${p.number}`]);
  if ((p.kind === 'release' || p.kind === 'asset') && p.tag) {
    const latest = p.tag === 'latest';
    out.push(['Release', latest ? `${web}/releases/latest` : `${web}/releases/tag/${enc(p.tag)}`]);
    if (p.asset) out.push(['Download this file', `${web}/releases/${latest ? 'latest/download' : `download/${enc(p.tag)}`}/${encodeURIComponent(p.asset)}`]);
    if (!latest) out.push(['Source code (ZIP)', `${web}/archive/refs/tags/${enc(p.tag)}.zip`]);
    out.push(['API', latest ? `${api}/releases/latest` : `${api}/releases/tags/${encodeURIComponent(p.tag)}`]);
  }
  if (p.kind === 'compare' && p.head) {
    out.push(['Comparison', `${web}/compare/${p.base ? `${enc(p.base)}...` : ''}${enc(p.head)}`]);
    if (p.base) out.push(['Patch', `${web}/compare/${enc(p.base)}...${enc(p.head)}.patch`], ['API', `${api}/compare/${enc(p.base)}...${enc(p.head)}`]);
  }
  if (ref && p.kind !== 'commit') out.push([SHA.test(ref) && ref.length === 40 ? 'Commit' : 'Branch or tag', `${web}/tree/${enc(ref)}`]);
  out.push(['Clone (HTTPS)', `${web}.git`]);
  out.push(['Clone (SSH)', `git@github.com:${r}.git`]);
  out.push(['Clone with GitHub CLI', `gh repo clone ${r}`]);
  const archiveRef = ref ?? 'HEAD';
  out.push([`Download ZIP${ref ? '' : ' (default branch)'}`, `${web}/archive/${enc(archiveRef)}.zip`]);
  out.push([`Download TAR.GZ${ref ? '' : ' (default branch)'}`, `${web}/archive/${enc(archiveRef)}.tar.gz`]);
  if (!out.some(([l]) => l.startsWith('API'))) out.push(['API', api]);
  return out;
}
