import numpy as np

DRY_COMPOUNDS = ["SOFT", "MEDIUM", "HARD"]
MIN_COMPOUND_LAPS = 30


def fit_tyres_and_fuel(laps):
    clean = laps[laps["is_clean"] & ~laps["is_wet_race"]].dropna(subset=["tyre_age", "lap_time"])
    counts = clean["compound"].value_counts()
    compounds = [c for c in DRY_COMPOUNDS if counts.get(c, 0) >= MIN_COMPOUND_LAPS]
    if len(compounds) < 2:
        raise ValueError(f"need two dry compounds with {MIN_COMPOUND_LAPS}+ clean laps, got {counts.to_dict()}")
    clean = clean[clean["compound"].isin(compounds)]
    anchor = "MEDIUM" if "MEDIUM" in compounds else max(compounds, key=lambda c: counts[c])

    driver_race = clean["session_key"].astype(str) + "_" + clean["driver_number"].astype(str)
    columns = [(driver_race == group).astype(float) for group in sorted(driver_race.unique())]
    offsets = [c for c in compounds if c != anchor]
    columns += [(clean["compound"] == c).astype(float) for c in offsets]
    columns += [(clean["compound"] == c) * clean["tyre_age"] for c in compounds]
    columns.append(clean["lap_number"].astype(float))

    X = np.column_stack(columns)
    y = clean["lap_time"].to_numpy()
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    n_groups = len(columns) - len(offsets) - len(compounds) - 1
    offset_coef = coef[n_groups:n_groups + len(offsets)]
    deg_coef = coef[n_groups + len(offsets):-1]

    return {
        "anchor": anchor,
        "offset_vs_anchor": {anchor: 0.0, **{c: float(v) for c, v in zip(offsets, offset_coef)}},
        "seconds_lost_per_lap": {c: float(v) for c, v in zip(compounds, deg_coef)},
        "fuel_effect_per_lap": float(coef[-1]),
        "clean_laps": {c: int(counts[c]) for c in compounds},
        "residual_std": float(np.std(y - X @ coef)),
    }


def pit_loss(laps):
    losses = []
    for _, race in laps.groupby("session_key"):
        typical = race.loc[race["is_clean"], "lap_time"].median()
        green = ~race["neutralised"]
        in_laps = race.loc[race["is_in_lap"] & green, "lap_time"]
        out_laps = race.loc[race["is_pit_out_lap"] & green & (race["lap_number"] > 1), "lap_time"]
        if len(in_laps) and len(out_laps):
            losses.append(in_laps.median() + out_laps.median() - 2 * typical)
    return float(np.median(losses)) if losses else None


def race_length(laps):
    return int(laps.groupby("session_key")["lap_number"].max().max())
