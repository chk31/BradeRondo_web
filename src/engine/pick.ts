/** 対戦前のカード選び。 */
import { HAND_SIZE, MAX_COPIES, N_CARDS } from './cards.ts';
import { shuffle, type Rng } from './rng.ts';

/** 1箱分（20種×2枚）の山札 */
export const fullBox = (): number[] => Array.from({ length: N_CARDS * MAX_COPIES }, (_, i) => i % N_CARDS);

/** 通常ルール：40枚から15枚ずつ配る。各自ここから7枚を選ぶ。 */
export const DEAL_SIZE = 15;
export function deal(rng: Rng): [number[], number[]] {
  const d = shuffle(fullBox(), rng);
  return [d.slice(0, DEAL_SIZE), d.slice(DEAL_SIZE, DEAL_SIZE * 2)];
}

/** ドラフト：10枚のパックを1つずつ持ち、1枚取って交換を繰り返す。取った10枚から7枚を選ぶ。 */
export const PACK_SIZE = 10;
export interface DraftState {
  /** packs[p] はプレイヤー p が今見ているパック */
  packs: [number[], number[]];
  picks: [number[], number[]];
}

export function newDraft(rng: Rng): DraftState {
  const d = shuffle(fullBox(), rng);
  return { packs: [d.slice(0, PACK_SIZE), d.slice(PACK_SIZE, PACK_SIZE * 2)], picks: [[], []] };
}

/** 両者が同時に1枚ずつ取り、パックを交換する */
export function draftPick(s: DraftState, cards: readonly [number, number]): DraftState {
  const next: DraftState = {
    packs: [s.packs[0].slice(), s.packs[1].slice()],
    picks: [[...s.picks[0], cards[0]], [...s.picks[1], cards[1]]],
  };
  for (const p of [0, 1] as const) {
    const i = next.packs[p].indexOf(cards[p]);
    if (i < 0) throw new Error('パックにないカードです');
    next.packs[p].splice(i, 1);
  }
  next.packs.reverse();
  return next;
}

export const draftDone = (s: DraftState) => s.packs[0].length === 0;

/** pool から deck を作れるか */
export function isSubset(deck: readonly number[], pool: readonly number[]): boolean {
  const rest = pool.slice();
  return deck.length === HAND_SIZE && deck.every(id => {
    const i = rest.indexOf(id);
    if (i >= 0) rest.splice(i, 1);
    return i >= 0;
  });
}
