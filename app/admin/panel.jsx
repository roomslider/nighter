"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import PasswordLogin from "../auth/password-login";
import StaffReviews from "../reviews/staff-reviews";
import { uploadMenuImage } from "../../lib/cloudinary-upload.js";

const NEXT_ORDER_STATUSES = {
  placed: ["accepted", "rejected", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["picked_up", "cancelled"],
  picked_up: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"]
};
const INDIA_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

function mergeOrderPages(latest, existing = []) {
  const latestIds = new Set(latest.map((order) => order.id));
  return [...latest, ...existing.filter((order) => !latestIds.has(order.id))];
}

function pushKeyFromBase64(value) {
  const padded = `${value}${"=".repeat((4 - value.length % 4) % 4)}`;
  const bytes = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

function PageViewsChart({ daily }) {
  const width = 760;
  const height = 280;
  const left = 48;
  const right = 18;
  const top = 24;
  const bottom = 44;
  const maxVisits = Math.max(1, ...daily.map((item) => item.visits));
  const graphWidth = width - left - right;
  const graphHeight = height - top - bottom;
  const points = daily.map((item, index) => ({
    ...item,
    x: left + (daily.length <= 1 ? graphWidth / 2 : (index * graphWidth) / (daily.length - 1)),
    y: top + graphHeight * (1 - item.visits / maxVisits)
  }));
  const ticks = Array.from(new Set([0, Math.round(maxVisits / 2), maxVisits]));
  const dateLabels = Array.from(new Set([0, Math.floor((daily.length - 1) / 2), daily.length - 1]));

  return (
    <div className="admin-analytics-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily page views over the last 14 days">
        {ticks.map((value) => {
          const y = top + graphHeight * (1 - value / maxVisits);
          return (
            <g key={value}>
              <line x1={left} y1={y} x2={width - right} y2={y} />
              <text x={left - 10} y={y + 4} textAnchor="end">{value}</text>
            </g>
          );
        })}
        <polyline points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        {points.map((point) => (
          <circle key={point.date} cx={point.x} cy={point.y} r="3">
            <title>{point.date}: {point.visits} page views</title>
          </circle>
        ))}
        {dateLabels.map((index) => {
          const point = points[index];
          return point ? (
            <text key={point.date} x={point.x} y={height - 12} textAnchor="middle">
              {point.date.slice(5).replace("-", "/")}
            </text>
          ) : null;
        })}
      </svg>
    </div>
  );
}

export default function AdminPanel() {
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState("");
  const [orders, setOrders] = useState([]);
  const [historyOrders, setHistoryOrders] = useState([]);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [menu, setMenu] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [minimumOrderTotalInr, setMinimumOrderTotalInr] = useState("99");
  const [staff, setStaff] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsError, setAnalyticsError] = useState("");
  const [analyticsBusy, setAnalyticsBusy] = useState(false);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState("kitchen");
  const [prices, setPrices] = useState({});
  const [descriptions, setDescriptions] = useState({});
  const [menuNames, setMenuNames] = useState({});
  const [menuCategories, setMenuCategories] = useState({});
  const [menuSubcategories, setMenuSubcategories] = useState({});
  const [uploadingImageId, setUploadingImageId] = useState(null);
  const [couponDraft, setCouponDraft] = useState({
    code: "",
    discountType: "percent",
    discountValue: "10",
    minimumSubtotalInr: "0",
    startsAt: "",
    expiresAt: ""
  });
  const [editingCoupon, setEditingCoupon] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Admin access is not configured yet.");
      return;
    }
    const client = createBrowserClient(url, key);
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not load the admin session.");
      setSession(data.session);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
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
    if (!response.ok) throw new Error(body.error || "Admin request failed.");
    return body;
  }

  async function loadAdminData() {
    if (session?.user.app_metadata?.role !== "admin") return;
    const results = await Promise.allSettled([
      api("/api/admin/orders?status=active"),
      api("/api/admin/orders?status=history"),
      api("/api/admin/menu"),
      api("/api/admin/staff"),
      api("/api/admin/customers"),
      api("/api/admin/coupons"),
      api("/api/admin/settings"),
      api("/api/admin/analytics")
    ]);
    const errors = [];
    const [orderResult, historyResult, menuResult, staffResult, customerResult, couponResult, settingsResult, analyticsResult] = results;
    if (orderResult.status === "fulfilled") {
      setOrders(orderResult.value.orders);
    } else errors.push(`Orders: ${orderResult.reason.message}`);
    if (historyResult.status === "fulfilled") {
      setHistoryOrders((current) => mergeOrderPages(historyResult.value.orders, current));
      setHistoryHasMore(historyResult.value.hasMore);
    } else errors.push(`Order history: ${historyResult.reason.message}`);
    if (menuResult.status === "fulfilled") {
      const menuData = menuResult.value;
      setMenu(menuData.items);
      setPrices(Object.fromEntries(menuData.items.map((item) => [item.id, item.price_inr ?? ""])));
      setDescriptions(Object.fromEntries(menuData.items.map((item) => [item.id, item.description ?? ""])));
      setMenuNames(Object.fromEntries(menuData.items.map((item) => [item.id, item.name ?? ""])));
      setMenuCategories(Object.fromEntries(menuData.items.map((item) => [item.id, item.category ?? ""])));
      setMenuSubcategories(Object.fromEntries(menuData.items.map((item) => [item.id, item.subcategory ?? ""])));
    } else errors.push(`Menu: ${menuResult.reason.message}`);
    if (staffResult.status === "fulfilled") setStaff(staffResult.value.staff);
    else errors.push(`Staff: ${staffResult.reason.message}`);
    if (customerResult.status === "fulfilled") setCustomers(customerResult.value.customers);
    else errors.push(`Customers: ${customerResult.reason.message}`);
    if (couponResult.status === "fulfilled") setCoupons(couponResult.value.coupons);
    else errors.push(`Coupons: ${couponResult.reason.message}`);
    if (settingsResult.status === "fulfilled") {
      setMinimumOrderTotalInr(String(settingsResult.value.minimumOrderTotalInr));
    } else errors.push(`Settings: ${settingsResult.reason.message}`);
    if (analyticsResult.status === "fulfilled") {
      setAnalytics(analyticsResult.value);
      setAnalyticsError("");
    } else {
      setAnalyticsError(analyticsResult.reason.message);
      errors.push(`Analytics: ${analyticsResult.reason.message}`);
    }
    setMessage(errors.length ? `Some admin data could not be loaded. ${errors.join(" ")}` : "");
  }

  useEffect(() => { loadAdminData(); }, [session]);

  async function refreshAnalytics() {
    setAnalyticsBusy(true);
    setAnalyticsError("");
    try {
      setAnalytics(await api("/api/admin/analytics"));
    } catch (error) {
      setAnalyticsError(error.message);
    } finally {
      setAnalyticsBusy(false);
    }
  }

  async function loadOlderHistory() {
    if (historyLoading || !historyHasMore) return;
    setHistoryLoading(true);
    try {
      const result = await api(`/api/admin/orders?status=history&offset=${historyOrders.length}`);
      setHistoryOrders((current) => mergeOrderPages(current, result.orders));
      setHistoryHasMore(result.hasMore);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin") return;
    const refreshOrders = async () => {
      const results = await Promise.allSettled([
        api("/api/admin/orders?status=active"),
        api("/api/admin/orders?status=history")
      ]);
      const errors = [];
      if (results[0].status === "fulfilled") setOrders(results[0].value.orders);
      else errors.push(`Orders: ${results[0].reason.message}`);
      if (results[1].status === "fulfilled") {
        setHistoryOrders((current) => mergeOrderPages(results[1].value.orders, current));
        setHistoryHasMore(results[1].value.hasMore);
      }
      else errors.push(`Order history: ${results[1].reason.message}`);
      if (errors.length) setMessage(errors.join(" "));
    };
    const interval = window.setInterval(refreshOrders, 8000);
    return () => window.clearInterval(interval);
  }, [session]);

  async function sendMagicLink(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/admin` }
    });
    setMessage(error ? error.message : "Check your email for the secure admin sign-in link.");
    setBusy(false);
  }

  async function updateMenu(item) {
    try {
      const body = { id: item.id, active: item.active };
      if (prices[item.id] !== "" && prices[item.id] !== null) body.priceInr = Number(prices[item.id]);
      body.name = String(menuNames[item.id] ?? "").trim();
      body.category = String(menuCategories[item.id] ?? "").trim();
      body.subcategory = String(menuSubcategories[item.id] ?? "").trim();
      body.description = String(descriptions[item.id] ?? "").trim();
      await api("/api/admin/menu", { method: "PATCH", body: JSON.stringify(body) });
      setMessage(`${item.name} saved.`);
      await loadAdminData();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function uploadMenuPhoto(item, event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!session?.access_token) {
      setMessage("Sign in again before uploading a menu photo.");
      return;
    }

    setUploadingImageId(item.id);
    try {
      const imageUrl = await uploadMenuImage(file, session.access_token);
      const result = await api("/api/admin/menu", {
        method: "PATCH",
        body: JSON.stringify({ id: item.id, imageUrl })
      });
      setMenu((current) => current.map((entry) =>
        entry.id === item.id ? result.item : entry
      ));
      setMessage(`${item.name} photo updated.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUploadingImageId(null);
    }
  }

  async function removeMenuPhoto(item) {
    if (!window.confirm(`Remove the photo for ${item.name}?`)) return;
    setUploadingImageId(item.id);
    try {
      const result = await api("/api/admin/menu", {
        method: "PATCH",
        body: JSON.stringify({ id: item.id, imageUrl: null })
      });
      setMenu((current) => current.map((entry) =>
        entry.id === item.id ? result.item : entry
      ));
      setMessage(`${item.name} photo removed.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUploadingImageId(null);
    }
  }

  async function saveCoupon(event) {
    event.preventDefault();
    try {
      await api("/api/admin/coupons", {
        method: editingCoupon ? "PATCH" : "POST",
        body: JSON.stringify({
          ...couponDraft,
          code: editingCoupon || couponDraft.code,
          discountValue: Number(couponDraft.discountValue),
          minimumSubtotalInr: Number(couponDraft.minimumSubtotalInr)
        })
      });
      setCouponDraft({
        code: "",
        discountType: "percent",
        discountValue: "10",
        minimumSubtotalInr: "0",
        startsAt: "",
        expiresAt: ""
      });
      setEditingCoupon("");
      setMessage(editingCoupon ? "Coupon updated." : "Coupon created.");
      await loadAdminData();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function saveMinimumOrder(event) {
    event.preventDefault();
    const minimum = Number(minimumOrderTotalInr);
    if (!Number.isInteger(minimum) || minimum < 0) {
      setMessage("Enter a valid minimum order amount.");
      return;
    }
    try {
      await api("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ minimumOrderTotalInr: minimum })
      });
      setMessage(`Minimum order updated to ₹${minimum}.`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  function editCoupon(coupon) {
    const toLocalInput = (value) => {
      if (!value) return "";
      const date = new Date(value);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    };
    setEditingCoupon(coupon.code);
    setCouponDraft({
      code: coupon.code,
      discountType: coupon.discount_type,
      discountValue: String(coupon.discount_value),
      minimumSubtotalInr: String(coupon.minimum_subtotal_inr),
      startsAt: toLocalInput(coupon.starts_at),
      expiresAt: toLocalInput(coupon.expires_at)
    });
  }

  async function toggleCoupon(coupon) {
    try {
      await api("/api/admin/coupons", {
        method: "PATCH",
        body: JSON.stringify({ code: coupon.code, active: !coupon.active })
      });
      await loadAdminData();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function updateStatus(order, status) {
    let rejectionReason = "";
    if (status === "rejected") {
      rejectionReason = window.prompt("Why is this order being rejected?")?.trim() || "";
      if (rejectionReason.length < 3) {
        setMessage("A rejection reason is required.");
        await loadAdminData();
        return;
      }
    }
    try {
      const body = await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, status, rejectionReason })
      });
      await loadAdminData();
      setMessage(body.notificationWarning || "Order status saved.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function assignRole(event) {
    event.preventDefault();
    try {
      await api("/api/admin/staff", {
        method: "PATCH",
        body: JSON.stringify({ email: staffEmail, role: staffRole })
      });
      setStaffEmail("");
      setMessage(`Assigned ${staffRole} access to ${staffEmail}.`);
      await loadAdminData();
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function assignRider(order, riderId) {
    try {
      await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, riderId: riderId || null })
      });
      await loadAdminData();
      setMessage(riderId
        ? "Manual rider offer sent; the rider must accept it."
        : "Auto-assign enabled. The nearest available rider will receive an offer.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  function mergeChangedOrder(updatedOrder) {
    setOrders((current) => current.map((order) =>
      order.id === updatedOrder.id ? { ...order, ...updatedOrder } : order
    ));
    setHistoryOrders((current) => current.map((order) =>
      order.id === updatedOrder.id ? { ...order, ...updatedOrder } : order
    ));
  }

  async function updateRefund(order, action) {
    const value = window.prompt(action === "processed"
      ? "Enter the payment provider's refund reference:"
      : "Why did the refund fail?");
    if (!value?.trim()) return;
    try {
      const result = await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({
          orderId: order.id,
          refundAction: action,
          ...(action === "processed" ? { reference: value.trim() } : { note: value.trim() })
        })
      });
      mergeChangedOrder(result.order);
      await loadAdminData();
      setMessage(action === "processed" ? "Refund marked as issued." : "Refund marked as failed.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function updateSettlement(order, action) {
    try {
      const result = await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, settlementAction: action })
      });
      mergeChangedOrder(result.order);
      await loadAdminData();
      setMessage(action === "cash_received"
        ? "COD cash receipt recorded."
        : "Kitchen settlement recorded.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function updateRiderPayout(order) {
    if (!window.confirm(`Confirm you paid ₹${order.rider_earning_inr ?? 29} to the rider for this order?`)) return;
    try {
      const result = await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, riderPayoutAction: "mark_paid" })
      });
      mergeChangedOrder(result.order);
      await loadAdminData();
      setMessage(`₹${order.rider_earning_inr ?? 29} rider payout recorded.`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function enableAdminAlerts() {
    try {
      if (!("Notification" in window)) throw new Error("This browser does not support notifications.");
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") throw new Error("Allow notifications in browser settings to receive overdue-order alerts.");
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey || !("PushManager" in window) || !("serviceWorker" in navigator)) {
        throw new Error("Web Push is unavailable or not configured on this device.");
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
      setMessage("Admin push alerts are enabled.");
    } catch (error) {
      setMessage(error.message || "Could not enable admin alerts.");
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setMessage(error.message);
  }

  async function refreshAdminSession() {
    setBusy(true);
    const { data, error } = await supabase.auth.refreshSession();
    if (error) {
      setMessage(error.message);
    } else {
      setSession(data.session);
      setMessage(data.session?.user.app_metadata?.role === "admin"
        ? "Admin access refreshed."
        : "Session refreshed, but this account still has no admin role.");
    }
    setBusy(false);
  }

  const isAdmin = session?.user.app_metadata?.role === "admin";
  const allOrders = [...orders, ...historyOrders];
  const todayInIndia = INDIA_DATE.format(new Date());
  const todayOrders = allOrders.filter((order) =>
    INDIA_DATE.format(new Date(order.created_at)) === todayInIndia
  );
  const todaySales = todayOrders
    .filter((order) => order.status === "delivered")
    .reduce((sum, order) => sum + order.total_inr, 0);
  const pendingOrderCount = orders.length;
  const onlineRiderCount = staff.filter((member) => member.role === "rider" && member.online).length;
  const codPendingTotal = allOrders
    .filter((order) => order.payment_method === "cod" &&
      !["rejected", "cancelled"].includes(order.status) &&
      order.cod_cash_status !== "received_by_admin")
    .reduce((sum, order) => sum + order.total_inr, 0);
  const menuGroups = Array.from(menu.reduce((groups, item) => {
    const category = item.category || "Other";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(item);
    return groups;
  }, new Map()));

  function renderOrderCard(order, isHistory = false) {
    return (
      <article
        className={`portal-card admin-order-card ${isHistory ? "admin-order-history-card" : ""}`}
        key={order.id}
      >
        <div className="admin-order-heading">
          <div>
            <div className="admin-order-title">
              <strong>{order.order_number}</strong>
              <span className={`admin-order-status admin-order-status-${order.status}`}>
                {order.status.replaceAll("_", " ")}
              </span>
            </div>
            <p className="portal-muted">{order.customer_name} · {order.customer_phone}</p>
            {isHistory && (
              <p className="portal-muted">
                Placed {new Date(order.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
              </p>
            )}
          </div>
          <strong className="admin-order-total">₹{order.total_inr}</strong>
        </div>
        {order.status === "placed" && Date.now() - new Date(order.created_at).getTime() >= 60000 &&
          <p className="portal-error">Kitchen has not acknowledged this order for over 60 seconds.</p>}
        {["accepted", "preparing", "ready"].includes(order.status) && !order.assigned_rider_id &&
          <p className="portal-error">No rider has accepted yet. Offers retry automatically and admins are alerted after a timeout or when no rider is available.</p>}
        <p>{order.delivery_address}</p>
        <p className="portal-muted">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
        {order.coupon_code && <p className="portal-success">Coupon {order.coupon_code} · discount ₹{order.discount_inr}</p>}
        {order.rejection_reason && <p className="portal-error">Rejection: {order.rejection_reason}</p>}
        {order.refund_status === "pending" && (
          <>
            <p className="portal-error">Refund pending — issue it through the payment provider, then record the outcome.</p>
            <div className="admin-order-actions">
              <button disabled={busy} onClick={() => updateRefund(order, "processed")}>Mark refund issued</button>
              <button className="admin-button-secondary" disabled={busy} onClick={() => updateRefund(order, "failed")}>Mark refund failed</button>
            </div>
          </>
        )}
        {order.refund_status === "processed" &&
          <p className="portal-success">Refund issued · reference {order.refund_reference}</p>}
        {order.refund_status === "failed" &&
          <p className="portal-error">Refund failed: {order.refund_note}</p>}
        {order.payment_method === "cod" && (
          <>
            <p>COD cash handover: {order.cod_cash_status === "received_by_admin"
              ? `Received by admin${order.cod_cash_received_at ? ` · ${new Date(order.cod_cash_received_at).toLocaleString()}` : ""}`
              : order.cod_cash_status === "pending_rider" ? "Pending from rider" : "Not recorded (legacy order)"}</p>
            {order.status === "delivered" && order.cod_cash_status !== "received_by_admin" &&
              order.cod_cash_status !== "not_applicable" && (
                <button disabled={busy} onClick={() => updateSettlement(order, "cash_received")}>
                  Confirm cash received from rider
                </button>
              )}
          </>
        )}
        {order.payment_method === "razorpay" && <p>Payment: {order.payment_status}</p>}
        {order.status === "delivered" && order.assigned_rider_id && (
          <>
            <p>Rider earning: ₹{order.rider_earning_inr ?? 29} · payout {order.rider_payout_status || "pending"}</p>
            {order.rider_payout_status !== "paid" && (
              <button disabled={busy} onClick={() => updateRiderPayout(order)}>
                Record ₹{order.rider_earning_inr ?? 29} paid to rider
              </button>
            )}
          </>
        )}
        <p>Kitchen settlement: {order.kitchen_settlement_status === "settled"
          ? `Settled${order.kitchen_settled_at ? ` · ${new Date(order.kitchen_settled_at).toLocaleString()}` : ""}`
          : order.kitchen_settlement_status === "pending" ? "Pending" : "Not recorded (legacy order)"}</p>
        {order.status === "delivered" &&
          order.kitchen_settlement_status !== "settled" &&
          ((order.payment_method === "cod" && order.cod_cash_status === "received_by_admin") ||
            (order.payment_method === "razorpay" && order.payment_status === "paid")) && (
          <button disabled={busy} onClick={() => updateSettlement(order, "kitchen_settled")}>
            Mark settled to kitchen
          </button>
        )}
        {!isHistory && (
          <>
            <label className="admin-order-status-control">
              Update order status
              <select
                aria-label={`Update status for ${order.order_number}`}
                value={order.status}
                disabled={!NEXT_ORDER_STATUSES[order.status]?.length || busy}
                onChange={(event) => updateStatus(order, event.target.value)}
              >
                {[order.status, ...(NEXT_ORDER_STATUSES[order.status] || [])].map((status) => (
                  <option key={status} value={status}>{status.replaceAll("_", " ")}</option>
                ))}
              </select>
            </label>
            <label className="admin-rider-assignment">Rider assignment
              <select
                aria-label={`Rider assignment for ${order.order_number}`}
                value={order.rider_assignment_mode === "manual"
                  ? order.assigned_rider_id || order.pending_rider_id || "auto"
                  : "auto"}
                disabled={!["accepted", "preparing", "ready"].includes(order.status) || busy}
                onChange={(event) => assignRider(order, event.target.value === "auto" ? "" : event.target.value)}
              >
                <option value="auto">Auto-assign · nearest available</option>
                {staff.filter((member) => member.role === "rider").map((rider) => (
                  <option key={rider.id} value={rider.id}>{rider.email} — {rider.online ? "online" : "offline"}</option>
                ))}
              </select>
              {order.assigned_rider_id && order.rider_assignment_mode === "auto" &&
                <small className="portal-muted">Auto-accepted by rider {staff.find((member) => member.id === order.assigned_rider_id)?.email || ""}</small>}
            </label>
          </>
        )}
      </article>
    );
  }

  return (
    <main className="portal admin-panel">
      <a href="/">← Back to Nighters</a>
      <h1>Nighters admin</h1>
      {!session ? (
        <section className="portal-card">
          <p>Admin sign-in uses a secure email link. Only accounts assigned the admin role can manage the app.</p>
          <PasswordLogin supabase={supabase} onMessage={setMessage} />
          <form className="portal-form" onSubmit={sendMagicLink}>
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Admin email" aria-label="Admin email" />
            <button disabled={busy || !supabase}>{busy ? "Sending…" : "Send sign-in link"}</button>
          </form>
        </section>
      ) : !isAdmin ? (
        <section className="portal-card">
          <p>This account does not have the Nighters admin role.</p>
          <button disabled={busy || !supabase} onClick={refreshAdminSession}>Refresh admin access</button>
          <button onClick={signOut}>Sign out</button>
        </section>
      ) : (
        <>
          <section className="portal-card portal-row">
            <button onClick={signOut}>Sign out</button>
          </section>
          <section className="portal-card">
            <h2>Admin alerts</h2>
            <p className="portal-muted">Enable Web Push for kitchen orders unacknowledged after 60 seconds and accepted orders still waiting for a rider.</p>
            <button onClick={enableAdminAlerts}>Enable admin alerts</button>
          </section>
          <nav className="admin-nav" aria-label="Admin sections">
            <a href="#admin-orders">Orders</a>
            <a href="#admin-order-history">Order history</a>
            <a href="#admin-customers">Customers</a>
            <a href="#admin-menu">Menu &amp; prices</a>
            <a href="#admin-analytics">Analytics</a>
            <a href="#admin-reviews">Reviews</a>
            <a href="#admin-coupons">Coupons</a>
            <a href="#admin-staff">Staff</a>
          </nav>
          <section className="portal-stats" aria-label="Today's operations">
            <article className="portal-card"><span>Today's orders</span><strong>{todayOrders.length}</strong></article>
            <article className="portal-card"><span>Today's delivered sales</span><strong>₹{todaySales}</strong></article>
            <article className="portal-card"><span>Pending orders</span><strong>{pendingOrderCount}</strong></article>
            <article className="portal-card"><span>Online riders</span><strong>{onlineRiderCount}</strong></article>
            <article className="portal-card"><span>COD cash outstanding</span><strong>₹{codPendingTotal}</strong></article>
          </section>
          <details className="admin-section" id="admin-analytics">
            <summary className="admin-section-summary">
              <span><strong>Site analytics</strong><small>Page views by day and page · last 14 days</small></span>
              <span className="admin-section-count">{analytics ? `${analytics.total} page views` : "Loading analytics"}</span>
            </summary>
            <section className="admin-section-content">
              {analyticsError && <p className="portal-error" role="status">{analyticsError}</p>}
              {analytics ? (
                <>
                  <div className="portal-stats admin-analytics-stats">
                    <article className="portal-card"><span>Page views · 14 days</span><strong>{analytics.total}</strong></article>
                    <article className="portal-card"><span>Home page views · 14 days</span><strong>{analytics.pages.find((page) => page.path === "/")?.visits || 0}</strong></article>
                    <article className="portal-card"><span>Pages visited</span><strong>{analytics.pages.length}</strong></article>
                  </div>
                  <article className="portal-card admin-analytics-card">
                    <div className="portal-row">
                      <strong>Daily page views</strong>
                      <button disabled={analyticsBusy} onClick={refreshAnalytics}>
                        {analyticsBusy ? "Refreshing…" : "Refresh"}
                      </button>
                    </div>
                    <PageViewsChart daily={analytics.daily} />
                  </article>
                  <article className="portal-card">
                    <h3>Page visits</h3>
                    <div className="admin-analytics-pages">
                      {analytics.pages.map((page) => (
                        <div className="portal-row" key={page.path}>
                          <span>{page.path === "/" ? "Home" : page.path}</span>
                          <strong>{page.visits}</strong>
                        </div>
                      ))}
                      {!analytics.pages.length && <p className="portal-muted">No page views recorded yet.</p>}
                    </div>
                  </article>
                </>
              ) : !analyticsError ? (
                <p className="portal-muted">Loading page analytics…</p>
              ) : (
                <button disabled={analyticsBusy} onClick={refreshAnalytics}>Retry analytics</button>
              )}
            </section>
          </details>
          <details className="admin-section" id="admin-orders" open>
            <summary className="admin-section-summary">
              <span><strong>Active orders</strong><small>Orders that still need fulfillment or admin action</small></span>
              <span className="admin-section-count">{pendingOrderCount} active</span>
            </summary>
            <section className="portal-list admin-section-content">
              {orders.map((order) => renderOrderCard(order))}
              {!orders.length && <p className="portal-muted">No active orders right now. Closed orders are in Order history.</p>}
            </section>
          </details>
          <details className="admin-section" id="admin-order-history">
            <summary className="admin-section-summary">
              <span><strong>Order history</strong><small>Delivered, rejected, and cancelled orders · payment follow-up remains available</small></span>
              <span className="admin-section-count">{historyOrders.length} loaded{historyHasMore ? " · more available" : ""}</span>
            </summary>
            <section className="portal-list admin-section-content">
              {historyOrders.map((order) => renderOrderCard(order, true))}
              {!historyOrders.length && <p className="portal-muted">No closed orders yet.</p>}
              {historyHasMore && (
                <button
                  className="admin-button-secondary admin-history-load-more"
                  disabled={historyLoading}
                  onClick={loadOlderHistory}
                >
                  {historyLoading ? "Loading…" : "Load older orders"}
                </button>
              )}
            </section>
          </details>
          <details className="admin-section" id="admin-customers">
            <summary className="admin-section-summary">
              <span><strong>Customers</strong><small>Customer accounts and profile details</small></span>
              <span className="admin-section-count">{customers.length} accounts</span>
            </summary>
            <section className="portal-list admin-section-content">
              {customers.map((customer) => (
                <article className="portal-card" key={customer.id}>
                  <strong>{customer.name || "Name not set"}</strong>
                  {customer.username && <p className="portal-muted">@{customer.username}</p>}
                  {customer.email && <p>{customer.email}</p>}
                  {customer.phone && <p>{customer.phone}</p>}
                  {(customer.age !== null && customer.age !== undefined) && <p className="portal-muted">Age: {customer.age}</p>}
                  {customer.provider && <p className="portal-muted">Sign-in: {customer.provider}</p>}
                </article>
              ))}
              {!customers.length && <p className="portal-muted">No customer accounts found yet.</p>}
            </section>
          </details>
          <details className="admin-section" id="admin-menu" open>
            <summary className="admin-section-summary">
              <span><strong>Menu &amp; prices</strong><small>Expand a category to edit item pricing and availability</small></span>
              <span className="admin-section-count">{menu.length} items · {menuGroups.length} categories</span>
            </summary>
            <div className="admin-section-content admin-menu-groups">
              {menuGroups.map(([category, items]) => (
                <details className="admin-menu-category" key={category}>
                  <summary>
                    <strong>{category}</strong>
                    <span>{items.length} items</span>
                  </summary>
                  <section className="admin-menu-items">
                    {items.map((item) => (
                      <article className="portal-card admin-menu-item" key={item.id}>
                        <div className="portal-form admin-menu-fields">
                          <input
                            aria-label={`Name for ${item.name}`}
                            value={menuNames[item.id] ?? ""}
                            onChange={(event) => setMenuNames({ ...menuNames, [item.id]: event.target.value })}
                            placeholder="Item name"
                          />
                          <input
                            aria-label={`Category for ${item.name}`}
                            value={menuCategories[item.id] ?? ""}
                            onChange={(event) => setMenuCategories({ ...menuCategories, [item.id]: event.target.value })}
                            placeholder="Category"
                          />
                          <input
                            aria-label={`Subcategory for ${item.name}`}
                            value={menuSubcategories[item.id] ?? ""}
                            onChange={(event) => setMenuSubcategories({ ...menuSubcategories, [item.id]: event.target.value })}
                            placeholder="Subcategory"
                          />
                          <textarea
                            aria-label={`Description for ${item.name}`}
                            value={descriptions[item.id] ?? ""}
                            onChange={(event) => setDescriptions({ ...descriptions, [item.id]: event.target.value })}
                            placeholder="Food description"
                            maxLength={500}
                          />
                        </div>
                        <div className="admin-menu-photo">
                          {item.image_url
                            ? <img src={item.image_url} alt="" loading="lazy" />
                            : <span className="portal-muted">No photo</span>}
                          <label>
                            {uploadingImageId === item.id ? "Uploading…" : "Upload photo"}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/avif"
                              disabled={Boolean(uploadingImageId)}
                              onChange={(event) => uploadMenuPhoto(item, event)}
                            />
                          </label>
                          {item.image_url && (
                            <button
                              type="button"
                              className="admin-menu-photo-remove"
                              disabled={Boolean(uploadingImageId)}
                              onClick={() => removeMenuPhoto(item)}
                            >
                              Remove photo
                            </button>
                          )}
                        </div>
                        <div className="portal-form admin-menu-controls">
                          <input aria-label={`Price for ${item.name}`} type="number" min="0" step="1" value={prices[item.id]} onChange={(event) => setPrices({ ...prices, [item.id]: event.target.value })} placeholder={item.quote_only ? "Set price (₹)" : "Price (₹)"} />
                          <label><input type="checkbox" checked={item.active} onChange={(event) => setMenu(menu.map((entry) => entry.id === item.id ? { ...entry, active: event.target.checked } : entry))} /> Available</label>
                          <button onClick={() => updateMenu(item)}>Save</button>
                        </div>
                      </article>
                    ))}
                  </section>
                </details>
              ))}
            </div>
          </details>
          <details className="admin-section" id="admin-reviews">
            <summary className="admin-section-summary">
              <span><strong>Reviews</strong><small>Moderate customer feedback</small></span>
              <span className="admin-section-count">Manage reviews</span>
            </summary>
            <div className="admin-section-content">
              <StaffReviews accessToken={session.access_token} />
            </div>
          </details>
          <details className="admin-section" id="admin-coupons">
            <summary className="admin-section-summary">
              <span><strong>Coupons</strong><small>Create and manage discounts</small></span>
              <span className="admin-section-count">{coupons.length} codes</span>
            </summary>
            <section className="portal-card admin-section-content">
            <form className="portal-form" onSubmit={saveMinimumOrder}>
              <label>
                Minimum order total (₹)
                <input
                  type="number"
                  required
                  min="0"
                  step="1"
                  value={minimumOrderTotalInr}
                  onChange={(event) => setMinimumOrderTotalInr(event.target.value)}
                  aria-label="Minimum order total in rupees"
                />
              </label>
              <button type="submit">Save minimum order</button>
            </form>
            <p className="portal-muted">Minimum order is checked after coupon discounts and includes the delivery fee. Delivery remains ₹29 below ₹199 and free at ₹199 or above.</p>
            <form className="portal-form" onSubmit={saveCoupon}>
              <input
                required
                minLength={3}
                maxLength={32}
                pattern="[A-Za-z0-9-]+"
                value={couponDraft.code}
                readOnly={Boolean(editingCoupon)}
                onChange={(event) => setCouponDraft({ ...couponDraft, code: event.target.value.toUpperCase() })}
                placeholder="Coupon code"
                aria-label="Coupon code"
              />
              <select value={couponDraft.discountType} onChange={(event) => setCouponDraft({ ...couponDraft, discountType: event.target.value })} aria-label="Discount type">
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount (₹)</option>
              </select>
              <input
                type="number"
                required
                min="1"
                max={couponDraft.discountType === "percent" ? "100" : undefined}
                step="1"
                value={couponDraft.discountValue}
                onChange={(event) => setCouponDraft({ ...couponDraft, discountValue: event.target.value })}
                placeholder={couponDraft.discountType === "percent" ? "Percent off" : "₹ off"}
                aria-label="Discount value"
              />
              <input
                type="number"
                min="0"
                step="1"
                value={couponDraft.minimumSubtotalInr}
                onChange={(event) => setCouponDraft({ ...couponDraft, minimumSubtotalInr: event.target.value })}
                placeholder="Minimum subtotal (₹)"
                aria-label="Minimum items subtotal"
              />
              <label>Starts<input type="datetime-local" value={couponDraft.startsAt} onChange={(event) => setCouponDraft({ ...couponDraft, startsAt: event.target.value })} /></label>
              <label>Expires<input type="datetime-local" value={couponDraft.expiresAt} onChange={(event) => setCouponDraft({ ...couponDraft, expiresAt: event.target.value })} /></label>
              <button type="submit">{editingCoupon ? "Save coupon" : "Create coupon"}</button>
              {editingCoupon && <button type="button" onClick={() => {
                setEditingCoupon("");
                setCouponDraft({ code: "", discountType: "percent", discountValue: "10", minimumSubtotalInr: "0", startsAt: "", expiresAt: "" });
              }}>Cancel edit</button>}
            </form>
            <div className="portal-list">
              {coupons.map((coupon) => (
                <article className="portal-card portal-row" key={coupon.code}>
                  <div>
                    <strong>{coupon.code} · {coupon.discount_type === "percent" ? `${coupon.discount_value}%` : `₹${coupon.discount_value}`} off</strong>
                    <p className="portal-muted">
                      Min subtotal ₹{coupon.minimum_subtotal_inr} · {coupon.active ? "Active" : "Inactive"}
                      {coupon.expires_at ? ` · Expires ${new Date(coupon.expires_at).toLocaleString()}` : ""}
                    </p>
                  </div>
                  <div className="portal-form">
                    <button onClick={() => editCoupon(coupon)}>Edit</button>
                    <button onClick={() => toggleCoupon(coupon)}>{coupon.active ? "Deactivate" : "Activate"}</button>
                  </div>
                </article>
              ))}
              {!coupons.length && <p className="portal-muted">No coupons configured.</p>}
            </div>
            </section>
          </details>
          <details className="admin-section" id="admin-staff">
            <summary className="admin-section-summary">
              <span><strong>Staff accounts</strong><small>Manage admin, kitchen, and rider access</small></span>
              <span className="admin-section-count">{staff.length} accounts · {onlineRiderCount} riders online</span>
            </summary>
            <section className="portal-card admin-section-content">
            <p className="portal-muted">The user must first sign in once with their email. Then assign their kitchen or rider role here.</p>
            <form className="portal-form" onSubmit={assignRole}>
              <input type="email" required value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)} placeholder="Staff email" aria-label="Staff email" />
              <select value={staffRole} onChange={(event) => setStaffRole(event.target.value)} aria-label="Staff role">
                <option value="kitchen">Kitchen</option>
                <option value="rider">Rider</option>
                <option value="admin">Admin</option>
              </select>
              <button type="submit">Assign role</button>
            </form>
            <div className="portal-list">
              {staff.map((member) => (
                <div className="portal-row" key={member.id}>
                  <span>{member.email}</span>
                  <strong>{member.role}{member.role === "rider" ? ` · ${member.online ? "online" : "offline"}` : ""}</strong>
                </div>
              ))}
            </div>
            </section>
          </details>
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
