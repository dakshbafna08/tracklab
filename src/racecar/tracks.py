TRACKS = {
    "Sakhir": {"name": "Bahrain", "event": "Bahrain Grand Prix", "country": "Bahrain", "match": ["sakhir", "bahrain"]},
    "Melbourne": {"name": "Melbourne", "event": "Australian Grand Prix", "country": "Australia", "match": ["melbourne"]},
    "Catalunya": {"name": "Barcelona", "event": "Spanish Grand Prix", "country": "Spain", "match": ["catalunya", "barcelona", "montmel"]},
    "Montreal": {"name": "Montreal", "event": "Canadian Grand Prix", "country": "Canada", "match": ["montreal", "gilles"]},
    "Silverstone": {"name": "Silverstone", "event": "British Grand Prix", "country": "United Kingdom", "match": ["silverstone"]},
    "Spielberg": {"name": "Spielberg", "event": "Austrian Grand Prix", "country": "Austria", "match": ["spielberg", "red bull ring"]},
    "Budapest": {"name": "Budapest", "event": "Hungarian Grand Prix", "country": "Hungary", "match": ["hungaroring", "budapest"]},
    "Spa": {"name": "Spa", "event": "Belgian Grand Prix", "country": "Belgium", "match": ["spa-francorchamps", "francorchamps", "stavelot"]},
    "Zandvoort": {"name": "Zandvoort", "event": "Dutch Grand Prix", "country": "Netherlands", "match": ["zandvoort"]},
    "Monza": {"name": "Monza", "event": "Italian Grand Prix", "country": "Italy", "match": ["monza"]},
    "Suzuka": {"name": "Suzuka", "event": "Japanese Grand Prix", "country": "Japan", "match": ["suzuka"]},
    "Austin": {"name": "Austin", "event": "United States Grand Prix", "country": "United States", "match": ["austin"]},
    "MexicoCity": {"name": "Mexico City", "event": "Mexico City Grand Prix", "country": "Mexico", "match": ["mexico city", "hermanos"]},
    "SaoPaulo": {"name": "Sao Paulo", "event": "São Paulo Grand Prix", "country": "Brazil", "match": ["interlagos", "paulo"]},
    "YasMarina": {"name": "Abu Dhabi", "event": "Abu Dhabi Grand Prix", "country": "United Arab Emirates", "match": ["yas marina", "abu dhabi"]},
}


def track_key(name_or_key):
    for key, info in TRACKS.items():
        if name_or_key.lower() in (key.lower(), info["name"].lower()):
            return key
    raise KeyError(f"Unknown track {name_or_key}. Known: {', '.join(TRACKS)}")
