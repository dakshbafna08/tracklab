import json
import sys

import numpy as np

from racecar.config import RESULTS_DIR
from racecar.data.openf1 import load_processed

COUNTRY = "Australia"
year = int(sys.argv[1]) if len(sys.argv) > 1 else 2024

laps = load_processed(year, COUNTRY).rename(columns={
    "lap_time": "LapSeconds", "compound": "Compound", "tyre_age": "TyreLife", "lap_number": "LapNumber"})
if laps["is_wet_race"].iloc[0]:
    sys.exit(f"{COUNTRY} {year} had wet-weather tyres - pick a dry race")

clean = laps[laps["is_clean"]]

compounds = ["SOFT", "MEDIUM", "HARD"]
clean = clean[clean["Compound"].isin(compounds)].dropna(subset=["TyreLife", "LapSeconds"])
compounds = [c for c in compounds if (clean["Compound"] == c).sum() >= 20]
clean = clean[clean["Compound"].isin(compounds)]

columns = []
for c in compounds:
    is_c = (clean["Compound"] == c).astype(float)
    columns.append(is_c)                          # base time for this compound
    columns.append(is_c * clean["TyreLife"])      # wear rate for this compound
columns.append(clean["LapNumber"].astype(float))  # fuel effect independent of compound

X = np.column_stack(columns)
y = clean["LapSeconds"].to_numpy()
coef, *_ = np.linalg.lstsq(X, y, rcond=None)

for i, c in enumerate(compounds):
    print(f"{c}: base_lap_seconds = {coef[2*i]:.3f}, seconds_lost_per_lap = {coef[2*i+1]:.3f}")
print(f"fuel_effect_per_lap = {coef[-1]:.3f}")

results = {
    "year": year,
    "clean_laps": int(len(clean)),
    "base_lap_seconds": {c: float(coef[2*i]) for i, c in enumerate(compounds)},
    "seconds_lost_per_lap": {c: float(coef[2*i+1]) for i, c in enumerate(compounds)},
    "fuel_effect_per_lap": float(coef[-1]),
}
RESULTS_DIR.mkdir(parents=True, exist_ok=True)
out = RESULTS_DIR / f"{COUNTRY.lower()}_{year}_deg.json"
out.write_text(json.dumps(results, indent=2))
print(f"Saved {out}")