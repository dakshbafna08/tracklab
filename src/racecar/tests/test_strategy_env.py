import numpy as np
from gymnasium.utils.env_checker import check_env

from racecar.config import load_car
from racecar.envs.strategy_env import StrategyEnv
from racecar.race.race_model import RaceModel

model = RaceModel("Melbourne", load_car(), 58, 20.0)
first, second = model.compounds[0], model.compounds[1]

check_env(StrategyEnv(model), skip_render_check=True)
print("check_env passed")


def play(actions, cond):
    env = StrategyEnv(model)
    env.reset(options={"conditions": cond})
    for action in actions:
        _, _, terminated, _, info = env.step(action)
        if terminated:
            return env, info["plan"]
    raise AssertionError("race did not finish")


cond = model.sample(np.random.default_rng(0))
pit_lap = 20
actions = [1] + [0] * (pit_lap - 1) + [2] + [0] * model.total_laps
env, plan = play(actions, cond)
assert plan == {"stint1": first, "stint2": second, "pitLap": pit_lap, "totalTime": plan["totalTime"]}
assert env.laps == model.run_plan(first, second, pit_lap, cond)
assert abs(plan["totalTime"] - model.plan_totals(cond)[(first, second, pit_lap)]) < 1e-3
print("env race matches the plan simulator")

_, plan = play([1] + [0] * model.total_laps, cond)
assert plan["pitLap"] == model.max_pit_lap and plan["stint2"] != plan["stint1"]
print("never pitting is forced into a legal stop")

_, plan = play([1, 2, 2, 1, 2] + [0] * model.total_laps, cond)
assert plan["pitLap"] == model.min_pit_lap + 1 and plan["stint2"] == second
print("pits before the window and onto the same tyre are ignored")

hot = model.sample(np.random.default_rng(1))
hot.wear_mult = {c: 1.5 for c in model.compounds}
assert model.run_plan(first, second, pit_lap, hot)[-1]["cumTime"] > model.run_plan(first, second, pit_lap, model.nominal)[-1]["cumTime"]
print("higher wear makes the race slower")
