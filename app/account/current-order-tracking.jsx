"use client";

import Link from "next/link";
import DeliveryTracker from "./delivery-tracker";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";
import styles from "./current-order-tracking.module.css";

function currency(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function OrderTimeline({ order }) {
  const events = [...(order.order_status_events || [])]
    .sort((left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime());

  if (!events.length) return null;

  return (
    <ol className="portal-order-timeline" aria-label={`Updates for order ${order.order_number}`}>
      {events.map((event, index) => {
        const update = getOrderUpdateCopy(event.status);
        return (
          <li key={`${event.status}-${event.created_at}-${index}`}>
            <span className="portal-order-timeline-dot" aria-hidden="true" />
            <div>
              <strong>{update.label}</strong>
              <p>{update.body}</p>
              <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function CurrentOrderTracking({
  order,
  session,
  authReady,
  ordersReady,
  message,
  notice
}) {
  const loading = !authReady || (session && !ordersReady);

  return (
    <main className={`portal ${styles.page}`}>
      <Link className={styles.backLink} href="/">← Back to Nighters</Link>
      <h1>Track your order</h1>

      {notice && <p className={`portal-card ${styles.notice}`} role="status">{notice}</p>}

      {loading ? (
        <p className="portal-muted" role="status">Loading your order…</p>
      ) : !session ? (
        <section className="portal-card">
          <p>Sign in to see your current order.</p>
          <Link className="googleLogin" href="/login?next=%2Fcurrent-order">Continue to sign in</Link>
        </section>
      ) : order ? (
        <>
          <section className={`portal-card ${styles.statusCard}`}>
            <p className={styles.orderNumber}>Order {order.order_number}</p>
            <h2>{getOrderUpdateCopy(order.status).label}</h2>
            <p className="portal-muted">{getOrderUpdateCopy(order.status).body}</p>
            {order.status === "rejected" && order.rejection_reason && (
              <p className="portal-error">Order rejected: {order.rejection_reason}</p>
            )}
          </section>

          {!["pending_payment", "rejected", "cancelled"].includes(order.status) && (
            <DeliveryTracker orderId={order.id} accessToken={session.access_token} compact />
          )}

          {order.delivery_address && (
            <section className={`portal-card ${styles.addressCard}`}>
              <h2>Delivery address</h2>
              <p>{order.delivery_address}</p>
              {(order.customer_name || order.customer_phone) && (
                <p className="portal-muted">
                  {[order.customer_name, order.customer_phone].filter(Boolean).join(" · ")}
                </p>
              )}
            </section>
          )}

          <section className={`portal-card ${styles.orderCard}`}>
            <h2>Order details</h2>
            <ul className={styles.items}>
              {(order.items || []).map((item, index) => (
                <li key={`${item.id || item.name}-${index}`}>
                  <span>{item.quantity} × {item.name}</span>
                  <strong>{currency(item.line_total_inr)}</strong>
                </li>
              ))}
            </ul>
            <div className={styles.total}>
              <span>Total · {order.payment_method === "razorpay" ? "UPI" : "Cash on delivery"}</span>
              <strong>{currency(order.total_inr)}</strong>
            </div>
          </section>

          <OrderTimeline order={order} />
          <OrderChat orderId={order.id} accessToken={session.access_token} />
          {order.status === "delivered" && (
            <OrderReview orderId={order.id} accessToken={session.access_token} />
          )}
        </>
      ) : (
        <section className="portal-card">
          <p>{message || "You have no current orders."}</p>
          <Link href="/">Continue shopping</Link>
        </section>
      )}

      {message && order && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
