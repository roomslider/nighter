"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import styles from "./delivery-map.module.css";

const MapView = dynamic(() => import("./map-view"), {
  ssr: false,
  loading: () => <div className={styles.loading}>Loading map…</div>
});

export default function DeliveryMap({
  mode,
  destination,
  currentLocation,
  pendingDestination,
  rider,
  kitchen,
  routeFromKitchen = false,
  markers,
  onPick,
  onDistance: onDistanceChange,
  onDuration,
  tracking = false,
  showFullscreen = true,
  estimated = false
}) {
  const [distance, setDistance] = useState(null);
  const [duration, setDuration] = useState(null);
  const [routeStatus, setRouteStatus] = useState("");
  const updateDistance = useCallback((value) => {
    setDistance(value);
    onDistanceChange?.(value);
  }, [onDistanceChange]);
  const updateDuration = useCallback((value) => {
    setDuration(value);
    onDuration?.(value);
  }, [onDuration]);

  return (
    <div className={`${styles.wrapper} ${tracking ? styles.trackingWrapper : ""}`}>
      <MapView
        mode={mode}
        destination={destination}
        currentLocation={currentLocation}
        pendingDestination={pendingDestination}
        rider={rider}
        kitchen={kitchen}
        routeFromKitchen={routeFromKitchen}
        markers={markers}
        estimated={estimated}
        onPick={onPick}
        onDistance={updateDistance}
        onDuration={updateDuration}
        onRouteStatus={setRouteStatus}
        showFullscreen={showFullscreen}
      />
      {mode === "pin" ? (
        <>
          <p className={styles.caption}>
            Blue marker: current location. Green marker: delivery pin. Tap the map to choose another delivery point.
          </p>
          {destination && <p className={styles.caption}>Delivery pin · {destination.latitude.toFixed(5)}, {destination.longitude.toFixed(5)}</p>}
          {distance !== null && <p className={styles.caption}>Kitchen route · {(distance / 1000).toFixed(1)} km{duration !== null ? ` · ${Math.max(1, Math.ceil(duration / 60))} min road estimate` : ""}</p>}
          {routeStatus && <p className={styles.error} role="status">{routeStatus}</p>}
        </>
      ) : (
        <>
          <div className={styles.legend}>
            {destination && <span><i className={styles.destinationDot} /> Destination</span>}
            {kitchen && <span><i className={styles.kitchenDot} /> Kitchen</span>}
            {rider && <span><i className={styles.riderDot} /> Rider</span>}
            {estimated && kitchen && <span><i className={styles.routeDot} /> Estimated route</span>}
            {distance !== null && <span className={styles.distance}>Road distance · {(distance / 1000).toFixed(1)} km</span>}
            {duration !== null && <span className={styles.distance}>Route · {Math.max(1, Math.ceil(duration / 60))} min</span>}
          </div>
          {routeStatus && <p className={styles.error} role="status">{routeStatus}</p>}
        </>
      )}
    </div>
  );
}
