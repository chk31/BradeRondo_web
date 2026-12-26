/** ランダムな7枚同士でCPUを対戦させ、カード1枚を入れたときの勝率の差（ポイント）を推定する。 */
import { CARDS, N_CARDS, countCards } from '../src/engine/cards.ts';
import { makeRng } from '../src/engine/rng.ts';
import { ruleAgent } from '../src/agents/rule.ts';
import { makeDecks, playGame } from './match.ts';

const games = Number(process.argv[2] ?? 2000);
const rng = makeRng(Number(process.argv[3] ?? 1));
const agents: [ReturnType<typeof ruleAgent>, ReturnType<typeof ruleAgent>] = [ruleAgent(rng), ruleAgent(rng)];
// 採用枚数差 d に対する勝敗 y の単回帰
const dy = new Array<number>(N_CARDS).fill(0);
const dd = new Array<number>(N_CARDS).fill(0);
for (let g = 0; g < games; g++) {
  const decks = await makeDecks('random', agents, rng);
  const s = await playGame(agents, decks, (g % 2) as 0 | 1);
  const [x, y] = decks.map(countCards);
  for (let i = 0; i < N_CARDS; i++) {
    const d = x[i] - y[i];
    dy[i] += d * (s.winner === 0 ? 1 : -1);
    dd[i] += d * d;
  }
}
CARDS.map((c, i) => ({ name: c.name, v: (50 * dy[i]) / dd[i] })).sort((a, b) => b.v - a.v)
  .forEach(r => console.log(`${r.v >= 0 ? '+' : ''}${r.v.toFixed(1)}\t${r.name}`));
