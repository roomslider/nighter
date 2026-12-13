"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import DeliveryTracker, { DeliveryRiderCard } from "./delivery-tracker";
import OrderNotificationsPrompt from "./order-notifications-prompt";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";
import styles from "./current-order-tracking.module.css";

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
  pushEnabled,
  pushBusy,
  pushMessage,
  showWebPushPrompt,
  onEnableNotifications,
  onOrderCancelled,
  message,
  notice
}) {
  const router = useRouter();
  const [liveTracking, setLiveTracking] = useState(null);
  const [roadDistance, setRoadDistance] = useState(null);
  const [roadSeconds, setRoadSeconds] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelMessage, setCancelMessage] = useState("");
  const loading = !authReady || (session && !ordersReady);
  const canTrack = order && session && !["pending_payment", "rejected", "cancelled"].includes(order.status);
  const status = liveTracking?.status || order?.workflow_status || order?.status || "placed";
  const stage = stageForStatus(status);
  const discount = Number(order?.discount_inr || 0);
  const itemsSubtotal = Number(order?.gross_subtotal_inr ?? (Number(order?.subtotal_inr || 0) + discount));
  const riderOnRoute = status === "out_for_delivery" && Boolean(liveTracking?.rider);
  const readyAt = Date.parse(liveTracking?.estimatedReadyAt || order?.estimated_ready_at || "");
  const kitchenEta = Number.isFinite(readyAt)
    ? `${Math.min(17, Math.max(1, Math.ceil((readyAt - clock) / 60_000)))} min`
    : status === "placed" ? "Waiting for kitchen" : "Preparing";
  const eta = status === "delivered"
    ? "Delivered"
    : riderOnRoute
      ? roadSeconds === null ? "Calculating…" : `${Math.max(1, Math.ceil(roadSeconds / 60))} min`
      : kitchenEta;
  const distance = roadDistance === null
    ? riderOnRoute ? "Rider is on the way" : "Delivery updates live"
    : `${(roadDistance / 1000).toFixed(1)} km away`;
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setLiveTracking(null);
    setRoadDistance(null);
    setRoadSeconds(null);
  }, [order?.id]);

  async function cancelOrder() {
    if (!order?.id || !session?.access_token || cancelBusy ||
        !window.confirm("Cancel this order before the kitchen accepts it?")) return;
    setCancelBusy(true);
    setCancelMessage("");
    try {
      const response = await fetch("/api/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ action: "cancel", orderId: order.id })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not cancel this order.");
      onOrderCancelled?.(order.id);
      setCancelMessage("Your order was cancelled.");
    } catch (error) {
      setCancelMessage(error.message || "Could not cancel this order.");
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <main className={`portal customerTheme customerTrackingPage ${styles.page}`}>
      {!canTrack && (
        <div className={styles.mapPlaceholder} aria-hidden="true">
          <span>Live delivery map</span>
        </div>
      )}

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

      <header className={styles.mapHeader}>
        <Link className={styles.mapBackLink} href="/" aria-label="Back to Nighters">‹</Link>
        <div>
          <span>ORDER TRACKING</span>
          <strong>{order?.order_number ? `ORDER ${order.order_number}` : "NIGHTERS · INDORE"}</strong>
        </div>
        <Link className={styles.mapOrderMore} href="/">Add more</Link>
      </header>

      <section className={styles.orderPanel} aria-labelledby="current-order-details-title">
        <div className={styles.orderSummary}>
            <span className={styles.etaLine}>
              <strong>{canTrack ? eta : "—"}</strong>
              <small>{canTrack ? distance : "Order tracking"}</small>
            </span>
          <span className={styles.summaryStatus}>
            {canTrack ? statusMessage(status) : order ? getOrderUpdateCopy(status).title : "Order details below"}
          </span>
          <span className={styles.progressTrack} aria-hidden="true">
            <span style={{ width: progressWidth(status) }} />
          </span>
        </div>

        <div
          className={`${styles.sheetBody} ${styles.detailsBody}`}
          id="tracking-details"
        >
          <h1 className={styles.detailsTitle} id="current-order-details-title">Your order</h1>
          {notice && <p className={styles.notice} role="status">{notice}</p>}

          {loading ? (
            <p className="portal-muted" role="status">Loading your order…</p>
          ) : !session ? (
            <section className={styles.infoCard}>
              <p>Sign in to see your current order and delivery updates.</p>
              <Link className="googleLogin" href="/login?next=%2Fcurrent-order">Continue to sign in</Link>
            </section>
          ) : order ? (
            <>
              {showWebPushPrompt && (
                <OrderNotificationsPrompt
                  enabled={pushEnabled}
                  busy={pushBusy}
                  onEnable={onEnableNotifications}
                  message={pushMessage}
                />
              )}
              {order.status === "rejected" && order.rejection_reason && (
                <p className="portal-error">Order rejected: {order.rejection_reason}</p>
              )}
              {status === "placed" && (
                <button type="button" className="portal-cancel-order" disabled={cancelBusy} onClick={cancelOrder}>
                  {cancelBusy ? "Cancelling…" : "Cancel order"}
                </button>
              )}
              {cancelMessage && <p role="status" className="portal-muted">{cancelMessage}</p>}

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

              {status === "delivered" && (
                <OrderReview
                  orderId={order.id}
                  accessToken={session.access_token}
                  items={order.items}
                  onFinish={() => router.replace("/")}
                />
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
                <div className={styles.total}>
                  <span>Total · {order.payment_method === "razorpay" ? "UPI" : "Cash on delivery"}</span>
                  <strong>{currency(order.total_inr)}</strong>
                </div>
              </section>

              <OrderChat orderId={order.id} accessToken={session.access_token} />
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
