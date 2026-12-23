---
name: trust
description: Vouch for a GitHub owner or repository you know, so that No Candy stops asking about it.
argument-hint: <owner or owner/repo>
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" trust *)
---

!`node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" trust $ARGUMENTS`

Repeat the line above to the user and stop. Do nothing else.
