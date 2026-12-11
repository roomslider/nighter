"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import DeliveryMap from "../maps/delivery-map";
import OrderChat from "../chat/order-chat";
import StaffReviews from "../reviews/staff-reviews";
import PasswordLogin from "../auth/password-login";

const KITCHEN_NEXT = {
  accepted: "preparing",
  preparing: "ready"
};

const KITCHEN_COLUMNS = [
  { key: "new", title: "New", statuses: ["placed"] },
  { key: "preparing", title: "Preparing", statuses: ["accepted", "preparing"] },
  { key: "ready", title: "Ready", statuses: ["ready"] }
];

function coordinatesFrom(position) {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude
  };
}

function elapsedTime(createdAt, now) {
  const elapsedSeconds = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 1000));
  if (!Number.isFinite(elapsedSeconds)) return "—";
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = String(elapsedSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function pushKeyFromBase64(value) {
  const padded = `${value}${"=".repeat((4 - value.length % 4) % 4)}`;
  const bytes = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

export default function StaffPanel({ role }) {
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [orders, setOrders] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeWatchOrder, setActiveWatchOrder] = useState("");
  const [adminContactUrl, setAdminContactUrl] = useState(null);
  const [offers, setOffers] = useState([]);
  const [riderHistory, setRiderHistory] = useState([]);
  const [shiftActive, setShiftActive] = useState(false);
  const [kitchenSoundEnabled, setKitchenSoundEnabled] = useState(false);
  const [kitchenPushEnabled, setKitchenPushEnabled] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const watchIds = useRef(new Map());
  const lastPostedAt = useRef(new Map());
  const shiftWatchId = useRef(null);
  const lastPresencePostedAt = useRef(0);
  const alertAudio = useRef(null);
  const kitchenOrdersRef = useRef([]);
  const riderOffersRef = useRef([]);
  const notifiedIds = useRef(new Set());
  const isKitchen = role === "kitchen";
  const expectedRole = isKitchen ? "kitchen" : "rider";
  const orderEndpoint = isKitchen ? "/api/kitchen/orders" : "/api/rider/orders";

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Staff sign-in is not configured.");
      setAuthReady(true);
      return;
    }
    const client = createBrowserClient(url, key);
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not load the staff session.");
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => {
      listener.subscription.unsubscribe();
      for (const id of watchIds.current.values()) navigator.geolocation?.clearWatch(id);
      watchIds.current.clear();
      if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    };
  }, []);

  useEffect(() => {
    const updateInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener("beforeinstallprompt", updateInstallPrompt);
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      window.removeEventListener("beforeinstallprompt", updateInstallPrompt);
      window.clearInterval(timer);
    };
  }, []);

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
        ...options.headers
      },
      cache: "no-store"
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Request failed.");
    return body;
  }

  async function loadOrders() {
    if (session?.user.app_metadata?.role !== expectedRole) return;
    try {
      const body = await api(orderEndpoint);
      setOrders(body.orders);
      setOffers(body.offers || []);
      if (!isKitchen) {
        setAdminContactUrl(body.adminContactUrl || null);
        setRiderHistory(body.history || []);
      }
    } catch (error) {
      setMessage(error.message);
    }
  }

  function watchRiderPresence() {
    if (!navigator.geolocation || shiftWatchId.current !== null) return;
    shiftWatchId.current = navigator.geolocation.watchPosition(async (position) => {
      const now = Date.now();
      if (now - lastPresencePostedAt.current < 20000) return;
      try {
        const presence = await api("/api/rider/presence", {
          method: "POST",
          body: JSON.stringify({ online: true, ...coordinatesFrom(position) })
        });
        lastPresencePostedAt.current = Date.now();
        if (presence.dispatchWarning) setMessage(presence.dispatchWarning);
      } catch (error) {
        setMessage(`Location update failed: ${error.message}`);
      }
    }, async (error) => {
      if (shiftWatchId.current !== null) navigator.geolocation.clearWatch(shiftWatchId.current);
      shiftWatchId.current = null;
      setShiftActive(false);
      try {
        await api("/api/rider/presence", {
          method: "POST",
          body: JSON.stringify({ online: false })
        });
      } catch (presenceError) {
        setMessage(`${error.message || "Location sharing stopped."} Could not update your shift status: ${presenceError.message}`);
        return;
      }
      setMessage(error.message || "Location sharing stopped. Your shift is now offline.");
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }

  useEffect(() => {
    if (isKitchen || session?.user.app_metadata?.role !== "rider") return undefined;
    let active = true;
    api("/api/rider/presence").then((presence) => {
      if (!active) return;
      if (!presence.online) {
        setShiftActive(false);
        return;
      }
      setShiftActive(true);
      lastPresencePostedAt.current = presence.updatedAt
        ? new Date(presence.updatedAt).getTime()
        : Date.now();
      if (navigator.geolocation) watchRiderPresence();
      setMessage("Your online shift was restored. Rider availability will stay fresh while location sharing is active.");
    }).catch((error) => {
      if (active) setMessage(error.message);
    });
    return () => { active = false; };
  }, [session, isKitchen]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== expectedRole) return;
    loadOrders();
    const interval = window.setInterval(loadOrders, 8000);
    return () => window.clearInterval(interval);
  }, [session, expectedRole]);

  async function sendSignInLink(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}${isKitchen ? "/kitchen" : "/rider"}` }
      });
      setMessage(error ? error.message : "Check your email for the secure sign-in link.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    for (const id of watchIds.current.values()) navigator.geolocation?.clearWatch(id);
    watchIds.current.clear();
    setActiveWatchOrder("");
    if (!isKitchen && session?.user.app_metadata?.role === "rider") {
      try {
        await api("/api/rider/location", { method: "DELETE" });
        await api("/api/rider/presence", {
          method: "POST",
          body: JSON.stringify({ online: false })
        });
      } catch (error) {
        setMessage(error.message);
      }
    }
    if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    shiftWatchId.current = null;
    setShiftActive(false);
    const { error } = await supabase.auth.signOut();
    if (error) setMessage(error.message);
  }

  async function playAlert() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return false;
    try {
      alertAudio.current ||= new AudioContext();
      if (alertAudio.current.state === "suspended") await alertAudio.current.resume();
      const oscillator = alertAudio.current.createOscillator();
      const gain = alertAudio.current.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      const startAt = alertAudio.current.currentTime + 0.02;
      gain.gain.setValueAtTime(0.001, alertAudio.current.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.35);
      oscillator.connect(gain);
      gain.connect(alertAudio.current.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.36);
      return true;
    } catch {
      return false;
    }
  }

  async function enablePushNotifications() {
    if (!("Notification" in window)) return "This browser does not support notifications.";
    const permission = Notification.permission === "default"
      ? await Notification.requestPermission()
      : Notification.permission;
    if (permission !== "granted") return "Notifications are blocked; allow them in browser settings.";
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!publicKey || !("PushManager" in window) || !("serviceWorker" in navigator)) {
      return "Web Push is unavailable or not configured on this device.";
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
    await api("/api/staff/push-subscription", {
      method: "POST",
      body: JSON.stringify({ subscription: subscription.toJSON() })
    });
    return "Push notifications are enabled.";
  }

  async function enableKitchenAlerts() {
    setBusy(true);
    setMessage("");
    const pushPromise = enablePushNotifications();
    const soundPromise = playAlert();
    try {
      const [pushMessage, soundAvailable] = await Promise.all([pushPromise, soundPromise]);
      const pushEnabled = pushMessage === "Push notifications are enabled.";
      setKitchenPushEnabled(pushEnabled);
      setKitchenSoundEnabled(soundAvailable);
      setMessage([
        soundAvailable ? "" : "Sound is unavailable in this browser.",
        pushEnabled ? "" : pushMessage
      ].filter(Boolean).join(" "));
    } catch (error) {
      setKitchenPushEnabled(false);
      setKitchenSoundEnabled(await soundPromise);
      setMessage(error.message || "Could not enable kitchen alerts.");
    } finally {
      setBusy(false);
    }
  }

  async function startShift() {
    setBusy(true);
    setMessage("");
    const pushPromise = enablePushNotifications();
    const soundPromise = playAlert();
    let pushMessage = "";
    try {
      pushMessage = await pushPromise;
    } catch (error) {
      pushMessage = error.message || "Push notifications could not be enabled.";
    }
    const soundAvailable = await soundPromise;

    if (!navigator.geolocation) {
      setMessage("Location is unavailable; allow device location to start a rider shift.");
      setBusy(false);
      return;
    }
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0
        });
      });
      const coordinates = coordinatesFrom(position);
      const presence = await api("/api/rider/presence", {
        method: "POST",
        body: JSON.stringify({ online: true, ...coordinates })
      });
      lastPresencePostedAt.current = Date.now();
      watchRiderPresence();
      setShiftActive(true);
      setMessage([
        soundAvailable ? "" : "Sound is unavailable.",
        pushMessage,
        presence.dispatchWarning,
        "You are online and sharing fresh location."
      ].filter(Boolean).join(" "));
    } catch (error) {
      setMessage(error.message || "Could not start location sharing; allow location access and retry.");
    } finally {
      setBusy(false);
    }
  }

  async function endShift() {
    setBusy(true);
    if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    shiftWatchId.current = null;
    setShiftActive(false);
    try {
      if (!isKitchen) {
        await api("/api/rider/presence", {
          method: "POST",
          body: JSON.stringify({ online: false })
        });
        setMessage("Shift ended. Rider availability is offline.");
      }
    } catch (error) {
      setMessage(`Could not update online status: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function respondToOffer(offer, decision) {
    setBusy(true);
    try {
      await api("/api/rider/orders", {
        method: "PATCH",
        body: JSON.stringify({ offerId: offer.id, decision })
      });
      await loadOrders();
      setMessage(decision === "accept" ? "Delivery offer accepted." : "Delivery offer declined.");
    } catch (error) {
      setMessage(error.message);
      await loadOrders();
    } finally {
      setBusy(false);
    }
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  const pendingKitchenOrders = isKitchen
    ? orders.filter((order) => order.status === "placed")
    : [];
  kitchenOrdersRef.current = pendingKitchenOrders;
  riderOffersRef.current = offers;

  useEffect(() => {
    if (isKitchen
      ? !kitchenSoundEnabled || !pendingKitchenOrders.length
      : !shiftActive || !offers.length) return undefined;
    const timer = window.setInterval(() => {
      const hasAlerts = isKitchen ? kitchenOrdersRef.current.length : riderOffersRef.current.length;
      if (!document.hidden && hasAlerts) {
        void playAlert();
      }
    }, isKitchen ? 3000 : 10000);
    return () => window.clearInterval(timer);
  }, [shiftActive, isKitchen, kitchenSoundEnabled, pendingKitchenOrders.length, offers.length]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    const handleNotificationClose = (event) => {
      if (event.data?.type === "staff-notification-closed" &&
          typeof event.data.tag === "string") {
        notifiedIds.current.delete(event.data.tag);
      }
    };
    navigator.serviceWorker.addEventListener("message", handleNotificationClose);
    return () => navigator.serviceWorker.removeEventListener("message", handleNotificationClose);
  }, []);

  useEffect(() => {
    if ((isKitchen ? !kitchenSoundEnabled : !shiftActive || !offers.length) ||
        typeof Notification === "undefined" ||
        !("serviceWorker" in navigator) ||
        Notification.permission !== "granted") return undefined;
    const pending = isKitchen
      ? kitchenOrdersRef.current.map((order) => ({
          tag: `kitchen-order-${order.id}`,
          title: "New kitchen order",
          body: `Order ${order.order_number}`
        }))
      : riderOffersRef.current.map((offer) => ({
          tag: `rider-offer-${offer.id}`,
          title: "New delivery offer",
          body: `Order ${offer.order.order_number}`
        }));
    const activeIds = new Set(pending.map((item) => item.tag));
    let active = true;
    const syncNotifications = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (!active) return;
        for (const id of notifiedIds.current) {
          if (activeIds.has(id)) continue;
          notifiedIds.current.delete(id);
          const notifications = await registration.getNotifications({ tag: id });
          notifications.forEach((notification) => notification.close());
        }
        for (const item of pending) {
          if (!active || notifiedIds.current.has(item.tag)) continue;
          notifiedIds.current.add(item.tag);
          try {
            await registration.showNotification(item.title, {
              body: item.body,
              tag: item.tag,
              requireInteraction: true
            });
          } catch (error) {
            notifiedIds.current.delete(item.tag);
            console.error("Could not display a staff notification:", error.message);
            setMessage("Could not display a staff notification. Check browser notification permission.");
          }
        }
      } catch (error) {
        console.error("Could not access staff notifications:", error.message);
        setMessage("Could not display staff notifications. Check browser notification permission.");
      }
    };
    syncNotifications();
    return () => { active = false; };
  }, [shiftActive, orders, offers, isKitchen, kitchenSoundEnabled]);

  useEffect(() => {
    if (!shiftActive || !navigator.wakeLock?.request) return undefined;
    let lock;
    let active = true;
    const requestLock = () => {
      if (!active || document.visibilityState !== "visible" || lock) return;
      navigator.wakeLock.request("screen").then((nextLock) => {
        if (active) lock = nextLock;
        else nextLock.release();
        nextLock.addEventListener("release", () => {
          if (lock === nextLock) lock = null;
          requestLock();
        });
      }).catch(() => setMessage("Screen Wake Lock is unavailable; keep the screen awake during your shift."));
    };
    document.addEventListener("visibilitychange", requestLock);
    requestLock();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", requestLock);
      lock?.release();
    };
  }, [shiftActive]);

  async function updateKitchenStatus(order, status, rejectionReason = "") {
    setBusy(true);
    try {
      const body = await api("/api/kitchen/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, status, rejectionReason })
      });
      await loadOrders();
      if (body.notificationWarning) {
        setMessage(body.notificationWarning);
      } else if (status === "accepted" && body.dispatch?.status === "queued") {
        setMessage("Order accepted. It is queued and will retry automatically when a rider is online.");
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateRiderStatus(order, status) {
    setBusy(true);
    try {
      const body = await api("/api/rider/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, status })
      });
      if (status === "delivered") {
        const watchId = watchIds.current.get(order.id);
        if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
        watchIds.current.delete(order.id);
        lastPostedAt.current.delete(order.id);
        setActiveWatchOrder("");
      }
      await loadOrders();
      if (body.notificationWarning) setMessage(body.notificationWarning);
      else if (status === "delivered") setMessage("Delivery marked complete. Location sharing has stopped.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveLocation(orderId, coordinates) {
    await api("/api/rider/location", {
      method: "POST",
      body: JSON.stringify({ orderId, ...coordinates })
    });
  }

  async function startLocationSharing(order, startDelivery) {
    if (!navigator.geolocation) {
      setMessage("This device does not support GPS location sharing.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      let notificationWarning = null;
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 5000
        });
      });
      if (startDelivery) {
        const body = await api("/api/rider/orders", {
          method: "PATCH",
          body: JSON.stringify({ orderId: order.id, status: "out_for_delivery" })
        });
        notificationWarning = body.notificationWarning;
      }
      await saveLocation(order.id, coordinatesFrom(position));
      let watchId;
      watchId = navigator.geolocation.watchPosition(
        (nextPosition) => {
          const now = Date.now();
          if (now - (lastPostedAt.current.get(order.id) || 0) < 5000) return;
          lastPostedAt.current.set(order.id, now);
          saveLocation(order.id, coordinatesFrom(nextPosition)).catch((error) => setMessage(error.message));
        },
        (error) => {
          if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
          watchIds.current.delete(order.id);
          setActiveWatchOrder("");
          setMessage(error.message || "GPS location sharing stopped.");
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
      );
      watchIds.current.set(order.id, watchId);
      setActiveWatchOrder(order.id);
      setMessage(notificationWarning || "Live location sharing is on for this delivery.");
      await loadOrders();
    } catch (error) {
      setMessage(error.message || "Could not start location sharing. Allow location access and retry.");
    } finally {
      setBusy(false);
    }
  }

  const isAuthorized = session?.user.app_metadata?.role === expectedRole;
  const pageTitle = isKitchen ? "Nighters kitchen" : "nightriders";
  const riderEarnings = riderHistory.reduce((total, order) => total + (order.earning_inr || 0), 0);
  const unpaidRiderEarnings = riderHistory.reduce((total, order) =>
    total + (order.payout_status === "paid" ? 0 : order.earning_inr || 0), 0);

  return (
    <main className="portal">
      {isKitchen ? (
        <header className="portal-kitchen-header">
          <h1>{pageTitle}</h1>
          {isAuthorized && (
            <section className="portal-card kitchen-presence">
              <span>{kitchenSoundEnabled && kitchenPushEnabled ? "Alerts enabled" : "Kitchen alerts"}</span>
              {(!kitchenSoundEnabled || !kitchenPushEnabled) && (
                <button type="button" disabled={busy} onClick={enableKitchenAlerts}>
                  {busy ? "Enabling…" : "Enable alerts"}
                </button>
              )}
              <button type="button" className="rider-sign-out" onClick={signOut}>Sign out</button>
            </section>
          )}
        </header>
      ) : (
        <>
          <header className="portal-kitchen-header">
            <h1>{pageTitle}</h1>
            {isAuthorized && (
              <section className="portal-card kitchen-presence rider-presence">
                <span>{busy ? "Updating…" : shiftActive ? "Online" : "Offline"}</span>
                <button
                  type="button"
                  className="kitchen-toggle"
                  role="switch"
                  aria-checked={shiftActive}
                  aria-label={`Rider ${shiftActive ? "online" : "offline"}`}
                  disabled={busy}
                  onClick={shiftActive ? endShift : startShift}
                >
                  <span />
                </button>
                {installPrompt && <button type="button" className="rider-sign-out" onClick={installApp}>Install app</button>}
                <button type="button" className="rider-sign-out" onClick={signOut}>Sign out</button>
              </section>
            )}
          </header>
        </>
      )}
      {isKitchen && isAuthorized && pendingKitchenOrders.length > 0 && (
        <aside className="kitchen-order-alert" role="alert" aria-live="assertive">
          <strong>{pendingKitchenOrders.length === 1 ? "New order waiting" : `${pendingKitchenOrders.length} orders waiting`}</strong>
          <span>{pendingKitchenOrders[0].order_number}</span>
          <a href={`#kitchen-order-${pendingKitchenOrders[0].id}`}>Open order</a>
        </aside>
      )}
      {!authReady ? <p>Loading account…</p> : !session ? (
        <section className="portal-card">
          <p>Sign in with the email or mobile number assigned to your {expectedRole} account.</p>
          <PasswordLogin supabase={supabase} onMessage={setMessage} />
          <form className="portal-form" onSubmit={sendSignInLink}>
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Work email" aria-label="Work email" />
            <button disabled={busy || !supabase}>{busy ? "Sending…" : "Send sign-in link"}</button>
          </form>
        </section>
      ) : !isAuthorized ? (
        <section className="portal-card">
          <p>This account does not have the {expectedRole} role. Ask an admin to assign it.</p>
          <button onClick={signOut}>Sign out</button>
        </section>
      ) : (
        <>
          {!isKitchen && offers.length > 0 && (
            <section className="portal-list">
              <h2>Delivery offers</h2>
              {offers.map((offer) => (
                <article className="portal-card" key={offer.id}>
                  <h3>{offer.order.order_number} · {Math.max(0, Math.ceil((new Date(offer.expires_at).getTime() - clock) / 1000))}s left</h3>
                  <p><strong>{offer.order.customer_first_name}</strong></p>
                  <p>{offer.order.delivery_address}</p>
                  <div className="portal-form">
                    <button disabled={busy || new Date(offer.expires_at).getTime() <= clock} onClick={() => respondToOffer(offer, "accept")}>Accept offer</button>
                    <button disabled={busy} onClick={() => respondToOffer(offer, "decline")}>Decline</button>
                  </div>
                </article>
              ))}
            </section>
          )}
          {isKitchen ? (
            <section className="portal-kitchen-board" aria-label="Kitchen order board">
              {KITCHEN_COLUMNS.map((column) => {
                const columnOrders = orders.filter((order) => column.statuses.includes(order.status));
                return (
                  <section className={`portal-kitchen-column portal-kitchen-${column.key}`} key={column.key}>
                    <header className="portal-kitchen-column-header">
                      <h2>{column.title}</h2>
                      <span>{columnOrders.length}</span>
                    </header>
                    {columnOrders.length ? columnOrders.map((order) => (
                      <article
                        className="portal-card portal-kitchen-order"
                        id={`kitchen-order-${order.id}`}
                        key={order.id}
                      >
                        <div className="portal-kitchen-order-meta">
                          <h3>{order.order_number}</h3>
                          <span>{elapsedTime(order.created_at, clock)}</span>
                        </div>
                        <p><strong>{order.customer_first_name}</strong></p>
                        <p className="portal-muted">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
                        {order.notes && <p className="portal-muted">Notes: {order.notes}</p>}
                        <OrderChat orderId={order.id} accessToken={session.access_token} />
                        <p className="portal-muted">Elapsed since order placed</p>
                        <div className="portal-form">
                          {order.status === "placed" && (
                            <>
                              <button disabled={busy} onClick={() => updateKitchenStatus(order, "accepted")}>
                                {busy ? "Saving…" : "Accept order"}
                              </button>
                              <button disabled={busy} onClick={() => {
                                const reason = window.prompt("Why are you rejecting this order?");
                                if (reason?.trim()) updateKitchenStatus(order, "rejected", reason);
                                else setMessage("A rejection reason is required.");
                              }}>Reject order</button>
                            </>
                          )}
                          {KITCHEN_NEXT[order.status] && (
                            <button disabled={busy} onClick={() => updateKitchenStatus(order, KITCHEN_NEXT[order.status])}>
                              {busy ? "Saving…" : `Mark ${KITCHEN_NEXT[order.status].replaceAll("_", " ")}`}
                            </button>
                          )}
                        </div>
                      </article>
                    )) : <p className="portal-muted">No {column.title.toLowerCase()} orders.</p>}
                  </section>
                );
              })}
            </section>
          ) : (
            <section className="portal-list">
              {orders.length ? orders.map((order) => (
                <article className="portal-card" key={order.id}>
                  <h2>{order.order_number} · {order.status.replaceAll("_", " ")}</h2>
                  <p><strong>{order.customer_first_name}</strong></p>
                  <p>{order.delivery_address}</p>
                  {["picked_up", "out_for_delivery"].includes(order.status) &&
                    <OrderChat orderId={order.id} accessToken={session.access_token} />}
                  <a
                    className="portal-button-link"
                    href={adminContactUrl
                      ? `${adminContactUrl}?text=${encodeURIComponent(`Need help with order ${order.order_number}`)}`
                      : "mailto:"}
                    aria-disabled={!adminContactUrl}
                    onClick={(event) => {
                      if (!adminContactUrl) {
                        event.preventDefault();
                        setMessage("Admin WhatsApp contact is not configured.");
                      }
                    }}
                    target={adminContactUrl ? "_blank" : undefined}
                    rel={adminContactUrl ? "noopener noreferrer" : undefined}
                  >
                    Contact Admin
                  </a>
                  {order.status === "out_for_delivery" &&
                    Number.isFinite(order.delivery_latitude) &&
                    Number.isFinite(order.delivery_longitude) && (
                      <DeliveryMap
                        mode="track"
                        destination={{ latitude: order.delivery_latitude, longitude: order.delivery_longitude }}
                        rider={order.rider_location && { latitude: order.rider_location.latitude, longitude: order.rider_location.longitude }}
                      />
                    )}
                  {order.status === "ready" && (
                    <button disabled={busy} onClick={() => updateRiderStatus(order, "picked_up")}>
                      {busy ? "Saving…" : "Confirm pickup"}
                    </button>
                  )}
                  {order.status === "picked_up" && (
                    <button disabled={busy} onClick={() => startLocationSharing(order, true)}>
                      {busy ? "Starting…" : "Start delivery and share location"}
                    </button>
                  )}
                  {order.status === "out_for_delivery" && (
                    <div className="portal-form">
                      {activeWatchOrder === order.id
                        ? <span className="portal-success">Sharing live location</span>
                        : <button disabled={busy} onClick={() => startLocationSharing(order, false)}>Resume location sharing</button>}
                      <button disabled={busy} onClick={() => updateRiderStatus(order, "delivered")}>Mark delivered</button>
                    </div>
                  )}
                </article>
              )) : <p className="portal-muted">No assigned orders right now.</p>}
            </section>
          )}
          {!isKitchen && (
            <section className="portal-list">
              <h2>Earnings and delivery history</h2>
              <p className="portal-muted">Earned: ₹{riderEarnings} · Awaiting admin payout: ₹{unpaidRiderEarnings}</p>
              {riderHistory.length ? riderHistory.map((order) => (
                <article className="portal-card" key={order.id}>
                  <strong>{order.order_number}</strong>
                  <p className="portal-muted">
                    {new Date(order.created_at).toLocaleDateString()} · ₹{order.earning_inr ?? "—"} ·
                    {order.payout_status === "paid" ? " Paid" : order.earning_inr === null ? " Not tracked" : " Pending payout"}
                  </p>
                </article>
              )) : <p className="portal-muted">Delivered orders will appear here after the history migration is applied.</p>}
            </section>
          )}
          {isKitchen && <StaffReviews accessToken={session.access_token} />}
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
