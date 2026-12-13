"use client";

import { useCallback, useEffect, useState } from "react";
import DeliveryMap from "../maps/delivery-map";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";
import styles from "./delivery-tracker.module.css";

function riderPhoneHref(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("91") ? digits : `91${digits}`;
  return `tel:+${normalized}`;
}

function trackingMessage(body) {
  if (body.rider) return "Live delivery location is available.";
  if (
    !["delivered", "cancelled", "rejected"].includes(body.status) &&
    body.destination &&
    body.kitchen
  ) {
    return "The dotted line shows the estimated route from the kitchen to your home. Live rider location appears when available.";
  }
  return "Live delivery tracking will appear once the rider is on the way.";
}

export default function DeliveryTracker({
  orderId,
  accessToken,
  compact = false,
  immersive = false,
  showRiderCard = true,
  onTracking,
  onDistance,
  onDuration
}) {
  const [tracking, setTracking] = useState(null);
  const [message, setMessage] = useState("Loading live delivery location…");
  const [roadSeconds, setRoadSeconds] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const updateRoadSeconds = useCallback((value) => {
    setRoadSeconds(value);
    onDuration?.(value);
  }, [onDuration]);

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
        setMessage(trackingMessage(body));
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
      ? <div className={styles.statusOnlyLoading} role="status">{message}</div>
      : <p className="portal-muted" role="status">{message}</p>;
  }
  if (!tracking.destination) {
    return immersive
      ? <div className={styles.immersiveMapLoading} role="status">Delivery map is not available yet.</div>
      : <p className="portal-muted" role="status">Delivery map is not available for this order yet.</p>;
  }

  const readyAt = tracking.estimatedReadyAt ? Date.parse(tracking.estimatedReadyAt) : NaN;
  const preparationEstimate = Number.isFinite(readyAt)
    ? `${Math.min(17, Math.max(1, Math.ceil((readyAt - clock) / 60_000)))} min`
    : tracking.status === "placed" ? "Waiting for kitchen" : "Updating…";
  const riderOnRoute = tracking.status === "out_for_delivery" && Boolean(tracking.rider);
  const roadMinutes = roadSeconds !== null ? Math.max(1, Math.ceil(roadSeconds / 60)) : null;
  const estimate = riderOnRoute
    ? roadMinutes === null ? "Calculating…" : `${roadMinutes} min`
    : preparationEstimate;
  const statusLabel = getOrderUpdateCopy(tracking.status || "placed").label;

  if (tracking.status !== "out_for_delivery") {
    const showEstimatedMap = !["delivered", "cancelled", "rejected"].includes(tracking.status) &&
      tracking.destination && tracking.kitchen;
    const showStatus = !immersive || !showEstimatedMap;
    return (
      <section className={`${styles.tracker} ${compact ? styles.compact : ""} ${immersive ? styles.immersive : ""} ${showStatus ? styles.statusOnly : ""}`} aria-label="Order status">
        {showStatus && (
          <div className={`${styles.status} ${immersive ? styles.immersiveStatus : ""}`}>
            <p role="status">{message}</p>
            <p><strong>Status: {statusLabel}</strong></p>
            {["accepted", "preparing"].includes(tracking.status) && (
              <p>Kitchen estimate · {estimate}</p>
            )}
          </div>
        )}
        {showEstimatedMap && (
          <div className={styles.mapFrame} id={`delivery-map-${orderId}`}>
            <DeliveryMap
              mode="track"
              tracking={compact}
              showFullscreen={!immersive}
              estimated
              destination={tracking.destination}
              kitchen={tracking.kitchen}
              onDistance={onDistance}
              onDuration={updateRoadSeconds}
            />
          </div>
        )}
      </section>
    );
  }

  return (
    <section className={`${styles.tracker} ${compact ? styles.compact : ""} ${immersive ? styles.immersive : ""}`} aria-label="Live delivery tracking">
      {!compact && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
          {tracking.deliveryOtp && (
            <p className={styles.deliveryOtp}>Share with rider at delivery · <strong>{tracking.deliveryOtp}</strong></p>
          )}
        </div>
      )}
      <div className={styles.mapFrame} id={`delivery-map-${orderId}`}>
        <DeliveryMap
          mode="track"
          tracking={compact}
          showFullscreen={!immersive}
          estimated={!tracking.rider}
          destination={tracking.destination}
          rider={tracking.rider && { latitude: tracking.rider.latitude, longitude: tracking.rider.longitude }}
          kitchen={tracking.kitchen}
          onDistance={onDistance}
          onDuration={updateRoadSeconds}
        />
      </div>
      {immersive && showRiderCard && tracking.riderDetails && (
        <DeliveryRiderCard riderDetails={tracking.riderDetails} />
      )}
      {compact && !immersive && (
        <div className={styles.status}>
          <p role="status">{message}</p>
          <p><strong>Status: {statusLabel}</strong> · Estimated {estimate}</p>
          {tracking.deliveryOtp && (
            <p className={styles.deliveryOtp}>Share with rider at delivery · <strong>{tracking.deliveryOtp}</strong></p>
          )}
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
