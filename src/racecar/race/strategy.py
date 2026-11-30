import itertools
import json
import numpy as np

from racecar.config import RESULTS_DIR, load_car, load_track
from racecar.sim.lapsim import lap_time, speed_profile, track_geometry

FUEL_STEP_KG = 10.0
MIN_STINT_LAPS = 3
VIEW_PADDING_M = 40.0

TRACKS = {"MELBOURNE": {"track": "Melbourne", "country": "Australia", "year": 2024}}

class RaceSimulator:
    def __init__(self, track_name, car, total_laps, pit_loss, track_id=None):
        self.track_id = track_id or track_name.upper()
        self.track = load_track(track_name)
        self.car = car
        self.total_laps = total_laps
        self.pit_loss = pit_loss
        self.compounds = list(car["compounds"])
        self.fuel_grid = np.arange(0.0, car["fuel_start_kg"] + FUEL_STEP_KG, FUEL_STEP_KG)
        self.table = self._build_table()
        self.start_penalty = {
            c: lap_time(self.track, car, c, 0, car["fuel_start_kg"], flying=False)
            - lap_time(self.track, car, c, 0, car["fuel_start_kg"])
            for c in self.compounds
        }

    def _build_table(self):
        ages = range(self.total_laps + 1)
        return {
            c: np.array([[lap_time(self.track, self.car, c, age, fuel) for fuel in self.fuel_grid] for age in ages])
            for c in self.compounds
        }

    def lap(self, compound, tyre_age, fuel_kg):
        return float(np.interp(fuel_kg, self.fuel_grid, self.table[compound][tyre_age]))

    def race(self, stints):
        if sum(laps for _, laps in stints) != self.total_laps:
            raise ValueError(f"Stints must add up to {self.total_laps} laps")
        fuel = self.car["fuel_start_kg"]
        burn = self.car["fuel_burn_kg_per_lap"]
        lap_times = []
        for stint_index, (compound, laps) in enumerate(stints):
            for age in range(laps):
                t = self.lap(compound, age, max(fuel, 0.0))
                if not lap_times:
                    t += self.start_penalty[compound]
                if age == 0 and stint_index > 0:
                    t += self.pit_loss
                lap_times.append(t)
                fuel -= burn
        return sum(lap_times), lap_times

    def one_stop(self, stint1, stint2, pit_lap):
        total, _ = self.race([(stint1, pit_lap), (stint2, self.total_laps - pit_lap)])
        return total

    def best_one_stop(self):
        best = None
        for stint1, stint2 in itertools.permutations(self.compounds, 2):
            for pit_lap in range(MIN_STINT_LAPS, self.total_laps - MIN_STINT_LAPS + 1):
                total = self.one_stop(stint1, stint2, pit_lap)
                if best is None or total < best["total_time"]:
                    best = {"stint1": stint1, "stint2": stint2, "pit_lap": pit_lap, "total_time": total}
        return best

    def check(self, stint1, stint2, pit_lap):
        for compound in (stint1, stint2):
            if compound not in self.compounds:
                raise ValueError(f"Unknown compound {compound}. Available: {', '.join(self.compounds)}")
        if stint1 == stint2:
            raise ValueError("A dry race must use two different compounds")
        if not MIN_STINT_LAPS <= pit_lap <= self.total_laps - MIN_STINT_LAPS:
            raise ValueError(f"Pit lap must be between {MIN_STINT_LAPS} and {self.total_laps - MIN_STINT_LAPS}")

    def race_detail(self, stints):
        if sum(laps for _, laps in stints) != self.total_laps:
            raise ValueError(f"Stints must add up to {self.total_laps} laps")
        fuel = self.car["fuel_start_kg"]
        burn = self.car["fuel_burn_kg_per_lap"]
        laps, cum_time = [], 0.0
        for stint_index, (compound, stint_laps) in enumerate(stints):
            for age in range(stint_laps):
                fuel_now = max(fuel, 0.0)
                t = self.lap(compound, age, fuel_now)
                if not laps:
                    t += self.start_penalty[compound]
                pit = age == 0 and stint_index > 0
                cum_time += t + (self.pit_loss if pit else 0.0)
                laps.append({
                    "lap": len(laps) + 1,
                    "time": round(t, 3),
                    "cumTime": round(cum_time, 3),
                    "compound": compound,
                    "tireAge": age + 1,
                    "deg": round(self.lap(compound, age, fuel_now) - self.lap(compound, 0, fuel_now), 3),
                    "fuelSaving": round(self.lap(compound, age, self.car["fuel_start_kg"]) - self.lap(compound, age, fuel_now), 3),
                    "wearPct": max(5, round(100 * (1 - age / self.car["max_tyre_age_laps"]))),
                    "pastCliff": False,
                    "event": "PIT" if pit else None,
                })
                fuel -= burn
        return laps

    def simulate(self, stint1, stint2, pit_lap):
        self.check(stint1, stint2, pit_lap)
        laps = self.race_detail([(stint1, pit_lap), (stint2, self.total_laps - pit_lap)])
        return {
            "trackKey": self.track_id,
            "totalLaps": self.total_laps,
            "laps": laps,
            "totalTime": laps[-1]["cumTime"],
            "stintBreakdown": {
                "s1Compound": stint1, "s1Laps": pit_lap,
                "s2Compound": stint2, "s2Laps": self.total_laps - pit_lap,
                "pitLoss": round(self.pit_loss, 2),
            },
            "fiaCompliant": True,
            "valid": True,
            "dataSource": "LAPSIM_CALIBRATED",
            "assumptions": "Point-mass lap simulation calibrated to OpenF1 race data; linear tyre wear, no safety cars.",
        }

    def optimise(self):
        best = self.best_one_stop()
        result = self.simulate(best["stint1"], best["stint2"], best["pit_lap"])
        strategy = {"trackKey": self.track_id, "stint1": best["stint1"], "stint2": best["stint2"], "pitLap": best["pit_lap"]}
        return {**result, **strategy, "strategy": strategy}

    def track_view(self):
        points = self.track[:, :2] * np.array([1.0, -1.0])
        seg_len, _ = track_geometry(self.track)
        fuel = self.car["fuel_start_kg"] / 2
        compound = "MEDIUM" if "MEDIUM" in self.compounds else self.compounds[0]
        v = speed_profile(self.track, self.car, compound, 0, fuel)
        seg_time = seg_len / np.maximum((v + np.roll(v, -1)) / 2, 0.5)
        lap_fraction = np.concatenate([[0.0], np.cumsum(seg_time)[:-1]]) / seg_time.sum()
        low = points.min(axis=0) - VIEW_PADDING_M
        size = points.max(axis=0) - points.min(axis=0) + 2 * VIEW_PADDING_M
        path = "M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in points) + " Z"
        return {
            "trackKey": self.track_id,
            "totalLaps": self.total_laps,
            "pitLoss": round(self.pit_loss, 2),
            "lengthM": round(float(seg_len.sum()), 1),
            "viewBox": f"{low[0]:.1f} {low[1]:.1f} {size[0]:.1f} {size[1]:.1f}",
            "svgPath": path,
            "points": np.round(points, 1).tolist(),
            "lapFraction": np.round(lap_fraction, 5).tolist(),
        }

    def evaluate(self, stint1, stint2, pit_lap):
        self.check(stint1, stint2, pit_lap)
        total = self.one_stop(stint1, stint2, pit_lap)
        best = self.best_one_stop()
        return {
            "stint1": stint1, "stint2": stint2, "pit_lap": pit_lap,
            "total_time": round(total, 3),
            "optimal_time": round(best["total_time"], 3),
            "optimal_stint1": best["stint1"], "optimal_stint2": best["stint2"],
            "optimal_pit_lap": best["pit_lap"],
            "gap": round(total - best["total_time"], 3),
        }

def load_simulator(track_id, car_name="car_calibrated"):
    info = TRACKS[track_id]
    stats = json.loads((RESULTS_DIR / f"{info['country'].lower()}_{info['year']}_track.json").read_text())
    return RaceSimulator(info["track"], load_car(car_name), stats["total_laps"], stats["pit_loss"], track_id)