// Batch dev-http-git: .gitignore templates (written for this site), Conventional Commits and git's
// rules for branch names. Pure functions, unit tested.
import { append, shqLine, type Note } from './dev-http-git';

// ---------- .gitignore ----------

/** [option id, label, lines]. Lines starting with # explain the patterns below them. */
export type Template = [id: string, label: string, lines: string[]];

export const STACKS: Template[] = [
  ['node', 'Node', [
    '# Dependencies', 'node_modules/', '.pnpm-store/',
    '# Logs', '*.log', 'npm-debug.log*', 'yarn-debug.log*', 'yarn-error.log*', 'pnpm-debug.log*',
    '# Builds and caches', 'dist/', 'build/', 'coverage/', '.nyc_output/', '.cache/', '.eslintcache', '*.tsbuildinfo',
    '# Yarn: keep the folders a team shares', '.yarn/*', '!.yarn/patches', '!.yarn/plugins', '!.yarn/releases', '!.yarn/versions', '.pnp.*',
    '# Environment files hold secrets; keep a safe example', '.env', '.env.*', '!.env.example',
  ]],
  ['python', 'Python', [
    '# Bytecode and native builds', '__pycache__/', '*.py[cod]', '*$py.class', '*.so',
    '# Virtual environments', '.venv/', 'venv/', 'env/',
    '# Packaging', 'build/', 'dist/', '*.egg-info/', '.eggs/', 'wheels/',
    '# Tests, type checkers and notebooks', '.pytest_cache/', '.tox/', '.nox/', '.coverage', '.coverage.*', 'htmlcov/', '.mypy_cache/', '.ruff_cache/', '.ipynb_checkpoints/',
    '# Environment files hold secrets', '.env',
  ]],
  ['java', 'Java', [
    '# Compiled files and packages', '*.class', '*.jar', '*.war', '*.ear', '*.log', 'hs_err_pid*', 'replay_pid*',
    '# Maven', 'target/',
    '# Gradle: keep the wrapper', '.gradle/', 'build/', '!gradle/wrapper/gradle-wrapper.jar',
  ]],
  ['go', 'Go', [
    '# Binaries and test output', '*.exe', '*.exe~', '*.dll', '*.so', '*.dylib', '*.test', '*.out', '/bin/',
    '# Coverage', 'coverage.*', '*.coverprofile',
    '# Local workspace files', 'go.work', 'go.work.sum',
  ]],
  ['rust', 'Rust', [
    '# Build output', '/target/',
    '# Keep Cargo.lock for apps. For a library, add Cargo.lock here.',
    '# Backup files from rustfmt', '**/*.rs.bk', '*.pdb',
  ]],
  ['dotnet', '.NET', [
    '# Build output', 'bin/', 'obj/', '[Dd]ebug/', '[Rr]elease/', 'x64/', 'x86/', 'artifacts/',
    '# Visual Studio user files', '.vs/', '*.user', '*.suo', '*.userosscache', '*.sln.docstates',
    '# NuGet and tests', '*.nupkg', '*.snupkg', 'packages/', 'TestResults/', '*.trx',
  ]],
  ['ruby', 'Ruby', [
    '# Gems and Bundler', '*.gem', '*.rbc', '/.bundle/', '/vendor/bundle/', '/pkg/',
    '# Logs, temp files and test output', '/log/*', '!/log/.keep', '/tmp/', '/coverage/', '/spec/reports/', '.rspec_status', '.byebug_history',
  ]],
  ['php', 'PHP', [
    '# Composer', '/vendor/', 'composer.phar',
    '# Tool caches', '.phpunit.result.cache', '.phpunit.cache/', '.php-cs-fixer.cache',
    '# Environment files hold secrets', '.env',
  ]],
  ['android', 'Android', [
    '# Build output and packages', 'build/', '.gradle/', '*.apk', '*.aab', '*.ap_', '*.dex', 'captures/', '.externalNativeBuild/', '.cxx/',
    '# Local SDK path', 'local.properties',
    '# Signing keys: never commit them', '*.jks', '*.keystore',
  ]],
  ['ios', 'iOS and Xcode', [
    '# Xcode user data and builds', 'xcuserdata/', '*.xcuserstate', '*.xcscmblueprint', '*.xccheckout', 'DerivedData/', 'build/', '*.hmap', '*.ipa', '*.dSYM.zip', '*.dSYM',
    '# Swift Package Manager', '.build/', '.swiftpm/',
    '# CocoaPods: remove this line if your team commits Pods', 'Pods/',
    '# Carthage and fastlane', 'Carthage/Build/', 'fastlane/report.xml', 'fastlane/Preview.html', 'fastlane/screenshots/**/*.png', 'fastlane/test_output/',
  ]],
  ['unity', 'Unity', [
    '# Folders Unity makes again on open', '/[Ll]ibrary/', '/[Tt]emp/', '/[Oo]bj/', '/[Bb]uild/', '/[Bb]uilds/', '/[Ll]ogs/', '/[Uu]ser[Ss]ettings/', '/[Mm]emoryCaptures/', '/[Rr]ecordings/',
    '# Files your editor makes', '*.csproj', '*.unityproj', '*.sln', '*.suo', '*.tmp', '*.user', '*.userprefs', '*.pidb', '*.booproj', '*.svd', '*.pdb', '*.mdb', '*.opendb', '*.VC.db',
    '# Builds and crash reports', '*.apk', '*.aab', '*.unitypackage', 'sysinfo.txt', 'crashlytics-build.properties',
  ]],
  ['flutter', 'Flutter', [
    '# Dart and Flutter tools', '.dart_tool/', '.flutter-plugins', '.flutter-plugins-dependencies', '.pub-cache/', '.pub/', 'build/', 'coverage/',
    '# Files Flutter writes into the iOS and Android folders', '**/ios/Flutter/.last_build_id', '**/ios/Flutter/Generated.xcconfig', '**/ios/Flutter/flutter_export_environment.sh', '**/ios/Flutter/ephemeral/', '**/android/app/debug', '**/android/app/profile', '**/android/app/release',
  ]],
  ['terraform', 'Terraform', [
    '# Provider plugins and state (state can hold secrets)', '.terraform/', '*.tfstate', '*.tfstate.*', 'crash.log', 'crash.*.log',
    '# Variable files often hold secrets', '*.tfvars', '*.tfvars.json',
    '# Local overrides', 'override.tf', 'override.tf.json', '*_override.tf', '*_override.tf.json', '.terraformrc', 'terraform.rc',
    '# Keep .terraform.lock.hcl: it pins provider versions',
  ]],
  ['jekyll', 'Jekyll', ['# Built site and caches', '_site/', '.sass-cache/', '.jekyll-cache/', '.jekyll-metadata', '# Bundler', '.bundle/', 'vendor/']],
  ['hugo', 'Hugo', ['# Built site and caches', '/public/', '/resources/_gen/', '/assets/jsconfig.json', 'hugo_stats.json', '.hugo_build.lock']],
  ['nextjs', 'Next.js', ['# Build output', '/.next/', '/out/', 'next-env.d.ts', '*.tsbuildinfo', '# Vercel', '.vercel', '# Local environment files', '.env*.local']],
  ['vite', 'Vite', ['# Build output', 'dist/', 'dist-ssr/', '.vite/', 'vite.config.*.timestamp-*', '# Local files (.env.local and others)', '*.local']],
  ['django', 'Django', [
    '# Bytecode', '__pycache__/', '*.py[cod]',
    '# Local settings, database and uploads', 'local_settings.py', 'db.sqlite3', 'db.sqlite3-journal', 'media/', '*.log',
    '# collectstatic output', 'staticfiles/',
    '# Environment files hold secrets', '.env',
  ]],
  ['laravel', 'Laravel', [
    '# Dependencies', '/vendor/', '/node_modules/',
    '# Built and linked files', '/public/hot', '/public/storage', '/public/build', '/storage/*.key', '/storage/pail',
    '# Environment files hold secrets', '.env', '.env.backup', '.env.production',
    '# Tools', '.phpunit.result.cache', 'Homestead.json', 'Homestead.yaml', 'auth.json',
  ]],
];

export const SYSTEMS: Template[] = [
  ['macos', 'macOS', ['.DS_Store', '.AppleDouble', '.LSOverride', '._*', '.Spotlight-V100', '.Trashes', '.fseventsd', '.DocumentRevisions-V100', '.TemporaryItems', '.VolumeIcon.icns', '.com.apple.timemachine.donotpresent']],
  ['windows', 'Windows', ['Thumbs.db', 'Thumbs.db:encryptable', 'ehthumbs.db', 'ehthumbs_vista.db', '[Dd]esktop.ini', '$RECYCLE.BIN/', '*.stackdump', '*.lnk']],
  ['linux', 'Linux', ['*~', '.fuse_hidden*', '.directory', '.Trash-*', '.nfs*']],
];

export const EDITORS: Template[] = [
  ['vscode', 'VS Code', ['# Keep the settings a team shares', '.vscode/*', '!.vscode/settings.json', '!.vscode/tasks.json', '!.vscode/launch.json', '!.vscode/extensions.json', '!.vscode/*.code-snippets', '# Local history', '.history/', '*.vsix']],
  ['jetbrains', 'JetBrains IDEs', ['.idea/', '*.iml', '*.ipr', '*.iws', 'out/']],
  ['vim', 'Vim', ['# Swap and undo files', '[._]*.s[a-v][a-z]', '!*.svg', '[._]*.sw[a-p]', '[._]s[a-rt-v][a-z]', '[._]ss[a-gi-z]', '[._]sw[a-p]', '[._]*.un~', '# Sessions and the ctags file', 'Session.vim', 'Sessionx.vim', '.netrwhist', '/tags']],
];

export const TEMPLATES = [...STACKS, ...SYSTEMS, ...EDITORS];

export interface Gitignore { text: string; sections: number; patterns: number; duplicates: number }

/**
 * Merges the chosen templates into one file, each under its own heading. A pattern already written by an
 * earlier section is left out of later ones, and a section left empty says so.
 */
export function buildGitignore(ids: string[], custom: string, comments: boolean): Gitignore {
  const chosen = TEMPLATES.filter(([id]) => ids.includes(id));
  const seen = new Set<string>();
  const out: string[] = [];
  let patterns = 0, duplicates = 0, sections = 0;
  const own: Template | null = custom.trim() ? ['custom', 'Your own', custom.split(/\r?\n/).map((l) => l.trim())] : null;
  for (const [, label, lines] of own ? [...chosen, own] : chosen) {
    const body: string[] = [];
    // A comment is written just before the first new pattern it describes. A comment with no patterns
    // under it at all is a note ("keep the lock file") and is written as it is.
    let pending: string | null = null;
    let described = false;
    let written = 0;
    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('#')) {
        if (pending !== null && !described && comments) body.push(pending);
        pending = line; described = false;
        continue;
      }
      described = true;
      if (seen.has(line)) { duplicates++; continue; }
      seen.add(line);
      patterns++; written++;
      if (pending !== null) { if (comments) body.push(pending); pending = null; }
      body.push(line);
    }
    if (pending !== null && !described && comments) body.push(pending);
    if (!written && lines.some((l) => l && !l.startsWith('#'))) body.push('# Covered by the sections above.');
    sections++;
    append(out, `### ${label} ###`, body, '');
  }
  const names = chosen.map(([, l]) => l);
  const head = names.length ? [`# .gitignore for ${names.join(', ')}`, ''] : [];
  return { text: [...head, ...out].join('\n').replace(/\n+$/, '\n'), sections, patterns, duplicates };
}

// ---------- Conventional Commits ----------

export const COMMIT_TYPES: [type: string, meaning: string][] = [
  ['feat', 'a new feature'], ['fix', 'a bug fix'], ['docs', 'documentation only'], ['style', 'formatting, no code change'],
  ['refactor', 'code change that is not a fix or feature'], ['perf', 'faster or leaner code'], ['test', 'tests only'],
  ['build', 'build system or dependencies'], ['ci', 'CI configuration'], ['chore', 'other upkeep'], ['revert', 'undoes an earlier commit'],
];

export interface CommitInput {
  type: string; scope: string; description: string; body: string;
  breaking: boolean; bang: boolean; breakingNote: string;
  issues: string; keyword: string; footers: string; wrap: boolean;
}
export interface Commit { header: string; message: string; command: string; notes: Note[] }

/** Past-tense and third-person openings, with the imperative to use instead. */
const IMPERATIVE: Record<string, string> = {
  added: 'add', adds: 'add', fixed: 'fix', fixes: 'fix', updated: 'update', updates: 'update', removed: 'remove', removes: 'remove',
  changed: 'change', changes: 'change', created: 'create', creates: 'create', improved: 'improve', improves: 'improve', implemented: 'implement',
  implements: 'implement', refactored: 'refactor', refactors: 'refactor', renamed: 'rename', renames: 'rename', moved: 'move', moves: 'move',
  deleted: 'delete', deletes: 'delete', bumped: 'bump', bumps: 'bump', upgraded: 'upgrade', upgrades: 'upgrade', made: 'make', makes: 'make',
};

/** Wraps one line at a width, keeping list markers ("- ", "* ", "1. ") with a hanging indent. */
export function wrapLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const marker = /^(\s*(?:[-*+]|\d+[.)])\s+)/.exec(line)?.[1] ?? /^(\s*)/.exec(line)![1];
  const hang = ' '.repeat(marker.length);
  const words = line.slice(marker.length).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = marker;
  for (const w of words) {
    const start = cur === marker || cur === hang;
    if (!start && cur.length + 1 + w.length > width) { out.push(cur); cur = hang + w; }
    else cur += (start ? '' : ' ') + w;
  }
  out.push(cur);
  return out;
}

/** "#12", "12", "owner/repo#12", "PROJ-123" → footer lines in git trailer form. */
export function issueFooters(issues: string, keyword: string): string[] {
  return issues.split(/[\s,;]+/).filter(Boolean).map((ref) => {
    const r = /^\d+$/.test(ref) ? `#${ref}` : ref;
    return r.startsWith('#') ? `${keyword} ${r}` : `${keyword}: ${r}`;
  });
}

const FOOTER = /^([A-Za-z][\w-]*|BREAKING CHANGE|BREAKING-CHANGE)(: | #)\S/;
export const HEADER_LIMIT = 72;

export function buildCommit(c: CommitInput): Commit {
  const notes: Note[] = [];
  const description = c.description.trim();
  const scope = c.scope.trim();
  const header = `${c.type}${scope ? `(${scope})` : ''}${c.breaking && c.bang ? '!' : ''}: ${description}`;
  const len = [...header].length;
  if (len > HEADER_LIMIT) notes.push({ tone: 'warning', title: `The header is ${len} characters`, text: `Keep it to ${HEADER_LIMIT} or fewer, so it is not cut off in git log and on GitHub. Move detail to the body.` });
  if (/[.。]$/.test(description)) notes.push({ tone: 'warning', title: 'Drop the full stop', text: 'The description is a title, so it has no full stop at the end.' });
  const first = description.split(/\s+/)[0] ?? '';
  const imp = IMPERATIVE[first.toLowerCase()];
  const prefix = header.slice(0, header.indexOf(': ') + 2);
  if (/^\p{Lu}\p{Ll}/u.test(first)) notes.push({ tone: 'info', title: 'Start with a lower-case letter', text: `Most projects write "${prefix}${imp ?? first[0].toLowerCase() + first.slice(1)} …".` });
  if (imp) notes.push({ tone: 'info', title: `Use "${imp}", not "${first}"`, text: 'Write the description as a command: "add search", as if finishing "This commit will…".' });
  if (scope && !/^[a-z0-9][a-z0-9._/-]*$/.test(scope)) notes.push({ tone: 'warning', title: 'Use a simple lower-case scope', text: 'Letters, digits and - . _ / only, with no spaces: for example api or auth-flow.' });
  if (c.breaking && !c.bang && !c.breakingNote.trim()) notes.push({ tone: 'warning', title: 'The breaking change is not marked', text: 'Add a note about it, or turn on the ! in the header.' });

  const body = c.body.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
  const bodyText = c.wrap ? body.split('\n').flatMap((l) => wrapLine(l, HEADER_LIMIT)).join('\n') : body;
  if (!c.wrap && body.split('\n').some((l) => l.length > HEADER_LIMIT)) notes.push({ tone: 'info', title: 'Some body lines are long', text: `Lines over ${HEADER_LIMIT} characters are hard to read in a terminal. Turn on wrapping to fix them.` });

  const footers: string[] = [];
  if (c.breaking && c.breakingNote.trim()) footers.push(`BREAKING CHANGE: ${c.breakingNote.trim().replace(/\s*\n\s*/g, ' ')}`);
  append(footers, issueFooters(c.issues, c.keyword));
  const odd: string[] = [];
  for (const line of c.footers.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (!FOOTER.test(line)) odd.push(line);
    footers.push(line);
  }
  if (odd.length) {
    const shown = odd[0].length > 40 ? `${odd[0].slice(0, 40)}…` : odd[0];
    notes.push({ tone: 'warning', title: odd.length === 1 ? `Check the footer "${shown}"` : `Check ${odd.length.toLocaleString('en-US')} footers, starting with "${shown}"`, text: 'A footer is a word, then ": " or " #", then a value: for example Reviewed-by: Sam.' });
  }

  const paragraphs = [header, ...(bodyText ? bodyText.split(/\n{2,}/) : []), ...(footers.length ? [footers.join('\n')] : [])];
  const message = `${paragraphs.join('\n\n')}\n`;
  // $'…' keeps line breaks visible, so the command reads as one line (bash, zsh and Git Bash take it).
  const command = `git commit ${paragraphs.map((p) => `-m ${shqLine(p)}`).join(' ')}`;
  return { header, message, command, notes };
}

// ---------- branch names ----------

/**
 * Where a name breaks git's rules for references (git check-ref-format), plus git's extra rule that a
 * branch name cannot start with "-". An empty list means the name is valid.
 */
export function refProblems(name: string): string[] {
  const p: string[] = [];
  if (!name) return ['The name is empty.'];
  if (name === '@') p.push('It cannot be "@" alone.');
  if (name === 'HEAD') p.push('A branch cannot be called HEAD.');
  if (name.startsWith('-')) p.push('It cannot start with "-".');
  if (name.startsWith('/') || name.endsWith('/')) p.push('It cannot start or end with "/".');
  if (name.includes('//')) p.push('It cannot contain "//".');
  if (name.endsWith('.')) p.push('It cannot end with ".".');
  if (name.includes('..')) p.push('It cannot contain "..".');
  if (name.includes('@{')) p.push('It cannot contain "@{".');
  if (/[\0-\x20\x7f~^:?*[\\]/.test(name)) p.push('It cannot contain spaces, control characters or any of ~ ^ : ? * [ \\.');
  if (name.split('/').some((c) => c.startsWith('.'))) p.push('No part between slashes can start with ".".');
  if (name.split('/').some((c) => c.endsWith('.lock'))) p.push('No part between slashes can end with ".lock".');
  return p;
}

const FOLD: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', œ: 'oe', Œ: 'OE', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'TH', ð: 'd', ı: 'i' };
/** Letters with accents become plain letters (é → e, ß → ss), so they survive in a URL-safe slug. */
export const foldAccents = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[ßæÆøØœŒđĐłŁþÞðı]/g, (c) => FOLD[c]);

const SMALL = new Set(['a', 'an', 'the', 'of', 'to', 'for', 'and', 'or', 'in', 'on', 'at', 'with', 'by', 'from', 'is', 'be']);

export function slugWords(s: string, dropSmall: boolean): string[] {
  const words = foldAccents(s).toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const kept = dropSmall ? words.filter((w) => !SMALL.has(w)) : words;
  return kept.length ? kept : words;
}

export interface BranchInput { type: string; ticket: string; description: string; max: number; lower: boolean; dropSmall: boolean; sep: string }
export interface Branch {
  name: string;
  /** Shortened to fit; `midWord` when even the first word had to be cut. */
  cut: boolean;
  midWord: boolean;
  problems: string[];
  empty: boolean;
}

/** A branch name such as feature/PROJ-123-add-login, cut at a word boundary to fit the length. */
export function branchName(b: BranchInput): Branch {
  const prefix = b.type && b.type !== 'none' ? `${b.type}/` : '';
  // Git refuses ".." anywhere in a name, so a run of dots in the ticket becomes one.
  let ticket = foldAccents(b.ticket.trim()).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+|[-.]+$/g, '');
  if (b.lower) ticket = ticket.toLowerCase();
  const words = slugWords(b.description, b.dropSmall);
  const head = prefix + ticket;
  let name = head;
  let cut = false;
  for (const w of words) {
    const next = name === prefix ? name + w : `${name}${b.sep}${w}`;
    if (next.length > b.max) { cut = true; break; }
    name = next;
  }
  // Not even one word fits after the prefix and ticket: cut the first word on a character instead, so
  // the name never ends up as the bare prefix ("feature" would block every "feature/…" branch).
  let midWord = false;
  if (name === head && words.length && cut) { name = (name === prefix ? name + words[0] : `${name}${b.sep}${words[0]}`).slice(0, b.max); midWord = true; }
  // Even the prefix and ticket are too long: cut them, on a character this time.
  if (name.length > b.max) { name = name.slice(0, b.max); cut = true; midWord = true; }
  // A cut name must still end cleanly (git refuses a final "." and a final "/"; "-" looks unfinished).
  for (let prev = ''; prev !== name;) { prev = name; name = name.replace(/[-_./]+$/, '').replace(/\.lock$/, ''); }
  const empty = !ticket && !words.length;
  return { name, cut, midWord, problems: empty ? [] : refProblems(name), empty };
}
