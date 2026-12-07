"use client";

import { useEffect } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import styles from "./checkout.module.css";

function MapController({ center }) {
  const map = useMap();

  useEffect(() => {
    map.setView([center.latitude, center.longitude], Math.max(map.getZoom(), 15), { animate: true });
  }, [center.latitude, center.longitude, map]);

  return null;
}

function MapEvents({ onCenterChange, onDraggingChange }) {
  useMapEvents({
    dragstart() {
      onDraggingChange(true);
    },
    dragend() {
      onDraggingChange(false);
    },
    moveend(event) {
      const location = event.target.getCenter();
      onCenterChange({ latitude: location.lat, longitude: location.lng });
    }
  });

  return null;
}

export default function MapPicker({ center, onCenterChange, onDraggingChange, dragging }) {
  return (
    <div className={styles.mapFrame}>
      <MapContainer
        center={[center.latitude, center.longitude]}
        zoom={15}
        scrollWheelZoom
        className={`nighters-map ${styles.map}`}
      >
        <MapController center={center} />
        <MapEvents onCenterChange={onCenterChange} onDraggingChange={onDraggingChange} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
      </MapContainer>
      <div className={`${styles.fixedPin} ${dragging ? styles.pinRaised : ""}`} aria-hidden="true">
        {!dragging && (
          <span className={styles.pinTooltip}>
            Order will be delivered here – Move the pin to your exact location
          </span>
        )}
        <span className={styles.pinHead} />
      </div>
    </div>
  );
}
