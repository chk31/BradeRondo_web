/** 画面なしで1ゲームを進める共通処理 */
import type { Agent } from '../src/agents/types.ts';
import { readFileSync } from 'node:fs';
import { loadOnnxAgent } from '../src/agents/model.ts';
import { randomAgent } from '../src/agents/random.ts';
import { ruleAgent } from '../src/agents/rule.ts';
import { applyAction, legalActions, newGame, viewFor, type GameState, type PlayerView } from '../src/engine/game.ts';
import { deal, draftDone, draftPick, fullBox, newDraft } from '../src/engine/pick.ts';
import { shuffle, type Rng } from '../src/engine/rng.ts';

export type Mode = 'pick' | 'draft' | 'random';
type Pair<T> = [T, T];

/** random / rule / モデルファイル(.onnx)のパス */
export async function makeAgent(name: string, rng: Rng): Promise<Agent> {
  if (name === 'random') return randomAgent(rng);
  if (name === 'rule') return ruleAgent(rng);
  if (name.endsWith('.onnx')) return loadOnnxAgent(name, new Uint8Array(readFileSync(name)));
  throw new Error(`不明なエージェント: ${name}（random / rule / モデル.onnx）`);
}

export async function makeDecks(mode: Mode, agents: Pair<Agent>, rng: Rng): Promise<Pair<number[]>> {
  if (mode === 'random') return [shuffle(fullBox(), rng).slice(0, 7), shuffle(fullBox(), rng).slice(0, 7)];
  let pools: Pair<number[]>;
  if (mode === 'draft') {
    let d = newDraft(rng);
    while (!draftDone(d)) {
      d = draftPick(d, [await agents[0].draft(d.packs[0], d.picks[0]), await agents[1].draft(d.packs[1], d.picks[1])]);
    }
    pools = d.picks;
  } else {
    pools = deal(rng);
  }
  return [await agents[0].buildDeck(pools[0]), await agents[1].buildDeck(pools[1])];
}

export async function playGame(
  agents: Pair<Agent>, decks: Pair<number[]>, first: 0 | 1,
  onStep?: (view: PlayerView, legal: number[], action: number) => void,
): Promise<GameState> {
  const s = newGame(decks, first);
  while (s.phase !== 'over') {
    const view = viewFor(s, s.actor);
    const legal = legalActions(s);
    const a = await agents[s.actor].act(view, legal);
    onStep?.(view, legal, a);
    applyAction(s, a);
  }
  return s;
}
