"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import DeliveryTracker from "./delivery-tracker";
import CurrentOrderTracking from "./current-order-tracking";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import { getOrderUpdateCopy } from "../../lib/order-update-copy.js";

const ACTIVE_STATUSES = [
  "pending_payment",
  "placed",
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "out_for_delivery"
];
const HISTORY_STATUSES = ["delivered", "rejected", "cancelled"];

function pushKeyFromBase64(value) {
  const padded = `${value}${"=".repeat((4 - value.length % 4) % 4)}`;
  const bytes = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

export default function AccountPanel({ view = "history" }) {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [orders, setOrders] = useState([]);
  const [ordersReady, setOrdersReady] = useState(false);
  const [message, setMessage] = useState("");
  const [orderConfirmation, setOrderConfirmation] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("order");
    if (orderId) {
      setOrderConfirmation({
        orderId,
        notice: (params.get("notice") || "").slice(0, 300)
      });
    }
  }, []);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer accounts are not configured yet.");
      setAuthReady(true);
      return;
    }

    const client = createBrowserClient(url, key);
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not load your account session.");
      setSession(data.session);
      setAuthReady(true);
    }).catch((error) => {
      setMessage(error.message || "Could not load your account session.");
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      setOrders([]);
      setOrdersReady(true);
      return;
    }
    setOrdersReady(false);
    let active = true;
    const loadOrders = async () => {
      try {
        const response = await fetch("/api/orders", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load orders.");
        if (active) {
          setOrders(body.orders);
          setOrdersReady(true);
        }
      } catch (error) {
        if (active) {
          setMessage(error.message);
          setOrdersReady(true);
        }
      }
    };
    loadOrders();
    const refresh = window.setInterval(loadOrders, 30000);
    return () => { active = false; window.clearInterval(refresh); };
  }, [session]);

  useEffect(() => {
    if (view === "current" || !session?.access_token) {
      setPushEnabled(false);
      return;
    }
    let active = true;
    fetch("/api/customer/push-subscription", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not check order notifications.");
      if (active) setPushEnabled(body.enabled);
    }).catch((error) => {
      if (active) setMessage(error.message);
    });
    return () => { active = false; };
  }, [session?.access_token, view]);

  const visibleOrders = orders.filter((order) => (view === "current"
    ? ACTIVE_STATUSES
    : HISTORY_STATUSES).includes(order.status));
  const isCurrent = view === "current";
  const currentOrder = orderConfirmation
    ? orders.find((order) => order.id === orderConfirmation.orderId)
    : visibleOrders[0];

  async function enableOrderNotifications() {
    if (!session?.access_token) return;
    setPushBusy(true);
    setMessage("");
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("This browser does not support order push notifications.");
      }
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) throw new Error("Order push notifications are not configured on this app.");
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") throw new Error("Allow notifications in browser settings to receive order updates.");

      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: pushKeyFromBase64(publicKey)
        });
      }
      const response = await fetch("/api/customer/push-subscription", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
        cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not enable order notifications.");
      setPushEnabled(true);
      setMessage("Order notifications enabled on this device.");
    } catch (error) {
      setMessage(error.message || "Could not enable order notifications.");
    } finally {
      setPushBusy(false);
    }
  }

  if (isCurrent) {
    return (
      <CurrentOrderTracking
        order={currentOrder}
        session={session}
        authReady={authReady}
        ordersReady={ordersReady}
        message={message}
        notice={orderConfirmation?.notice}
      />
    );
  }

  return (
    <main className="portal">
      <Link href="/">← Back to Nighters</Link>
      <h1>{isCurrent ? "Current order" : "Order history"}</h1>
      {!session ? (
        <section className="portal-card">
          <p>Sign in to see your {isCurrent ? "current order" : "order history"}.</p>
          <Link className="googleLogin" href={`/login?next=${isCurrent ? "%2Fcurrent-order" : "%2Faccount"}`}>Continue to sign in</Link>
        </section>
      ) : (
        <>
          <section className="portal-card portal-row">
            <div>
              <strong>Order notifications</strong>
              <p className="portal-muted">Get alerts when your order is placed, being prepared, a rider is assigned, and delivery is complete.</p>
            </div>
            <button disabled={pushBusy || pushEnabled} onClick={enableOrderNotifications}>
              {pushBusy ? "Enabling…" : pushEnabled ? "Enabled on this device" : "Enable notifications"}
            </button>
          </section>
          {confirmedOrder && (
            <section className="portal-card" role="status">
              <h2>Order received!</h2>
              <p>{confirmedOrder.order_number} · {getOrderUpdateCopy(confirmedOrder.status).label}</p>
              <p>Your current order and delivery tracking are below.</p>
              {orderConfirmation.notice && <p className="portal-muted">{orderConfirmation.notice}</p>}
              <a href={`#order-${confirmedOrder.id}`}>View order tracking</a>
            </section>
          )}
          <section className="portal-list">
            {visibleOrders.length ? visibleOrders.map((order) => (
              <article className="portal-card" id={`order-${order.id}`} key={order.id}>
                <strong>{order.order_number}</strong>
                <p className="portal-muted">{new Date(order.created_at).toLocaleString()} · {getOrderUpdateCopy(order.status).label}</p>
                <p>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
                {order.coupon_code && <p className="portal-success">Coupon {order.coupon_code} · saved ₹{order.discount_inr}</p>}
                <strong>₹{order.total_inr}</strong>
                {order.rejection_reason && <p className="portal-error">Order rejected: {order.rejection_reason}</p>}
                {order.refund_status === "pending" && <p className="portal-muted">Your refund is being reviewed and processed manually.</p>}
                {order.refund_status === "processed" && <p className="portal-success">Your refund has been issued.</p>}
                {order.refund_status === "failed" && <p className="portal-error">The refund attempt needs support follow-up.</p>}
                {!["pending_payment", "rejected", "cancelled"].includes(order.status) && (
                  <DeliveryTracker orderId={order.id} accessToken={session.access_token} />
                )}
                {order.order_status_events?.length > 0 && (
                  <ol className="portal-order-timeline" aria-label={`Updates for order ${order.order_number}`}>
                    {[...order.order_status_events]
                      .sort((left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime())
                      .map((event, index) => {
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
                )}
                <OrderChat orderId={order.id} accessToken={session.access_token} />
                {order.status === "delivered" &&
                  <OrderReview orderId={order.id} accessToken={session.access_token} />}
              </article>
            )) : (
              <p className="portal-muted">
                {isCurrent ? "You have no current orders." : "No order history found for this account yet."}
              </p>
            )}
          </section>
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
