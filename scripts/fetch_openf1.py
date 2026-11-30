import sys

from racecar.data.openf1 import PROCESSED_DIR, processed_path, race_laps

COUNTRY = "Australia"
YEARS = [2023, 2024, 2025, 2026]


def main(years):
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    for year in years:
        try:
            laps = race_laps(year, COUNTRY)
        except Exception as error:
            print(f"{year}: skipped ({error})")
            continue
        laps.to_csv(processed_path(year, COUNTRY), index=False)
        clean = laps[laps["is_clean"]]
        wet = " WET RACE - don't use for dry tyre fits" if laps["is_wet_race"].iloc[0] else ""
        counts = clean["compound"].value_counts().to_dict()
        print(f"{year}: {len(laps)} laps, {len(clean)} clean {counts}{wet}")


if __name__ == "__main__":
    main([int(y) for y in sys.argv[1:]] or YEARS)