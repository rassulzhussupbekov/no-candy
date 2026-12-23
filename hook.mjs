// What Claude Code runs before each shell command. The logic lives in no-candy.mjs.
import { hook } from './no-candy.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input = null;
try { input = JSON.parse(raw); } catch { /* not a tool call: nothing to say */ }
const answer = await hook(input);
if (answer) console.log(JSON.stringify(answer));
