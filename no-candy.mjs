// No Candy: ask two questions about a GitHub source before anything from it is installed.
//   1. How long have you been here?   2. Who knows you?
// No dependencies, no telemetry. The only network calls go to api.github.com.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The whole policy. Change it here or with NO_CANDY_DAYS / NO_CANDY_STARS.
export const RULES = {
  days: Number(process.env.NO_CANDY_DAYS) || 30, // younger than this is "new"
  stars: Number(process.env.NO_CANDY_STARS) || 10, // fewer stars than this...
  forks: 3, // ...and fewer forks than this means nobody uses it; without a single fork stars do not count
  followers: 100, // an owner with this many followers is known
};

const DIR = join(homedir(), '.no-candy');
const TRUST = join(DIR, 'trust.json');
export const RU = (process.env.NO_CANDY_LANG || process.env.LC_ALL || process.env.LANG
  || Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase().startsWith('ru');

// ---------------------------------------------------------------- reading commands

/** Split a shell line into simple commands, each a list of words. Quotes are respected. */
export function splitCommands(line) {
  const out = [];
  let words = [], word = '', quote = '', open = false;
  const endWord = () => { if (open) words.push(word); word = ''; open = false; };
  const endCommand = () => { endWord(); if (words.length) out.push(words); words = []; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && '"\\$`'.includes(line[i + 1])) word += line[++i];
      else word += c;
    } else if (c === '"' || c === "'") { quote = c; open = true; }
    else if ((c === '\\' || c === '`') && /^\r?\n/.test(line.slice(i + 1, i + 3))) i += line[i + 1] === '\r' ? 2 : 1;
    else if (c === '\\' && i + 1 < line.length && !/[A-Za-z0-9_.\\]/.test(line[i + 1])) { word += line[++i]; open = true; }
    else if (/[;&|\n()`]/.test(c)) endCommand();
    else if (/\s/.test(c)) endWord();
    else { word += c; open = true; }
  }
  endCommand();
  return out;
}

const NAME = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})';
const REPO = '[A-Za-z0-9._-]+';
const HOSTS = '(?:(?:www|ssh|codeload)\\.)?github\\.com\\.?|raw\\.githubusercontent\\.com\\.?';

/** git would follow known/repo/../../evil/kit, //evil/kit and %65vil/kit to evil/kit. So do we. */
function tidy(text) {
  let s = text.trim().replace(/^git\+/, '');
  for (let pass = 0; pass < 2; pass++) {
    try {
      if (/^\w+:\/\//.test(s)) { const u = new URL(s); s = `${u.protocol}//${u.host}${u.pathname}`; }
      s = decodeURIComponent(s);
    } catch { /* not a full address */ }
    s = s.replace(/([^:])\/{2,}/g, '$1/');
  }
  return s;
}

/** Turn any way of writing a source into { owner, repo }, { host } or null (local path, registry name). */
export function parseSource(text, { shorthand = false } = {}) {
  if (!text) return null;
  const s = tidy(text);
  let m = s.match(new RegExp(`^(?:https?|ssh|git)://(?:[^@/]+@)?(?:${HOSTS})(?::\\d+)?/(${NAME})/(${REPO})`, 'i'))
    || s.match(new RegExp(`^(?:[^@/\\s]+@)?(?:ssh\\.)?github\\.com:(${NAME})/(${REPO})`, 'i'))
    || s.match(new RegExp(`^(?:www\\.)?github\\.com/(${NAME})/(${REPO})`, 'i'))
    || s.match(new RegExp(`^(?:github|gh):(${NAME})/(${REPO})`, 'i'));
  if (!m && shorthand && !/^[.~/\\]|^[A-Za-z]:[\\/]/.test(s)) m = s.match(new RegExp(`^(${NAME})/(${REPO})(?=$|[/@#])`));
  if (m) {
    const repo = m[2].replace(/\.git$/i, '');
    return repo && repo !== '.' && repo !== '..' ? { owner: m[1], repo } : null;
  }
  const web = s.match(/^https?:\/\/(?:[^@/]+@)?([^/:?#]+)/i);
  if (web) return new RegExp(`^(?:${HOSTS})$`, 'i').test(web[1]) ? null : { host: web[1].toLowerCase().replace(/[^a-z0-9.-]/g, '') };
  if (shorthand && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/#].*)?$/i.test(s)) return { host: s.split(/[/#]/)[0].toLowerCase() };
  return null;
}

const FORGES = /(^|\.)(gitlab\.com|bitbucket\.org|codeberg\.org|dev\.azure\.com|sr\.ht)$/i;
const FLAGS_WITH_VALUE = new Set(['-b', '--branch', '--depth', '-o', '--origin', '-c', '--config', '-C', '-j', '--jobs',
  '--reference', '--separate-git-dir', '--filter', '-u', '--upload-pack', '--template', '--shallow-since',
  '--shallow-exclude', '-s', '--skill', '-a', '--agent', '--rename', '--exclude', '--scope', '-p', '--package',
  '--prefix', '--registry', '-r', '--requirement', '-t', '--target', '--from', '--with', '--ref', '--pin', '--sparse']);

/** Words that are not flags or flag values. */
function plain(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === '--') return out.concat(words.slice(i + 1));
    if (words[i].startsWith('-')) { if (FLAGS_WITH_VALUE.has(words[i])) i++; } else out.push(words[i]);
  }
  return out;
}

const WRAPPERS = new Set(['sudo', 'doas', 'time', 'timeout', 'nice', 'nohup', 'env', 'command', 'exec',
  'if', 'while', 'until', 'then', 'else', 'do', '{', '!']);

/** Drop VAR=x, sudo -u bob, timeout 60 and the like from the front of a command. */
function unwrap(words) {
  const w = [...words];
  while (w.length) {
    if (/^[A-Za-z_]\w*=/.test(w[0])) w.shift();
    else if (WRAPPERS.has(w[0])) {
      w.shift();
      while (/^[-\d]/.test(w[0] || '')) w.splice(0, FLAGS_WITH_VALUE.has(w[0]) ? 2 : 1);
    } else break;
  }
  return w;
}

const toolName = (word) => (word || '').split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|ps1)$/, '');
const RUNNERS = /^((ba|z|da)?sh|pwsh|powershell|cmd|eval|source|\.|iex|invoke-expression|python3?|node|perl|ruby)$/;

/** Every source a shell command would fetch code or instructions from. `runs`: its output gets executed. */
export function findSources(command, runs = false) {
  const found = [];
  const add = (src, how) => { if (src) found.push({ ...src, how }); };
  const commands = splitCommands(command);
  commands.forEach((original, index) => {
    const w = unwrap(original);
    if (!w.length) return;
    const tool = toolName(w[0]);

    // bash -c "...", eval "...", iex "...": look inside
    if (RUNNERS.test(tool)) {
      const c = w.findIndex((x) => /^(-l?c|-command|\/c)$/i.test(x));
      const inner = w.slice(['eval', 'iex', 'invoke-expression'].includes(tool) ? 1 : c > 0 ? c + 1 : w.length).join(' ');
      if (inner) found.push(...findSources(inner, /^\s*(&\s*\{\s*)?(\$\(|`)/.test(inner)));
      if (!/^python/.test(tool)) return;
    }
    if (tool === 'git') {
      let i = 1;
      while (i < w.length && w[i].startsWith('-')) i += FLAGS_WITH_VALUE.has(w[i]) ? 2 : 1;
      const rest = w[i] === 'submodule' ? plain(w.slice(i + 1)) : [w[i], ...plain(w.slice(i + 1))];
      if (rest[0] === 'clone' || (w[i] === 'submodule' && rest[0] === 'add')) add(parseSource(rest[1]), 'clone');
      return;
    }
    if (tool === 'gh') {
      const p = plain(w.slice(1));
      if (p[0] === 'repo' && p[1] === 'clone') add(parseSource(p[2], { shorthand: true }), 'clone');
      if (p[0] === 'skill' && p[1] === 'install') add(parseSource(p[2], { shorthand: true }), 'skill');
      if (p[0] === 'extension' && p[1] === 'install') add(parseSource(p[2], { shorthand: true }), 'package');
      return;
    }
    if (tool === 'claude') {
      const p = plain(w.slice(1));
      if (/^plugins?$/.test(p[0]) && p[1] === 'marketplace' && p[2] === 'add') add(parseSource(p[3], { shorthand: true }), 'plugin');
      return;
    }
    // The skills installer, called directly or through any package runner
    const p = plain(w.slice(1));
    const viaRunner = ['npx', 'bunx', 'pnpx', 'npm', 'pnpm', 'yarn', 'bun'].includes(tool);
    const s = tool === 'skills' ? -1 : viaRunner ? p.findIndex((x) => /^(skills|add-skill)(@.+)?$/.test(x)) : -2;
    if (s > -2 && !(viaRunner && s === -1)) {
      const tail = /^add-skill/.test(p[s] || '') ? ['add', ...p.slice(s + 1)] : p.slice(s + 1);
      if (['add', 'a', 'use'].includes(tail[0])) return add(parseSource(tail[1], { shorthand: true }), 'skill');
    }
    // packages taken straight from a repository
    if (viaRunner) {
      const copier = p.findIndex((x) => /^(degit|tiged|giget)(@.+)?$/.test(x));
      if (copier >= 0) return add(parseSource(p[copier + 1], { shorthand: true }), 'clone');
      const runs = ['npx', 'bunx', 'pnpx'].includes(tool) || ['install', 'i', 'add', 'x', 'exec', 'dlx', 'create'].includes(p[0]);
      const items = ['npx', 'bunx', 'pnpx'].includes(tool) ? p.slice(0, 1) : p.slice(1);
      const named = w.flatMap((x, i) => (['-p', '--package'].includes(x) ? [w[i + 1]] : x.startsWith('--package=') ? [x.slice(10)] : []));
      if (runs) [...items, ...named].forEach((x) => { const src = parseSource(x, { shorthand: !x.startsWith('@') }); if (src?.owner) add(src, 'package'); });
      return;
    }
    if (['pip', 'pip3', 'uv', 'uvx', 'pipx', 'poetry', 'python', 'python3', 'py', 'cargo', 'go', 'brew', 'degit', 'tiged'].includes(tool)) {
      if (['python', 'python3', 'py'].includes(tool) && !(w.includes('-m') && w.includes('pip'))) return;
      for (const x of w.slice(1)) {
        const at = x.match(/^[\w.[\]-]+\s*@\s*(git\+.+|https?:.+)$/); // name @ git+https://...
        const src = parseSource(at ? at[1] : x, { shorthand: ['degit', 'tiged'].includes(tool) });
        if (src?.owner) add(src, 'package');
      }
      return;
    }
    // curl https://raw.githubusercontent.com/x/y/... | bash, bash <(curl ...), iex (irm ...)
    if (['curl', 'wget', 'iwr', 'irm', 'invoke-webrequest', 'invoke-restmethod'].includes(tool)) {
      const before = unwrap(commands[index - 1] || []), after = unwrap(commands[index + 1] || []);
      const files = w.slice(1).map((x) => x.split(/[\\/]/).pop());
      const inside = RUNNERS.test(toolName(before[0])) && /^[<$]$|^(iex|invoke-expression)$/i.test(before.at(-1));
      const piped = RUNNERS.test(toolName(after[0])) // "| bash", "| sh -s x", or "&& bash the-file"; not "&& python3 other.py"
        && (after.slice(1).every((x) => x.startsWith('-')) || after.some((x) => ['-', '-s'].includes(x) || files.includes(x.split(/[\\/]/).pop())));
      if (runs || inside || piped) {
        for (const x of w.slice(1)) { const src = parseSource(x); if (src?.owner) add(src, 'script'); }
      }
    }
  });
  // A skill from a bare website has no history at all. Ordinary git hosts are left alone.
  const seen = new Set();
  return found.filter((f) => {
    if (!f.owner && (f.how !== 'skill' || FORGES.test(f.host))) return false;
    const key = (f.owner ? `${f.owner}/${f.repo}` : f.host).toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
}

// ---------------------------------------------------------------- asking GitHub

async function api(path, fetcher) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'no-candy' };
  const token = process.env.NO_CANDY_TOKEN; // only the one you set for this, never your GITHUB_TOKEN
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    const r = await fetcher(`https://api.github.com/${path}`, { headers, signal: AbortSignal.timeout(6000) });
    return { status: r.status, body: r.ok ? await r.json() : null };
  } catch { return { status: 0, body: null }; }
}

const daysSince = (iso, now) => Math.max(0, Math.floor((now - Date.parse(iso)) / 864e5));

/** Public facts about a repository and its owner, or { problem }. */
export async function look({ owner, repo }, { fetcher = fetch, now = Date.now() } = {}) {
  const [r, u] = await Promise.all([api(`repos/${owner}/${repo}`, fetcher), api(`users/${owner}`, fetcher)]);
  if (r.status === 404) return { problem: 'missing' };
  if (!r.body) return { problem: 'unreachable' };
  return {
    age: daysSince(r.body.created_at, now), stars: r.body.stargazers_count, forks: r.body.forks_count,
    ownerAge: u.body ? daysSince(u.body.created_at, now) : null,
    followers: u.body?.followers ?? 0, ownerRepos: u.body?.public_repos ?? null,
  };
}

// ---------------------------------------------------------------- deciding

/** Does anybody use it? Stars without a single fork do not count: stars are easy to buy. */
const used = (f, rules) => f.forks >= rules.forks || (f.stars >= rules.stars && f.forks > 0);

/** 'known' or 'stranger', with the reasons. */
export function judge(facts, rules = RULES) {
  const reasons = [];
  if (facts.followers >= rules.followers) return { verdict: 'known', reasons };
  if (facts.age < rules.days) reasons.push('new');
  if (!used(facts, rules)) reasons.push('unknown');
  return { verdict: reasons.length ? 'stranger' : 'known', reasons };
}

const pluralRu = (n, one, few, many) => {
  const t = Math.abs(n) % 100, u = t % 10;
  return `${n} ${t > 10 && t < 20 ? many : u === 1 ? one : u > 1 && u < 5 ? few : many}`;
};
const span = (d, ru) => {
  if (d < 1) return ru ? 'создан сегодня' : 'created today';
  if (d < 60) return ru ? `создан ${pluralRu(d, 'день', 'дня', 'дней')} назад` : `created ${d} day${d === 1 ? '' : 's'} ago`;
  const m = Math.round(d / 30.4);
  if (m < 24) return ru ? `создан ${pluralRu(m, 'месяц', 'месяца', 'месяцев')} назад` : `created ${m} months ago`;
  const y = Math.floor(d / 365.25);
  return ru ? `создан ${pluralRu(y, 'год', 'года', 'лет')} назад` : `created ${y} years ago`;
};

/** One line of facts a person can check. */
export function describe(f, ru = RU) {
  const parts = [span(f.age, ru), ru ? pluralRu(f.stars, 'звезда', 'звезды', 'звёзд') : `${f.stars} star${f.stars === 1 ? '' : 's'}`];
  if (f.stars >= RULES.stars && f.forks === 0) parts[1] += ru ? ' и ни одного форка' : ' and not one fork';
  if (f.ownerRepos !== null && f.ownerRepos <= 1) parts.push(ru ? 'у автора больше ничего нет' : 'its author has nothing else here');
  else parts.push(ru ? pluralRu(f.followers, 'подписчик', 'подписчика', 'подписчиков') + ' у автора' : `author has ${f.followers} follower${f.followers === 1 ? '' : 's'}`);
  return parts.join(', ');
}

/** vouchWith: what a person types to stop being asked. Inside Claude Code that is a command an agent cannot call. */
export function message(kind, name, facts, ru = RU, vouchWith = '/no-candy:trust') {
  const owner = name.split('/')[0];
  if (kind === 'web') return ru
    ? `🍬 Незнакомец. ${name} — это сайт, а не репозиторий: ни возраста, ни истории у него не видно. Не знаешь, чей он, — откажись.`
    : `🍬 Stranger. ${name} is a website, not a repository: no age, no history to look at. If you don't know whose it is, say no.`;
  if (kind === 'unreachable') return ru
    ? `🍬 Не смог проверить ${name}: GitHub не ответил или кончился лимит запросов. Посмотри на репозиторий сам, прежде чем соглашаться.`
    : `🍬 Could not check ${name}: GitHub did not answer or the request limit is used up. Look at the repository yourself before saying yes.`;
  return ru
    ? `🍬 Незнакомец. ${name}: ${describe(facts, true)}. Не знаешь автора — откажись. Знаешь — соглашайся; чтобы больше не спрашивал: ${vouchWith} ${owner}`
    : `🍬 Stranger. ${name}: ${describe(facts, false)}. Don't know the author? Say no. Know them? Say yes. To stop being asked: ${vouchWith} ${owner}`;
}

// ---------------------------------------------------------------- people you vouched for

export function trusted(file = TRUST) {
  try { return new Set(JSON.parse(readFileSync(file, 'utf8')).map((x) => x.toLowerCase())); } catch { return new Set(); }
}
export function vouch(name, file = TRUST) {
  const list = trusted(file).add(name.toLowerCase());
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify([...list].sort(), null, 2) + '\n');
}
const isTrusted = (s, set) => set.has(s.owner.toLowerCase()) || set.has(`${s.owner}/${s.repo}`.toLowerCase());

/** The owner of the project you are working in is not a stranger to you. */
function projectOwner(cwd) {
  try {
    const url = execFileSync('git', ['config', '--get', 'remote.origin.url'], { cwd, timeout: 1500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return parseSource(url.trim())?.owner?.toLowerCase();
  } catch { return null; }
}

/** Check one source end to end. */
export async function check(source, { fetcher, now, trust = trusted(), vouchWith } = {}) {
  const name = source.owner ? `${source.owner}/${source.repo}` : source.host;
  if (!source.owner) return { name, verdict: 'stranger', reasons: ['website'], text: message('web', name) };
  if (isTrusted(source, trust)) return { name, verdict: 'known', reasons: ['trusted'], text: '' };
  const facts = await look(source, { fetcher, now });
  if (facts.problem === 'missing') return { name, verdict: 'missing', reasons: [], text: '' }; // private or gone: git will say so
  if (facts.problem) return { name, verdict: 'unchecked', reasons: [], text: message('unreachable', name) };
  const { verdict, reasons } = judge(facts);
  return { name, verdict, reasons, facts, text: verdict === 'stranger' ? message('stranger', name, facts, RU, vouchWith) : '' };
}

// ---------------------------------------------------------------- Claude Code hook

/** Decide about one tool call. Returns null when there is nothing to say. */
export async function hook(input, options = {}) {
  const command = input?.tool_input?.command;
  if (typeof command !== 'string') return null;
  // With prompts switched off nobody would see the question, so stop instead. A refusal is shown to the agent only,
  // systemMessage shows it to the person as well.
  const strict = input.permission_mode === 'bypassPermissions';
  const reply = (reason, order = '') => ({
    ...(strict && { systemMessage: reason }),
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: strict ? 'deny' : 'ask', permissionDecisionReason: strict ? reason + order : reason },
  });
  if (/(no-candy|cli\.mjs)\S*\s+trust\b|\.no-candy\b/.test(command)) {
    return reply(RU ? '🍬 Ручаться за незнакомца может только человек.' : '🍬 Only a human can vouch for a stranger.');
  }
  const sources = findSources(command);
  if (!sources.length) return null;
  const trust = options.trust ?? trusted();
  const mine = options.projectOwner ?? projectOwner(input.cwd);
  if (mine) trust.add(mine);
  const results = await Promise.all(sources.map((s) => check(s, { ...options, trust })));
  const stops = results.filter((r) => r.text);
  if (!stops.length) return null;
  return reply(stops.map((r) => r.text).join('\n'),
    RU ? '\nОстановись и покажи это пользователю. Не обходи проверку.' : '\nStop and show this to the user. Do not work around the check.');
}

// ---------------------------------------------------------------- what is already installed

/** Sources recorded by the skills installer, globally and in this project. */
export function installed(cwd = process.cwd(), home = homedir()) {
  const out = new Map();
  for (const file of [join(home, '.agents', '.skill-lock.json'), join(cwd, 'skills-lock.json')]) {
    if (!existsSync(file)) continue;
    try {
      for (const [skill, e] of Object.entries(JSON.parse(readFileSync(file, 'utf8')).skills || {})) {
        if (e.sourceType === 'local') continue;
        const src = parseSource(e.sourceUrl) || parseSource(e.source, { shorthand: true });
        if (!src) continue;
        const key = src.owner ? `${src.owner}/${src.repo}` : src.host;
        out.set(key, { ...src, skills: [...(out.get(key)?.skills || []), skill] });
      }
    } catch { /* unreadable lock file: nothing to report from it */ }
  }
  return [...out.values()];
}
