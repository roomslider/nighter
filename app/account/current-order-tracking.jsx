"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import DeliveryTracker, { DeliveryRiderCard } from "./delivery-tracker";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";
import styles from "./current-order-tracking.module.css";

const SHEET_TOPS = [72, 43, 16];
const ORDER_STEPS = [
  "Order placed",
  "Being prepared",
  "Ready for rider",
  "Out for delivery",
  "Delivered"
];

function currency(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function stageForStatus(status) {
  if (status === "delivered") return 4;
  if (status === "out_for_delivery" || status === "picked_up") return 3;
  if (status === "ready" || status === "ready_for_pickup") return 2;
  if (status === "accepted" || status === "preparing") return 1;
  return 0;
}

function statusMessage(status) {
  const messages = {
    placed: "Order received by Nighters",
    accepted: "Nighters is getting your order ready",
    preparing: "Your order is being prepared",
    ready: "Your order is ready for pickup",
    ready_for_pickup: "Your order is ready for pickup",
    picked_up: "Your order has been picked up",
    out_for_delivery: "Your rider is on the way",
    delivered: "Delivered to your door"
  };
  return messages[status] || getOrderUpdateCopy(status).title;
}

function progressWidth(status) {
  return `${(stageForStatus(status) / (ORDER_STEPS.length - 1)) * 100}%`;
}

export default function CurrentOrderTracking({
  order,
  session,
  authReady,
  ordersReady,
  message,
  notice
}) {
  const [sheetSnap, setSheetSnap] = useState(0);
  const [sheetDragOffset, setSheetDragOffset] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [liveTracking, setLiveTracking] = useState(null);
  const [roadDistance, setRoadDistance] = useState(null);
  const [roadSeconds, setRoadSeconds] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const dragStart = useRef(null);
  const suppressGripClick = useRef(false);
  const loading = !authReady || (session && !ordersReady);
  const canTrack = order && session && !["pending_payment", "rejected", "cancelled"].includes(order.status);
  const status = liveTracking?.status || order?.workflow_status || order?.status || "placed";
  const stage = stageForStatus(status);
  const discount = Number(order?.discount_inr || 0);
  const itemsSubtotal = Number(order?.gross_subtotal_inr ?? (Number(order?.subtotal_inr || 0) + discount));
  const createdAt = order?.created_at ? Date.parse(order.created_at) : clock;
  const elapsedMinutes = Math.floor(Math.max(0, clock - (Number.isFinite(createdAt) ? createdAt : clock)) / 60_000);
  const riderOnRoute = status === "out_for_delivery" && Boolean(liveTracking?.rider);
  const eta = status === "delivered"
    ? "Delivered"
    : riderOnRoute
      ? roadSeconds === null ? "Calculating…" : `${Math.max(1, Math.ceil(roadSeconds / 60))} min`
      : `${Math.max(1, 12 - elapsedMinutes)} min`;
  const distance = roadDistance === null
    ? riderOnRoute ? "Rider is on the way" : "Delivery updates live"
    : `${(roadDistance / 1000).toFixed(1)} km away`;
  const top = SHEET_TOPS[sheetSnap];
  const dragExpression = sheetDragOffset < 0
    ? `calc(${top}svh - ${Math.abs(sheetDragOffset)}px)`
    : `calc(${top}svh + ${sheetDragOffset}px)`;
  const mapHeight = sheetDragging ? dragExpression : `${top}svh`;

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setLiveTracking(null);
    setRoadDistance(null);
    setRoadSeconds(null);
  }, [order?.id]);

  function onGripPointerDown(event) {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const startTop = window.innerHeight * SHEET_TOPS[sheetSnap] / 100;
    dragStart.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTop
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onGripPointerMove(event) {
    const drag = dragStart.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const minTop = window.innerHeight * SHEET_TOPS[SHEET_TOPS.length - 1] / 100;
    const maxTop = window.innerHeight * SHEET_TOPS[0] / 100;
    const nextTop = Math.max(minTop, Math.min(maxTop, drag.startTop + event.clientY - drag.startY));
    setSheetDragOffset(nextTop - drag.startTop);
    if (Math.abs(event.clientY - drag.startY) > 4) setSheetDragging(true);
  }

  function onGripPointerEnd(event) {
    const drag = dragStart.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = event.clientY - drag.startY;
    const moved = Math.abs(delta) >= 6;
    if (moved && event.type === "pointerup") {
      suppressGripClick.current = true;
      window.setTimeout(() => { suppressGripClick.current = false; }, 0);
      const projectedTop = drag.startTop + delta + Math.sign(delta) * 44;
      const target = Math.max(
        window.innerHeight * SHEET_TOPS[SHEET_TOPS.length - 1] / 100,
        Math.min(window.innerHeight * SHEET_TOPS[0] / 100, projectedTop)
      );
      const nextSnap = SHEET_TOPS.reduce((closest, value, index) => {
        const distanceToSnap = Math.abs(window.innerHeight * value / 100 - target);
        const closestDistance = Math.abs(window.innerHeight * SHEET_TOPS[closest] / 100 - target);
        return distanceToSnap < closestDistance ? index : closest;
      }, 0);
      setSheetSnap(nextSnap);
    }
    dragStart.current = null;
    setSheetDragging(false);
    setSheetDragOffset(0);
  }

  function onGripClick() {
    if (suppressGripClick.current) return;
    setSheetSnap((current) => current === SHEET_TOPS.length - 1 ? 0 : current + 1);
  }

  function onGripKeyDown(event) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSheetSnap((current) => Math.max(0, current - 1));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setSheetSnap((current) => Math.min(SHEET_TOPS.length - 1, current + 1));
    }
  }

  return (
    <main
      className={`portal customerTheme customerTrackingPage ${styles.page}`}
      style={{
        "--tracking-map-height": mapHeight,
        "--tracking-map-transition": sheetDragging ? "none" : "height .32s cubic-bezier(.22, 1, .36, 1)"
      }}
    >
      {!canTrack && (
        <div className={styles.mapPlaceholder} aria-hidden="true">
          <span>Live delivery map</span>
        </div>
      )}

      <header className={styles.mapHeader}>
        <Link className={styles.mapBackLink} href="/" aria-label="Back to Nighters">‹</Link>
        <div>
          <span>ORDER TRACKING</span>
          <strong>{order?.order_number ? `ORDER ${order.order_number}` : "NIGHTERS · INDORE"}</strong>
        </div>
        <Link className={styles.mapOrderMore} href="/">Add more</Link>
      </header>

      <section
        className={`${styles.bottomSheet} ${sheetDragging ? styles.sheetDragging : ""}`}
        style={sheetDragging ? { top: dragExpression } : undefined}
      >
        <button
          type="button"
          className={styles.sheetGrip}
          aria-expanded={sheetSnap > 0}
          aria-controls="tracking-details"
          aria-label={sheetSnap === SHEET_TOPS.length - 1 ? "Collapse order details" : "Expand order details"}
          onClick={onGripClick}
          onPointerDown={onGripPointerDown}
          onPointerMove={onGripPointerMove}
          onPointerUp={onGripPointerEnd}
          onPointerCancel={onGripPointerEnd}
          onKeyDown={onGripKeyDown}
        >
          <span className={styles.sheetHandle} aria-hidden="true" />
          <span className={styles.sheetSummary}>
            <span className={styles.etaLine}>
              <strong>{canTrack ? eta : "—"}</strong>
              <small>{canTrack ? distance : "Order tracking"}</small>
            </span>
            <span className={styles.summaryStatus}>
              {canTrack ? statusMessage(status) : order ? getOrderUpdateCopy(status).title : "Swipe up for order details"}
            </span>
            <span className={styles.progressTrack} aria-hidden="true">
              <span style={{ width: progressWidth(status) }} />
            </span>
          </span>
        </button>

        {canTrack && (
          <DeliveryTracker
            orderId={order.id}
            accessToken={session.access_token}
            compact
            immersive
            showRiderCard={false}
            orderCreatedAt={order.created_at}
            onTracking={setLiveTracking}
            onDistance={setRoadDistance}
            onDuration={setRoadSeconds}
          />
        )}

        <div
          className={`${styles.sheetBody} ${sheetSnap === 0 ? styles.sheetBodyCollapsed : styles.sheetBodyScrollable}`}
          id="tracking-details"
        >
          {notice && <p className={styles.notice} role="status">{notice}</p>}

          {loading ? (
            <p className="portal-muted" role="status">Loading your order…</p>
          ) : !session ? (
            <section className={styles.infoCard}>
              <h1>Your order</h1>
              <p>Sign in to see your current order and delivery updates.</p>
              <Link className="googleLogin" href="/login?next=%2Fcurrent-order">Continue to sign in</Link>
            </section>
          ) : order ? (
            <>
              {order.status === "rejected" && order.rejection_reason && (
                <p className="portal-error">Order rejected: {order.rejection_reason}</p>
              )}

              {canTrack && (
                <ol className={styles.steps} aria-label="Order progress">
                  {ORDER_STEPS.map((step, index) => (
                    <li
                      className={index < stage ? styles.stepDone : index === stage ? styles.stepCurrent : ""}
                      key={step}
                    >
                      {step}
                    </li>
                  ))}
                </ol>
              )}

              {canTrack && liveTracking?.riderDetails && (
                <DeliveryRiderCard riderDetails={liveTracking.riderDetails} />
              )}

              {order.delivery_address && (
                <section className={styles.infoCard}>
                  <h2>Delivery address</h2>
                  <p>{order.delivery_address}</p>
                  {(order.customer_name || order.customer_phone) && (
                    <small>{[order.customer_name, order.customer_phone].filter(Boolean).join(" · ")}</small>
                  )}
                </section>
              )}

              {order.items?.length > 0 && (
                <section className={styles.infoCard}>
                  <h2>Your items ({order.items.reduce((count, item) => count + item.quantity, 0)})</h2>
                  <ul className={styles.items}>
                    {order.items.map((item, index) => (
                      <li key={`${item.menu_item_id || item.name}-${index}`}>
                        <span>{item.name}<small> × {item.quantity}</small></span>
                        <strong>{currency(item.line_total_inr ?? item.unit_price_inr * item.quantity)}</strong>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className={`${styles.infoCard} ${styles.bill}`}>
                <h2>Bill summary</h2>
                <div><span>Item total</span><strong>{currency(itemsSubtotal)}</strong></div>
                {discount > 0 && (
                  <div className={styles.discount}>
                    <span>{order.coupon_code ? `Coupon · ${order.coupon_code}` : "Discount"}</span>
                    <strong>−{currency(discount)}</strong>
                  </div>
                )}
                <div>
                  <span>Delivery fee</span>
                  <strong className={Number(order.delivery_fee_inr) === 0 ? styles.free : ""}>
                    {Number(order.delivery_fee_inr) === 0 ? "Free" : currency(order.delivery_fee_inr)}
                  </strong>
                </div>
                <div className={styles.total}>
                  <span>Total · {order.payment_method === "razorpay" ? "UPI" : "Cash on delivery"}</span>
                  <strong>{currency(order.total_inr)}</strong>
                </div>
              </section>

              <OrderChat orderId={order.id} accessToken={session.access_token} />
              {order.status === "delivered" && (
                <OrderReview orderId={order.id} accessToken={session.access_token} />
              )}
            </>
          ) : (
            <section className={styles.infoCard}>
              <h1>Your order</h1>
              <p>{message || "You have no current orders."}</p>
              <Link href="/">Continue shopping</Link>
            </section>
          )}

          {message && order && <p role="status" className="portal-muted">{message}</p>}
        </div>
      </section>
    </main>
  );
}
