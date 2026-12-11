"use client";

import Link from "next/link";
import { useState } from "react";
import DeliveryTracker from "./delivery-tracker";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import styles from "./current-order-tracking.module.css";

function currency(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

export default function CurrentOrderTracking({
  order,
  session,
  authReady,
  ordersReady,
  message,
  notice
}) {
  const [mapCollapsed, setMapCollapsed] = useState(false);
  const [sheetTouchStartY, setSheetTouchStartY] = useState(null);
  const loading = !authReady || (session && !ordersReady);
  const canTrack = order && session && !["pending_payment", "rejected", "cancelled"].includes(order.status);

  return (
    <main className={`portal customerTheme customerTrackingPage ${styles.page}`}>
      {!canTrack && (
        <div className={`${styles.mapPlaceholder} ${mapCollapsed ? styles.mapPlaceholderCollapsed : ""}`} aria-hidden="true">
          <span>Live delivery map</span>
        </div>
      )}

      <header className={styles.mapHeader}>
        <Link className={styles.mapBackLink} href="/" aria-label="Back to Nighters">‹</Link>
        <div>
          <span>ORDER TRACKING</span>
          <strong>NIGHTERS · INDORE</strong>
        </div>
        <Link className={styles.mapOrderMore} href="/">Add more</Link>
      </header>

      <section
        className={`${styles.bottomSheet} ${mapCollapsed ? styles.sheetRaised : ""}`}
        onScroll={(event) => setMapCollapsed(event.currentTarget.scrollTop > 12)}
        onTouchStart={(event) => setSheetTouchStartY(event.touches[0]?.clientY ?? null)}
        onTouchEnd={(event) => {
          if (sheetTouchStartY === null) return;
          const endY = event.changedTouches[0]?.clientY;
          if (!Number.isFinite(endY)) return;
          if (sheetTouchStartY - endY > 32) setMapCollapsed(true);
          if (endY - sheetTouchStartY > 32) setMapCollapsed(false);
        }}
      >
        <span className={styles.sheetHandle} aria-hidden="true" />
        {canTrack && (
          <DeliveryTracker
            orderId={order.id}
            accessToken={session.access_token}
            compact
            immersive
            mapCollapsed={mapCollapsed}
            orderCreatedAt={order.created_at}
          />
        )}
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
            <header className={styles.statusHeader}>
              <p className={styles.orderNumber}>ORDER {order.order_number}</p>
            </header>

            {order.status === "rejected" && order.rejection_reason && (
              <p className="portal-error">Order rejected: {order.rejection_reason}</p>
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

            <details className={`${styles.infoCard} ${styles.orderDetails}`}>
              <summary>
                <span>
                  <strong>{(order.items || []).reduce((count, item) => count + item.quantity, 0)} items</strong>
                  <small>Order details</small>
                </span>
                <span className={styles.orderDetailsChevron} aria-hidden="true">⌄</span>
              </summary>
              <ul className={styles.items}>
                {(order.items || []).map((item, index) => (
                  <li key={`${item.menu_item_id || item.name}-${index}`}>
                    <span>{item.quantity} × {item.name}</span>
                    <strong>{currency(item.line_total_inr)}</strong>
                  </li>
                ))}
              </ul>
              <div className={styles.total}>
                <span>Total · {order.payment_method === "razorpay" ? "UPI" : "Cash on delivery"}</span>
                <strong>{currency(order.total_inr)}</strong>
              </div>
            </details>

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
      </section>
    </main>
  );
}
