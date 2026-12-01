import numpy as np

G = 9.81
SMOOTHING_POINTS = 7


def track_geometry(track):
    centreline = track[:, :2]
    seg_vec = np.roll(centreline, -1, axis=0) - centreline
    seg_len = np.linalg.norm(seg_vec, axis=1)
    heading = np.arctan2(seg_vec[:, 1], seg_vec[:, 0])
    turn = np.angle(np.exp(1j * (heading - np.roll(heading, 1))))
    curvature = np.abs(turn) / seg_len

    half = SMOOTHING_POINTS // 2
    padded = np.concatenate([curvature[-half:], curvature, curvature[:half]])
    curvature = np.convolve(padded, np.ones(SMOOTHING_POINTS) / SMOOTHING_POINTS, mode="valid")
    return seg_len, curvature


def car_state(car, compound, tyre_age, fuel_kg):
    tyre = car["compounds"][compound]
    mu = tyre["mu"] - tyre["wear_per_lap"] * tyre_age
    mass = car["car_mass_kg"] + fuel_kg
    return mu, mass


def speed_profile(track, car, compound, tyre_age, fuel_kg, flying=True, start_speed=1.0):
    seg_len, curvature = track_geometry(track)
    mu, mass = car_state(car, compound, tyre_age, fuel_kg)
    power, drag, downforce = car["power_w"], car["drag_coeff"], car["downforce_coeff"]
    top_speed = (power / drag) ** (1 / 3)

    def grip(v):
        return mu * (G + downforce * v**2 / mass)

    def longitudinal_budget(v, k):
        lateral = v**2 * k
        return np.sqrt(max(grip(v)**2 - lateral**2, 0.0))

    denominator = curvature - mu * downforce / mass
    corner_limit = np.where(denominator > 0, np.sqrt(mu * G / np.maximum(denominator, 1e-12)), top_speed)
    limit = np.minimum(corner_limit, top_speed)

    n = len(seg_len)
    v = limit.copy()
    for _ in range(2 if flying else 1):
        if not flying:
            v[0] = min(start_speed, limit[0])
        for i in range(n if flying else n - 1):
            j = (i + 1) % n
            accel = min(longitudinal_budget(v[i], curvature[i]), power / (mass * max(v[i], 0.5)))
            accel -= drag * v[i]**2 / mass
            v[j] = min(limit[j], np.sqrt(max(v[i]**2 + 2 * accel * seg_len[i], 0.0)))
        for i in range(n - 1, -1, -1):
            j = (i + 1) % n
            braking = longitudinal_budget(v[j], curvature[j]) + drag * v[j]**2 / mass
            v[i] = min(v[i], np.sqrt(v[j]**2 + 2 * braking * seg_len[i]))
        if not flying:
            v[0] = min(start_speed, limit[0])
    return v


def lap_time(track, car, compound, tyre_age, fuel_kg, flying=True):
    seg_len, _ = track_geometry(track)
    v = speed_profile(track, car, compound, tyre_age, fuel_kg, flying)
    average = np.maximum((v + np.roll(v, -1)) / 2, 0.5)
    return float((seg_len / average).sum())