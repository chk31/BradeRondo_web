import type { PlayerView } from '../engine/game.ts';

/**
 * 対戦相手の共通インターフェース。CPU も機械学習モデルもこれを実装する。
 * 渡される view には相手の非公開情報が含まれない。
 */
export interface Agent {
  readonly name: string;
  /** legal のうちの1つを返す */
  act(view: PlayerView, legal: readonly number[]): number | Promise<number>;
  /** pool から使う7枚を選ぶ */
  buildDeck(pool: readonly number[]): number[] | Promise<number[]>;
  /** ドラフトで pack から取る1枚を選ぶ */
  draft(pack: readonly number[], picked: readonly number[]): number | Promise<number>;
}
