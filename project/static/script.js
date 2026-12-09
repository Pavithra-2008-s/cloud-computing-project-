const $ = (selector) => document.querySelector(selector);
let map, routeLayer, originMarker, destinationMarker, transitLayer;
let lastResult = null;
let selectedMode = null;
let currentLayer = "street";

const layers = {
  street: () => L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
  }),
  satellite: () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19, attribution: 'Tiles &copy; Esri'
  }),
  terrain: () => L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17, attribution: 'Map data: &copy; OpenStreetMap contributors, SRTM | Map style: OpenTopoMap'
  })
};

function initMap() {
  map = L.map("map", { zoomControl: true, scrollWheelZoom: true, dragging: true }).setView([13.0827, 80.2707], 11);
  layers.street().addTo(map);
  routeLayer = L.geoJSON(null, { style: { color: "#72d85d", weight: 5, opacity: .92 } }).addTo(map);
  transitLayer = L.layerGroup().addTo(map);
  setTimeout(() => map.invalidateSize(), 250);
}
initMap();
window.addEventListener("resize", () => map.invalidateSize());

function setStatus(message, error = false) {
  const el = $("#statusMessage");
  el.textContent = message;
  el.classList.toggle("error", error);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
}
function clearMapResults() {
  routeLayer.clearLayers();
  transitLayer.clearLayers();
  if (originMarker) map.removeLayer(originMarker);
  if (destinationMarker) map.removeLayer(destinationMarker);
  originMarker = destinationMarker = null;
}
function updateMap(data) {
  clearMapResults();
  const origin = [data.origin.lat, data.origin.lon];
  const dest = [data.destination.lat, data.destination.lon];
  originMarker = L.marker(origin).addTo(map).bindPopup(`<b>Pickup</b><br>${escapeHtml(data.origin.name)}`);
  destinationMarker = L.marker(dest).addTo(map).bindPopup(`<b>Destination</b><br>${escapeHtml(data.destination.name)}`);
  const coords = data.route.geometry.map(pair => [pair[1], pair[0]]);
  routeLayer.addData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: data.route.geometry } });
  map.fitBounds(L.latLngBounds(coords), { padding: [35, 35], maxZoom: 15 });
  const bus = data.transit.bus || [];
  const train = data.transit.train || [];
  [...bus, ...train].forEach(stop => {
    const marker = L.circleMarker([stop.lat, stop.lon], {
      radius: 5, color: stop.kind === "bus" ? "#f1c36f" : "#bba0ff",
      fillColor: stop.kind === "bus" ? "#f1c36f" : "#bba0ff", fillOpacity: .9, weight: 1
    }).bindPopup(`<b>${escapeHtml(stop.name)}</b><br>${stop.kind === "bus" ? "Nearby bus stop" : "Nearby railway station"}`);
    transitLayer.addLayer(marker);
  });
}
function mapsTransitUrl(mode) {
  const origin = $("#pickup").value.trim();
  const destination = $("#destination").value.trim();
  const travelmode = mode === "walking" ? "walking" : "transit";
  const transitmode = mode === "train" ? "&transit_mode=train" : mode === "bus" ? "&transit_mode=bus" : "";
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=${travelmode}${transitmode}`;
}
function renderOptions(data) {
  const cards = $("#routeCards");
  cards.innerHTML = "";
  data.options.forEach(option => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "route-card" + (option.recommended ? " selected" : "");
    button.dataset.mode = option.id;
    const fareText = option.id === "walking" ? "Free" : `₹${option.fare}`;
    button.innerHTML = `
      <span class="mode-icon">${option.icon}</span>
      <span><span class="mode-title">${escapeHtml(option.name)}</span>
      <span class="mode-sub">${option.distance_km} km · ${option.duration_min} min</span>
      ${option.recommended ? '<span class="recommended">BEST MATCH</span>' : ''}</span>
      <span class="fare">${fareText}<small>${option.id === "walking" ? "walking route" : "estimated fare"}</small></span>`;
    button.addEventListener("click", () => {
      selectedMode = option.id;
      document.querySelectorAll(".route-card").forEach(card => card.classList.toggle("selected", card === button));
      if (option.id === "walking") {
        window.open(mapsTransitUrl("walking"), "_blank", "noopener");
        setStatus("Opened pedestrian directions in Google Maps. Road geometry shown on this map is for driving.");
      } else {
        setStatus(`${option.name} selected. The highlighted line is the available road route; fares are estimates.`);
      }
      $("#saveRoute").disabled = false;
    });
    cards.appendChild(button);
  });
  const chosen = data.options.find(o => o.recommended) || data.options[0];
  selectedMode = chosen ? chosen.id : null;
  $("#optionCount").textContent = `${data.options.length} OPTIONS`;
  $("#routeSummary").className = "route-summary";
  $("#routeSummary").innerHTML = `<h3>${escapeHtml(data.origin.name.split(",")[0])} → ${escapeHtml(data.destination.name.split(",")[0])}</h3><div class="summary-stats"><span>↔ ${data.route.distance_km} km road distance</span><span>◷ ${data.route.duration_min} min road estimate</span></div>`;
  const preferenceText = {cheapest:"lowest estimated cost",fastest:"shortest estimated time",balanced:"best balance of estimated cost and time"}[data.preference];
  $("#recommendationText").textContent = `Recommended: ${chosen.name}, selected for ${preferenceText}. Road fares are illustrative estimates, not live operator prices.`;
  $("#saveRoute").disabled = false;
}
function renderTransit(data) {
  const bus = data.transit.bus || [];
  const train = data.transit.train || [];
  const container = $("#transitCards");
  container.innerHTML = "";
  [
    { id:"bus", icon:"🚌", name:"Bus", list:bus, label: bus.length ? `${bus.length} nearby stop(s) found` : "No nearby stop data found" },
    { id:"train", icon:"🚆", name:"Train", list:train, label: train.length ? `${train.length} nearby station(s) found` : "No nearby station data found" }
  ].forEach(item => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "transit-card";
    const nearest = item.list.slice(0, 2).map(s => s.name).join(" · ");
    button.innerHTML = `<span>${item.icon}</span><b>${item.name}</b><small>${escapeHtml(item.label)}${nearest ? `<br>${escapeHtml(nearest)}` : ""}</small>`;
    button.addEventListener("click", () => {
      window.open(mapsTransitUrl(item.id), "_blank", "noopener");
      if (item.list.length) {
        const group = L.layerGroup(item.list.map(stop => L.circleMarker([stop.lat, stop.lon], {
          radius: 7, color: item.id === "bus" ? "#f1c36f" : "#bba0ff",
          fillColor: item.id === "bus" ? "#f1c36f" : "#bba0ff", fillOpacity: .95
        }).bindPopup(escapeHtml(stop.name))).addTo(map));
        map.fitBounds(group.getBounds().extend([data.origin.lat, data.origin.lon]), { padding: [25,25] });
      }
      setStatus(`Opened ${item.name.toLowerCase()} transit directions in Google Maps. Nearby markers are not a confirmed itinerary.`);
    });
    container.appendChild(button);
  });
}
$("#routeForm").addEventListener("submit", async event => {
  event.preventDefault();
  const pickup = $("#pickup").value.trim();
  const destination = $("#destination").value.trim();
  if (!pickup || !destination) return setStatus("Please enter both pickup and destination.", true);
  if (pickup.toLowerCase() === destination.toLowerCase()) return setStatus("Pickup and destination must be different.", true);
  $("#submitButton").disabled = true;
  $("#submitButton").querySelector("span").textContent = "Finding routes…";
  setStatus("Connecting to map services and comparing available options…");
  try {
    const response = await fetch("/api/routes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pickup, destination, preference: $("#preference").value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not calculate routes.");
    lastResult = { ...data, pickup, destination };
    updateMap(data);
    renderOptions(data);
    renderTransit(data);
    setStatus(data.notice);
  } catch (error) {
    setStatus(error.message || "Unable to calculate this journey. Please retry.", true);
  } finally {
    $("#submitButton").disabled = false;
    $("#submitButton").querySelector("span").textContent = "Explore routes";
  }
});
$("#currentLocation").addEventListener("click", () => {
  if (!navigator.geolocation) return setStatus("This browser does not support location access.", true);
  setStatus("Requesting your location. Please allow location access in your browser…");
  navigator.geolocation.getCurrentPosition(
    pos => {
      $("#pickup").value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
      setStatus("Current location added as pickup. Enter a destination and explore routes.");
    },
    err => setStatus(err.code === 1 ? "Location permission was denied. Allow it in browser settings or enter a pickup manually." : "Could not get your location. Check location services and try again.", true),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
  );
});
document.querySelectorAll(".layer-button").forEach(button => {
  button.addEventListener("click", () => {
    const name = button.dataset.layer;
    if (name === currentLayer) return;
    layers[currentLayer] && map.removeLayer(window.activeBaseLayer);
    currentLayer = name;
    window.activeBaseLayer = layers[name]().addTo(map);
    document.querySelectorAll(".layer-button").forEach(b => b.classList.toggle("active", b === button));
  });
});
// Ensure the initial layer reference is tracked for reliable switching.
window.activeBaseLayer = map.eachLayer ? null : null;
const firstLayer = layers.street();
// Map starts with a street layer created in initMap; layer button switches replace all base tile layers below.
window.activeBaseLayer = null;
function replaceBaseLayer(name) {
  map.eachLayer(layer => {
    if (layer instanceof L.TileLayer) map.removeLayer(layer);
  });
  window.activeBaseLayer = layers[name]().addTo(map);
}
document.querySelectorAll(".layer-button").forEach(button => {
  button.addEventListener("click", () => {
    currentLayer = button.dataset.layer;
    replaceBaseLayer(currentLayer);
    document.querySelectorAll(".layer-button").forEach(b => b.classList.toggle("active", b === button));
  });
});
$("#fitRoute").addEventListener("click", () => {
  if (routeLayer.getLayers().length) map.fitBounds(routeLayer.getBounds(), { padding: [35,35], maxZoom: 15 });
  else map.setView([13.0827, 80.2707], 11);
});
$("#streetView").addEventListener("click", () => {
  const marker = originMarker;
  if (!marker) return setStatus("Search a route first to open Street View near the pickup.", true);
  const p = marker.getLatLng();
  window.open(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`, "_blank", "noopener");
});
$("#saveRoute").addEventListener("click", async () => {
  if (!lastResult) return;
  try {
    const response = await fetch("/api/save-route", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: `${$("#pickup").value.split(",")[0]} to ${$("#destination").value.split(",")[0]}`, pickup: $("#pickup").value, destination: $("#destination").value, mode: selectedMode || "road" })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not save journey.");
    setStatus(data.message);
  } catch (error) { setStatus(error.message, true); }
});
