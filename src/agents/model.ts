/**
 * 学習済みモデル(ONNX)をCPUとして動かす。
 * 入力 obs: float32[1, OBS_SIZE] ／ 出力 logits: float32[1, N_ACTIONS]
 * 不正な手は出力後にマスクするので、モデル側で合法手を考慮する必要はない。
 */
import { N_ACTIONS } from '../engine/actions.ts';
import type { PlayerView } from '../engine/game.ts';
import { OBS_SIZE, encodeView } from '../ml/encode.ts';
import { bestDeck, bestDraftPick } from './deckbuild.ts';
import type { Agent } from './types.ts';

/** 局面から各行動の評価値を返す関数。ONNX 以外の実行方式に差し替えるときはここを実装する。 */
export type Policy = (obs: Float32Array) => Promise<ArrayLike<number>>;

export function policyAgent(name: string, policy: Policy): Agent {
  return {
    name,
    async act(view: PlayerView, legal) {
      if (legal.length === 1) return legal[0];
      const logits = await policy(encodeView(view));
      if (logits.length !== N_ACTIONS) throw new Error(`モデルの出力サイズが違います（${logits.length}、期待値は${N_ACTIONS}）`);
      return legal.reduce((b, a) => (logits[a] > logits[b] ? a : b));
    },
    // カード選びは当面ルールベース。学習させる場合はここを差し替える
    buildDeck: bestDeck,
    draft: bestDraftPick,
  };
}

export async function loadOnnxAgent(name: string, source: string | Uint8Array): Promise<Agent> {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1; // 複数スレッドは配信側に特別なヘッダー設定が必要なため使わない
  const session = typeof source === 'string' ? await ort.InferenceSession.create(source) : await ort.InferenceSession.create(source);
  if (!session.inputNames.includes('obs') || !session.outputNames.includes('logits')) {
    throw new Error('モデルには入力 "obs" と出力 "logits" が必要です');
  }
  const policy: Policy = async obs => {
    const out = await session.run({ obs: new ort.Tensor('float32', obs, [1, OBS_SIZE]) });
    return out.logits.data as Float32Array;
  };
  // 形の合わないモデルを、対戦開始前に検出する
  const n = (await policy(new Float32Array(OBS_SIZE))).length;
  if (n !== N_ACTIONS) throw new Error(`モデルの出力サイズが違います（${n}、期待値は${N_ACTIONS}）`);
  return policyAgent(name, policy);
}
