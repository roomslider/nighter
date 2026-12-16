"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { NativeStaff } from "../../lib/native-staff-plugin.js";
import DeliveryMap from "../maps/delivery-map";
import StaffReviews from "../reviews/staff-reviews";
import PasswordLogin from "../auth/password-login";
import toggleStyles from "./pixel-toggle.module.css";
import riderStyles from "./rider-panel.module.css";

const KITCHEN_NEXT = {
  accepted: "preparing",
  preparing: "ready"
};
const KITCHEN_REJECTION_REASONS = ["Item unavailable", "Kitchen at capacity", "Restaurant closing soon"];
const RIDER_REJECTION_REASONS = ["Too far", "Vehicle issue", "Already handling deliveries"];
const KITCHEN_COLUMNS = [
  { key: "new", title: "New", statuses: ["placed"] },
  { key: "preparing", title: "Preparing", statuses: ["accepted", "preparing"] },
  { key: "ready", title: "Ready", statuses: ["ready"] }
];

function kitchenOrderLabel(order) {
  return order?.customer_phone_masked
    ? `Customer ${order.customer_phone_masked}`
    : `Order ${order?.order_number || ""}`;
}

function KitchenOrderItems({ items }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  return (
    <ul className="kitchen-order-items" aria-label="Order items">
      {items.map((item, index) => (
        <li className="kitchen-order-item" key={`${item.menu_item_id || item.name}-${index}`}>
          <span>{item.name}</span>
          <strong>× {item.quantity}</strong>
        </li>
      ))}
    </ul>
  );
}

function distanceMeters(first, second) {
  if (!first || !second) return Infinity;
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLatitude = radians(second.latitude - first.latitude);
  const dLongitude = radians(second.longitude - first.longitude);
  const value = Math.sin(dLatitude / 2) ** 2 +
    Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) *
    Math.sin(dLongitude / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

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
  const [orders, setOrders] = useState([]);
  const [managedRiders, setManagedRiders] = useState([]);
  const [daily, setDaily] = useState({ salesInr: 0, netEarningsInr: 0 });
  const [adminPreview, setAdminPreview] = useState(false);
  const [kitchenTab, setKitchenTab] = useState("orders");
  const [cookAppMode, setCookAppMode] = useState(false);
  const [nightRiderMode, setNightRiderMode] = useState(false);
  const [prepMinutes, setPrepMinutes] = useState("10");
  const [nativeAlertId, setNativeAlertId] = useState("");
  const [nativeAlertRejectionReason, setNativeAlertRejectionReason] = useState(
    role === "kitchen" ? "Item unavailable" : "Already handling deliveries"
  );
  const [kitchenRejectionReasons, setKitchenRejectionReasons] = useState({});
  const [riderRejectionReasons, setRiderRejectionReasons] = useState({});
  const [deliveryInputs, setDeliveryInputs] = useState({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeWatchOrder, setActiveWatchOrder] = useState("");
  const [offers, setOffers] = useState([]);
  const [riderHistory, setRiderHistory] = useState([]);
  const [shiftActive, setShiftActive] = useState(false);
  const [kitchenSoundEnabled, setKitchenSoundEnabled] = useState(false);
  const [kitchenPushEnabled, setKitchenPushEnabled] = useState(false);
  const [riderPushEnabled, setRiderPushEnabled] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [nativePermissions, setNativePermissions] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const watchIds = useRef(new Map());
  const lastPostedAt = useRef(new Map());
  const shiftWatchId = useRef(null);
  const lastPresencePostedAt = useRef(0);
  const alertAudio = useRef(null);
  const nativeLocationActive = useRef(false);
  const lastKnownCoordinates = useRef(null);
  const kitchenOrdersRef = useRef([]);
  const riderAppSessionId = useRef("");
  const lastRiderHeartbeatAt = useRef(0);
  const riderOffersRef = useRef([]);
  const notifiedIds = useRef(new Set());
  const handledNativeActions = useRef(new Set());
  const shiftActionVersion = useRef(0);
  const isNativeApp = Capacitor.isNativePlatform();
  const isKitchen = role === "kitchen";
  const riderLocationPermissionsReady = !isNativeApp ||
    (nativePermissions?.locationWhenInUse === true && nativePermissions?.locationAlways === true);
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
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    let active = true;
    const initializeSession = async () => {
      try {
        if (isNativeApp && isKitchen) {
          await NativeStaff.pauseKitchenMonitor();
          const nativeSession = await NativeStaff.getKitchenSession();
          if (nativeSession.access_token && nativeSession.refresh_token) {
            const { data, error } = await client.auth.setSession({
              access_token: nativeSession.access_token,
              refresh_token: nativeSession.refresh_token
            });
            if (error) throw error;
            if (active) setSession(data.session);
            return;
          }
        }
        const { data, error } = await client.auth.getSession();
        if (error) setMessage("Could not load the staff session.");
        if (active) setSession(data.session);
      } catch (error) {
        if (active) {
          setMessage(`Could not restore the kitchen session: ${error.message}`);
          const { data } = await client.auth.getSession();
          setSession(data.session);
        }
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void initializeSession();
    return () => {
      active = false;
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

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("adminView") === "1";
    setAdminPreview(requested && session?.user.app_metadata?.role === "admin");
  }, [session]);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("cookApp") === "1";
    setCookAppMode(isNativeApp && isKitchen && requested);
  }, [isNativeApp, isKitchen]);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("nightRider") === "1";
    setNightRiderMode(isNativeApp && role === "rider" && requested);
  }, [isNativeApp, role]);

  useEffect(() => {
    if (!isNativeApp) return;
    const params = new URLSearchParams(window.location.search);
    setNativeAlertId(params.get(isKitchen ? "alertOrderId" : "alertOfferId") || "");
  }, [isNativeApp, isKitchen]);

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

  async function refreshNativePermissions() {
    if (!isNativeApp) return;
    try {
      setNativePermissions(await NativeStaff.getPermissionStatus());
    } catch (error) {
      setMessage(`Could not check Android permissions: ${error.message}`);
    }
  }

  async function openNativeSetting(setting) {
    try {
      await NativeStaff.openSetting({ setting });
    } catch (error) {
      setMessage(`Could not open Android settings: ${error.message}`);
    }
  }

  async function requestRiderLocationPermission() {
    try {
      await NativeStaff.requestLocationPermission();
    } catch (error) {
      setMessage(error.message || "Could not request rider location permission.");
      await openNativeSetting("location");
    }
    await refreshNativePermissions();
  }

  async function enableNativeNotifications() {
    setBusy(true);
    try {
      const message = await enablePushNotifications();
      setMessage(message);
    } catch (error) {
      setMessage(error.message || "Could not enable native notifications.");
    } finally {
      await refreshNativePermissions();
      setBusy(false);
    }
  }

  async function syncNativeFcmToken() {
    const { token } = await NativeStaff.getFcmToken();
    if (typeof token !== "string" || token.length < 20) {
      throw new Error("Firebase did not return a registration token.");
    }
    await api("/api/staff/fcm-token", {
      method: "POST",
      body: JSON.stringify({ token })
    });
  }

  async function startNativeRiderTracking(coordinates) {
    const nativeSession = await api("/api/rider/native-session", {
      method: "POST",
      body: JSON.stringify({})
    });
    await NativeStaff.startRiderLocation({
      role: "rider",
      sessionToken: nativeSession.token,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude
    });
    nativeLocationActive.current = true;
    if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    shiftWatchId.current = null;
  }

  async function resumeNativeRiderTracking() {
    if (!isNativeApp || isKitchen || !shiftActive) return;
    try {
      const presence = await api("/api/rider/presence");
      if (!presence.online) {
        nativeLocationActive.current = false;
        await NativeStaff.stopRiderLocation().catch(() => {});
        setShiftActive(false);
        setMessage("The rider shift is offline. Start a new shift to resume tracking.");
        return;
      }
      const coordinates = presence.location || lastKnownCoordinates.current;
      if (!coordinates) return;
      lastKnownCoordinates.current = coordinates;
      await startNativeRiderTracking(coordinates);
    } catch (error) {
      nativeLocationActive.current = false;
      if (navigator.geolocation && shiftWatchId.current === null) watchRiderPresence();
      setMessage(`Background location could not resume: ${error.message}`);
    }
  }

  async function handleNativeOfferAction(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.protocol !== "nighters:") return;
    const isRiderAction = parsed.hostname === "rider-offer";
    const isKitchenAction = parsed.hostname === "kitchen-order";
    const offerId = parsed.searchParams.get("offerId");
    const orderId = parsed.searchParams.get("orderId");
    const decision = parsed.searchParams.get("decision");
    const validAction = isRiderAction
      ? Boolean(offerId) && ["accept", "decline"].includes(decision)
      : isKitchenAction && Boolean(orderId) && ["accept", "reject"].includes(decision);
    const actionId = `${parsed.hostname}:${offerId || orderId}:${decision}`;
    if (!validAction || handledNativeActions.current.has(actionId)) return;
    handledNativeActions.current.add(actionId);
    try {
      if (isRiderAction) {
        await api("/api/rider/orders", {
          method: "PATCH",
          body: JSON.stringify({
            offerId,
            decision,
            ...(decision === "decline" ? { rejectionReason: "Already handling deliveries" } : {})
          })
        });
      } else {
        await api("/api/kitchen/orders", {
          method: "PATCH",
          body: JSON.stringify({
            orderId,
            status: decision === "accept" ? "accepted" : "rejected",
            ...(decision === "accept"
              ? { prepMinutes: 10 }
              : { rejectionReason: parsed.searchParams.get("rejectionReason") || "Item unavailable" })
          })
        });
      }
      await NativeStaff.stopAlert();
      setNativeAlertId("");
      setMessage(isRiderAction
        ? decision === "accept" ? "Delivery offer accepted." : "Delivery offer declined."
        : decision === "accept" ? "Kitchen order accepted." : "Kitchen order rejected.");
      await loadOrders();
    } catch (error) {
      handledNativeActions.current.delete(actionId);
      setMessage(error.message || "Could not respond to the staff order alert.");
    }
  }

  useEffect(() => {
    if (!isNativeApp || !session || session.user.app_metadata?.role !== expectedRole) return undefined;
    let active = true;
    const listeners = [];
    const refresh = () => {
      if (!active) return;
      void refreshNativePermissions();
    };
    void refreshNativePermissions();
    App.addListener("appStateChange", ({ isActive }) => {
      if (!isActive) return;
      refresh();
      if (expectedRole === "rider" && shiftActive) void resumeNativeRiderTracking();
    }).then((registered) => {
      if (active) listeners.push(registered);
      else void registered.remove();
    });
    void NativeStaff.getPendingOfferAction().then((pending) => {
      if (active && pending?.url) return handleNativeOfferAction(pending.url);
      return undefined;
    }).catch(() => {});
    void App.getLaunchUrl().then((launch) => {
      if (active && launch?.url) return handleNativeOfferAction(launch.url);
      return undefined;
    }).catch(() => {});
    App.addListener("appUrlOpen", ({ url }) => {
      if (active) void handleNativeOfferAction(url);
    }).then((registered) => {
      if (active) listeners.push(registered);
      else void registered.remove();
    });
    return () => {
      active = false;
      listeners.forEach((registered) => void registered.remove());
    };
  }, [isNativeApp, session, expectedRole, shiftActive]);

  useEffect(() => {
    if (!authReady || !isNativeApp || !session || session.user.app_metadata?.role !== expectedRole ||
        nativePermissions?.notificationsEnabled !== true) return undefined;
    let active = true;
    void syncNativeFcmToken().then(() => {
      if (active && cookAppMode && isKitchen) {
        setKitchenPushEnabled(true);
        setKitchenSoundEnabled(true);
      }
      if (active && !isKitchen) setRiderPushEnabled(true);
    }).catch((error) => {
      if (active) setMessage(`Native push is not registered: ${error.message}`);
    });
    return () => { active = false; };
  }, [authReady, isNativeApp, session, expectedRole, nativePermissions?.notificationsEnabled, cookAppMode, isKitchen]);

  useEffect(() => {
    if (!isNativeApp || !isKitchen || !authReady || !nativePermissions) return;
    if (session?.user.app_metadata?.role === "kitchen" &&
        session.access_token && session.refresh_token &&
        nativePermissions.overlayAllowed === true) {
      void NativeStaff.startKitchenMonitor({
        role: "kitchen",
        accessToken: session.access_token,
        refreshToken: session.refresh_token
      }).catch((error) => {
        setMessage(`Kitchen order bubble could not start: ${error.message}`);
      });
    } else if (!session) {
      void NativeStaff.stopKitchenMonitor().catch((error) => {
        setMessage(`Kitchen order bubble could not stop: ${error.message}`);
      });
    }
  }, [
    isNativeApp,
    isKitchen,
    authReady,
    nativePermissions,
    session?.user.app_metadata?.role,
    session?.access_token,
    session?.refresh_token
  ]);

  useEffect(() => {
    if (!isNativeApp || isKitchen || !shiftActive ||
        session?.user.app_metadata?.role !== "rider") return undefined;
    let active = true;
    const renewSession = async () => {
      try {
        const result = await api("/api/rider/native-session", {
          method: "POST",
          body: JSON.stringify({})
        });
        if (active) await NativeStaff.updateRiderSession({ role: "rider", sessionToken: result.token });
      } catch (error) {
        if (active) setMessage(`Background location session could not be refreshed: ${error.message}`);
      }
    };
    void renewSession();
    const interval = window.setInterval(renewSession, 30 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [isNativeApp, isKitchen, shiftActive, session?.access_token]);

  async function loadOrders() {
    if (session?.user.app_metadata?.role !== expectedRole &&
        !(adminPreview && session?.user.app_metadata?.role === "admin")) return false;
    try {
      if (adminPreview) {
        const [body, staffBody] = await Promise.all([
          api("/api/admin/orders?status=active"),
          api("/api/admin/staff")
        ]);
        setOrders(body.orders.map((order) => ({
          ...order,
          customer_first_name: order.customer_name?.trim().split(/\s+/)[0] || "",
          notes: order.delivery_notes,
          estimated_ready_at: order.estimated_ready_at
        })));
        setManagedRiders(staffBody.staff.filter((member) => member.role === "rider"));
        setOffers([]);
        return true;
      }
      if (!isKitchen && session?.user.app_metadata?.role === "rider" &&
          Date.now() - lastRiderHeartbeatAt.current >= 20_000) {
        try {
          if (!riderAppSessionId.current) riderAppSessionId.current = crypto.randomUUID();
          await api("/api/rider/session", {
            method: "POST",
            body: JSON.stringify({ sessionId: riderAppSessionId.current })
          });
          lastRiderHeartbeatAt.current = Date.now();
        } catch (heartbeatError) {
          setMessage(`Rider availability refresh failed: ${heartbeatError.message}`);
        }
      }
      const body = await api(orderEndpoint);
      setOrders(body.orders);
      setOffers(body.offers || []);
      if (!isKitchen) {
        setRiderHistory(body.history || []);
      }
      if (isKitchen) setDaily(body.daily || { salesInr: 0, netEarningsInr: 0 });
      return true;
    } catch (error) {
      setMessage(error.message);
      return false;
    }
  }

  function watchRiderPresence() {
    if (isNativeApp && nativeLocationActive.current) return;
    if (!navigator.geolocation || shiftWatchId.current !== null) return;
    shiftWatchId.current = navigator.geolocation.watchPosition(async (position) => {
      lastKnownCoordinates.current = coordinatesFrom(position);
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
      nativeLocationActive.current = false;
      setShiftActive(false);
      if (isNativeApp && !isKitchen) {
        try {
          await NativeStaff.stopRiderLocation();
        } catch (error) {
          setMessage(`Could not stop background location: ${error.message}`);
        }
      }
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
    if (!riderLocationPermissionsReady) return undefined;
    let active = true;
    const requestVersion = shiftActionVersion.current;
    api("/api/rider/presence").then(async (presence) => {
      if (!active || requestVersion !== shiftActionVersion.current) return;
      if (!presence.online) {
        setShiftActive(false);
        void startShift({ enableAlerts: false });
        return;
      }
      setShiftActive(true);
      lastPresencePostedAt.current = presence.updatedAt
        ? new Date(presence.updatedAt).getTime()
        : Date.now();
      let nativeLocationMessage = "";
      if (isNativeApp && presence.location) {
        try {
          if (!active || requestVersion !== shiftActionVersion.current) return;
          lastKnownCoordinates.current = presence.location;
          await startNativeRiderTracking(presence.location);
          if (!active || requestVersion !== shiftActionVersion.current) return;
        } catch (error) {
          nativeLocationMessage = `Background location was not restored: ${error.message}`;
        }
      }
      if (!active || requestVersion !== shiftActionVersion.current) return;
      if (navigator.geolocation && !nativeLocationActive.current) watchRiderPresence();
      setMessage(nativeLocationMessage || "Your shift was restored. Location sharing is active.");
    }).catch((error) => {
      if (active && requestVersion === shiftActionVersion.current) setMessage(error.message);
    });
    return () => { active = false; };
  }, [session, isKitchen, riderLocationPermissionsReady]);

  useEffect(() => {
    if (!authReady || (session?.user.app_metadata?.role !== expectedRole &&
        !(adminPreview && session?.user.app_metadata?.role === "admin"))) return;
    loadOrders();
    const interval = window.setInterval(loadOrders, 8000);
    return () => window.clearInterval(interval);
  }, [authReady, session, expectedRole, adminPreview]);

  async function signOut() {
    for (const id of watchIds.current.values()) navigator.geolocation?.clearWatch(id);
    watchIds.current.clear();
    setActiveWatchOrder("");
    if (isNativeApp && session?.user.app_metadata?.role === "kitchen") {
      try {
        await NativeStaff.stopKitchenMonitor();
      } catch (error) {
        setMessage(`Could not stop the kitchen order bubble: ${error.message}`);
      }
    }
    if (!isKitchen && session?.user.app_metadata?.role === "rider") {
      try {
        if (riderAppSessionId.current) {
          await api("/api/rider/session", {
            method: "DELETE",
            body: JSON.stringify({ sessionId: riderAppSessionId.current })
          });
          riderAppSessionId.current = "";
        }
        await api("/api/rider/location", { method: "DELETE" });
        await api("/api/rider/presence", {
          method: "POST",
          body: JSON.stringify({ online: false })
        });
      } catch (error) {
        setMessage(error.message);
      }
      riderAppSessionId.current = "";
      lastRiderHeartbeatAt.current = 0;
    }
    if (isNativeApp && session?.user.app_metadata?.role === "rider") {
      try {
        await NativeStaff.stopRiderLocation();
      } catch (error) {
        setMessage(`Could not stop background location: ${error.message}`);
      }
    }
    if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    shiftWatchId.current = null;
    nativeLocationActive.current = false;
    setShiftActive(false);
    if (isNativeApp && session?.user.app_metadata?.role === expectedRole) {
      try {
        const { token } = await NativeStaff.getFcmToken();
        await api("/api/staff/fcm-token", {
          method: "DELETE",
          body: JSON.stringify({ token })
        });
      } catch {
        // The FCM token is unlinked at the next successful sign-in if this request fails.
      }
    }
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
    if (isNativeApp) {
      const permissions = await PushNotifications.requestPermissions();
      if (permissions.receive !== "granted") {
        await refreshNativePermissions();
        return "Notifications are blocked; allow them in Android app settings.";
      }
      await PushNotifications.register();
      await refreshNativePermissions();
      try {
        await syncNativeFcmToken();
      } catch (error) {
        console.error("Could not register the native FCM token.", error);
        return `Notifications are enabled, but Firebase registration failed: ${error.message}`;
      }
      return "Native notifications are enabled.";
    }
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
      const pushEnabled = ["Push notifications are enabled.", "Native notifications are enabled."]
        .includes(pushMessage);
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

  async function enableRiderAlerts() {
    setBusy(true);
    try {
      const pushMessage = await enablePushNotifications();
      const soundAvailable = await playAlert();
      setRiderPushEnabled([
        "Push notifications are enabled.",
        "Native notifications are enabled."
      ].includes(pushMessage));
      setMessage([pushMessage, soundAvailable ? "" : "Sound is unavailable in this browser."].filter(Boolean).join(" "));
    } catch (error) {
      setMessage(error.message || "Could not enable delivery alerts.");
    } finally {
      setBusy(false);
    }
  }

  async function startShift({ enableAlerts = true } = {}) {
    shiftActionVersion.current += 1;
    setBusy(true);
    setMessage("Checking GPS and starting your shift…");
    let pushMessage = "";
    let soundAvailable = true;
    if (enableAlerts) {
      const pushPromise = enablePushNotifications();
      const soundPromise = playAlert();
      try {
        pushMessage = await pushPromise;
      } catch (error) {
        pushMessage = error.message || "Push notifications could not be enabled.";
      }
      soundAvailable = await soundPromise;
    }

    if (!navigator.geolocation) {
      setMessage("Location is unavailable; allow device location to start a rider shift.");
      setBusy(false);
      return;
    }
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 60000,
          maximumAge: 30000
        });
      });
      const coordinates = coordinatesFrom(position);
      lastKnownCoordinates.current = coordinates;
      const presence = await api("/api/rider/presence", {
        method: "POST",
        body: JSON.stringify({ online: true, ...coordinates })
      });
      lastPresencePostedAt.current = Date.now();
      setShiftActive(true);
      let backgroundLocationMessage = "";
      if (isNativeApp) {
        try {
          await startNativeRiderTracking(coordinates);
        } catch (locationError) {
          backgroundLocationMessage = `Background location was not started: ${locationError.message}`;
        }
      }
      if (!nativeLocationActive.current) watchRiderPresence();
      setMessage([
        soundAvailable ? "" : "Sound is unavailable.",
        pushMessage,
        presence.dispatchWarning,
        backgroundLocationMessage,
        "You are online and sharing fresh location."
      ].filter(Boolean).join(" "));
    } catch (error) {
      setMessage(error.code === 3
        ? "GPS took too long to get a location fix. Keep Location on, move to an open area, and try again."
        : error.message || "Could not start location sharing; allow location access and retry.");
    } finally {
      setBusy(false);
    }
  }

  async function endShift() {
    shiftActionVersion.current += 1;
    setBusy(true);
    if (shiftWatchId.current !== null) navigator.geolocation?.clearWatch(shiftWatchId.current);
    shiftWatchId.current = null;
    nativeLocationActive.current = false;
    setShiftActive(false);
    try {
      if (!isKitchen) {
        if (isNativeApp) await NativeStaff.stopRiderLocation();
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

  async function respondToOffer(offer, decision, rejectionReason = riderRejectionReasons[offer.id] || "") {
    setBusy(true);
    try {
      await api("/api/rider/orders", {
        method: "PATCH",
        body: JSON.stringify({
          offerId: offer.id,
          decision,
          rejectionReason
        })
      });
      if (isNativeApp) {
        await NativeStaff.stopAlert();
        setNativeAlertId("");
      }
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

  const pendingKitchenOrders = isKitchen && !adminPreview
    ? orders.filter((order) => order.status === "placed" ||
      (["accepted", "preparing"].includes(order.status) &&
        order.estimated_ready_at && Date.parse(order.estimated_ready_at) <= clock))
    : [];
  kitchenOrdersRef.current = pendingKitchenOrders;
  riderOffersRef.current = offers;

  useEffect(() => {
    if (cookAppMode || adminPreview || (isKitchen
      ? !kitchenSoundEnabled || !pendingKitchenOrders.length
      : !offers.length)) return undefined;
    const timer = window.setInterval(() => {
      const hasAlerts = isKitchen ? kitchenOrdersRef.current.length : riderOffersRef.current.length;
      if (!document.hidden && hasAlerts) {
        void playAlert();
      }
    }, isKitchen ? 3000 : 10000);
    return () => window.clearInterval(timer);
  }, [isKitchen, kitchenSoundEnabled, pendingKitchenOrders.length, offers.length, adminPreview, cookAppMode]);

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
    if (isNativeApp || adminPreview || (isKitchen ? !kitchenSoundEnabled : !offers.length) ||
        typeof Notification === "undefined" ||
        !("serviceWorker" in navigator) ||
        Notification.permission !== "granted") return undefined;
    const pending = isKitchen
      ? kitchenOrdersRef.current.map((order) => ({
          tag: `kitchen-order-${order.id}`,
          title: order.status === "placed" ? "New kitchen order" : "Preparation is overdue",
          body: order.status === "placed"
            ? `${kitchenOrderLabel(order)} needs a response`
            : `${kitchenOrderLabel(order)} is past its estimated ready time`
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
  }, [orders, offers, isKitchen, kitchenSoundEnabled, adminPreview, isNativeApp]);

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
        body: JSON.stringify({
          orderId: order.id,
          status,
          rejectionReason,
          ...(status === "accepted" ? { prepMinutes: Number(prepMinutes) } : {})
        })
      });
      const updatedStatus = body.order?.workflow_status || status;
      setOrders((current) => current.flatMap((item) => {
        if (item.id !== order.id) return [item];
        if (updatedStatus === "rejected") return [];
        return [{ ...item, status: updatedStatus }];
      }));
      let alertStopWarning = "";
      if (isNativeApp && ["accepted", "rejected"].includes(status)) {
        setNativeAlertId("");
        try {
          await NativeStaff.stopAlert();
        } catch (error) {
          alertStopWarning = `Order updated, but its alert could not be stopped: ${error.message}`;
        }
      }
      const refreshed = await loadOrders();
      if (!refreshed) return;
      if (body.notificationWarning) {
        setMessage([alertStopWarning, body.notificationWarning].filter(Boolean).join(" "));
      } else if (alertStopWarning) {
        setMessage(alertStopWarning);
      } else if (status === "accepted" && body.dispatch?.status === "queued") {
        setMessage("Order accepted. It is queued and will retry automatically when a rider is online.");
      } else if (status === "accepted") {
        setMessage("Order accepted and moved to Preparing.");
      } else if (status === "rejected") {
        setMessage("Order rejected and removed from active orders.");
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
      let body;
      if (adminPreview) {
        const input = { orderId: order.id, status };
        if (status === "delivered") {
          const overrideReason = window.prompt("Why is the admin completing this delivery without rider OTP/GPS verification?");
          if (!overrideReason?.trim()) return;
          input.adminOverride = true;
          input.overrideReason = overrideReason.trim();
          input.cashReceived = order.payment_method === "cod" &&
            window.confirm("Confirm that the rider received the customer's COD cash?");
        }
        body = await api("/api/admin/orders", {
          method: "PATCH",
          body: JSON.stringify(input)
        });
      } else {
        body = await api("/api/rider/orders", {
          method: "PATCH",
          body: JSON.stringify({
            orderId: order.id,
            status,
            deliveryOtp: deliveryInputs[order.id]?.otp || "",
            cashReceived: deliveryInputs[order.id]?.cashReceived === true
          })
        });
      }
      if (status === "delivered") {
        const watchId = watchIds.current.get(order.id);
        if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
        watchIds.current.delete(order.id);
        lastPostedAt.current.delete(order.id);
        if (isNativeApp && !adminPreview) {
          await NativeStaff.setActiveDelivery({ role: "rider", orderId: order.id, active: false });
        }
        setActiveWatchOrder("");
      }
      await loadOrders();
      if (body.notificationWarning) setMessage(body.notificationWarning);
      else if (status === "delivered") setMessage(adminPreview
        ? "Delivery completed by admin override. The reason was recorded."
        : "Delivery marked complete. Location sharing has stopped.");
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
      if (isNativeApp) {
        await NativeStaff.setActiveDelivery({ role: "rider", orderId: order.id, active: true });
      }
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

  const isAuthorized = session?.user.app_metadata?.role === expectedRole || adminPreview;
  const pageTitle = cookAppMode ? "Cook" : nightRiderMode ? "Night Rider" : isKitchen ? "Nighters kitchen" : "Rider dashboard";
  const riderEarnings = riderHistory.reduce((total, order) => total + (order.earning_inr || 0), 0);
  const unpaidRiderEarnings = riderHistory.reduce((total, order) =>
    total + (order.payout_status === "paid" ? 0 : order.earning_inr || 0), 0);
  const nativeAlertOrder = isKitchen
    ? orders.find((order) => order.id === nativeAlertId)
    : null;
  const nativeAlertOffer = !isKitchen
    ? offers.find((offer) => offer.id === nativeAlertId)
    : null;
  const nativePermissionSteps = [
    { key: "notificationsEnabled", label: "Notifications", action: enableNativeNotifications, button: "Enable notifications" },
    { key: "fullScreenIntentAllowed", label: "Full-screen order alerts", action: () => openNativeSetting("fullScreen"), button: "Allow full-screen alerts" },
    { key: "overlayAllowed", label: "Display over other apps", action: () => openNativeSetting("overlay"), button: "Allow display over other apps" },
    { key: "batteryOptimizationDisabled", label: "Battery optimization disabled", action: () => openNativeSetting("battery"), button: "Disable battery optimization" },
    ...(!isKitchen ? [
      { key: "locationWhenInUse", label: "Location while using the app", action: requestRiderLocationPermission, button: "Allow location" },
      { key: "locationAlways", label: "Location allowed all the time", action: () => openNativeSetting("location"), button: "Set location to Allow all the time" }
    ] : [])
  ];
  const nextNativePermission = nativePermissionSteps.find((step) => nativePermissions?.[step.key] !== true);

  if (isNativeApp && session && isAuthorized && !adminPreview && nextNativePermission) {
    return (
      <main className={`portal ${!isKitchen ? riderStyles.page : ""}`}>
        <section className="portal-card">
          <h1>{pageTitle} · Android setup</h1>
          <p>Complete each required permission in order to open the staff panel. Android and device manufacturers may still restrict alerts or background work.</p>
          <div className="portal-form">
            {nativePermissionSteps.map(({ key, label }) => (
              <p key={key} className="native-permission-row">
                <span aria-hidden="true">{nativePermissions?.[key] === true ? "✓" : "○"}</span>
                <strong>{label}</strong>
                <span>{nativePermissions ? nativePermissions[key] ? "Enabled" : "Required" : "Checking…"}</span>
              </p>
            ))}
            <button
              type="button"
              disabled={busy || !nativePermissions}
              onClick={nextNativePermission.action}
            >
              {busy ? "Enabling…" : nextNativePermission.button}
            </button>
            {nextNativePermission.key === "notificationsEnabled" && (
              <button type="button" onClick={() => openNativeSetting("notifications")}>
                Open notification settings
              </button>
            )}
          </div>
          <p className="portal-muted">
            Full-screen and overlay access are controlled by Android. Rider location is shared only after starting a shift; Kitchen never requests location.
          </p>
          {message && <p role="status" className="portal-muted">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className={`portal ${!isKitchen ? riderStyles.page : ""}`}>
      {isNativeApp && nativeAlertId && isAuthorized && !adminPreview && (
        <section className="native-alert-screen" role="dialog" aria-modal="true" aria-labelledby="native-alert-title">
          <div className="native-alert-card">
            <p className="portal-muted">{isKitchen ? "New kitchen order" : "New rider offer"}</p>
            <h1 id="native-alert-title">
              {isKitchen
                ? nativeAlertOrder ? kitchenOrderLabel(nativeAlertOrder) : "Order details loading…"
                : nativeAlertOffer ? `Order ${nativeAlertOffer.order.order_number}` : "Offer details loading…"}
            </h1>
            {isKitchen ? (
              nativeAlertOrder ? (
                <>
                  <p>This order needs your response.</p>
                  <KitchenOrderItems items={nativeAlertOrder.items} />
                  <label>
                    Preparation estimate
                    <select value={prepMinutes} onChange={(event) => setPrepMinutes(event.target.value)}>
                      {[5, 10, 15, 17].map((minutes) => (
                        <option key={minutes} value={minutes}>{minutes} minutes</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Rejection reason
                    <select
                      value={nativeAlertRejectionReason}
                      onChange={(event) => setNativeAlertRejectionReason(event.target.value)}
                    >
                      {KITCHEN_REJECTION_REASONS.map((reason) => (
                        <option key={reason} value={reason}>{reason}</option>
                      ))}
                    </select>
                  </label>
                  <div className="native-alert-actions">
                    <button type="button" disabled={busy} onClick={() => updateKitchenStatus(nativeAlertOrder, "accepted")}>Accept order</button>
                    <button type="button" disabled={busy} onClick={() => updateKitchenStatus(nativeAlertOrder, "rejected", nativeAlertRejectionReason)}>Reject order</button>
                  </div>
                </>
              ) : (
                <p>It may have already been handled. Return to the orders panel to check.</p>
              )
            ) : (
              nativeAlertOffer ? (
                <>
                  <p>This delivery offer needs your response.</p>
                  <label>
                    Decline reason
                    <select
                      value={nativeAlertRejectionReason}
                      onChange={(event) => setNativeAlertRejectionReason(event.target.value)}
                    >
                      {RIDER_REJECTION_REASONS.map((reason) => (
                        <option key={reason} value={reason}>{reason}</option>
                      ))}
                    </select>
                  </label>
                  <div className="native-alert-actions">
                    <button type="button" disabled={busy} onClick={() => respondToOffer(nativeAlertOffer, "accept")}>Accept offer</button>
                    <button type="button" disabled={busy} onClick={() => respondToOffer(nativeAlertOffer, "decline", nativeAlertRejectionReason)}>Reject offer</button>
                  </div>
                </>
              ) : (
                <p>This offer may have expired or already been handled.</p>
              )
            )}
            <button type="button" className="native-alert-back" onClick={() => setNativeAlertId("")}>Back to staff panel</button>
          </div>
        </section>
      )}
      {isKitchen ? (
        <header className="portal-kitchen-header">
          <h1>{pageTitle}</h1>
          {isAuthorized && !adminPreview && (
            <section className="portal-card kitchen-presence">
              <span>{kitchenSoundEnabled && kitchenPushEnabled
                ? "Alerts enabled"
                : cookAppMode ? "Setting up alerts…" : "Kitchen alerts"}</span>
              {!cookAppMode && (!kitchenSoundEnabled || !kitchenPushEnabled) && (
                <button type="button" disabled={busy} onClick={enableKitchenAlerts}>
                  {busy ? "Enabling…" : "Enable alerts"}
                </button>
              )}
              <button
                type="button"
                className={`rider-sign-out ${riderStyles.signOutButton}`}
                onClick={signOut}
              >
                Sign out
              </button>
            </section>
          )}
        </header>
      ) : (
        <>
          <header className={`portal-kitchen-header ${riderStyles.header}`}>
            <div className={riderStyles.title}>
              <p>DELIVERIES · OFFERS · EARNINGS</p>
              <h1>{pageTitle}</h1>
            </div>
            {isAuthorized && !adminPreview && (
              <section className={`portal-card kitchen-presence rider-presence ${riderStyles.shiftCard}`}>
                <div className={riderStyles.shiftStatus}>
                  <span className={`${riderStyles.shiftBadge} ${shiftActive ? riderStyles.shiftOn : riderStyles.shiftOff}`}>
                    <span aria-hidden="true" />
                    {busy ? "Updating location…" : shiftActive ? "Shift active" : "Shift offline"}
                  </span>
                  <p>{shiftActive
                    ? "Your live location is shared while you are on shift."
                    : "Turn on your shift to share location. Offers can still arrive while signed in."}</p>
                </div>
                <label className={`${toggleStyles.switchLabel} ${riderStyles.shiftSwitch}`}>
                  <input
                    type="checkbox"
                    className={toggleStyles.switchCheckbox}
                    role="switch"
                    checked={shiftActive}
                    aria-label={`Rider location sharing ${shiftActive ? "on" : "off"}`}
                    disabled={busy}
                    onChange={(event) => {
                      if (event.target.checked) void startShift();
                      else void endShift();
                    }}
                  />
                  <span className={toggleStyles.switchTrack}>
                    <span className={`${toggleStyles.indicatorWrapper} ${toggleStyles.indicatorOnWrap}`}>
                      <svg viewBox="0 0 8 8" className={toggleStyles.pixelIndicator} fill="currentColor">
                        <path d="M1,4h2v2H1zm1,1h2v2H2zm1,1h2v2H3zm1,-2h2v3H4zm1,-2h2v3H5zm1,-2h2v3H6z" />
                      </svg>
                    </span>
                    <span className={`${toggleStyles.indicatorWrapper} ${toggleStyles.indicatorOffWrap}`}>
                      <svg viewBox="0 0 8 8" className={toggleStyles.pixelIndicator} fill="currentColor">
                        <path d="M3,3h2v2H3zM2,2h2v2H2zM1,1h2v2H1zM4,2h2v2H4zM5,1h2v2H5zM2,4h2v2H2zM1,5h2v2H1zM4,4h2v2H4zM5,5h2v2H5z" />
                      </svg>
                    </span>
                    <span className={toggleStyles.coinThumb}>
                      <span className={`${toggleStyles.face} ${toggleStyles.faceSad}`}>
                        <svg viewBox="0 0 16 16" fill="currentColor">
                          <path d="M3,2h3v1H3zm7,1h3v-1h-3z" />
                          <path d="M4,4h2v3H4zm6,0h2v3h-2z" />
                          <path d="M3,11h2v2H3zm8,0h2v2h-2zm-6,-2h6v2H5z" />
                        </svg>
                      </span>
                      <span className={`${toggleStyles.face} ${toggleStyles.faceHappy}`}>
                        <svg viewBox="0 0 16 16" fill="currentColor">
                          <path d="M3,2h3v1H3zm7,0h3v1h-3z" />
                          <path d="M4,4h2v3H4zm6,0h2v3h-2z" />
                          <path d="M3,9h2v2H3zm8,0h2v2h-2zm-6,2h6v2H5z" />
                        </svg>
                      </span>
                    </span>
                  </span>
                </label>
                <div className={riderStyles.shiftActions}>
                  {!riderPushEnabled && (
                    <button type="button" className="rider-sign-out" disabled={busy} onClick={enableRiderAlerts}>
                      {busy ? "Enabling…" : "Enable delivery alerts"}
                    </button>
                  )}
                  {installPrompt && <button type="button" className="rider-sign-out" onClick={installApp}>Install app</button>}
                  <button type="button" className="rider-sign-out" onClick={signOut}>Sign out</button>
                </div>
              </section>
            )}
          </header>
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
      {isKitchen && kitchenTab === "orders" && isAuthorized && pendingKitchenOrders.length > 0 && (
        <aside className="kitchen-order-alert" role="alert" aria-live="assertive">
          <strong>{pendingKitchenOrders.some((order) => order.status === "placed")
            ? `${pendingKitchenOrders.filter((order) => order.status === "placed").length} new order(s) waiting`
            : "Preparation deadline passed"}</strong>
          <span>{kitchenOrderLabel(pendingKitchenOrders[0])}</span>
          <a href={`#kitchen-order-${pendingKitchenOrders[0].id}`}>Open order</a>
        </aside>
      )}
      {!authReady ? <p>Loading account…</p> : !session ? (
        <section className="portal-card">
          <p>Sign in with the email and password assigned to your {expectedRole} account.</p>
          <PasswordLogin supabase={supabase} onMessage={setMessage} />
        </section>
      ) : !isAuthorized ? (
        <section className="portal-card">
          <p>This account does not have the {expectedRole} role. Ask an admin to assign it.</p>
          <button onClick={signOut}>Sign out</button>
        </section>
      ) : (
        <>
          {adminPreview && (
            <section className="portal-card admin-control-banner">
              <strong>Administrator rider controls</strong>
              <p>You can manage rider availability and delivery steps. Admin delivery completion records an override reason and does not verify rider GPS or OTP.</p>
              <a href="/admin">Back to admin dashboard</a>
              {" · "}
              <a href="/admin#admin-staff">Manage rider accounts</a>
            </section>
          )}
          {isKitchen && (
            <nav className="portal-tabs" aria-label="Kitchen sections">
              {!cookAppMode && [
                ["orders", "Orders"],
                ["reviews", "Reviews"],
                ["earnings", "Earnings"]
              ].map(([tab, label]) => (
                <button
                  type="button"
                  key={tab}
                  aria-current={kitchenTab === tab ? "page" : undefined}
                  className={kitchenTab === tab ? "portal-tab-active" : ""}
                  onClick={() => setKitchenTab(tab)}
                >
                  {label}
                </button>
              ))}
            </nav>
          )}
          {isKitchen && kitchenTab === "earnings" && (
            <section className="portal-stats kitchen-daily-summary" aria-label="Today's kitchen earnings">
              <article className="portal-card"><span>Today's base-price sales</span><strong>₹{daily.salesInr}</strong></article>
              <article className="portal-card"><span>Today's net kitchen earnings</span><strong>₹{daily.netEarningsInr}</strong></article>
              <p className="portal-muted">Live totals · final daily settlement is recorded by admin at night.</p>
            </section>
          )}
          {!isKitchen && (
            <section className={`portal-list ${riderStyles.offerList}`} aria-label="Delivery offers">
              <header className={riderStyles.sectionHeader}>
                <div>
                  <h2>Delivery offers</h2>
                  <p>Offers expire when the countdown ends.</p>
                </div>
                <span className={riderStyles.countBadge}>{offers.length}</span>
              </header>
              {offers.length ? offers.map((offer) => (
                <article className={`portal-card ${riderStyles.offerCard}`} key={offer.id}>
                  <header className={riderStyles.offerHeading}>
                    <h3>{offer.order.order_number}</h3>
                    <span>{Math.max(0, Math.ceil((new Date(offer.expires_at).getTime() - clock) / 1000))}s left</span>
                  </header>
                  <p><strong>{offer.order.customer_first_name}</strong></p>
                  <p>{offer.order.delivery_address}</p>
                  <p className="rider-cod-amount">
                    {offer.order.payment_method === "cod" ? "Cash to collect" : "Order total"} · ₹{offer.order.total_inr}
                  </p>
                  {!adminPreview && <div className="portal-form">
                    <button disabled={busy || new Date(offer.expires_at).getTime() <= clock} onClick={() => respondToOffer(offer, "accept")}>Accept offer</button>
                    <label>
                      Rejection reason
                      <select
                        value={riderRejectionReasons[offer.id] || ""}
                        onChange={(event) => setRiderRejectionReasons((current) => ({
                          ...current,
                          [offer.id]: event.target.value
                        }))}
                      >
                        <option value="">Choose a reason</option>
                        {RIDER_REJECTION_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
                      </select>
                    </label>
                    <button disabled={busy || !riderRejectionReasons[offer.id]} onClick={() => respondToOffer(offer, "decline")}>Decline</button>
                  </div>}
                </article>
              )) : <p className={riderStyles.emptyState}>No new offers right now. Keep the app open while your shift is active.</p>}
            </section>
          )}
          {adminPreview && (
            <section className="portal-list">
              <h2>Rider login status</h2>
              {managedRiders.length ? managedRiders.map((rider) => (
                <article className="portal-card" key={rider.id}>
                  <strong>{rider.email}</strong>
                  <p className={rider.online ? "portal-success" : "portal-muted"}>
                    {rider.online ? rider.available ? "Signed in · available for offers" : "Signed in · has an active delivery" : "Not signed in"}
                  </p>
                </article>
              )) : <p className="portal-muted">No rider accounts found.</p>}
            </section>
          )}
          {isKitchen ? (kitchenTab === "orders" ? (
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
                          <h3>{kitchenOrderLabel(order)}</h3>
                          <span>{elapsedTime(order.created_at, clock)}</span>
                        </div>
                        <p><strong>{order.customer_first_name}</strong></p>
                        <KitchenOrderItems items={order.items} />
                        {order.notes && <p className="portal-muted">Notes: {order.notes}</p>}
                        {order.estimated_ready_at && ["accepted", "preparing"].includes(order.status) && (
                          <p className={Date.parse(order.estimated_ready_at) <= clock ? "kitchen-overdue" : "portal-muted"}>
                            Estimated ready {new Date(order.estimated_ready_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {Date.parse(order.estimated_ready_at) <= clock ? " · OVERDUE" : ""}
                          </p>
                        )}
                        <p className="portal-muted">Elapsed since order placed</p>
                        {!adminPreview && <div className="portal-form">
                          {order.status === "placed" && (
                            <>
                              <label>
                                Prep estimate
                                <select value={prepMinutes} onChange={(event) => setPrepMinutes(event.target.value)}>
                                  {[5, 10, 15, 17].map((minutes) => (
                                    <option key={minutes} value={minutes}>{minutes} minutes</option>
                                  ))}
                                </select>
                              </label>
                              <button disabled={busy} onClick={() => updateKitchenStatus(order, "accepted")}>
                                {busy ? "Saving…" : "Accept order"}
                              </button>
                              <label>
                                Rejection reason
                                <select
                                  value={kitchenRejectionReasons[order.id] || ""}
                                  onChange={(event) => setKitchenRejectionReasons((current) => ({
                                    ...current,
                                    [order.id]: event.target.value
                                  }))}
                                >
                                  <option value="">Choose a reason</option>
                                  {KITCHEN_REJECTION_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
                                </select>
                              </label>
                              <button
                                disabled={busy || !kitchenRejectionReasons[order.id]}
                                onClick={() => updateKitchenStatus(order, "rejected", kitchenRejectionReasons[order.id])}
                              >
                                Reject order
                              </button>
                            </>
                          )}
                          {KITCHEN_NEXT[order.status] && (
                            <button disabled={busy} onClick={() => updateKitchenStatus(order, KITCHEN_NEXT[order.status])}>
                              {busy ? "Saving…" : `Mark ${KITCHEN_NEXT[order.status].replaceAll("_", " ")}`}
                            </button>
                          )}
                        </div>}
                      </article>
                    )) : <p className="portal-muted">No {column.title.toLowerCase()} orders.</p>}
                  </section>
                );
              })}
            </section>
          ) : null) : (
            <section className={`portal-list ${riderStyles.deliveryList}`} aria-label="My deliveries">
              <header className={riderStyles.sectionHeader}>
                <div>
                  <h2>My deliveries</h2>
                  <p>Assigned orders and delivery steps</p>
                </div>
                <span className={riderStyles.countBadge}>{orders.length}</span>
              </header>
              {orders.length ? orders.map((order) => (
                <article className={`portal-card ${riderStyles.deliveryCard}`} key={order.id}>
                  <header className={riderStyles.deliveryHeading}>
                    <div>
                      <p>ORDER</p>
                      <h3>{order.order_number}</h3>
                    </div>
                    <span className={order.queuedBehindDelivery ? riderStyles.queuedBadge : riderStyles.statusBadge}>
                      {order.queuedBehindDelivery ? "Next delivery" : order.status.replaceAll("_", " ")}
                    </span>
                  </header>
                  {order.queuedBehindDelivery && (
                    <p className="portal-muted">
                      Finish your current delivery first. Then return to the kitchen to pick this up.
                    </p>
                  )}
                  <p><strong>{order.customer_first_name}</strong></p>
                  <p>{order.delivery_address}</p>
                  <p className="rider-cod-amount">
                    {order.payment_method === "cod" ? "Cash to collect" : "Order total"} · ₹{order.total_inr}
                  </p>
                  {adminPreview && order.assigned_rider_id && (
                    <p className="portal-muted">
                      Assigned rider: {managedRiders.find((rider) => rider.id === order.assigned_rider_id)?.email || "Rider account"}
                    </p>
                  )}
                  {adminPreview && order.status === "out_for_delivery" && order.deliveryOtp && (
                    <p className="portal-success">Delivery OTP · <strong>{order.deliveryOtp}</strong></p>
                  )}
                  {!adminPreview && <a
                    className="portal-button-link"
                    href="/contact"
                  >
                    Contact Admin
                  </a>}
                  {["accepted", "preparing", "ready", "picked_up", "out_for_delivery"].includes(order.status) &&
                    Number.isFinite(order.delivery_latitude) &&
                    Number.isFinite(order.delivery_longitude) && (
                      <DeliveryMap
                        mode="track"
                        destination={!adminPreview || ["picked_up", "out_for_delivery"].includes(order.status)
                          ? { latitude: order.delivery_latitude, longitude: order.delivery_longitude }
                          : order.kitchen}
                        rider={order.status === "out_for_delivery" && order.rider_location
                          ? { latitude: order.rider_location.latitude, longitude: order.rider_location.longitude }
                          : !order.queuedBehindDelivery && order.rider_presence
                            ? { latitude: order.rider_presence.latitude, longitude: order.rider_presence.longitude }
                            : null}
                        routeFromKitchen={!adminPreview}
                        kitchen={order.kitchen}
                      />
                    )}
                  {!adminPreview && order.status === "ready" && (
                    order.queuedBehindDelivery
                      ? <p className="portal-muted">Pickup is available after your current delivery is complete.</p>
                      : <>
                        <p className="portal-muted">Confirm pickup with location sharing on.</p>
                        <button disabled={busy} onClick={() => updateRiderStatus(order, "picked_up")}>
                          {busy ? "Saving…" : "Confirm pickup"}
                        </button>
                      </>
                  )}
                  {adminPreview && order.status === "ready" && order.assigned_rider_id && (
                    <button disabled={busy} onClick={() => updateRiderStatus(order, "picked_up")}>
                      {busy ? "Saving…" : "Admin confirm pickup"}
                    </button>
                  )}
                  {adminPreview && order.status === "ready" && !order.assigned_rider_id && (
                    <p className="portal-muted">Assign a rider before confirming pickup.</p>
                  )}
                  {!adminPreview && order.status === "picked_up" && (
                    <button disabled={busy} onClick={() => startLocationSharing(order, true)}>
                      {busy ? "Starting…" : "Start delivery and share location"}
                    </button>
                  )}
                  {adminPreview && order.status === "picked_up" && (
                    <button disabled={busy} onClick={() => updateRiderStatus(order, "out_for_delivery")}>
                      {busy ? "Saving…" : "Admin start delivery"}
                    </button>
                  )}
                  {adminPreview && order.status === "out_for_delivery" && (
                    <button disabled={busy} onClick={() => updateRiderStatus(order, "delivered")}>
                      {busy ? "Saving…" : "Admin complete delivery"}
                    </button>
                  )}
                  {!adminPreview && order.status === "out_for_delivery" && (
                    <div className="portal-form">
                      {activeWatchOrder === order.id
                        ? <span className="portal-success">Sharing live location</span>
                        : <button disabled={busy} onClick={() => startLocationSharing(order, false)}>Resume location sharing</button>}
                      <label className="rider-cash-check">
                        <input
                          type="checkbox"
                          checked={deliveryInputs[order.id]?.cashReceived === true}
                          onChange={(event) => setDeliveryInputs((current) => ({
                            ...current,
                            [order.id]: { ...current[order.id], cashReceived: event.target.checked }
                          }))}
                        />
                        Cash received from customer
                      </label>
                      <label>
                        Customer delivery OTP
                        <input
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={deliveryInputs[order.id]?.otp || ""}
                          onChange={(event) => setDeliveryInputs((current) => ({
                            ...current,
                            [order.id]: { ...current[order.id], otp: event.target.value.replace(/\D/g, "").slice(0, 6) }
                          }))}
                        />
                      </label>
                      {(() => {
                        const destination = { latitude: order.delivery_latitude, longitude: order.delivery_longitude };
                        const location = order.rider_location &&
                          Date.now() - new Date(order.rider_location.updated_at).getTime() <= 60_000
                          ? order.rider_location
                          : null;
                        const distance = location ? distanceMeters(location, destination) : Infinity;
                        const canComplete = distance <= 100 &&
                          deliveryInputs[order.id]?.cashReceived === true &&
                          /^\d{6}$/.test(deliveryInputs[order.id]?.otp || "");
                        return (
                          <>
                            <p className="portal-muted">
                              {Number.isFinite(distance) ? `${Math.ceil(distance)} m from customer` : "Waiting for fresh GPS location"}
                              {distance > 100 && Number.isFinite(distance) ? " · within 100 m to complete" : ""}
                            </p>
                            <button disabled={busy || !canComplete} onClick={() => updateRiderStatus(order, "delivered")}>
                              Mark delivered
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </article>
              )) : <p className={riderStyles.emptyState}>No assigned deliveries right now. New offers will appear here.</p>}
            </section>
          )}
          {!isKitchen && (
            <section className={`portal-list ${riderStyles.historyList}`} aria-label="Rider earnings and delivery history">
              <header className={riderStyles.sectionHeader}>
                <div>
                  <h2>Earnings &amp; history</h2>
                  <p>Delivered orders and payout status</p>
                </div>
              </header>
              <div className={riderStyles.earningStats}>
                <article>
                  <span>Total earned</span>
                  <strong>₹{riderEarnings}</strong>
                </article>
                <article>
                  <span>Awaiting admin payout</span>
                  <strong>₹{unpaidRiderEarnings}</strong>
                </article>
              </div>
              {riderHistory.length ? riderHistory.map((order) => (
                <article className={`portal-card ${riderStyles.historyCard}`} key={order.id}>
                  <strong>{order.order_number}</strong>
                  <span>{new Date(order.created_at).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    timeZone: "Asia/Kolkata"
                  })}</span>
                  <strong>₹{order.earning_inr ?? "—"}</strong>
                  <span className={order.payout_status === "paid" ? riderStyles.paidBadge : riderStyles.pendingBadge}>
                    {order.payout_status === "paid" ? "Paid" : order.earning_inr === null ? "Not tracked" : "Pending payout"}
                  </span>
                </article>
              )) : <p className={riderStyles.emptyState}>Completed deliveries will appear here.</p>}
            </section>
          )}
          {isKitchen && kitchenTab === "reviews" && <StaffReviews accessToken={session.access_token} />}
        </>
      )}
    </main>
  );
}
