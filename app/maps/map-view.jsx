"use client";

import { useEffect, useMemo, useState } from "react";
import { divIcon } from "leaflet";
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";

const DEFAULT_CENTER = [20.5937, 78.9629];
const homeIcon = divIcon({
  className: "map-home-marker",
  html: '<span class="map-home-pin" aria-hidden="true"><span>⌂</span></span>',
  iconSize: [36, 42],
  iconAnchor: [18, 38]
});
const riderIcon = divIcon({
  className: "map-rider-marker",
  html: '<span class="map-rider-scooter" aria-hidden="true"><span>🏍️</span><i>🔥</i></span>',
  iconSize: [46, 42],
  iconAnchor: [23, 30]
});

function MapController({ center, fitPositions, fitKey }) {
  const map = useMap();
  useEffect(() => {
    if (fitPositions?.length > 1) {
      map.fitBounds(fitPositions, { padding: [40, 40], maxZoom: 14 });
    } else if (center) {
      map.setView(center, Math.max(map.getZoom(), 14));
    }
  }, [center, fitKey, fitPositions, map]);
  return null;
}

function MapSizeObserver() {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map]);

  return null;
}

function LocationPicker({ onPick }) {
  useMapEvents({
    click(event) {
      onPick({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    }
  });
  return null;
}

function FullscreenControl() {
  const map = useMap();
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const updateFullscreen = () => {
      setFullscreen(document.fullscreenElement === map.getContainer());
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, [map]);

  async function toggleFullscreen() {
    const container = map.getContainer();
    try {
      if (document.fullscreenElement === container) {
        await document.exitFullscreen();
      } else {
        await container.requestFullscreen();
      }
    } catch (error) {
      console.error("Could not expand the map:", error);
    }
  }

  return (
    <div className="map-fullscreen-control">
      <button
        type="button"
        aria-label={fullscreen ? "Exit full screen map" : "Expand map to full screen"}
        title={fullscreen ? "Exit full screen" : "Expand map"}
        onClick={(event) => {
          event.stopPropagation();
          toggleFullscreen();
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {fullscreen ? "Exit full screen" : "Expand map"}
      </button>
    </div>
  );
}

function RoadRoute({ destination, origin, onDistance, onDuration, onStatus, estimated }) {
  const [route, setRoute] = useState(null);

  useEffect(() => {
    if (!destination || !origin) {
      setRoute(null);
      onDistance(null);
      onDuration?.(null);
      onStatus("");
      return;
    }
    const controller = new AbortController();
    const loadRoute = async () => {
      try {
        onStatus("");
        onDuration?.(null);
        const url = new URL(
          `https://router.project-osrm.org/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`
        );
        url.search = new URLSearchParams({
          alternatives: "true",
          overview: "full",
          geometries: "geojson",
          steps: "false"
        }).toString();
        const response = await fetch(url, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok || result.code !== "Ok" || !result.routes?.[0]) {
          throw new Error("Road route is unavailable right now.");
        }
        const nextRoute = result.routes.reduce((shortest, candidate) =>
          candidate.distance < shortest.distance ? candidate : shortest
        );
        setRoute(nextRoute.geometry.coordinates.map(([longitude, latitude]) => [latitude, longitude]));
        onDistance(nextRoute.distance);
        onDuration?.(nextRoute.duration);
      } catch (routeError) {
        if (routeError.name !== "AbortError") {
          setRoute(estimated
            ? [[origin.latitude, origin.longitude], [destination.latitude, destination.longitude]]
            : null);
          onDistance(null);
          onStatus(estimated
            ? "Estimated kitchen-to-home path · road routing is unavailable."
            : "Could not load the road route. The markers still show both locations.");
        }
      }
    };
    loadRoute();
    return () => controller.abort();
  }, [destination?.latitude, destination?.longitude, origin?.latitude, origin?.longitude, onDistance, onDuration, onStatus, estimated]);

  return route && <Polyline positions={route} pathOptions={estimated
    ? { color: "#f4ba73", weight: 5, opacity: 0.9, dashArray: "1 8", lineCap: "round" }
    : { color: "#e03932", weight: 5, opacity: 0.9 }} />;
}

export default function MapView({
  mode,
  destination,
  currentLocation,
  pendingDestination,
  rider,
  kitchen,
  routeFromKitchen = false,
  markers = [],
  estimated = false,
  onPick,
  onDistance,
  onDuration,
  onRouteStatus,
  showFullscreen = true
}) {
  const selected = mode === "pin" ? destination : null;
  const center = useMemo(() => {
    if (mode === "pin" && currentLocation) return [currentLocation.latitude, currentLocation.longitude];
    if (selected) return [selected.latitude, selected.longitude];
    if (rider) return [rider.latitude, rider.longitude];
    if (destination) return [destination.latitude, destination.longitude];
    if (kitchen) return [kitchen.latitude, kitchen.longitude];
    if (markers.length) return [markers[0].latitude, markers[0].longitude];
    return DEFAULT_CENTER;
  }, [mode, currentLocation?.latitude, currentLocation?.longitude, selected?.latitude, selected?.longitude, destination?.latitude, destination?.longitude, rider?.latitude, rider?.longitude, kitchen?.latitude, kitchen?.longitude, markers]);
  const routeOrigin = routeFromKitchen ? kitchen : rider || kitchen;
  const fitPositions = mode === "track" && routeOrigin && destination
    ? [[routeOrigin.latitude, routeOrigin.longitude], [destination.latitude, destination.longitude]]
    : null;
  const fitKey = fitPositions?.flat().join(",") || "";

  return (
    <MapContainer center={center} zoom={selected || rider || destination ? 14 : 5} scrollWheelZoom className="nighters-map">
      <MapSizeObserver />
      <MapController center={center} fitPositions={fitPositions} fitKey={fitKey} />
      {showFullscreen && <FullscreenControl />}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {mode === "pin" && <LocationPicker onPick={onPick} />}
      {destination && (
        <Marker position={[destination.latitude, destination.longitude]} icon={homeIcon} title="Customer home" alt="Customer home" />
      )}
      {currentLocation && (
        <CircleMarker center={[currentLocation.latitude, currentLocation.longitude]} radius={5} pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#4285f4", fillOpacity: 1 }} />
      )}
      {pendingDestination && (
        <Marker position={[pendingDestination.latitude, pendingDestination.longitude]} icon={homeIcon} title="Customer home pin" alt="Customer home pin" />
      )}
      {rider && (
        <Marker position={[rider.latitude, rider.longitude]} icon={riderIcon} title="Rider location" alt="Rider location" />
      )}
      {kitchen && (
        <CircleMarker center={[kitchen.latitude, kitchen.longitude]} radius={9} pathOptions={{ color: "#c52a22", fillColor: "#e03932", fillOpacity: 1 }} />
      )}
      {markers.map((marker) => marker.type === "rider" || marker.type === "customer" ? (
        <Marker
          key={`${marker.type}-${marker.id}`}
          position={[marker.latitude, marker.longitude]}
          icon={marker.type === "rider" ? riderIcon : homeIcon}
          title={marker.label}
          alt={marker.label}
        >
          <Tooltip>{marker.label}</Tooltip>
        </Marker>
      ) : (
        <CircleMarker
          key={`${marker.type}-${marker.id}`}
          center={[marker.latitude, marker.longitude]}
          radius={marker.type === "rider" ? 9 : 6}
          pathOptions={{
            color: "#c52a22",
            fillColor: "#e03932",
            fillOpacity: 0.9
          }}
        >
          <Tooltip>{marker.label}</Tooltip>
        </CircleMarker>
      ))}
      {(mode === "track" || mode === "pin") && <RoadRoute destination={destination} origin={routeOrigin} onDistance={onDistance} onDuration={onDuration} onStatus={onRouteStatus} estimated={estimated} />}
    </MapContainer>
  );
}
