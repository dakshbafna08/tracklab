import hashlib
import itertools
import json
import shutil
from datetime import datetime, timezone

from racecar.config import CONFIG_DIR, RESULTS_DIR
from racecar.race.strategy import MIN_STINT_LAPS, load_simulator
from racecar.tracks import TRACKS

RACES_DIR = RESULTS_DIR / "races"


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")))


def export_track(key):
    stats = json.loads((RESULTS_DIR / "tracks" / f"{key}.json").read_text())
    car_file = CONFIG_DIR / "calibrated" / f"{key}.json"
    sim = load_simulator(key)

    out = RACES_DIR / key
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    races = {}
    for stint1, stint2 in itertools.permutations(sim.compounds, 2):
        for pit_lap in range(MIN_STINT_LAPS, sim.total_laps - MIN_STINT_LAPS + 1):
            name = f"{stint1}_{stint2}_{pit_lap}"
            races[name] = sim.simulate(stint1, stint2, pit_lap)
            write_json(out / f"{name}.json", races[name])

    best = min(races, key=lambda k: races[k]["totalTime"])
    fresh = {}
    for name, race in races.items():
        fresh.setdefault(name.split("_")[0], race["laps"][0]["time"])
    fastest = min(fresh.values())
    stint1, stint2, pit_lap = best.split("_")
    write_json(out / "track.json", sim.track_view())
    index = {
        "trackKey": key,
        "name": TRACKS[key]["name"],
        "event": TRACKS[key]["event"],
        "totalLaps": sim.total_laps,
        "pitLoss": round(sim.pit_loss, 2),
        "compounds": sim.compounds,
        "minPitLap": MIN_STINT_LAPS,
        "maxPitLap": sim.total_laps - MIN_STINT_LAPS,
        "secondsLostPerLap": {c: round(v, 4) for c, v in stats["fit"]["seconds_lost_per_lap"].items()},
        "freshPaceGap": {c: round(t - fastest, 3) for c, t in fresh.items()},
        "fuelEffectPerLap": round(stats["fit"]["fuel_effect_per_lap"], 4),
        "dataYears": stats["years"],
        "optimal": {"stint1": stint1, "stint2": stint2, "pitLap": int(pit_lap), "key": best,
                    "totalTime": races[best]["totalTime"]},
        "carFingerprint": hashlib.sha256(car_file.read_bytes()).hexdigest()[:12],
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
