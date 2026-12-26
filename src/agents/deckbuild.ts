/** CPU のカード選び。単体の強さ＋簡単な相性で評価する。 */
import { C, CARDS, HAND_SIZE, countCards, isAttack } from '../engine/cards.ts';

/** カード単体の目安。値は scripts/card-values.ts で CPU 同士を対戦させた勝率差を参考に決めている。 */
const VALUE: Record<number, number> = {
  [C.slash]: 11, [C.dance]: 9, [C.dark]: 6.5, [C.poison]: 3.3, [C.hatchet]: 3.8, [C.absolute]: 5.6,
  [C.cosmos]: 2, [C.miasma]: 2.2, [C.hibiscus]: 5.2, [C.lupinus]: 5.2, [C.lily]: 4.4, [C.etude]: 5.3,
  [C.whisper]: 4.5, [C.cantata]: 4, [C.rondo]: 3.8, [C.cadenza]: 3.6, [C.diamond]: 4.2, [C.rutile]: 5,
  [C.agate]: 4.2, [C.pearl]: 4.9,
};

export function cardValue(id: number): number {
  return VALUE[id];
}

export function deckValue(cards: readonly number[]): number {
  const n = countCards(cards);
  let v = cards.reduce((s, id) => s + VALUE[id], 0);
  // 使い回せるカードの2枚目は単体より価値が落ちる
  n.forEach((k, id) => { if (k > 1 && !CARDS[id].limited) v -= 1; });
  const attacks = cards.filter(isAttack).length;
  const reusable = cards.filter(id => isAttack(id) && !CARDS[id].limited).length;
  const cheapPhys = n[C.slash] + n[C.dance] + n[C.dark];
  const responses = n[C.diamond] + n[C.rutile] + n[C.agate] + n[C.pearl];
  if (cards.length === HAND_SIZE) {
    if (attacks < 3) v -= 4 * (3 - attacks);
    if (reusable < 2) v -= 4 * (2 - reusable);
    if (responses === 0) v -= 3;
  }
  if (responses > 3) v -= 2 * (responses - 3);
  if (n[C.cantata] && cheapPhys >= 2) v += 1.5;
  if (n[C.lily]) v += n[C.rondo] + 0.5 * responses;
  return v;
}

export function bestDeck(pool: readonly number[]): number[] {
  let best: number[] = [];
  let bestV = -Infinity;
  const cur: number[] = [];
  const sorted = pool.slice().sort((a, b) => a - b);
  // 15枚から7枚は最大6435通りなので全探索する
  const rec = (i: number): void => {
    if (cur.length === HAND_SIZE) {
      const v = deckValue(cur);
      if (v > bestV) { bestV = v; best = cur.slice(); }
      return;
    }
    if (sorted.length - i < HAND_SIZE - cur.length) return;
    cur.push(sorted[i]);
    rec(i + 1);
    cur.pop();
    rec(i + 1);
  };
  rec(0);
  return best;
}

export function bestDraftPick(pack: readonly number[], picked: readonly number[]): number {
  const base = deckValue(picked);
  return pack.reduce((b, id) => (deckValue([...picked, id]) - base > deckValue([...picked, b]) - base ? id : b), pack[0]);
}
