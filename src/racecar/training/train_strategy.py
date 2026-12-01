import argparse

import numpy as np

from stable_baselines3 import PPO
from stable_baselines3.common.env_util import make_vec_env
from stable_baselines3.common.vec_env import VecNormalize

from racecar.envs.strategy_env import StrategyEnv
from racecar.race.race_model import RaceModel, load_settings
from racecar.training.train import MODEL_DIR

N_ENVS = 8
GAMMA = 1.0


def agent_path(key):
    return MODEL_DIR / f"strategy_{key.lower()}.zip"


def train(model, steps=None, seed=0):
    steps = steps or load_settings()["train_steps"]
    venv = VecNormalize(make_vec_env(lambda: StrategyEnv(model), n_envs=N_ENVS, seed=seed),
                        norm_obs=False, norm_reward=True, gamma=GAMMA)
    agent = PPO("MlpPolicy", venv, gamma=GAMMA, gae_lambda=0.95, n_steps=512, batch_size=512,
                ent_coef=0.01, learning_rate=3e-4, seed=seed, verbose=0)
    agent.learn(total_timesteps=steps)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    agent.save(agent_path(model.key))
    return agent


def load_agent(key):
    return PPO.load(agent_path(key), device="cpu")


def action_probs(agent, obs):
    obs_tensor, _ = agent.policy.obs_to_tensor(obs)
    return agent.policy.get_distribution(obs_tensor).distribution.probs.detach().cpu().numpy()[0]


def run_agent(agent, model, cond):
    env = StrategyEnv(model)
    obs, _ = env.reset(options={"conditions": cond})
    stay = 1.0
    while True:
        p = action_probs(agent, obs)
        if env.current is None:
            start = p[1:].copy()
            start[0] += p[0]
            action = int(np.argmax(start)) + 1
        elif env.can_pit():
            options = [a for a in range(1, len(p)) if model.compounds[a - 1] != env.current]
            stay *= 1.0 - p[options].sum()
            action = max(options, key=lambda a: p[a]) if stay < 0.5 else 0
        else:
            action = 0
        obs, _, terminated, _, info = env.step(action)
        if terminated:
            return info["plan"], env.laps


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("tracks", nargs="+")
    parser.add_argument("--steps", type=int)
    args = parser.parse_args()
    for track in args.tracks:
        model = RaceModel.load(track)
        train(model, args.steps)
        print(f"Saved {agent_path(model.key)}")


if __name__ == "__main__":
    main()
