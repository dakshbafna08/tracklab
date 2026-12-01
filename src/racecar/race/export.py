import hashlib
import json
import shutil
from datetime import datetime, timezone

import numpy as np

from racecar.config import CONFIG_DIR, RESULTS_DIR, load_track
from racecar.race.strategy import track_view
from racecar.tracks import TRACKS
from racecar.training.train_strategy import agent_path, run_agent

RACES_DIR = RESULTS_DIR / "races"
EVAL_SEED = 2026
BENCHMARK_SEED = 7


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")))


def fingerprint(key):
    digest = hashlib.sha256()
    for path in (CONFIG_DIR / "calibrated" / f"{key}.json", CONFIG_DIR / "strategy.json", agent_path(key)):
        digest.update(path.read_bytes())
    return digest.hexdigest()[:12]


def export_track(model, agent):
    key = model.key
    stats = json.loads((RESULTS_DIR / "tracks" / f"{key}.json").read_text())
    settings = model.settings

    eval_rng = np.random.default_rng(EVAL_SEED)
    races = []
    for _ in range(settings["eval_races"]):
        cond = model.sample(eval_rng)
        plan, _ = run_agent(agent, model, cond)
        races.append({**cond.to_json(), "agent": plan})

    bench_rng = np.random.default_rng(BENCHMARK_SEED)
    bench = [model.sample(bench_rng) for _ in range(settings["benchmark_races"])]
    (stint1, stint2, pit_lap), fixed_mean = model.best_fixed_plan(bench)
    fixed_mean = float(fixed_mean)
    agent_mean = float(np.mean([run_agent(agent, model, cond)[0]["totalTime"] for cond in bench]))

    fresh = {c: model.fresh_time(c, model.fuel_start) for c in model.compounds}
    fastest = min(fresh.values())

    out = RACES_DIR / key
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    write_json(out / "track.json", track_view(load_track(key), model.car, key, model.total_laps, model.pit_loss))
    write_json(out / "races.json", {"races": races})
    index = {
        "trackKey": key,
        "name": TRACKS[key]["name"],
        "event": TRACKS[key]["event"],
        "totalLaps": model.total_laps,
        "pitLoss": round(model.pit_loss, 2),
        "compounds": model.compounds,
        "minPitLap": model.min_pit_lap,
        "maxPitLap": model.max_pit_lap,
        "secondsLostPerLap": {c: round(v, 4) for c, v in stats["fit"]["seconds_lost_per_lap"].items()},
        "freshPaceGap": {c: round(t - fastest, 3) for c, t in fresh.items()},
        "fuelEffectPerLap": round(stats["fit"]["fuel_effect_per_lap"], 4),
        "dataYears": stats["years"],
        "noise": {"wearSigma": settings["wear_sigma"], "fuelSigma": settings["fuel_sigma"],
                  "lapNoiseS": settings["lap_noise_s"]},
        "agent": {
            "meanTime": round(agent_mean, 3),
            "bestFixedPlan": {"stint1": stint1, "stint2": stint2, "pitLap": pit_lap, "meanTime": round(fixed_mean, 3)},
            "adaptGain": round(fixed_mean - agent_mean, 3),
            "benchmarkRaces": len(bench),
        },
        "model": model.to_json(),
        "carFingerprint": fingerprint(key),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    write_json(out / "index.json", index)
    return index


def write_catalog():
    tracks = []
    for key in TRACKS:
        index_file = RACES_DIR / key / "index.json"
        if index_file.exists():
            index = json.loads(index_file.read_text())
            tracks.append({k: index[k] for k in ("trackKey", "name", "event", "totalLaps", "pitLoss",
                                                  "compounds", "secondsLostPerLap", "freshPaceGap", "fuelEffectPerLap",
                                                  "dataYears")})
    RACES_DIR.mkdir(parents=True, exist_ok=True)
    write_json(RACES_DIR / "index.json", {"tracks": tracks})
    return tracks
