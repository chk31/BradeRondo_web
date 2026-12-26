/**
 * 行動の固定番号。機械学習モデルの出力層と1対1に対応するため、
 * 並びを変えると既存モデルが使えなくなる。変更時は ml/encode.ts の ENCODING_VERSION を上げること。
 */
import { CARDS, N_CARDS } from './cards.ts';
import type { Phase } from './game.ts';

export const A = {
  /** 0..19: 手札のカードを使用（布石は伏せる） */
  PLAY: 0,
  HEAT: N_CARDS,
  BEAT: N_CARDS + 1,
  END: N_CARDS + 2,
  /** GUARD + X で加護法を X コスト(1..9)使用する。X=0 は使わない（番号は END と同じ） */
  GUARD: N_CARDS + 2,
  PASS: N_CARDS + 12,
  CONFIRM: N_CARDS + 13,
  GLOW_PLUS: N_CARDS + 14,
  GLOW_MINUS: N_CARDS + 15,
  /** SELECT + カードID: レスポンス・公開・捨てる対象の選択 */
  SELECT: N_CARDS + 16,
} as const;

export const N_ACTIONS = A.SELECT + N_CARDS;

export function describeAction(a: number, phase?: Phase): string {
  if (a < N_CARDS) return `${CARDS[a].name}を${CARDS[a].sym === 'response' ? '伏せる' : '使用'}`;
  if (a === A.HEAT) return '加熱法';
  if (a === A.BEAT) return '鼓動法';
  if (a === A.END) return 'ターン終了';
  if (a > A.GUARD && a <= A.GUARD + 9) return `加護法 (${a - A.GUARD})`;
  if (a === A.PASS) return phase === 'pearl' ? '支払わない' : phase === 'glow' ? '燐光を使わない' : phase === 'repeat' ? '再使用しない' : 'レスポンスしない';
  if (a === A.CONFIRM) return phase === 'pearl' ? '1コスト支払う' : '1コストで再使用';
  if (a === A.GLOW_PLUS) return '燐光でダメージ+1';
  if (a === A.GLOW_MINUS) return '燐光でダメージ-1';
  return CARDS[a - A.SELECT].name;
}
