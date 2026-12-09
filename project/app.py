import os
import sqlite3
import requests
from datetime import datetime
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False

DB_PATH = os.environ.get("NEXORA_DB_PATH", os.path.join(os.path.dirname(__file__), "nexora.db"))
HEADERS = {"User-Agent": "NEXORA-Mobility-College-Project/1.0 (educational prototype)"}
TIMEOUT = 12

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS journey_searches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pickup TEXT NOT NULL,
                destination TEXT NOT NULL,
                preference TEXT NOT NULL,
                created_at TEXT NOT NULL,
                distance_km REAL,
                options_json TEXT
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS saved_routes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                label TEXT NOT NULL,
                pickup TEXT NOT NULL,
                destination TEXT NOT NULL,
                mode TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)

def geocode(place):
    # Accept "latitude, longitude" from the current-location button.
    try:
        parts = [float(x.strip()) for x in place.split(",")]
        if len(parts) == 2 and -90 <= parts[0] <= 90 and -180 <= parts[1] <= 180:
            lat, lon = parts
            return {"lat": lat, "lon": lon, "name": f"{lat:.5f}, {lon:.5f}"}
    except (ValueError, AttributeError):
        pass
    response = requests.get(
        "https://nominatim.openstreetmap.org/search",
        params={"q": place, "format": "jsonv2", "limit": 1},
        headers=HEADERS, timeout=TIMEOUT
    )
    response.raise_for_status()
    results = response.json()
    if not results:
        return None
    item = results[0]
    return {"lat": float(item["lat"]), "lon": float(item["lon"]), "name": item.get("display_name", place)}

def road_route(origin, destination):
    # OSRM provides road routing, not transit timetables or provider fares.
    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{origin['lon']},{origin['lat']};{destination['lon']},{destination['lat']}"
    )
    response = requests.get(
        url,
        params={"overview": "full", "geometries": "geojson", "steps": "false"},
        headers=HEADERS, timeout=TIMEOUT
    )
    response.raise_for_status()
    payload = response.json()
    if payload.get("code") != "Ok" or not payload.get("routes"):
        return None
    route = payload["routes"][0]
    return {
        "distance_km": round(route["distance"] / 1000, 2),
        "duration_min": max(1, round(route["duration"] / 60)),
        "geometry": route["geometry"]["coordinates"]
    }

def nearby_transit(lat, lon, kind):
    # Nearby stop discovery only; it does not calculate an end-to-end transit itinerary.
    key = "bus" if kind == "bus" else "train"
    if key == "bus":
        query = f'node(around:2500,{lat},{lon})["highway"="bus_stop"];out 30;'
    else:
        query = f'(node(around:5000,{lat},{lon})["railway"~"station|halt"];way(around:5000,{lat},{lon})["railway"~"station|halt"];);out center 30;'
    try:
        response = requests.post(
            "https://overpass-api.de/api/interpreter",
            data={"data": f"[out:json][timeout:10];{query}"},
            headers=HEADERS, timeout=TIMEOUT
        )
        response.raise_for_status()
        elements = response.json().get("elements", [])
        found = []
        for el in elements:
            lat2 = el.get("lat", (el.get("center") or {}).get("lat"))
            lon2 = el.get("lon", (el.get("center") or {}).get("lon"))
            if lat2 is None or lon2 is None:
                continue
            tags = el.get("tags", {})
            found.append({
                "name": tags.get("name") or ("Bus stop" if key == "bus" else "Railway station"),
                "lat": lat2, "lon": lon2,
                "kind": key
            })
        return found
    except requests.RequestException:
        return []

@app.route("/")
def index():
    return render_template("index.html")

@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "NEXORA Mobility", "database": "SQLite initialized"})

@app.post("/api/routes")
def get_routes():
    body = request.get_json(silent=True) or {}
    pickup_text = (body.get("pickup") or "").strip()
    destination_text = (body.get("destination") or "").strip()
    preference = (body.get("preference") or "balanced").lower()
    if not pickup_text or not destination_text:
        return jsonify({"error": "Enter both pickup and destination."}), 400
    if preference not in {"cheapest", "fastest", "balanced"}:
        preference = "balanced"

    try:
        origin = geocode(pickup_text)
        destination = geocode(destination_text)
        if not origin:
            return jsonify({"error": f"Could not find pickup location: {pickup_text}"}), 404
        if not destination:
            return jsonify({"error": f"Could not find destination: {destination_text}"}), 404
        route = road_route(origin, destination)
    except requests.RequestException:
        return jsonify({"error": "A public map service did not respond. Please retry in a moment."}), 502

    if not route:
        return jsonify({"error": "No road route was found between these locations."}), 404

    km = route["distance_km"]
    mins = route["duration_min"]
    # Educational fare models only. These are not live fares from operators.
    options = [
        {"id": "bike", "name": "Bike", "icon": "🏍️", "distance_km": km, "duration_min": max(1, round(mins * 0.92)), "fare": round(25 + km * 8), "fare_label": "Estimated", "type": "road"},
        {"id": "auto", "name": "Auto", "icon": "🛺", "distance_km": km, "duration_min": max(1, round(mins * 1.05)), "fare": round(35 + km * 14), "fare_label": "Estimated", "type": "road"},
        {"id": "cab", "name": "Cab", "icon": "🚕", "distance_km": km, "duration_min": mins, "fare": round(60 + km * 18), "fare_label": "Estimated", "type": "road"},
    ]
    # Walking has a map hand-off because this public OSRM endpoint is configured for driving.
    options.append({
        "id": "walking", "name": "Walking", "icon": "🚶", "distance_km": round(km * 1.12, 2),
        "duration_min": max(1, round(km * 12)), "fare": 0, "fare_label": "No fare estimate",
        "type": "external", "note": "Open pedestrian directions in Google Maps."
    })

    transit = {
        "bus": nearby_transit(origin["lat"], origin["lon"], "bus"),
        "train": nearby_transit(origin["lat"], origin["lon"], "train")
    }
    # Route optimization ranking across options with comparable data.
    for option in options:
        option["score_cost"] = option["fare"]
        option["score_time"] = option["duration_min"]
        option["score_balanced"] = (option["duration_min"] / max(1, mins)) * 0.5 + (option["fare"] / max(1, max(o["fare"] for o in options))) * 0.5
    if preference == "cheapest":
        best = min(options, key=lambda x: x["fare"])
    elif preference == "fastest":
        best = min(options, key=lambda x: x["duration_min"])
    else:
        best = min(options, key=lambda x: x["score_balanced"])
    for option in options:
        option["recommended"] = option["id"] == best["id"]
        option.pop("score_cost", None)
        option.pop("score_time", None)
        option.pop("score_balanced", None)

    # Store the query for the cloud-database module demonstration.
    import json
    with db() as conn:
        conn.execute(
            "INSERT INTO journey_searches (pickup, destination, preference, created_at, distance_km, options_json) VALUES (?, ?, ?, ?, ?, ?)",
            (pickup_text, destination_text, preference, datetime.utcnow().isoformat(timespec="seconds") + "Z", km, json.dumps(options))
        )

    return jsonify({
        "origin": origin, "destination": destination, "route": route,
        "options": options, "transit": transit, "preference": preference,
        "recommendation": best["id"],
        "notice": "Bike, auto and cab fares are educational estimates. Bus/train nearby markers are discovery results, not confirmed trip itineraries."
    })

@app.post("/api/save-route")
def save_route():
    body = request.get_json(silent=True) or {}
    label = (body.get("label") or "Saved journey").strip()[:80]
    pickup = (body.get("pickup") or "").strip()
    destination = (body.get("destination") or "").strip()
    mode = (body.get("mode") or "unknown").strip()[:30]
    if not pickup or not destination:
        return jsonify({"error": "Pickup and destination are required."}), 400
    with db() as conn:
        conn.execute(
            "INSERT INTO saved_routes (label, pickup, destination, mode, created_at) VALUES (?, ?, ?, ?, ?)",
            (label, pickup, destination, mode, datetime.utcnow().isoformat(timespec="seconds") + "Z")
        )
    return jsonify({"message": "Journey saved to the local project database."})

@app.get("/api/saved-routes")
def saved_routes():
    with db() as conn:
        rows = conn.execute("SELECT id, label, pickup, destination, mode, created_at FROM saved_routes ORDER BY id DESC LIMIT 20").fetchall()
    return jsonify({"routes": [dict(row) for row in rows]})

init_db()

if __name__ == "__main__":
    # For local testing. For deployment, use a production WSGI server and configured cloud DB.
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)), debug=os.environ.get("FLASK_DEBUG") == "1")