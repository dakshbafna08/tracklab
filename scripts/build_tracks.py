import argparse
import json
import traceback
from datetime import datetime, timezone

import pandas as pd

from racecar.config import CONFIG_DIR, RESULTS_DIR, load_car, load_track
from racecar.data.fit import fit_tyres_and_fuel, pit_loss, race_length
from racecar.data.openf1 import PROCESSED_DIR, find_race, pit_lane_durations, processed_path, race_laps
from racecar.race.calibrate import calibrate
from racecar.race.export import export_track, write_catalog
from racecar.race.race_model import RaceModel
from racecar.training.train_strategy import agent_path, load_agent, train
from racecar.tracks import TRACKS, track_key

DEFAULT_YEARS = [2023, 2024, 2025]


def collect_laps(key, years):
    frames, races = [], []
    for year in years:
        session = find_race(year, key)
        if session is None:
            print(f"  {year}: no race found")
            continue
        laps = race_laps(session)
        PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
        laps.to_csv(processed_path(key, year), index=False)
        wet = bool(laps["is_wet_race"].iloc[0])
        counts = laps.loc[laps["is_clean"], "compound"].value_counts().to_dict()
        print(f"  {year}: {session['circuit_short_name']} ({session['session_key']}) "
              f"{'WET - skipped' if wet else f'{int(laps.is_clean.sum())} clean laps {counts}'}")
        lane = pit_lane_durations(session)
        races.append({"year": year, "session_key": session["session_key"], "wet": wet,
                      "lane_duration_median": float(lane.median()) if len(lane) else None})
        if not wet:
            frames.append(laps)
    return frames, races


def build(key, years, steps=None, reuse_agent=False):
    info = TRACKS[key]
    print(f"\n{info['name']} ({key})")
    frames, races = collect_laps(key, years)
    if not frames:
        raise ValueError("no dry races found")
    laps = pd.concat(frames)
    fit = fit_tyres_and_fuel(laps)
    stats = {
        "key": key,
        "name": info["name"],
        "years": [r["year"] for r in races if not r["wet"]],
        "races": races,
        "total_laps": race_length(laps),
        "pit_loss": pit_loss(laps),
        "fit": fit,
    }
    if stats["pit_loss"] is None:
        raise ValueError("could not measure pit loss")

    car, notes, check = calibrate(load_track(key), load_car("car"), fit)
    stats["calibration_notes"] = notes
    stats["fuel_check"] = check
    stats["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    (RESULTS_DIR / "tracks").mkdir(parents=True, exist_ok=True)
    (RESULTS_DIR / "tracks" / f"{key}.json").write_text(json.dumps(stats, indent=2))
    (CONFIG_DIR / "calibrated").mkdir(parents=True, exist_ok=True)
    (CONFIG_DIR / "calibrated" / f"{key}.json").write_text(json.dumps(car, indent=2))

    gaps = ", ".join(f"{c} {fit['offset_vs_anchor'][c]:+.2f}s" for c in fit["offset_vs_anchor"])
    degs = ", ".join(f"{c} {v:.3f}" for c, v in fit["seconds_lost_per_lap"].items())
    print(f"  laps {stats['total_laps']}, pit loss {stats['pit_loss']:.1f}s, new-tyre gaps vs {fit['anchor']}: {gaps}")
    print(f"  degradation (s/lap): {degs}; fuel {fit['fuel_effect_per_lap']:.3f} s/lap (sim {check['sim_fuel_effect_per_lap']:.3f})")
    for note in notes:
        print(f"  note: {note}")

    model = RaceModel.load(key)
    if reuse_agent and agent_path(key).exists():
        agent = load_agent(key)
        print(f"  reusing strategy agent {agent_path(key).name}")
    else:
        print(f"  training strategy agent ({steps or model.settings['train_steps']} steps)...")
        agent = train(model, steps)

    index = export_track(model, agent)
    summary, fixed = index["agent"], index["agent"]["bestFixedPlan"]
    print(f"  best fixed plan {fixed['stint1']} -> {fixed['stint2']} @ L{fixed['pitLap']}: {fixed['meanTime']:.2f}s on average")
    print(f"  agent: {summary['meanTime']:.2f}s on average ({summary['adaptGain']:+.2f}s vs best fixed plan, "
          f"{summary['benchmarkRaces']} races)")


def main():
    parser = argparse.ArgumentParser(description="Fetch, fit, calibrate, train the strategy agent and export races per track.")
    parser.add_argument("tracks", nargs="*", help="track keys or names (default: all)")
    parser.add_argument("--years", nargs="+", type=int, default=DEFAULT_YEARS)
    parser.add_argument("--steps", type=int, help="PPO training steps per track (default: configs/strategy.json)")
    parser.add_argument("--reuse-agents", action="store_true", help="skip training when a saved agent exists")
    args = parser.parse_args()

    keys = [track_key(t) for t in args.tracks] or list(TRACKS)
    failed = []
    for key in keys:
        try:
            build(key, args.years, args.steps, args.reuse_agents)
        except Exception as error:
            failed.append(key)
            print(f"  FAILED: {error}")
            if not isinstance(error, ValueError):
                traceback.print_exc()

    catalog = write_catalog()
    print(f"\nCatalogue: {len(catalog)} tracks -> {RESULTS_DIR / 'races' / 'index.json'}")
    if failed:
        print(f"Failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()
