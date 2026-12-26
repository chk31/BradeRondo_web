"""学習から組み込みまでの最小の見本：自己対戦の記録を真似る小さなニューラルネットを学習し、ONNX に書き出す。

    npm run selfplay -- --games 2000 --out data/selfplay.jsonl
    python python/train_example.py data/selfplay.jsonl public/models/sample-imitation.onnx

本格的な学習では PyTorch などに置き換えてよい。入力 obs[1, obs_size]・出力 logits[1, n_actions] を守ればサイト側の変更は不要。
"""
import json
import sys

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

HIDDEN, EPOCHS, BATCH, LR = 128, 12, 256, 1e-3


def load(path):
    spec = json.load(open(path + ".spec.json", encoding="utf-8"))
    obs, mask, act, game = [], [], [], []
    for line in open(path, encoding="utf-8"):
        r = json.loads(line)
        if len(r["legal"]) < 2:
            continue
        m = np.zeros(spec["n_actions"], dtype=bool)
        m[r["legal"]] = True
        obs.append(np.asarray(r["obs"], dtype=np.float32)); mask.append(m); act.append(r["action"]); game.append(r["game"])
    return spec, np.stack(obs), np.stack(mask), np.asarray(act), np.asarray(game)


def forward(w, x, mask):
    h = np.maximum(0, x @ w[0] + w[1])
    z = np.where(mask, h @ w[2] + w[3], -1e9)
    e = np.exp(z - z.max(1, keepdims=True))
    return h, z, e / e.sum(1, keepdims=True)


def main(src, dst):
    spec, x, m, y, game = load(src)
    val = game % 10 == 0  # 同じゲームの局面が学習と検証に混ざらないよう、ゲーム単位で分ける
    rng = np.random.default_rng(0)
    n_in, n_out = spec["obs_size"], spec["n_actions"]
    w = [rng.normal(0, np.sqrt(2 / n_in), (n_in, HIDDEN)).astype(np.float32), np.zeros(HIDDEN, np.float32),
         rng.normal(0, np.sqrt(1 / HIDDEN), (HIDDEN, n_out)).astype(np.float32), np.zeros(n_out, np.float32)]
    m1, m2, t = [np.zeros_like(a) for a in w], [np.zeros_like(a) for a in w], 0
    train = np.flatnonzero(~val)
    for ep in range(EPOCHS):
        rng.shuffle(train)
        for i in range(0, len(train), BATCH):
            b = train[i:i + BATCH]
            h, _, p = forward(w, x[b], m[b])
            p[np.arange(len(b)), y[b]] -= 1
            p /= len(b)
            gh = (p @ w[2].T) * (h > 0)
            t += 1
            for k, g in enumerate([x[b].T @ gh, gh.sum(0), h.T @ p, p.sum(0)]):  # Adam
                m1[k] = .9 * m1[k] + .1 * g
                m2[k] = .999 * m2[k] + .001 * g * g
                w[k] -= (LR * (m1[k] / (1 - .9 ** t)) / (np.sqrt(m2[k] / (1 - .999 ** t)) + 1e-8)).astype(np.float32)
        acc = (forward(w, x[val], m[val])[1].argmax(1) == y[val]).mean()
        print(f"epoch {ep + 1:2d}  検証データの一致率 {acc:.3f}", flush=True)

    names = ["w0", "b0", "w1", "b1"]
    graph = helper.make_graph(
        [helper.make_node("Gemm", ["obs", "w0", "b0"], ["h"]), helper.make_node("Relu", ["h"], ["r"]),
         helper.make_node("Gemm", ["r", "w1", "b1"], ["logits"])], "bladerondo",
        [helper.make_tensor_value_info("obs", TensorProto.FLOAT, [1, n_in])],
        [helper.make_tensor_value_info("logits", TensorProto.FLOAT, [1, n_out])],
        [numpy_helper.from_array(a.astype(np.float32), n) for a, n in zip(w, names)])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=9)
    onnx.checker.check_model(model)
    onnx.save(model, dst)
    print(f"{dst} に保存しました")


if __name__ == "__main__":
    main(*sys.argv[1:3])
