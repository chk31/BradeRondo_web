/**
 * 局面 → 数値ベクトル。学習側(Python)とブラウザ側で必ずこの関数を通すので、両者の入力は常に一致する。
 * 並び・長さを変えたら ENCODING_VERSION を上げ、モデルを学習し直すこと。
 */
import { N_ACTIONS } from '../engine/actions.ts';
import { N_CARDS } from '../engine/cards.ts';
import { costLeft, type Phase, type PlayerState, type PlayerView } from '../engine/game.ts';

export const ENCODING_VERSION = 1;

const PHASES: Phase[] = ['main', 'respond', 'pearl', 'glow', 'reveal', 'discard', 'repeat'];

type Block = [name: string, size: number, fill: (v: PlayerView, put: (i: number, x: number) => void) => void];

const cards = (list: (v: PlayerView) => readonly number[]): Block[2] => (v, put) => {
  const n = new Array<number>(N_CARDS).fill(0);
  for (const id of list(v)) if (id >= 0) n[id]++;
  n.forEach((k, i) => put(i, k / 2));
};
const mine = (v: PlayerView) => v.players[v.me];
const opp = (v: PlayerView) => v.players[v.me === 0 ? 1 : 0];

const stats = (sel: (v: PlayerView) => PlayerState): Block[2] => (v, put) => {
  const p = sel(v);
  [p.life / 15, p.atk / 9, p.def / 9, p.vol / 9, costLeft(p) / 10, p.tempAtk / 4, p.tempDef / 6,
    p.poison / 2, p.glow / 2, p.bulls / 2, p.hand.length / 7, p.play.filter(c => !c.up).length / 7,
    +p.heatUsed, +p.guardUsed, +p.hasBeat].forEach((x, i) => put(i, x));
};

export const BLOCKS: readonly Block[] = [
  ['my_stats', 15, stats(mine)],
  ['opp_stats', 15, stats(opp)],
  ['my_hand', N_CARDS, cards(v => mine(v).hand)],
  ['my_set', N_CARDS, cards(v => mine(v).play.filter(c => !c.up).map(c => c.card))],
  ['my_faceup', N_CARDS, cards(v => mine(v).play.filter(c => c.up).map(c => c.card))],
  ['my_discard', N_CARDS, cards(v => mine(v).discard)],
  ['my_sealed', N_CARDS, cards(v => mine(v).sealed)],
  ['opp_faceup', N_CARDS, cards(v => opp(v).play.filter(c => c.up).map(c => c.card))],
  ['opp_discard', N_CARDS, cards(v => opp(v).discard)],
  ['opp_sealed', N_CARDS, cards(v => opp(v).sealed)],
  ['opp_seen', N_CARDS, (v, put) => opp(v).seen.forEach((k, i) => put(i, k / 2))],
  ['revealed', N_CARDS, cards(v => v.revealed)],
  ['phase', PHASES.length, (v, put) => { const i = PHASES.indexOf(v.phase); if (i >= 0) put(i, 1); }],
  ['attack_card', N_CARDS, (v, put) => { if (v.attack) put(v.attack.card, 1); }],
  ['misc', 5, (v, put) => {
    put(0, +(v.turn === v.me));
    put(1, +(v.first === v.me));
    put(2, v.turnNo / 30);
    put(3, (v.attack?.dmg ?? 0) / 15);
    put(4, +(v.attack?.stage === 'cost'));
  }],
];

export const OBS_SIZE = BLOCKS.reduce((n, b) => n + b[1], 0);

export function encodeView(v: PlayerView): Float32Array {
  const out = new Float32Array(OBS_SIZE);
  let base = 0;
  for (const [, size, fill] of BLOCKS) {
    const b = base;
    fill(v, (i, x) => { out[b + i] = x; });
    base += size;
  }
  return out;
}

export function encodeMask(legal: readonly number[]): Float32Array {
  const m = new Float32Array(N_ACTIONS);
  for (const a of legal) m[a] = 1;
  return m;
}

export const encodingSpec = () => ({
  encoding_version: ENCODING_VERSION, obs_size: OBS_SIZE, n_actions: N_ACTIONS,
  blocks: BLOCKS.map(([name, size]) => ({ name, size })),
});
