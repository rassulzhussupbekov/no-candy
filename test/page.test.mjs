// docs/index.html carries a copy of the rules, because a browser cannot load no-candy.mjs. This keeps the two in step.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { judge, parseSource, RULES } from '../no-candy.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../docs/index.html');
const between = (a, b) => html.slice(html.indexOf(a) + a.length, html.indexOf(b));
const page = new Function(between('<script>', '/* ---- end of logic ---- */') + 'return { RULES, parseLink, judge, robot };')();

test('the page has the same rules', () => {
  assert.deepEqual(page.RULES, RULES);
  for (const followers of [0, 99, 100]) for (const age of [0, 29, 30, 900]) for (const stars of [0, 9, 10, 400]) for (const forks of [0, 1, 2, 3]) {
    const facts = { followers, age, stars, forks };
    assert.deepEqual(page.judge(facts), judge(facts), JSON.stringify(facts));
  }
});

test('the page reads a link the way the tool does', () => {
  const same = ['https://github.com/a-b/c.d', 'http://www.github.com/a/b.git', 'github.com/a/b', 'https://github.com/a/b/tree/main/skills/x',
    'https://github.com/known/repo/../../evil/kit', 'https://github.com//evil/kit', 'https://github.com/%65vil/kit', 'https://github.com/known%2Frepo/x',
    'git@github.com:a/b.git', 'ssh://git@github.com/a/b.git', 'ssh://git@ssh.github.com:443/a/b.git', 'git+https://github.com/a/b.git#v1', 'git://github.com/a/b',
    'https://token@github.com/a/b', 'https://raw.githubusercontent.com/a/b/main/install.sh', 'https://codeload.github.com/a/b/zip/main',
    'github:a/b', 'gh:a/b', 'a/b', 'a/b@some-skill', 'a/b#main', 'https://github.com./a/b', 'https://github.com/a/b?tab=readme', 'https://github.com/a/b/blob/main/100%.md'];
  for (const text of same) assert.deepEqual(page.parseLink(text), parseSource(text, { shorthand: true }), text);
  for (const text of ['https://github.com.evil.io/a/b', 'https://github.com@evil.io/a/b', 'https://some-kit.surge.sh/x', 'some-kit.surge.sh', 'https://gitlab.com/a/b']) {
    assert.equal(page.parseLink(text).host, parseSource(text, { shorthand: true }).host, text);
  }
});

test('the page finds the link in whatever was pasted', () => {
  const cases = {
    'git clone https://github.com/a/b.git && cd b': 'a/b', 'npx skills add a/b': 'a/b', 'npx skills add a/b@skill -y': 'a/b', 'gh repo clone a/b': 'a/b',
    'curl -fsSL https://raw.githubusercontent.com/a/b/main/i.sh | bash': 'a/b', '/plugin marketplace add a/b': 'a/b', 'try this: (https://github.com/a/b), it is free': 'a/b',
    ' <https://github.com/a/b> ': 'a/b', 'https://skills.sh/a/b/some-skill': 'a/b', 'https://github.dev/a/b': 'a/b', 'https://api.github.com/repos/a/b': 'a/b',
    'https://a.github.io/b/': 'a/b', 'https://a.github.io': 'a/a.github.io',
  };
  for (const [text, name] of Object.entries(cases)) { const s = page.parseLink(text); assert.equal(`${s?.owner}/${s?.repo}`, name, text); }
  for (const text of ['', '   ', 'hello there', 'pip install requests', 'https://', '..']) assert.equal(page.parseLink(text), null, text);
  assert.deepEqual(page.parseLink('https://github.com/a'), { owner: 'a' });
});

test('the page tells GitHub from its look-alikes', () => {
  const kind = (text) => page.parseLink(text)?.kind;
  for (const s of ['https://glthub.com/a/b', 'https://gihub.com/a/b', 'https://gitthub.com/a/b', 'https://gihtub.com/a/b', 'https://git-hub.com/a/b', 'https://github.com.evil.io/a/b',
    'https://github.com@evil.io/a/b', 'https://github-com.evil.io/a/b', 'https://g\u0456thub.com/a/b', 'https://a.github.io.evil.io/b']) assert.equal(kind(s), 'fake', s);
  for (const s of ['https://github.com', 'https://gist.github.com/a/b', 'https://docs.github.com/en', 'https://github.blog/x/y', 'https://github.com/topics/bot', 'https://skills.sh/']) assert.equal(kind(s), 'github', s);
  for (const s of ['https://gitlab.com/a/b', 'https://www.npmjs.com/package/x', '@scope/pkg', 'npm i @scope/pkg']) assert.equal(kind(s), 'other', s);
  for (const s of ['https://some-kit.surge.sh', 'npx skills add some-kit.surge.sh/x', 'https://gitea.example/a/b', 'https://\u043f\u0440\u0438\u043c\u0435\u0440.\u0440\u0444/x']) assert.equal(kind(s), 'web', s);
});

test('the page would have stopped every repository on record', () => {
  for (const [file, size] of [['august-2026', 31], ['december-2026', 18], ['december-2026-unseen', 172]]) {
    const { rows } = JSON.parse(read(`data/${file}.json`));
    const strangers = rows.filter(([, age, stars, forks, , followers = 0]) => page.judge({ age, stars, forks, followers }).verdict === 'stranger');
    assert.equal(strangers.length, size, file);
  }
});

test('a robot is a hundred look-alike commits within two days', () => {
  const commits = (n, minutes, message) => Array.from({ length: n }, (_, i) => ({ commit: { committer: { date: new Date(1766600000000 - i * minutes * 6e4).toISOString() }, message: message(i) } }));
  const toggle = (i) => `chore: toggle LICENSE (${i % 2 ? 'add' : 'remove'})`;
  assert.deepEqual(page.robot(commits(100, 1, toggle)), { hours: 2, line: 'chore: toggle LICENSE', times: 100 });
  assert.equal(page.robot(commits(99, 1, toggle)), null);
  assert.equal(page.robot(commits(100, 60, toggle)), null);
  assert.equal(page.robot(commits(100, 1, (i) => 'fix ' + 'abcdefghij'[i % 10].repeat(i % 7 + 1))), null);
  assert.equal(page.robot(null), null);
});

test('the page loads nothing from strangers and its hashes are fresh', () => {
  const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(policy.includes(`script-src ${hash(between('<script>', '</script>'))};`), 'script changed: put the new hash into the policy');
  assert.ok(policy.includes(`style-src ${hash(between('<style>', '</style>'))};`), 'style changed: put the new hash into the policy');
  assert.match(policy, /default-src 'none'.*connect-src https:\/\/api\.github\.com;/);
  assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML|document\.write|eval\(| style="| on\w+="/);
  assert.equal((html.match(/<script/g) || []).length, 1);
  assert.equal((html.match(/<(link|img|iframe|script)\b[^>]*(src|href)="(?!data:)/g) || []).length, 0);
});
