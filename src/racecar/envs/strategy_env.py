import gymnasium as gym
import numpy as np
from gymnasium import spaces

PRIOR_WEIGHT = 2.0


class StrategyEnv(gym.Env):
    def __init__(self, model):
        super().__init__()
        self.model = model
        self.n = len(model.compounds)
        self.action_space = spaces.Discrete(self.n + 1)
        self.observation_space = spaces.Box(low=-np.inf, high=np.inf, shape=(5 + self.n,), dtype=np.float32)
        self.reference = np.array([model.lap(model.compounds[0], 0, i, model.nominal) for i in range(model.total_laps)])

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        options = options or {}
        self.cond = options.get("conditions") or self.model.sample(self.np_random)
        self.lap_done = 0
        self.age = 0
        self.current = None
        self.stint1 = None
        self.stint2 = None
        self.pit_lap = None
        self.cum_time = 0.0
        self.laps = []
        self.fit_num = 0.0
        self.fit_den = 0.0
        return self._get_obs(), {}

    def can_pit(self):
        return self.pit_lap is None and self.model.min_pit_lap <= self.lap_done <= self.model.max_pit_lap

    def wear_estimate(self):
        return (self.fit_num + PRIOR_WEIGHT) / (self.fit_den + PRIOR_WEIGHT)

    def _get_obs(self):
        total = self.model.total_laps
        current = np.zeros(self.n)
        if self.current is not None:
            current[self.model.compounds.index(self.current)] = 1.0
        return np.concatenate([
            [self.lap_done / total, self.age / total, float(self.pit_lap is not None), float(self.can_pit()),
             self.wear_estimate()],
            current,
        ]).astype(np.float32)

    def _choose_pit(self, action):
        if not self.can_pit():
            return None
        if action > 0 and self.model.compounds[action - 1] != self.current:
            return self.model.compounds[action - 1]
        if self.lap_done == self.model.max_pit_lap:
            return next(c for c in self.model.compounds if c != self.current)
        return None

    def step(self, action):
        action = int(action)
        model, cond = self.model, self.cond
        pit = False
        if self.current is None:
            self.current = model.compounds[max(action, 1) - 1]
            self.stint1 = self.current
        else:
            new = self._choose_pit(action)
            if new is not None:
                pit = True
                self.current = new
                self.stint2 = new
                self.pit_lap = self.lap_done
                self.age = 0
                self.fit_num = self.fit_den = 0.0

        lap_index = self.lap_done
        t = model.lap(self.current, self.age, lap_index, cond)
        cost = t + (model.pit_loss if pit else 0.0)
        self.cum_time += cost
        self.laps.append(model.lap_record(self.current, self.age, lap_index, cond, pit, self.cum_time))

        fuel = model.fuel_at(lap_index, cond)
        observed = t - model.fresh_time(self.current, fuel) - (model.start_penalty[self.current] if lap_index == 0 else 0.0)
        nominal = model.wear_loss(self.current, self.age, model.nominal)
        self.fit_num += observed * nominal
        self.fit_den += nominal * nominal

        self.age += 1
        self.lap_done += 1
        terminated = self.lap_done == model.total_laps
        reward = -(cost - self.reference[lap_index])
        info = {}
        if terminated:
            info["plan"] = {"stint1": self.stint1, "stint2": self.stint2, "pitLap": self.pit_lap,
                            "totalTime": round(self.cum_time, 3)}
        return self._get_obs(), reward, terminated, False, info
