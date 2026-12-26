/**
 * 自己対戦の記録を JSONL で書き出す（1行 = 1回の選択）。
 * 例: npm run selfplay -- --games 500 --a rule --b rule --out data/selfplay.jsonl
 */
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import type { Agent } from '../src/agents/types.ts';
import { makeRng } from '../src/engine/rng.ts';
import { encodeView, encodingSpec } from '../src/ml/encode.ts';
import { makeAgent, makeDecks, playGame, type Mode } from './match.ts';

const { values: o } = parseArgs({
  options: {
    a: { type: 'string', default: 'rule' }, b: { type: 'string', default: 'rule' }, games: { type: 'string', default: '100' },
    mode: { type: 'string', default: 'random' }, seed: { type: 'string', default: '1' }, out: { type: 'string', default: 'data/selfplay.jsonl' },
  },
});
const rng = makeRng(Number(o.seed));
mkdirSync(dirname(o.out), { recursive: true });
writeFileSync(`${o.out}.spec.json`, JSON.stringify(encodingSpec(), null, 2));
const out = createWriteStream(o.out);
const round = (x: number) => Math.round(x * 1e4) / 1e4;
const agents = [await makeAgent(o.a, rng), await makeAgent(o.b, rng)] as [Agent, Agent];
let rows = 0;
for (let g = 0; g < Number(o.games); g++) {
  const steps: { p: number; obs: number[]; legal: number[]; action: number }[] = [];
  const end = await playGame(agents, await makeDecks(o.mode as Mode, agents, rng), (g % 2) as 0 | 1, (v, legal, action) => {
    steps.push({ p: v.me, obs: Array.from(encodeView(v), round), legal, action });
  });
  for (const s of steps) {
    if (!out.write(JSON.stringify({ game: g, ...s, result: s.p === end.winner ? 1 : -1 }) + '\n')) await once(out, 'drain');
    rows++;
  }
}
out.end();
await once(out, 'finish');
console.log(`${o.games}ゲーム / ${rows}件を ${o.out} に保存しました`);
