"use client";

import { useEffect, useState } from "react";
import DeliveryMap from "../maps/delivery-map";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";
import styles from "./delivery-tracker.module.css";

function riderPhoneHref(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("91") ? digits : `91${digits}`;
  return `tel:+${normalized}`;
}

export default function DeliveryTracker({
  orderId,
  accessToken,
  compact = false,
  immersive = false,
  orderCreatedAt,
  showRiderCard = true,
  onTracking,
  onDistance
}) {
  const [tracking, setTracking] = useState(null);
  const [message, setMessage] = useState("Loading live delivery location…");
  const [roadSeconds, setRoadSeconds] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const [firstSeenAt] = useState(() => Date.now());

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
        onTracking?.(body);
        setMessage(body.rider ? "Live delivery location is available." : "Live delivery tracking will appear once the rider is on the way.");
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
  }, [orderId, accessToken, onTracking]);

  useEffect(() => {
    if (!immersive) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [immersive]);

  if (!tracking) {
    return immersive
      ? <div className={styles.immersiveMapLoading} role="status">{message}</div>
      : <p className="portal-muted" role="status">{message}</p>;
  }
  if (!tracking.destination) {
    return immersive
      ? <div className={styles.immersiveMapLoading} role="status">Delivery map is not available yet.</div>
      : <p className="portal-muted" role="status">Delivery map is not available for this order yet.</p>;
  }

  const orderStart = orderCreatedAt ? Date.parse(orderCreatedAt) : firstSeenAt;
  const elapsedMinutes = Math.floor(Math.max(0, clock - (Number.isFinite(orderStart) ? orderStart : firstSeenAt)) / 60_000);
  const initialMinutesRemaining = Math.max(1, 12 - elapsedMinutes);
  const riderOnRoute = tracking.status === "out_for_delivery" && Boolean(tracking.rider);
  const roadMinutes = roadSeconds !== null ? Math.max(1, Math.ceil(roadSeconds / 60)) : null;
  const estimate = riderOnRoute
    ? roadMinutes === null ? "Calculating…" : `${roadMinutes} min`
    : `${initialMinutesRemaining} min`;
  const statusLabel = getOrderUpdateCopy(tracking.status || "placed").label;

  return (
    <section className={`${styles.tracker} ${compact ? styles.compact : ""} ${immersive ? styles.immersive : ""}`} aria-label="Live delivery tracking">
      {!compact && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
        </div>
      )}
      <div className={styles.mapFrame} id={`delivery-map-${orderId}`}>
        <DeliveryMap
          mode="track"
          tracking={compact}
          showFullscreen={!immersive}
          destination={tracking.destination}
          rider={tracking.rider && { latitude: tracking.rider.latitude, longitude: tracking.rider.longitude }}
          kitchen={tracking.kitchen}
          onDistance={onDistance}
          onDuration={setRoadSeconds}
        />
      </div>
      {immersive && showRiderCard && tracking.riderDetails && (
        <DeliveryRiderCard riderDetails={tracking.riderDetails} />
      )}
      {compact && !immersive && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
        </div>
      )}
    </section>
  );
}

export function DeliveryRiderCard({ riderDetails }) {
  return (
    <div className={styles.riderCard}>
      <span className={styles.riderAvatar} aria-hidden="true">R</span>
      <div className={styles.riderIdentity}>
        <small>Your delivery rider</small>
        <strong>{riderDetails.name}</strong>
      </div>
      {riderDetails.phone ? (
        <a
          className={styles.riderCall}
          href={riderPhoneHref(riderDetails.phone)}
          aria-label={`Call ${riderDetails.name}`}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7.1 3.5 10 8.1 7.8 10c1.1 2.2 2.9 4 5.1 5.1l1.9-2.2 4.7 2.9-.5 4.7c-7.9.8-15.8-7.1-15-15l3.1-.5Z" />
          </svg>
          Call
        </a>
      ) : (
        <span className={styles.riderCallDisabled}>Calling soon</span>
      )}
    </div>
  );
}
