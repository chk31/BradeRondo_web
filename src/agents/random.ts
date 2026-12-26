import { randInt, shuffle, type Rng } from '../engine/rng.ts';
import { HAND_SIZE } from '../engine/cards.ts';
import type { Agent } from './types.ts';

/** 合法手から一様に選ぶ。学習時の最低ラインの比較対象にもなる。 */
export function randomAgent(rng: Rng = Math.random): Agent {
  return {
    name: 'ランダム',
    act: (_v, legal) => legal[randInt(rng, legal.length)],
    buildDeck: pool => shuffle(pool, rng).slice(0, HAND_SIZE),
    draft: pack => pack[randInt(rng, pack.length)],
  };
}
