"use client";

import { useEffect, useState } from "react";
import DeliveryMap from "../maps/delivery-map";
import styles from "./delivery-tracker.module.css";

export default function DeliveryTracker({ orderId, accessToken, compact = false }) {
  const [tracking, setTracking] = useState(null);
  const [message, setMessage] = useState("Loading live delivery location…");
  const [roadSeconds, setRoadSeconds] = useState(null);
  const [mapExpanded, setMapExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    const loadTracking = async () => {
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/tracking`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load delivery tracking.");
        if (!active) return;
        setTracking(body);
        setMessage(body.rider ? `Rider location updated ${new Date(body.rider.updatedAt).toLocaleTimeString()}.` : "Waiting for the rider’s first GPS update…");
      } catch (error) {
        if (active) setMessage(error.message);
      }
    };
    loadTracking();
    const interval = window.setInterval(loadTracking, 8000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [orderId, accessToken]);

  if (!tracking) return <p className="portal-muted" role="status">{message}</p>;
  if (!tracking.destination) {
    return <p className="portal-muted" role="status">Delivery map is not available for this order yet.</p>;
  }

  const cookingMinutes = ["placed", "accepted", "preparing"].includes(tracking.status) ? 25 : 0;
  const roadMinutes = roadSeconds ? Math.max(5, Math.ceil(roadSeconds / 60)) : null;
  const estimate = roadMinutes === null
    ? "Calculating delivery estimate…"
    : `${Math.ceil((roadMinutes + cookingMinutes) / 5) * 5}–${Math.ceil((roadMinutes + cookingMinutes + 10) / 5) * 5} min`;
  const statusLabel = (tracking.status || "placed").replaceAll("_", " ");

  return (
    <section className={`${styles.tracker} ${compact ? styles.compact : ""}`} aria-label="Live delivery tracking">
      {!compact && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
        </div>
      )}
      <div className={`${styles.mapFrame} ${mapExpanded ? styles.expanded : ""}`} id={`delivery-map-${orderId}`}>
        <DeliveryMap
          mode="track"
          tracking={compact}
          destination={tracking.destination}
          rider={tracking.rider && { latitude: tracking.rider.latitude, longitude: tracking.rider.longitude }}
          kitchen={tracking.kitchen}
          onDuration={setRoadSeconds}
        />
        {compact && (
          <button
            type="button"
            className={styles.mapToggle}
            aria-expanded={mapExpanded}
            aria-controls={`delivery-map-${orderId}`}
            onClick={() => setMapExpanded((expanded) => !expanded)}
          >
            {mapExpanded ? "Collapse map" : "Expand map"}
          </button>
        )}
      </div>
      {compact && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
        </div>
      )}
    </section>
  );
}
