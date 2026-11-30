import json
import time
import urllib.error
import urllib.parse
import urllib.request
import ssl
import certifi
import numpy as np
import pandas as pd

from racecar.config import DATA_DIR
from racecar.tracks import TRACKS

SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())



BASE_URL = "https://api.openf1.org/v1"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
SECONDS_BETWEEN_REQUESTS = 2.1
DRY_COMPOUNDS = ["SOFT", "MEDIUM", "HARD"]
QUICK_LAP_THRESHOLD = 1.07
NEUTRALISED_THRESHOLD = 1.10

_last_request = 0.0

def fetch(endpoint, **params):
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    name = "_".join([endpoint] + [f"{key}-{value}" for key, value in sorted(params.items())])
    cache_file = RAW_DIR / f"{name.replace(' ', '')}.json"
    if cache_file.exists():
        return json.loads(cache_file.read_text())

    global _last_request
    url = f"{BASE_URL}/{endpoint}?{urllib.parse.urlencode(params)}"
    for attempt in range(5):
        wait = SECONDS_BETWEEN_REQUESTS - (time.time() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.time()
        try:
            with urllib.request.urlopen(url, timeout=30, context=SSL_CONTEXT) as response:
                data = json.loads(response.read())
            break
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 4:
                raise
            time.sleep(10 * (attempt + 1))

    cache_file.write_text(json.dumps(data))
    return data

def find_race(year, track):
    info = TRACKS[track]

    def matches(session):
        text = " ".join(str(session.get(k) or "") for k in ("circuit_short_name", "location")).lower()
        return any(word in text for word in info["match"])

    for params in ({"country_name": info["country"]}, {}):
        races = [s for s in fetch("sessions", year=year, session_name="Race", **params)
                 if matches(s) and not s.get("is_cancelled")]
        if races:
            return races[0]
    return None


def load_race(session_key):
    laps = pd.DataFrame(fetch("laps", session_key=session_key))
    stints = pd.DataFrame(fetch("stints", session_key=session_key))
    pits = pd.DataFrame(fetch("pit", session_key=session_key))
    race_control = pd.DataFrame(fetch("race_control", session_key=session_key))
    return laps, stints, pits, race_control

def attach_tyres(laps, stints):
    laps = laps.copy()
    laps["compound"] = None
    laps["tyre_age"] = np.nan
    laps["stint"] = np.nan
    for _, stint in stints.iterrows():
        if pd.isna(stint["lap_start"]):
            continue
        lap_end = stint["lap_end"] if pd.notna(stint["lap_end"]) else laps["lap_number"].max()
        rows = ((laps["driver_number"] == stint["driver_number"])
                & (laps["lap_number"] >= stint["lap_start"])
                & (laps["lap_number"] <= lap_end))
        laps.loc[rows, "compound"] = stint["compound"]
        laps.loc[rows, "stint"] = stint["stint_number"]
        laps.loc[rows, "tyre_age"] = stint["tyre_age_at_start"] + laps.loc[rows, "lap_number"] - stint["lap_start"]
    return laps


def mark_pit_laps(laps, pits):
    laps = laps.copy()
    laps["is_pit_out_lap"] = laps["is_pit_out_lap"].fillna(False).astype(bool)
    laps["is_in_lap"] = False
    out_laps = set(zip(laps.loc[laps["is_pit_out_lap"], "driver_number"], laps.loc[laps["is_pit_out_lap"], "lap_number"]))
    for _, pit in pits.iterrows():
        driver, lap = pit["driver_number"], pit["lap_number"]
        in_lap = lap if (driver, lap + 1) in out_laps else lap - 1
        laps.loc[(laps["driver_number"] == driver) & (laps["lap_number"] == in_lap), "is_in_lap"] = True
    return laps

def mark_neutralised_laps(laps, race_control):
    laps = laps.copy()
    field_median = laps.groupby("lap_number")["lap_duration"].median()
    race_median = laps["lap_duration"].median()
    slow_laps = set(field_median[field_median > NEUTRALISED_THRESHOLD * race_median].index)

    if not race_control.empty and "lap_number" in race_control:
        events = race_control[(race_control["category"] == "SafetyCar")
                              | (race_control.get("flag") == "RED")]
        slow_laps |= set(events["lap_number"].dropna().astype(int))

    laps["neutralised"] = laps["lap_number"].isin(slow_laps)
    return laps


def race_laps(session):
    session_key = session["session_key"]
    laps, stints, pits, race_control = load_race(session_key)
    laps = laps.dropna(subset=["lap_duration"])
    laps = attach_tyres(laps, stints)
    laps = mark_pit_laps(laps, pits)
    laps = mark_neutralised_laps(laps, race_control)

    quick = laps["lap_duration"] < QUICK_LAP_THRESHOLD * laps["lap_duration"].median()
    laps["is_clean"] = ((laps["lap_number"] > 1) & ~laps["is_pit_out_lap"] & ~laps["is_in_lap"]
                        & ~laps["neutralised"] & quick & laps["compound"].isin(DRY_COMPOUNDS)
                        & laps["tyre_age"].notna())

    laps["year"] = session["year"]
    laps["session_key"] = session_key
    laps["is_wet_race"] = stints["compound"].isin(["INTERMEDIATE", "WET"]).any()
    columns = ["year", "session_key", "driver_number", "lap_number", "lap_duration", "compound",
               "tyre_age", "stint", "is_pit_out_lap", "is_in_lap", "neutralised", "is_clean", "is_wet_race"]
    return laps[columns].rename(columns={"lap_duration": "lap_time"}).sort_values(["driver_number", "lap_number"])


def pit_lane_durations(session):
    pits = pd.DataFrame(fetch("pit", session_key=session["session_key"]))
    if pits.empty or "lane_duration" not in pits:
        return pd.Series(dtype=float)
    return pits["lane_duration"].dropna()


def processed_path(track, year):
    return PROCESSED_DIR / f"{track.lower()}_{year}_laps.csv"
