"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import { Capacitor } from "@capacitor/core";
import { useRouter } from "next/navigation";
import { useCart, useMenu } from "../app-providers";
import DeliveryTracker from "./delivery-tracker";
import CurrentOrderTracking from "./current-order-tracking";
import OrderNotificationsPrompt from "./order-notifications-prompt";
import OrderChat from "../chat/order-chat";
import OrderReview from "../reviews/order-review";
import { getCompactOrderTimeline, getOrderUpdateCopy } from "../../lib/order-update-copy.js";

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

function getPushSetupMessage() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "This browser does not support web push notifications. Try a supported browser on HTTPS.";
  }
  if (Notification.permission === "denied") {
    return "Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.";
  }
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
    return "Order push notifications are not configured on this website yet.";
  }
  return "";
}

export default function AccountPanel({
  view = "history",
  initialOrderId = "",
  initialNotice = ""
}) {
  const router = useRouter();
  const menu = useMenu();
  const { cart, setQuantity, toggleAddon } = useCart();
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [orders, setOrders] = useState([]);
  const [ordersReady, setOrdersReady] = useState(false);
  const [message, setMessage] = useState("");
  const [orderConfirmation, setOrderConfirmation] = useState(() => initialOrderId
    ? { orderId: initialOrderId, notice: initialNotice }
    : null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const [isNativeApp, setIsNativeApp] = useState(null);
  const itemsById = useMemo(
    () => new Map(menu.flatMap((category) => category.items).map((item) => [String(item.id), item])),
    [menu]
  );

  useEffect(() => {
    setIsNativeApp(Capacitor.isNativePlatform());
  }, []);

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
    if (isNativeApp === null) return;
    if (isNativeApp || !session?.access_token) {
      setPushEnabled(false);
      setPushMessage("");
      return;
    }
    let active = true;
    fetch("/api/customer/push-subscription", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not check order notifications.");
      if (active) {
        setPushEnabled(body.enabled);
        setPushMessage(body.enabled ? "" : getPushSetupMessage());
      }
    }).catch((error) => {
      if (active) setPushMessage(error.message || "Could not check order notifications.");
    });
    return () => { active = false; };
  }, [session?.access_token, isNativeApp]);

  const visibleOrders = orders.filter((order) => (view === "current"
    ? ACTIVE_STATUSES
    : HISTORY_STATUSES).includes(order.status));
  const isCurrent = view === "current";
  const currentOrder = orderConfirmation
    ? orders.find((order) => order.id === orderConfirmation.orderId)
    : visibleOrders[0] || orders.find((order) => order.status === "delivered" && !order.has_review);
  const confirmedOrder = orderConfirmation
    ? orders.find((order) => order.id === orderConfirmation.orderId)
    : null;

  function reorderLines(order) {
    return (order.items || []).map((line) => {
      const id = line.menu_item_id || line.id;
      const addons = Array.isArray(line.addons) ? line.addons : [];
      return {
        id: String(id || ""),
        line,
        item: itemsById.get(String(id || "")),
        cheese: addons.some((addon) => addon?.name?.toLowerCase() === "cheese"),
        paneer: addons.some((addon) => addon?.name?.toLowerCase() === "paneer")
      };
    });
  }

  function canReorder(order) {
    const items = reorderLines(order);
    if (!items.length || items.some(({ item, line, cheese, paneer }) =>
      !item || item.active === false || item.quoteOnly || !Number.isInteger(item.price) ||
      ((cheese || paneer) && !item.hasAddons) ||
      !Number.isInteger(line.quantity) || line.quantity < 1
    )) return false;
    const addedQuantities = new Map();
    for (const { id, line } of items) {
      const next = (addedQuantities.get(id) || cart[id]?.quantity || 0) + line.quantity;
      if (next > 50) return false;
      addedQuantities.set(id, next);
    }
    return true;
  }

  function reorder(order) {
    if (!canReorder(order)) return;
    for (const { id, line, cheese, paneer } of reorderLines(order)) {
      const existing = cart[id];
      setQuantity(id, (existing?.quantity || 0) + line.quantity);
      if (Boolean(existing?.cheese) !== cheese) toggleAddon(id, "cheese");
      if (Boolean(existing?.paneer) !== paneer) toggleAddon(id, "paneer");
    }
    router.push("/cart");
  }

  async function enableOrderNotifications() {
    if (isNativeApp) {
      setPushMessage("Native notifications are managed by the Nighters app.");
      return;
    }
    if (!session?.access_token) {
      setPushMessage("Sign in again to enable order notifications.");
      return;
    }
    setPushBusy(true);
    setPushMessage("");
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("This browser does not support order push notifications.");
      }
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) throw new Error("Order push notifications are not configured on this app.");
      if (Notification.permission === "denied") {
        throw new Error("Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.");
      }
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") {
        throw new Error("Allow notifications in the browser prompt to receive order updates.");
      }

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
      setPushMessage("");
    } catch (error) {
      setPushMessage(error.message || "Could not enable order notifications.");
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
        pushEnabled={pushEnabled}
        pushBusy={pushBusy}
        pushMessage={pushMessage}
        showWebPushPrompt={isNativeApp === false}
        onEnableNotifications={enableOrderNotifications}
        onOrderCancelled={(orderId) => setOrders((current) => current.map((item) =>
          item.id === orderId ? { ...item, status: "cancelled", workflow_status: "cancelled" } : item
        ))}
        message={message}
        notice={orderConfirmation?.notice}
      />
    );
  }

  return (
    <main className="portal customerTheme ordersPage">
      <header className="customerPageHeader">
        <div>
          <span className="portal-kicker">NIGHTERS · INDORE</span>
          <h1>Order history</h1>
        </div>
        <Link className="portal-homeLink" href="/">Home</Link>
      </header>
      {!session ? (
        <section className="portal-card">
          <p>Sign in to see your order history.</p>
          <Link className="googleLogin" href="/login?next=%2Faccount">Continue to sign in</Link>
        </section>
      ) : (
        <>
          {isNativeApp === false && (
            <OrderNotificationsPrompt
              enabled={pushEnabled}
              busy={pushBusy}
              onEnable={enableOrderNotifications}
              message={pushMessage}
            />
          )}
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
              <article className="portal-card portal-order-card" id={`order-${order.id}`} key={order.id}>
                <header className="portal-order-card-heading">
                  <strong>{order.order_number}</strong>
                  <span className={`portal-status-chip portal-status-${order.status}`}>
                    {getOrderUpdateCopy(order.status).label}
                  </span>
                </header>
                <p className="portal-muted portal-order-date">
                  <time dateTime={order.created_at}>{new Date(order.created_at).toLocaleString()}</time>
                </p>
                <p>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
                {order.coupon_code && <p className="portal-success">Coupon {order.coupon_code} · saved ₹{order.discount_inr}</p>}
                <strong>₹{order.total_inr}</strong>
                {canReorder(order) && (
                  <button
                    className="portal-reorder-button"
                    type="button"
                    onClick={() => reorder(order)}
                  >
                    Reorder
                  </button>
                )}
                {order.rejection_reason && <p className="portal-error">Order rejected: {order.rejection_reason}</p>}
                {order.refund_status === "pending" && <p className="portal-muted">Your refund is being reviewed and processed manually.</p>}
                {order.refund_status === "processed" && <p className="portal-success">Your refund has been issued.</p>}
                {order.refund_status === "failed" && <p className="portal-error">The refund attempt needs support follow-up.</p>}
                {!["pending_payment", "rejected", "cancelled"].includes(order.status) && (
                  <DeliveryTracker orderId={order.id} accessToken={session.access_token} />
                )}
                {order.order_status_events?.length > 0 && (
                  <ol className="portal-order-timeline" aria-label={`Updates for order ${order.order_number}`}>
                    {getCompactOrderTimeline(order.order_status_events)
                      .map(({ event, copy }, index) => {
                        return (
                          <li key={`${event.status}-${event.created_at}-${index}`}>
                            <span className="portal-order-timeline-dot" aria-hidden="true" />
                            <div>
                              <strong>{copy.label}</strong>
                              <p>{copy.body}</p>
                              {event.status === "accepted" && event.note && <p>{event.note}</p>}
                              <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time>
                            </div>
                          </li>
                        );
                      })}
                  </ol>
                )}
                <OrderChat orderId={order.id} accessToken={session.access_token} />
                {order.status === "delivered" &&
                  <OrderReview orderId={order.id} accessToken={session.access_token} items={order.items} />}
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
