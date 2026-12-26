/** エージェント同士の勝率を測る。 例: npm run arena -- --a rule --b random --games 200 */
import { parseArgs } from 'node:util';
import type { Agent } from '../src/agents/types.ts';
import { makeRng } from '../src/engine/rng.ts';
import { makeAgent, makeDecks, playGame, type Mode } from './match.ts';

const { values: o } = parseArgs({
  options: {
    a: { type: 'string', default: 'rule' }, b: { type: 'string', default: 'random' },
    games: { type: 'string', default: '100' }, mode: { type: 'string', default: 'pick' }, seed: { type: 'string', default: '1' },
  },
});
const rng = makeRng(Number(o.seed));
const agents = [await makeAgent(o.a, rng), await makeAgent(o.b, rng)] as [Agent, Agent];
const games = Number(o.games);
let aWins = 0, firstWins = 0, turns = 0;
for (let i = 0; i < games; i++) {
  const first = (i % 2) as 0 | 1;
  const s = await playGame(agents, await makeDecks(o.mode as Mode, agents, rng), first);
  if (s.winner === 0) aWins++;
  if (s.winner === first) firstWins++;
  turns += s.turnNo;
}
const pct = (x: number) => `${((100 * x) / games).toFixed(1)}%`;
console.log(`${games}戦 (${o.mode})  ${o.a} 勝率 ${pct(aWins)} / ${o.b} 勝率 ${pct(games - aWins)}  先攻勝率 ${pct(firstWins)}  平均 ${(turns / games).toFixed(1)} ターン`);
