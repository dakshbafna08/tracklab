import json
import sys

from racecar.config import RESULTS_DIR
from racecar.data.openf1 import load_processed, pit_lane_durations

COUNTRY = "Australia"
year = int(sys.argv[1]) if len(sys.argv) > 1 else 2024

laps = load_processed(year, COUNTRY)

clean = laps[laps["is_clean"]]
typical = clean["lap_time"].median()
in_laps = laps[laps["is_in_lap"]]
out_laps = laps[laps["is_pit_out_lap"] & (laps["lap_number"] > 1)]
pit_loss = in_laps["lap_time"].median() + out_laps["lap_time"].median() - 2 * typical
lane = pit_lane_durations(year, COUNTRY)

print("Race:", COUNTRY, year)
print("Total laps:", int(laps["lap_number"].max()))
print(f"Pit loss: {pit_loss:.1f} s")
print(f"Median pit lane duration: {lane.median():.1f} s")

results = {
    "year": year,
    "total_laps": int(laps["lap_number"].max()),
    "pit_loss": float(pit_loss),
    "lane_duration_median": float(lane.median()),
}
RESULTS_DIR.mkdir(parents=True, exist_ok=True)
out = RESULTS_DIR / f"{COUNTRY.lower()}_{year}_track.json"
out.write_text(json.dumps(results, indent=2))
print(f"Saved {out}")