"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";

const DEFAULT_CENTER = [20.5937, 78.9629];

function MapController({ center }) {
  const map = useMap();
  useEffect(() => {
    if (center) map.setView(center, Math.max(map.getZoom(), 14));
  }, [center, map]);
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

function RoadRoute({ destination, origin, onDistance, onDuration, onStatus }) {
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
          setRoute(null);
          onDistance(null);
          onStatus("Could not load the road route. The markers still show both locations.");
        }
      }
    };
    loadRoute();
    return () => controller.abort();
  }, [destination?.latitude, destination?.longitude, origin?.latitude, origin?.longitude, onDistance, onDuration, onStatus]);

  return route && <Polyline positions={route} pathOptions={{ color: "#e03932", weight: 5, opacity: 0.9 }} />;
}

export default function MapView({
  mode,
  destination,
  currentLocation,
  pendingDestination,
  rider,
  kitchen,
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
    return DEFAULT_CENTER;
  }, [mode, currentLocation?.latitude, currentLocation?.longitude, selected?.latitude, selected?.longitude, destination?.latitude, destination?.longitude, rider?.latitude, rider?.longitude, kitchen?.latitude, kitchen?.longitude]);

  return (
    <MapContainer center={center} zoom={selected || rider || destination ? 14 : 5} scrollWheelZoom className="nighters-map">
      <MapSizeObserver />
      <MapController center={center} />
      {showFullscreen && <FullscreenControl />}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {mode === "pin" && <LocationPicker onPick={onPick} />}
      {destination && (
        <CircleMarker center={[destination.latitude, destination.longitude]} radius={9} pathOptions={{ color: "#146c43", fillColor: "#2ca66f", fillOpacity: 1 }} />
      )}
      {currentLocation && (
        <CircleMarker center={[currentLocation.latitude, currentLocation.longitude]} radius={5} pathOptions={{ color: "#ffffff", weight: 2, fillColor: "#4285f4", fillOpacity: 1 }} />
      )}
      {pendingDestination && (
        <CircleMarker center={[pendingDestination.latitude, pendingDestination.longitude]} radius={10} pathOptions={{ color: "#b65a00", fillColor: "#ff8a1f", fillOpacity: 1 }} />
      )}
      {rider && (
        <CircleMarker center={[rider.latitude, rider.longitude]} radius={9} pathOptions={{ color: "#174ea6", fillColor: "#4285f4", fillOpacity: 1 }} />
      )}
      {kitchen && (
        <CircleMarker center={[kitchen.latitude, kitchen.longitude]} radius={9} pathOptions={{ color: "#c52a22", fillColor: "#e03932", fillOpacity: 1 }} />
      )}
      {(mode === "track" || mode === "pin") && <RoadRoute destination={destination} origin={rider || kitchen} onDistance={onDistance} onDuration={onDuration} onStatus={onRouteStatus} />}
    </MapContainer>
  );
}
