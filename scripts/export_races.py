import hashlib
import itertools
import json
import sys
from datetime import datetime, timezone

from racecar.config import CONFIG_DIR, RESULTS_DIR
from racecar.race.strategy import MIN_STINT_LAPS, TRACKS, load_simulator

CAR_NAME = "car_calibrated"
OUT_DIR = RESULTS_DIR / "races"


def write_json(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")))


def export(track_id):
    info = TRACKS[track_id]
    car_text = (CONFIG_DIR / f"{CAR_NAME}.json").read_bytes()
    fingerprint = hashlib.sha256(car_text).hexdigest()[:12]

    deg_file = RESULTS_DIR / f"{info['country'].lower()}_{info['year']}_deg.json"
    calibrated = set(json.loads(deg_file.read_text())["base_lap_seconds"]) if deg_file.exists() else set()

    print(f"{track_id}: building lap table...")
    sim = load_simulator(track_id, CAR_NAME)
    uncalibrated = [c for c in sim.compounds if c not in calibrated]

    out = OUT_DIR / track_id
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):
        old.unlink()

    races = {}
    for stint1, stint2 in itertools.permutations(sim.compounds, 2):
        for pit_lap in range(MIN_STINT_LAPS, sim.total_laps - MIN_STINT_LAPS + 1):
            key = f"{stint1}_{stint2}_{pit_lap}"
            races[key] = sim.simulate(stint1, stint2, pit_lap)
            write_json(out / f"{key}.json", races[key])

    optimal = min(races, key=lambda k: races[k]["totalTime"])
    stint1, stint2, pit_lap = optimal.split("_")
    write_json(out / "track.json", sim.track_view())
    write_json(out / "index.json", {
        "trackKey": track_id,
        "totalLaps": sim.total_laps,
        "pitLoss": round(sim.pit_loss, 2),
        "compounds": sim.compounds,
        "minPitLap": MIN_STINT_LAPS,
        "maxPitLap": sim.total_laps - MIN_STINT_LAPS,
        "optimal": {"stint1": stint1, "stint2": stint2, "pitLap": int(pit_lap), "key": optimal},
        "uncalibratedCompounds": uncalibrated,
        "carConfig": CAR_NAME,
        "carFingerprint": fingerprint,
        "dataYear": info["year"],
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })

    print(f"{track_id}: {len(races)} strategies -> {out}")
    print(f"  optimal: {stint1} -> {stint2}, pit lap {pit_lap} ({races[optimal]['totalTime']:.1f} s)")
    print(f"  {CAR_NAME}.json fingerprint: {fingerprint}")
    if uncalibrated:
        print(f"  WARNING: {', '.join(uncalibrated)} not calibrated from race data - its results are placeholders")


if __name__ == "__main__":
    for track_id in sys.argv[1:] or TRACKS:
        export(track_id.upper())