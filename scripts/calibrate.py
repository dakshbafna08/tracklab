import copy
import json
import sys

from racecar.config import CONFIG_DIR, RESULTS_DIR, load_car, load_track
from racecar.sim.lapsim import lap_time

TRACK = "Melbourne"
COUNTRY = "Australia"
ANCHOR = "MEDIUM"
AGE_SPAN = 20


def solve(f, target, low, high, steps=40):
    for _ in range(steps):
        mid = (low + high) / 2
        if (f(mid) > target) == (f(low) > target):
            low = mid
        else:
            high = mid
    return (low + high) / 2


def main(year):
    deg = json.loads((RESULTS_DIR / f"{COUNTRY.lower()}_{year}_deg.json").read_text())
    track = load_track(TRACK)
    car = load_car()
    calibrated = copy.deepcopy(car)
    fuel_ref = car["fuel_start_kg"] / 2
    base, slope = deg["base_lap_seconds"], deg["seconds_lost_per_lap"]

    if ANCHOR not in base:
        sys.exit(f"{ANCHOR} has no data in {year}; can't anchor the grip level")

    def lap(compound, age, mu=None, wear=None):
        trial = copy.deepcopy(calibrated)
        if mu is not None:
            trial["compounds"][compound]["mu"] = mu
        if wear is not None:
            trial["compounds"][compound]["wear_per_lap"] = wear
        return lap_time(track, trial, compound, age, fuel_ref)

    anchor_mu = car["compounds"][ANCHOR]["mu"]
    for compound in car["compounds"]:
        if compound not in base:
            print(f"{compound}: no data, keeping config values")
            continue
        if compound != ANCHOR:
            target = base[compound] - base[ANCHOR]
            anchor_time = lap(ANCHOR, 0)
            mu = solve(lambda m: lap(compound, 0, mu=m) - anchor_time, target, 0.5 * anchor_mu, 2.0 * anchor_mu)
            calibrated["compounds"][compound]["mu"] = round(mu, 4)

        target = slope[compound] * AGE_SPAN
        if target <= 0:
            print(f"{compound}: data shows no degradation ({slope[compound]:.3f} s/lap), setting wear to 0")
            calibrated["compounds"][compound]["wear_per_lap"] = 0.0
            continue
        fresh = lap(compound, 0)
        mu = calibrated["compounds"][compound]["mu"]
        wear = solve(lambda w: lap(compound, AGE_SPAN, wear=w) - fresh, target, 0.0, mu / (2 * AGE_SPAN))
        calibrated["compounds"][compound]["wear_per_lap"] = round(wear, 5)

    print(f"\n{'compound':<8} {'mu':>12} {'wear/lap':>18}   sim vs real")
    anchor_time = lap_time(track, calibrated, ANCHOR, 0, fuel_ref)
    for compound, tyre in calibrated["compounds"].items():
        old = car["compounds"][compound]
        fresh = lap_time(track, calibrated, compound, 0, fuel_ref)
        worn = lap_time(track, calibrated, compound, AGE_SPAN, fuel_ref)
        line = f"{compound:<8} {old['mu']:.3f} -> {tyre['mu']:.3f}   {old['wear_per_lap']:.4f} -> {tyre['wear_per_lap']:.4f}"
        if compound in base:
            line += (f"   gap {fresh - anchor_time:+.2f} vs {base[compound] - base[ANCHOR]:+.2f} s,"
                     f" deg {(worn - fresh) / AGE_SPAN:.3f} vs {slope[compound]:.3f} s/lap")
        print(line)

    per_kg = (lap_time(track, calibrated, ANCHOR, 0, car["fuel_start_kg"])
              - lap_time(track, calibrated, ANCHOR, 0, 0.0)) / car["fuel_start_kg"]
    sim_fuel = -per_kg * car["fuel_burn_kg_per_lap"]
    print(f"\nfuel check: sim {sim_fuel:.3f} s/lap ({per_kg:.4f} s/kg) vs data {deg['fuel_effect_per_lap']:.3f} s/lap")

    out = CONFIG_DIR / "car_calibrated.json"
    out.write_text(json.dumps(calibrated, indent=2))
    print(f"Saved {out}")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 2024)
