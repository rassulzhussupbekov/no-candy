#!/usr/bin/env node
// Command line and hook entry point. The logic lives in no-candy.mjs.
import { RU, check, describe, hook, installed, parseSource, vouch } from './no-candy.mjs';

const t = (en, ru) => (RU ? ru : en);
const [cmd, ...rest] = process.argv.slice(2);

const HELP = t(`🍬 No Candy: don't let your agent take candy from strangers.

  no-candy <owner/repo or link>   Who is this? Two questions, one answer
  no-candy installed              Check the skills you already have
  no-candy trust <owner[/repo]>   Vouch for someone you know

Exit code: 0 known, 1 stranger, 2 could not check.`, `🍬 No Candy: не давай агенту брать конфеты у незнакомых.

  no-candy <owner/repo или ссылка>   Кто это? Два вопроса, один ответ
  no-candy installed                 Проверить уже установленные скиллы
  no-candy trust <owner[/repo]>      Поручиться за того, кого знаешь

Код выхода: 0 знакомый, 1 незнакомец, 2 не удалось проверить.`);

function print(r, extra = '') {
  if (r.verdict === 'known') {
    const why = r.facts ? describe(r.facts) : t('you vouched for them', 'ты за него поручился');
    console.log(`✅ ${r.name}: ${why}${extra}`);
    return 0;
  }
  if (r.verdict === 'missing') { console.log(`❔ ${r.name}: ${t('no such public repository', 'такого открытого репозитория нет')}${extra}`); return 2; }
  console.log(r.text + extra);
  return r.verdict === 'stranger' ? 1 : 2;
}

async function main() {
  if (cmd === 'hook') {
    let raw = '';
    for await (const chunk of process.stdin) raw += chunk;
    let input;
    try { input = JSON.parse(raw); } catch { return 0; }
    const answer = await hook(input);
    if (answer) console.log(JSON.stringify(answer));
    return 0;
  }
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return 0; }
  if (cmd === 'trust') {
    const name = rest[0];
    if (!name || !/^[A-Za-z0-9-]+(\/[A-Za-z0-9._-]+)?$/.test(name)) { console.error(t('Usage: no-candy trust owner or owner/repo', 'Как писать: no-candy trust owner или owner/repo')); return 2; }
    vouch(name);
    console.log(t(`Got it. You vouched for ${name}.`, `Запомнил. Ты поручился за ${name}.`));
    return 0;
  }
  if (cmd === 'installed') {
    const list = installed();
    if (!list.length) { console.log(t('No skills from the internet found in the lock files.', 'Скиллов из интернета в файлах установщика не нашлось.')); return 0; }
    let worst = 0;
    for (const s of list) worst = Math.max(worst, print(await check(s), `  [${s.skills.join(', ')}]`));
    return worst;
  }
  let worst = 0;
  for (const text of [cmd, ...rest]) {
    const src = parseSource(text, { shorthand: true });
    if (!src) { console.error(t(`Not a GitHub repository or a link: ${text}`, `Это не репозиторий GitHub и не ссылка: ${text}`)); worst = 2; continue; }
    worst = Math.max(worst, print(await check(src)));
  }
  return worst;
}

process.exitCode = await main();
