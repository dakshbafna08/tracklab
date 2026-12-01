import copy

from racecar.sim.lapsim import lap_time

AGE_SPAN = 20
ORDER = ["SOFT", "MEDIUM", "HARD"]


def solve(f, target, low, high, steps=40):
    for _ in range(steps):
        mid = (low + high) / 2
        if (f(mid) > target) == (f(low) > target):
            low = mid
        else:
            high = mid
    return (low + high) / 2


def ordered_offsets(offsets, notes):
    fixed = dict(offsets)
    present = [c for c in ORDER if c in fixed]
    for slower, faster in zip(present[1:], present[:-1]):
        if fixed[slower] < fixed[faster]:
            notes.append(f"data has {slower} faster than {faster} by {fixed[faster] - fixed[slower]:.2f}s on new tyres; treated as equal")
            fixed[slower] = fixed[faster]
    return fixed


def calibrate(track, base_car, fit):
    notes = []
    anchor = fit["anchor"]
    compounds = [c for c in ORDER if c in fit["seconds_lost_per_lap"]]
    car = copy.deepcopy(base_car)
    car["compounds"] = {c: dict(base_car["compounds"][c]) for c in compounds}
    fuel_ref = car["fuel_start_kg"] / 2
    offsets = ordered_offsets(fit["offset_vs_anchor"], notes)

    def lap(compound, age, **override):
        trial = copy.deepcopy(car)
        trial["compounds"][compound].update(override)
        return lap_time(track, trial, compound, age, fuel_ref)

    anchor_mu = car["compounds"][anchor]["mu"]
    anchor_time = lap(anchor, 0)
    for c in compounds:
        if c != anchor:
            mu = solve(lambda m: lap(c, 0, mu=m) - anchor_time, offsets[c], 0.5 * anchor_mu, 2.0 * anchor_mu)
            car["compounds"][c]["mu"] = round(mu, 4)

    for c in compounds:
        slope = fit["seconds_lost_per_lap"][c]
        if slope <= 0:
            notes.append(f"{c} shows no degradation ({slope:.3f}s/lap); wear set to 0")
            car["compounds"][c]["wear_per_lap"] = 0.0
            continue
        fresh = lap(c, 0)
        mu = car["compounds"][c]["mu"]
        wear = solve(lambda w: lap(c, AGE_SPAN, wear_per_lap=w) - fresh, slope * AGE_SPAN, 0.0, mu / (2 * AGE_SPAN))
        car["compounds"][c]["wear_per_lap"] = round(wear, 5)

    per_kg = (lap_time(track, car, anchor, 0, car["fuel_start_kg"]) - lap_time(track, car, anchor, 0, 0.0)) / car["fuel_start_kg"]
    check = {
        "sim_fuel_effect_per_lap": round(-per_kg * car["fuel_burn_kg_per_lap"], 4),
        "data_fuel_effect_per_lap": round(fit["fuel_effect_per_lap"], 4),
    }
    return car, notes, check
