"""Gymnasium-style training environment for Codebot Arena. No Python dependencies; needs Node.js >= 20.11.

    from codebot_env import CodebotEnv

    env = CodebotEnv(opponent="bots/raider.js")
    obs, info = env.reset(seed=1)
    done = False
    while not done:
        commands = {"units": {}, "spawn": True}        # your policy goes here
        obs, reward, done, truncated, info = env.step(commands)
    print(info["scores"], info["winner"])

`obs` and `commands` are the same JSON as in AGENTS.md. Reward = change in your bank this tick.
Spaces are plain dicts on purpose: flatten `obs` into tensors however suits your model.
"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class CodebotEnv:
    def __init__(self, opponent="bots/greedy.js", ticks=None, node="node"):
        self.opponent = opponent  # path relative to the project root, or absolute
        self.ticks = ticks
        self.node = node
        self.proc = None
        self.obs = None

    def reset(self, seed=1):
        self.close()
        cmd = [self.node, os.path.join(ROOT, "env.mjs"), os.path.join(ROOT, self.opponent), "--seed", str(seed)]
        if self.ticks:
            cmd += ["--ticks", str(self.ticks)]
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        self.obs = self._read()["obs"]
        return self.obs, {}

    def step(self, commands):
        self.proc.stdin.write(json.dumps(commands) + "\n")
        self.proc.stdin.flush()
        msg = self._read()
        me = self.obs["me"]
        if msg["done"]:
            reward = msg["scores"][me] - self.obs["bank"][me]
            self.close()
            return None, reward, True, False, msg
        reward = msg["obs"]["bank"][me] - self.obs["bank"][me]
        self.obs = msg["obs"]
        return self.obs, reward, False, False, {}

    def close(self):
        if self.proc:
            self.proc.kill()
            self.proc.wait()
            self.proc = None

    def _read(self):
        line = self.proc.stdout.readline()
        if not line:
            raise RuntimeError("env.mjs exited early; run it by hand to see the error")
        return json.loads(line)


if __name__ == "__main__":
    env = CodebotEnv()
    obs, _ = env.reset(seed=1)
    total, done = 0, False
    while not done:
        obs, reward, done, _, info = env.step({"spawn": True})  # idle units just harvest where they stand
        total += reward
    print("total reward", total, "final", info["scores"])
