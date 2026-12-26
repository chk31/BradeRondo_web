/**
 * 強化学習用の環境サーバー。標準入出力で1行1JSONをやり取りする（Python からは python/bladerondo_env.py を使う）。
 * 学習側が1人を操作し、相手は指定したエージェントが自動で進める。opponent:"self" なら両者を操作する。
 */
import { createInterface } from 'node:readline';
import type { Agent } from '../src/agents/types.ts';
import { applyAction, legalActions, newGame, viewFor, type GameState } from '../src/engine/game.ts';
import { makeRng, type Rng } from '../src/engine/rng.ts';
import { encodeView, encodingSpec } from '../src/ml/encode.ts';
import { makeAgent, makeDecks, type Mode } from './match.ts';

let s: GameState | null = null;
let rng: Rng = makeRng(1);
let opponent: Agent | null = null;
let learner: 0 | 1 = 0;

async function advance(): Promise<object> {
  while (s!.phase !== 'over' && opponent && s!.actor !== learner) {
    applyAction(s!, await opponent.act(viewFor(s!, s!.actor), legalActions(s!)));
  }
  const done = s!.phase === 'over';
  const player = done || opponent ? learner : s!.actor;
  return {
    obs: Array.from(encodeView(viewFor(s!, player))), legal: legalActions(s!), player, done,
    winner: s!.winner, reward: done ? (s!.winner === learner ? 1 : -1) : 0,
  };
}

async function handle(q: any): Promise<object> {
  switch (q.cmd) {
    case 'spec': return encodingSpec();
    case 'reset': {
      if (q.seed !== undefined) rng = makeRng(q.seed);
      const name: string = q.opponent ?? 'rule';
      opponent = name === 'self' ? null : await makeAgent(name, rng);
      learner = q.player ?? 0;
      const builder = await makeAgent('rule', rng);
      const decks = q.decks ?? await makeDecks((q.mode ?? 'pick') as Mode, [builder, builder], rng);
      s = newGame(decks, q.first ?? (rng() < 0.5 ? 0 : 1));
      return advance();
    }
    case 'step':
      if (!s || s.phase === 'over') throw new Error('先に reset してください');
      applyAction(s, q.action);
      return advance();
    default: throw new Error(`不明なコマンド: ${q.cmd}`);
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let res: object;
  try { res = await handle(JSON.parse(line)); } catch (e) { res = { error: (e as Error).message }; }
  process.stdout.write(JSON.stringify(res) + '\n');
}
