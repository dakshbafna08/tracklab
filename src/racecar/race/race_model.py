import json
import math
from dataclasses import dataclass

import numpy as np

from racecar.config import CONFIG_DIR, RESULTS_DIR, load_car, load_track
from racecar.race.strategy import MIN_STINT_LAPS
from racecar.sim.lapsim import lap_time
from racecar.tracks import track_key

FUEL_STEP_KG = 10.0


def load_settings():
    return json.loads((CONFIG_DIR / "strategy.json").read_text())


@dataclass
class Conditions:
    wear_mult: dict
    fuel_mult: float
    noise: np.ndarray

    def to_json(self):
        return {"wearMult": self.wear_mult, "fuelMult": self.fuel_mult, "noise": self.noise.tolist()}


class RaceModel:
    def __init__(self, key, car, total_laps, pit_loss, settings=None):
        self.key = key
        self.car = car
        self.total_laps = total_laps
        self.pit_loss = round(float(pit_loss), 3)
        self.settings = settings or load_settings()
        self.compounds = list(car["compounds"])
        self.min_pit_lap = MIN_STINT_LAPS
        self.max_pit_lap = total_laps - MIN_STINT_LAPS
        self.fuel_start = float(car["fuel_start_kg"])
        self.burn = float(car["fuel_burn_kg_per_lap"])
        self.max_tyre_age = car["max_tyre_age_laps"]

        track = load_track(key)
        self.fuel_grid = np.arange(0.0, self.fuel_start + FUEL_STEP_KG, FUEL_STEP_KG)
        self.wear_ages = np.arange(0, math.ceil(self.settings["max_wear_mult"] * total_laps) + 1)
        mid_fuel = self.fuel_start / 2
        self.fresh = {c: np.round([lap_time(track, car, c, 0, f) for f in self.fuel_grid], 4) for c in self.compounds}
        self.wear = {}
        for c in self.compounds:
            base = lap_time(track, car, c, 0, mid_fuel)
            self.wear[c] = np.round([lap_time(track, car, c, a, mid_fuel) - base for a in self.wear_ages], 4)
        self.start_penalty = {
            c: round(lap_time(track, car, c, 0, self.fuel_start, flying=False) - lap_time(track, car, c, 0, self.fuel_start), 4)
            for c in self.compounds
        }
        self.nominal = Conditions({c: 1.0 for c in self.compounds}, 1.0, np.zeros(total_laps))

    @classmethod
    def load(cls, track):
        key = track_key(track)
        stats = json.loads((RESULTS_DIR / "tracks" / f"{key}.json").read_text())
        return cls(key, load_car(f"calibrated/{key}"), stats["total_laps"], stats["pit_loss"])

    def sample(self, rng):
        s = self.settings
        return Conditions(
            {c: round(float(np.exp(rng.normal(0.0, s["wear_sigma"]))), 4) for c in self.compounds},
            round(float(np.exp(rng.normal(0.0, s["fuel_sigma"]))), 4),
            np.round(rng.normal(0.0, s["lap_noise_s"], self.total_laps), 3),
        )

    def fuel_at(self, lap_index, cond):
        return max(self.fuel_start - self.burn * cond.fuel_mult * lap_index, 0.0)

    def fresh_time(self, compound, fuel):
        return float(np.interp(fuel, self.fuel_grid, self.fresh[compound]))

    def wear_loss(self, compound, age, cond):
        return float(np.interp(age * cond.wear_mult[compound], self.wear_ages, self.wear[compound]))

    def lap(self, compound, age, lap_index, cond):
        t = self.fresh_time(compound, self.fuel_at(lap_index, cond)) + self.wear_loss(compound, age, cond)
        t += float(cond.noise[lap_index])
        if lap_index == 0:
            t += self.start_penalty[compound]
        return t

    def lap_record(self, compound, age, lap_index, cond, pit, cum_time):
        fuel = self.fuel_at(lap_index, cond)
        return {
            "lap": lap_index + 1,
            "time": round(self.lap(compound, age, lap_index, cond), 3),
            "cumTime": round(cum_time, 3),
            "compound": compound,
            "tireAge": age + 1,
            "deg": round(self.wear_loss(compound, age, cond), 3),
            "fuelSaving": round(self.fresh_time(compound, self.fuel_start) - self.fresh_time(compound, fuel), 3),
            "wearPct": max(5, round(100 * (1 - age * cond.wear_mult[compound] / self.max_tyre_age))),
            "pastCliff": False,
            "event": "PIT" if pit else None,
        }

    def run_plan(self, stint1, stint2, pit_lap, cond):
        laps, cum_time = [], 0.0
        for lap_index in range(self.total_laps):
            second = lap_index >= pit_lap
            compound = stint2 if second else stint1
            age = lap_index - pit_lap if second else lap_index
            pit = lap_index == pit_lap
            cum_time += self.lap(compound, age, lap_index, cond) + (self.pit_loss if pit else 0.0)
            laps.append(self.lap_record(compound, age, lap_index, cond, pit, cum_time))
        return laps

    def plans(self):
        return [(s1, s2, pit) for s1 in self.compounds for s2 in self.compounds if s1 != s2
                for pit in range(self.min_pit_lap, self.max_pit_lap + 1)]

    def plan_totals(self, cond):
        n = self.total_laps
        laps = np.arange(n)
        fuel = np.maximum(self.fuel_start - self.burn * cond.fuel_mult * laps, 0.0)
        fresh = {c: np.interp(fuel, self.fuel_grid, self.fresh[c]) for c in self.compounds}
        wear = {c: np.interp(laps * cond.wear_mult[c], self.wear_ages, self.wear[c]) for c in self.compounds}
        totals = {}
        for s1, s2, pit in self.plans():
            first = fresh[s1][:pit].sum() + wear[s1][:pit].sum()
            second = fresh[s2][pit:].sum() + wear[s2][:n - pit].sum()
            totals[(s1, s2, pit)] = first + second + self.start_penalty[s1] + self.pit_loss + cond.noise.sum()
        return totals

    def best_fixed_plan(self, conditions):
        sums = {}
        for cond in conditions:
            for plan, total in self.plan_totals(cond).items():
                sums[plan] = sums.get(plan, 0.0) + total
        plan = min(sums, key=sums.get)
        return plan, sums[plan] / len(conditions)

    def to_json(self):
        return {
            "totalLaps": self.total_laps,
            "pitLoss": self.pit_loss,
            "compounds": self.compounds,
            "minPitLap": self.min_pit_lap,
            "maxPitLap": self.max_pit_lap,
            "fuelStart": self.fuel_start,
            "burn": self.burn,
            "maxTyreAge": self.max_tyre_age,
            "fuelGrid": self.fuel_grid.tolist(),
            "fresh": {c: v.tolist() for c, v in self.fresh.items()},
            "wear": {c: v.tolist() for c, v in self.wear.items()},
            "startPenalty": self.start_penalty,
        }
