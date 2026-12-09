PROJECT MODULES IMPLEMENTED IN THIS EDUCATIONAL PROTOTYPE
1. Journey planning: pickup, destination, current location and preference selection.
2. API integration: OpenStreetMap Nominatim geocoding, OSRM road routing, Overpass nearby bus-stop/station discovery, and Google Maps transit hand-off.
3. Transportation data processing: standardizes route distance, estimated duration and demonstration fare fields.
4. Route optimization: recommends cheapest, fastest or balanced option from the currently available comparable options.
5. Database layer: SQLite stores search history and saved journeys.
6. Map visualization: interactive Leaflet map with street, satellite and terrain layers, markers, route line, zoom, pan, fit-to-route and Street View hand-off.

REQUIREMENTS
- Python 3.10 or newer recommended
- Internet connection for external map services
- Browser location permission is needed for current-location functionality
- Location access works on localhost; deployed sites should use HTTPS.

RUN LOCALLY
1. Extract the project ZIP.
2. Open a terminal inside the nexora_mobility folder.
3. Create an environment (optional but recommended):
   python -m venv .venv
   Windows: .venv\Scripts\activate
   macOS/Linux: source .venv/bin/activate
4. Install:
   pip install -r requirements.txt
5. Run:
   python app.py
6. Open:
   http://127.0.0.1:5000

IMPORTANT LIMITATIONS
- Bike, auto and cab use the OSRM road route and illustrative fare formulas. These are NOT live fares from operators.
- OSRM's public demo endpoint is a driving router. The map route line is not a dedicated bike/auto provider route.
- Bus/train cards discover nearby OpenStreetMap stops/stations and open Google Maps transit directions. The code does not obtain confirmed live bus/train schedules, fares, platform numbers, or a full transit itinerary.
- Walking directions are handed off to Google Maps. The displayed OSRM line is a road line, not a walking route.
- Public endpoints can be rate-limited, slow, or unavailable. Use each service according to its usage policy and do not send high-volume traffic to public demo endpoints.

CLOUD COMPUTING SYLLABUS MAPPING
- Frontend: HTML, CSS, JavaScript and Leaflet map.
- API integration layer: geocoding, road routing and transit stop discovery.
- Backend processing: Flask REST endpoints and validation.
- Data persistence: SQLite for local demonstration.
- Optimization: cost/time/balanced ranking logic.
- Cloud deployment: the app is structured for deployment, but it is NOT automatically deployed.
  For a real cloud deployment, use a cloud hosting service, set a production WSGI server such as gunicorn,
  and replace SQLite with a managed PostgreSQL/MySQL database if multiple instances are needed.
- Security: set debug off in production, use HTTPS, add request limits and review external API policies.

DATABASE
The nexora.db SQLite file is created automatically on first run. It stores journey searches and saved routes.
Do not commit real personal location history to a public repository.

