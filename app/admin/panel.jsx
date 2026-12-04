"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import PasswordLogin from "../auth/password-login";
import StaffReviews from "../reviews/staff-reviews";

const NEXT_ORDER_STATUSES = {
  placed: ["accepted", "rejected", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["picked_up", "cancelled"],
  picked_up: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"]
};
const INDIA_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

function pushKeyFromBase64(value) {
  const padded = `${value}${"=".repeat((4 - value.length % 4) % 4)}`;
  const bytes = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

export default function AdminPanel() {
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [email, setEmail] = useState("");
  const [orders, setOrders] = useState([]);
  const [menu, setMenu] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [staff, setStaff] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState("kitchen");
  const [prices, setPrices] = useState({});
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
    try {
      const [orderData, menuData, staffData, customerData, couponData] = await Promise.all([
        api("/api/admin/orders"),
        api("/api/admin/menu"),
        api("/api/admin/staff"),
        api("/api/admin/customers"),
        api("/api/admin/coupons")
      ]);
      setOrders(orderData.orders);
      setMenu(menuData.items);
      setStaff(staffData.staff);
      setCustomers(customerData.customers);
      setCoupons(couponData.coupons);
      setPrices(Object.fromEntries(menuData.items.map((item) => [item.id, item.price_inr ?? ""])));
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  }

  useEffect(() => { loadAdminData(); }, [session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin") return;
    const refreshOrders = async () => {
      try {
        const orderData = await api("/api/admin/orders");
        setOrders(orderData.orders);
      } catch (error) {
        setMessage(error.message);
      }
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
      await api("/api/admin/menu", { method: "PATCH", body: JSON.stringify(body) });
      setMessage(`${item.name} saved.`);
      await loadAdminData();
    } catch (error) {
      setMessage(error.message);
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
      setMessage(riderId ? "Rider offer sent; waiting for acceptance." : "Assignment cleared; automatic dispatch restarted.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function updateRefund(order, action) {
    const value = window.prompt(action === "processed"
      ? "Enter the payment provider's refund reference:"
      : "Why did the refund fail?");
    if (!value?.trim()) return;
    try {
      await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({
          orderId: order.id,
          refundAction: action,
          ...(action === "processed" ? { reference: value.trim() } : { note: value.trim() })
        })
      });
      await loadAdminData();
      setMessage(action === "processed" ? "Refund marked as issued." : "Refund marked as failed.");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function updateSettlement(order, action) {
    try {
      await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, settlementAction: action })
      });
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
      await api("/api/admin/orders", {
        method: "PATCH",
        body: JSON.stringify({ orderId: order.id, riderPayoutAction: "mark_paid" })
      });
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
  const todayInIndia = INDIA_DATE.format(new Date());
  const todayOrders = orders.filter((order) =>
    INDIA_DATE.format(new Date(order.created_at)) === todayInIndia
  );
  const todaySales = todayOrders
    .filter((order) => order.status === "delivered")
    .reduce((sum, order) => sum + order.total_inr, 0);
  const pendingOrderCount = orders.filter((order) =>
    !["delivered", "rejected", "cancelled"].includes(order.status)
  ).length;
  const onlineRiderCount = staff.filter((member) => member.role === "rider" && member.online).length;
  const codPendingTotal = orders
    .filter((order) => order.payment_method === "cod" &&
      !["rejected", "cancelled"].includes(order.status) &&
      order.cod_cash_status !== "received_by_admin")
    .reduce((sum, order) => sum + order.total_inr, 0);
  return (
    <main className="portal">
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
            <span>Signed in as <strong>{session.user.email}</strong></span>
            <button onClick={signOut}>Sign out</button>
          </section>
          <section className="portal-card">
            <h2>Admin alerts</h2>
            <p className="portal-muted">Enable Web Push for kitchen orders unacknowledged after 60 seconds and accepted orders still waiting for a rider.</p>
            <button onClick={enableAdminAlerts}>Enable admin alerts</button>
          </section>
          <section className="portal-stats" aria-label="Today's operations">
            <article className="portal-card"><span>Today's orders</span><strong>{todayOrders.length}</strong></article>
            <article className="portal-card"><span>Today's delivered sales</span><strong>₹{todaySales}</strong></article>
            <article className="portal-card"><span>Pending orders</span><strong>{pendingOrderCount}</strong></article>
            <article className="portal-card"><span>Online riders</span><strong>{onlineRiderCount}</strong></article>
            <article className="portal-card"><span>COD cash outstanding</span><strong>₹{codPendingTotal}</strong></article>
          </section>
          <h2>Customers</h2>
          <section className="portal-list">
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
          <h2>Orders</h2>
          <section className="portal-list">
            {orders.map((order) => (
              <article className="portal-card" key={order.id}>
                <div className="portal-row">
                  <div><strong>{order.order_number}</strong><p className="portal-muted">{order.customer_name} · {order.customer_phone}</p></div>
                  <strong>₹{order.total_inr}</strong>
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
                    <div className="portal-form">
                      <button disabled={busy} onClick={() => updateRefund(order, "processed")}>Mark refund issued</button>
                      <button disabled={busy} onClick={() => updateRefund(order, "failed")}>Mark refund failed</button>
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
                <select aria-label={`Update status for ${order.order_number}`} value={order.status} disabled={!NEXT_ORDER_STATUSES[order.status]?.length} onChange={(event) => updateStatus(order, event.target.value)}>
                  {[order.status, ...(NEXT_ORDER_STATUSES[order.status] || [])].map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                </select>
                <label>Rider
                  <select aria-label={`Assign rider for ${order.order_number}`} value={order.assigned_rider_id || ""} disabled={!["accepted", "preparing", "ready"].includes(order.status)} onChange={(event) => assignRider(order, event.target.value)}>
                    <option value="">Unassigned</option>
                    {staff.filter((member) => member.role === "rider").map((rider) => (
                      <option key={rider.id} value={rider.id}>{rider.email} — {rider.online ? "online" : "offline"}</option>
                    ))}
                  </select>
                </label>
              </article>
            ))}
          </section>
          <h2>Menu and prices</h2>
          <section className="portal-list">
            {menu.map((item) => (
              <article className="portal-card portal-row" key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <p className="portal-muted">{item.category}{item.subcategory ? ` · ${item.subcategory}` : ""}{item.quote_only ? " · Price on request" : ""}</p>
                </div>
                <div className="portal-form">
                  <input aria-label={`Price for ${item.name}`} type="number" min="0" step="1" value={prices[item.id]} onChange={(event) => setPrices({ ...prices, [item.id]: event.target.value })} placeholder={item.quote_only ? "Set price (₹)" : "Price (₹)"} />
                  <label><input type="checkbox" checked={item.active} onChange={(event) => setMenu(menu.map((entry) => entry.id === item.id ? { ...entry, active: event.target.checked } : entry))} /> Available</label>
                  <button onClick={() => updateMenu(item)}>Save</button>
                </div>
              </article>
            ))}
          </section>
          <StaffReviews accessToken={session.access_token} />
          <h2>Coupons</h2>
          <section className="portal-card">
            <p className="portal-muted">Coupons apply to the items subtotal; the ₹150 minimum is checked after the discount. One code can be used per order, without a usage cap.</p>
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
          <h2>Staff accounts</h2>
          <section className="portal-card">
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
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
