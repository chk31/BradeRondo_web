"""Blade Rondo の強化学習用環境。Node 側のルールエンジンを子プロセスとして動かす。

    env = BladeRondoEnv(opponent="rule")
    obs, info = env.reset(seed=1)
    while True:
        action = info["legal"][0]
        obs, reward, done, info = env.step(action)
        if done: break

opponent は "rule" / "random" / "self"。"self" では info["player"] の番の行動を順に渡す（reward は player 0 視点）。
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent


class BladeRondoEnv:
    def __init__(self, opponent: str = "rule", mode: str = "pick"):
        self.opponent, self.mode = opponent, mode
        self._p = subprocess.Popen(["node", str(ROOT / "scripts" / "env-server.ts")], cwd=ROOT, text=True,
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8")
        self.spec = self._call(cmd="spec")
        self.obs_size: int = self.spec["obs_size"]
        self.n_actions: int = self.spec["n_actions"]

    def _call(self, **q) -> dict:
        self._p.stdin.write(json.dumps(q) + "\n")
        self._p.stdin.flush()
        line = self._p.stdout.readline()
        if not line:
            raise RuntimeError("環境プロセスが終了しました")
        r = json.loads(line)
        if "error" in r:
            raise ValueError(r["error"])
        return r

    def _unpack(self, r: dict):
        mask = np.zeros(self.n_actions, dtype=np.float32)
        mask[r["legal"]] = 1
        return np.asarray(r["obs"], dtype=np.float32), {"legal": r["legal"], "mask": mask, "player": r["player"], "winner": r["winner"]}

    def reset(self, seed: int | None = None, **options):
        """options: decks=[7枚,7枚], first=0|1, player=0|1"""
        q = {"cmd": "reset", "opponent": self.opponent, "mode": self.mode, **options}
        if seed is not None:
            q["seed"] = seed
        return self._unpack(self._call(**q))

    def step(self, action: int):
        r = self._call(cmd="step", action=int(action))
        obs, info = self._unpack(r)
        return obs, float(r["reward"]), bool(r["done"]), info

    def close(self):
        self._p.stdin.close()
        self._p.wait(timeout=5)
