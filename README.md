# 🍬 No Candy

**Don't let your agent take candy from strangers.**

[Check a link in your browser](https://rassulzhussupbekov.github.io/no-candy/): nothing to install, works on a phone too.

Coding agents install things for you: they clone repositories, add skills, run scripts. No Candy steps in right before that and asks the two questions you would ask any stranger:

1. **How long have you been here?** Created less than 30 days ago: stranger.
2. **Who knows you?** Fewer than 10 stars and fewer than 3 forks: stranger. Stars without a single fork don't count: they are easy to buy.

Someone with 100 followers is known, even if the repository is brand new. Known sources pass without a word. For a stranger, your agent stops and asks you:

```
🍬 Stranger. someone/react-best-practices-kit: created 1 day ago, 0 stars,
its author has nothing else here. Don't know the author? Say no.
```

That is the whole tool. It does not read the code and does not guess what is malicious.

## Why not another scanner

In December 2026 about 10,000 fake skills took over the top of the skills.sh directory. One of the directory's three scanners rated 6,066 of the 6,247 fakes hosted on GitHub as "Safe" ([JFrog's report](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer/)). The code was hard to judge. The source was not: on 21 December the number of GitHub repositories behind it went from 15 to 488 in a single day.

## Tested on real scams

In August 2026 we confirmed 44 scam repositories by hand. The 31 that were still online we recorded, reported to GitHub and kept watching. Their numbers, without names, are in [`test/data`](test/data).

| | "Is it new?" alone | No Candy |
|---|---|---|
| 31 scams, August 2026 | 30 of 31 * | **31 of 31** |
| 18 of them, still online in December | 0 of 18 | **18 of 18** |
| 172 others from the same network, found after the rules were fixed | 0 of 172 | **172 of 172** |

\* Our search only looked at young repositories, so this number is high by design. The second row is the honest test: scams grow old too, but nobody gets to know them.

You need both questions. The August scams are almost five months old: only their obscurity gives them away. 35 of the traps below had both stars and forks: only their age did.

### Tested on 13,170 repositories

On 25 December 2026 we ran the rules over popular projects, new ones, random ones, traps made by others and the network above. The counts, without names, are in [`december-2026-wide.json`](test/data/december-2026-wide.json).

| | Repositories | No Candy asks about |
|---|---|---|
| Popular and recommended: top of npm, PyPI and skills.sh, awesome lists, Anthropic's plugin directory | 3,521 | 123 (3.5%) |
| Younger than 30 days, but with 100 stars and some forks | 2,124 | 1,493 (70%) |
| MCP servers from a popular list | 379 | 241 (64%) |
| Random npm packages | 1,029 | 660 (64%) |
| Random GitHub repositories | 974 | 946 (97%) |
| Traps: job test tasks with a backdoor, trading bots that take your deposit, password-protected archives, pages that ask you to paste a PowerShell command | 4,974 | **4,938 (99.3%)** |

36 traps got through: 14 sit in accounts with 100 followers or more, the other 22 have forks.

Up to version 0.1.3 stars counted even without forks. It stopped 94.5% of these traps, but a month later, when they are no longer new, it would have stopped only 45%. One campaign had 1,870 repositories with about 300 stars each on average, and 1,866 of them did not have a single fork. Real projects look different: of those with 100 stars, normally at most 3 in 100 have no forks. So now stars count only if somebody has forked the project, and a month from now No Candy would still stop 98.6% of the same traps.

We changed the rule after seeing these numbers, so they are not an independent test of it. And about 7 in 100 of the password-protected archives are probably honest.

## Install

You need [Node](https://nodejs.org) 18 or newer. In Claude Code:

```
/plugin marketplace add rassulzhussupbekov/no-candy
/plugin install no-candy@no-candy
```

Know the author? Say so once, and No Candy stops asking about them:

```
/no-candy:trust owner
```

Anywhere else, ask about a source yourself:

```
npx github:rassulzhussupbekov/no-candy owner/repo      who is this?
npx github:rassulzhussupbekov/no-candy installed       check the skills you already have
npx github:rassulzhussupbekov/no-candy trust owner     vouch for someone you know
```

There is no npm package. If you meet one called `no-candy`, it is not this.

### Try it

Ask your agent to run each of these:

1. `git clone https://github.com/rassulzhussupbekov/no-candy`. No Candy stops and asks you: this repository is new.
2. `npx skills add vercel-labs/agent-skills`. No Candy says nothing: everyone knows this one. Claude Code may still ask its usual question.
3. `git clone https://github.com/anthropics/skills/../../rassulzhussupbekov/no-candy`. The link looks like Anthropic's, but git follows it elsewhere. No Candy asks about the repository it really leads to.

### It would not let you install it

This repository is new and nobody uses it. By its own rules No Candy is a stranger, and it stops your agent from installing No Candy. That is the right answer. Read it first: one file of about 350 lines, [`no-candy.mjs`](no-candy.mjs), no dependencies, no telemetry. The only network calls go to `api.github.com`.

## What it watches

`git clone`, `git submodule add`, `gh repo clone`, `npx skills add` and its variants, `claude plugin marketplace add`, npm, pip, uv, cargo and go installs that point at a GitHub repository, and scripts run straight from GitHub: `curl … | bash`, `bash -c "$(curl …)"`. Every other command passes after about 0.05 seconds.

A skill that comes from a bare website is always a stranger: there is no age and no history to look at.

If Claude Code runs with permission prompts switched off, No Candy blocks strangers instead of asking. Only you can vouch for someone: Claude Code does not let the agent run `/no-candy:trust`, and if the agent tries it through the shell, you are asked.

## Privacy: what it sends and keeps

We collect nothing and have no server. The owner and repository name from the command go to `api.github.com`, two requests per check, so GitHub sees them as it sees any visit to its site. Nothing else leaves your computer. No Candy keeps one file, `~/.no-candy/trust.json`, with the names you vouched for. It stays until you delete it. To learn whose project you are in, it runs `git config --get remote.origin.url` there. It never picks up your `GITHUB_TOKEN`. A token you put in `NO_CANDY_TOKEN` goes to GitHub and nowhere else.

## What it will miss

- **A hacked old project.** It has age, stars and forks. This tool will wave it through.
- **Patience and money.** Stars, forks and followers can be bought, and a scammer can wait. No Candy raises the price, that is all.
- **Other hosts.** GitLab, Bitbucket, gists and private servers pass without a check.
- **Hidden sources.** A link inside a variable or a downloaded script is not seen.
- **The project you are in.** Its owner is not treated as a stranger, so that your own new repositories don't set it off.
- **An agent set on getting around it.** This is a question at the door, not a wall.

It also asks about honest small projects. About nine in ten GitHub repositories tagged `agent-skills` have fewer than 10 stars. A stranger is not a criminal, just someone you should look at before saying yes. Popular ones rarely trigger it: 3.5% in the table above.

## Settings

| Variable | Default | |
|---|---|---|
| `NO_CANDY_DAYS` | 30 | younger than this is new |
| `NO_CANDY_STARS` | 10 | fewer stars than this is unknown |
| `NO_CANDY_LANG` | system | `ru` for Russian |
| `NO_CANDY_TOKEN` | none | a GitHub token with no scopes, if 60 requests an hour are not enough |

## Found a scam?

Report it at [github.com/contact/report-abuse](https://github.com/contact/report-abuse), **one link per report**. GitHub reviews the account you put in the link field. Of the repositories we reported that way, 9 of 9 were gone four months later. Of those we only listed in the text of a report, 4 of 22. It can be fast: in December GitHub answered each of our 44 reports within about an hour, and all 44 repositories are gone.

If many copies send people to one page, report that page first. One of our first ten reports did, and 76 scam repositories lost the page they sent people to.

MIT license. Made by [Rassul Zhussupbekov](https://orcid.org/0009-0008-1355-4236). [На русском](README.ru.md)
