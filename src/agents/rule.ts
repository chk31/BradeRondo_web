/**
 * 簡単なCPU。
 * 自分のターンは「相手がレスポンスしない」と仮定してターン終了までの行動列をビーム探索し、
 * 相手のターンの選択は1手だけ試して、評価関数が最も高いものを選ぶ。
 */
import { A } from '../engine/actions.ts';
import { C, CARDS, N_CARDS, countCards, isResponse } from '../engine/cards.ts';
import { HIDDEN, applyAction, cloneState, costLeft, legalActions, type GameState, type PlayerView } from '../engine/game.ts';
import { shuffle, type Rng } from '../engine/rng.ts';
import { bestDeck, bestDraftPick } from './deckbuild.ts';
import type { Agent } from './types.ts';

const BEAM = 24;

/** 相手の非公開カードを、あり得るカードで適当に埋める */
export function determinize(view: PlayerView, rng: Rng): GameState {
  const s: GameState = cloneState(view);
  const opp = s.players[view.me === 0 ? 1 : 0];
  // 既に場や捨て札に見えている枚数を除いた残りから選ぶ
  const visible = countCards([...opp.discard, ...opp.sealed, ...opp.play.filter(c => c.up).map(c => c.card)]);
  const known: number[] = [];
  const unknown: number[] = [];
  for (let id = 0; id < N_CARDS; id++) {
    for (let k = visible[id]; k < 2; k++) (k < opp.seen[id] ? known : unknown).push(id);
  }
  const pool = [...shuffle(known, rng), ...shuffle(unknown, rng)];
  const take = (ok: (id: number) => boolean): number => {
    const i = pool.findIndex(ok);
    return i >= 0 ? pool.splice(i, 1)[0] : C.slash;
  };
  for (const c of opp.play) if (c.card === HIDDEN) c.card = take(isResponse);
  opp.hand = opp.hand.map(id => (id === HIDDEN ? take(() => true) : id));
  s.revealed = s.revealed.map((id, i) => (id === HIDDEN ? opp.hand[i] : id));
  return s;
}

/** 使い切りカードを手元に残しておく価値 */
const KEEP: Record<number, number> = {
  [C.poison]: 1, [C.hatchet]: 1, [C.lupinus]: 2.5, [C.lily]: 3, [C.etude]: 0.6, [C.whisper]: 2.5, [C.cantata]: 1,
  [C.rondo]: 0.5, [C.cadenza]: 1, [C.diamond]: 2.5, [C.rutile]: 1.5, [C.agate]: 1.5, [C.pearl]: 1.5,
};
const keepValue = (id: number) => (CARDS[id].limited ? KEEP[id] : 2.5);

/** このコストで打てる物理攻撃の回数の目安 */
const hits = (cost: number) => Math.min(4, Math.max(0, cost / 1.8));

/** me から見た局面の良さ。相手のターンの開始時・途中で使う想定。 */
export function evaluate(s: GameState, me: 0 | 1): number {
  const p = s.players[me];
  const o = s.players[me === 0 ? 1 : 0];
  if (s.winner !== null) return s.winner === me ? 1000 : -1000;
  const lifeV = (x: number) => x * 1.2 - 8 / (x + 1);
  let v = lifeV(p.life) - lifeV(o.life);

  const oppCost = s.turn === me ? o.vol + 1 : costLeft(o);
  const set = p.play.filter(c => !c.up).length;
  let threat = Math.max(0, o.atk + o.tempAtk + 1 - p.def - p.tempDef) * hits(oppCost - 1) + (oppCost >= 5 ? 1.5 : 0);
  threat += o.bulls * Math.max(0, 10 - p.def);
  threat *= 0.75 ** Math.min(3, set);
  v -= threat * 0.5;
  if (threat >= p.life) v -= 5;

  v += Math.max(0, p.atk + 1 - o.def) * hits(p.vol) * 0.35;
  v += (p.atk - o.atk) * 0.9 + (p.vol - o.vol) * 1.0;
  v += (p.glow - o.glow) * 1.8 + (p.bulls - o.bulls) * 6 + (o.poison - p.poison) * 4;
  v += (o.sealed.length - p.sealed.length) * 1.5;
  for (const id of p.hand) v += keepValue(id);
  for (const c of p.play) v += c.up && CARDS[c.card].limited ? 0 : keepValue(c.card);
  v -= (o.hand.length + o.play.length) * 2;
  return v;
}

/** 探索中、相手側の選択を固定の方針で進める */
function autoOpponent(s: GameState, me: 0 | 1): void {
  while (s.phase !== 'over' && s.actor !== me) {
    const legal = legalActions(s);
    if (s.phase === 'pearl') applyAction(s, A.CONFIRM);
    else if (s.phase === 'glow') applyAction(s, s.turn !== me ? A.GLOW_PLUS : legal.includes(A.GLOW_MINUS) ? A.GLOW_MINUS : A.PASS);
    else if (s.phase === 'main') return;
    else applyAction(s, legal[0]); // レスポンスしない／先頭を公開・破棄
  }
}

function searchTurn(root: GameState, me: 0 | 1, legal: readonly number[], rng: Rng): number {
  type Node = { s: GameState; first: number; v: number };
  const turnNo = root.turnNo;
  let best = legal[0];
  let bestV = -Infinity;
  let frontier: Node[] = [{ s: root, first: -1, v: 0 }];
  const seen = new Set<string>();
  while (frontier.length > 0) {
    const next: Node[] = [];
    for (const n of frontier) {
      for (const a of n.first < 0 ? legal : legalActions(n.s)) {
        const s = cloneState(n.s);
        applyAction(s, a);
        autoOpponent(s, me);
        const first = n.first < 0 ? a : n.first;
        const v = evaluate(s, me) + rng() * 0.05;
        if (s.phase === 'over' || s.turnNo !== turnNo) {
          if (v > bestV) { bestV = v; best = first; }
          continue;
        }
        const key = JSON.stringify([s.players[me], s.players[me === 0 ? 1 : 0], s.phase, s.attack, s.pendingBulls]);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ s, first, v });
      }
    }
    frontier = next.sort((x, y) => y.v - x.v).slice(0, BEAM);
  }
  return best;
}

function oneStep(root: GameState, me: 0 | 1, legal: readonly number[]): number {
  let best = legal[0];
  let bestV = -Infinity;
  for (const a of legal) {
    const s = cloneState(root);
    const turnNo = s.turnNo;
    applyAction(s, a);
    // この攻撃が終わるまで、自分は追加の選択をせずに進める
    while (s.phase !== 'over' && s.turnNo === turnNo && s.phase !== 'main') {
      if (s.actor === me) applyAction(s, legalActions(s)[0]);
      else if (s.phase === 'repeat') applyAction(s, A.PASS);
      else autoOpponent(s, me);
    }
    const v = evaluate(s, me);
    if (v > bestV) { bestV = v; best = a; }
  }
  return best;
}

export function ruleAgent(rng: Rng = Math.random): Agent {
  return {
    name: 'ふつう',
    act(view, legal) {
      if (legal.length === 1) return legal[0];
      const s = determinize(view, rng);
      if (view.phase === 'reveal') {
        // 失って痛くないカードから見せる
        return legal.reduce((b, a) => (keepValue(a - A.SELECT) < keepValue(b - A.SELECT) ? a : b));
      }
      return view.turn === view.me ? searchTurn(s, view.me, legal, rng) : oneStep(s, view.me, legal);
    },
    buildDeck: bestDeck,
    draft: bestDraftPick,
  };
}
