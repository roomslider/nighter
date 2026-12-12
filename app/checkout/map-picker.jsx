"use client";

import { useEffect, useMemo } from "react";
import { divIcon } from "leaflet";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import styles from "./checkout.module.css";

function MapController({ center }) {
  const map = useMap();

  useEffect(() => {
    map.setView([center.latitude, center.longitude], Math.max(map.getZoom(), 15), { animate: true });
  }, [center.latitude, center.longitude, map]);

  return null;
}

function MapEvents({ onCenterChange }) {
  useMapEvents({
    click(event) {
      onCenterChange({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    }
  });

  return null;
}

export default function MapPicker({ center, onCenterChange }) {
  const markerIcon = useMemo(() => divIcon({
    className: styles.mapMarker,
    html: '<span aria-hidden="true"></span>',
    iconSize: [34, 42],
    iconAnchor: [17, 40]
  }), []);

  return (
    <div className={styles.mapFrame}>
      <MapContainer
        center={[center.latitude, center.longitude]}
        zoom={15}
        scrollWheelZoom
        className={`nighters-map ${styles.map}`}
      >
        <MapController center={center} />
        <MapEvents onCenterChange={onCenterChange} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker
          position={[center.latitude, center.longitude]}
          icon={markerIcon}
          draggable
          eventHandlers={{
            dragend: (event) => {
              const markerPosition = event.target.getLatLng();
              onCenterChange({ latitude: markerPosition.lat, longitude: markerPosition.lng });
            }
          }}
        />
      </MapContainer>
    </div>
  );
}
