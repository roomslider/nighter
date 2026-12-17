"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import PasswordLogin from "../auth/password-login";
import DeliveryMap from "../maps/delivery-map";
import { uploadMenuImage } from "../../lib/cloudinary-upload.js";
import styles from "./admin-menu.module.css";

const ADMIN_SECTIONS = [
  "Dashboard",
  "Orders",
  "Earnings",
  "Rider",
  "Staff",
  "Menu",
  "Send notification",
  "User"
];

const ORDER_STATUS_LABELS = {
  pending_payment: "Payment pending",
  placed: "New",
  accepted: "Accepted",
  preparing: "Preparing",
  ready: "Ready",
  picked_up: "Picked up",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  rejected: "Rejected",
  cancelled: "Cancelled"
};

const ORDER_STATUS_CLASSES = {
  pending_payment: "statusPending",
  placed: "statusNew",
  accepted: "statusAccepted",
  preparing: "statusPreparing",
  ready: "statusReady",
  picked_up: "statusPickedUp",
  out_for_delivery: "statusOutForDelivery",
  delivered: "statusDelivered",
  rejected: "statusClosed",
  cancelled: "statusClosed"
};

const RIDER_ORDER_STATUS_LABELS = {
  accepted: "Accepted by rider",
  preparing: "Preparing",
  ready: "Ready for pickup",
  picked_up: "Picked up",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered"
};

const RIDER_OFFER_STATE_LABELS = {
  offered: "Not accepted yet",
  declined: "Rider declined",
  timed_out: "No response · timed out"
};

const NOTIFICATION_TEMPLATES = [
  { id: "morning", title: "Good morning 🌞", body: "Utho bestie! Aaj ka first tasty scene Nighters ke saath set karo 🍳" },
  { id: "breakfast", title: "Breakfast ka mood? 🥪", body: "Subah ka hunger alert aa gaya 👀 Apna breakfast pick karo, baaki hum dekh lenge." },
  { id: "midday", title: "Midday munchies 😋", body: "Kaam ke beech ek tasty break toh banta hai. Aaj kya khaane ka scene hai?" },
  { id: "biryani", title: "Biryani calling 🍛", body: "Aaj cravings ko seen-zone mat karo. Biryani order karo, khush ho jao ✨" },
  { id: "snack", title: "Snack o’clock? 🍟", body: "Thoda break, thoda bite, full vibe. Apna next snack yahan choose karo 😎" },
  { id: "evening", title: "6 PM cravings are real 🌆", body: "Shaam ho gayi bestie—chai ke saath kuch yummy ho jaaye? ☕" },
  { id: "rolls", title: "Roll into dinner 🌯", body: "Dinner ka decision pending? Ek solid roll se aaj ka scene sorted." },
  { id: "late-night", title: "Late-night hunger? 🌙", body: "Raat ki cravings ko ignore karna is not the vibe 👀 Menu check karo." },
  { id: "treat", title: "You deserve a treat 🍰", body: "Aaj ka little reward? Kuch delicious order karo—because why not ✨" },
  { id: "mood", title: "Mood: something delicious 🤤", body: "Tum mood batao, Nighters menu ready hai. Aaj kis dish ka scene hai?" }
];

const LOGIN_PROVIDER_LABELS = {
  email: "Email",
  google: "Google",
  phone: "Phone OTP",
  apple: "Apple"
};

function getWhatsAppUrl(phone, name) {
  let number = String(phone || "").replace(/\D/g, "");
  if (number.length === 10) number = `91${number}`;
  else if (number.startsWith("0") && number.length === 11) number = `91${number.slice(1)}`;
  if (number.length < 10 || number.length > 15) return "";
  const greeting = name ? `Hi ${name}, this is Nighters.` : "Hi, this is Nighters.";
  return `https://wa.me/${number}?text=${encodeURIComponent(greeting)}`;
}

function getIndiaDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export default function AdminPanel() {
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("Dashboard");
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [adminOrders, setAdminOrders] = useState([]);
  const [orderRiders, setOrderRiders] = useState([]);
  const [orderRidersLoading, setOrderRidersLoading] = useState(false);
  const [orderRidersError, setOrderRidersError] = useState("");
  const [orderRiderSelection, setOrderRiderSelection] = useState({});
  const [orderRiderAssigningId, setOrderRiderAssigningId] = useState("");
  const [manualRiderOffers, setManualRiderOffers] = useState({});
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [orderCancelTargetId, setOrderCancelTargetId] = useState("");
  const [orderCancelReason, setOrderCancelReason] = useState("");
  const [orderCancellingId, setOrderCancellingId] = useState("");
  const [orderActionMessage, setOrderActionMessage] = useState("");
  const [orderActionError, setOrderActionError] = useState("");
  const [openMapOrderId, setOpenMapOrderId] = useState("");
  const [earningsDate, setEarningsDate] = useState(getIndiaDate);
  const [earningType, setEarningType] = useState("cafe");
  const [earningsData, setEarningsData] = useState(null);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [earningsError, setEarningsError] = useState("");
  const [settlementUpdatingOrderId, setSettlementUpdatingOrderId] = useState("");
  const [pendingRiderPayoutOrder, setPendingRiderPayoutOrder] = useState(null);
  const [pendingBulkSettlement, setPendingBulkSettlement] = useState("");
  const [bulkSettlementUpdating, setBulkSettlementUpdating] = useState(false);
  const [riders, setRiders] = useState([]);
  const [ridersLoading, setRidersLoading] = useState(false);
  const [ridersError, setRidersError] = useState("");
  const [staff, setStaff] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState("kitchen");
  const [newStaffEmail, setNewStaffEmail] = useState("");
  const [newStaffPassword, setNewStaffPassword] = useState("");
  const [newStaffRole, setNewStaffRole] = useState("kitchen");
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffRemovalConfirmId, setStaffRemovalConfirmId] = useState("");
  const [staffRemovingId, setStaffRemovingId] = useState("");
  const [menuItems, setMenuItems] = useState([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState("");
  const [menuEditor, setMenuEditor] = useState(null);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuEditError, setMenuEditError] = useState("");
  const [menuUpdatingItemId, setMenuUpdatingItemId] = useState("");
  const [notificationSchedules, setNotificationSchedules] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [notificationTitle, setNotificationTitle] = useState("");
  const [notificationBody, setNotificationBody] = useState("");
  const [notificationAudience, setNotificationAudience] = useState("customers");
  const [notificationSending, setNotificationSending] = useState(false);
  const [notificationResult, setNotificationResult] = useState("");
  const [savingScheduleId, setSavingScheduleId] = useState("");
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersError, setCustomersError] = useState("");

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Admin access is not configured yet.");
      setAuthReady(true);
      return undefined;
    }

    const client = createBrowserClient(url, key);
    let active = true;
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage("Could not load the admin session.");
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Dashboard") {
      return undefined;
    }

    let active = true;
    const loadSummary = async () => {
      try {
        const response = await fetch("/api/admin/dashboard-summary", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load dashboard counts.");
        if (active) {
          setSummary(body.summary);
          setSummaryError("");
        }
      } catch (error) {
        if (active) setSummaryError(error.message);
      }
    };

    void loadSummary();
    const interval = window.setInterval(loadSummary, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Menu") {
      return undefined;
    }

    let active = true;
    setMenuLoading(true);
    const loadMenu = async () => {
      try {
        const response = await fetch("/api/admin/menu", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load the menu.");
        if (active) {
          setMenuItems(body.items);
          setMenuError("");
        }
      } catch (error) {
        if (active) setMenuError(error.message);
      } finally {
        if (active) setMenuLoading(false);
      }
    };

    void loadMenu();
    const interval = window.setInterval(loadMenu, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Send notification") {
      return undefined;
    }

    let active = true;
    setNotificationsLoading(true);
    const loadSchedules = async () => {
      try {
        const response = await fetch("/api/admin/notifications", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load notification schedules.");
        if (active) {
          setNotificationSchedules(body.schedules);
          setNotificationsError("");
        }
      } catch (error) {
        if (active) setNotificationsError(error.message);
      } finally {
        if (active) setNotificationsLoading(false);
      }
    };

    void loadSchedules();
    return () => {
      active = false;
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "User") {
      return undefined;
    }

    let active = true;
    setCustomersLoading(true);
    const loadCustomers = async () => {
      try {
        const response = await fetch("/api/admin/customers", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load users.");
        if (active) {
          setCustomers(body.customers);
          setCustomersError("");
        }
      } catch (error) {
        if (active) setCustomersError(error.message);
      } finally {
        if (active) setCustomersLoading(false);
      }
    };

    void loadCustomers();
    const interval = window.setInterval(loadCustomers, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Rider") {
      return undefined;
    }

    let active = true;
    setRidersLoading(true);
    const loadRiders = async () => {
      try {
        const response = await fetch("/api/admin/riders/overview", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load rider status.");
        if (active) {
          setRiders(body.riders);
          setRidersError("");
        }
      } catch (error) {
        if (active) setRidersError(error.message);
      } finally {
        if (active) setRidersLoading(false);
      }
    };

    void loadRiders();
    const interval = window.setInterval(loadRiders, 15_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Staff") {
      return undefined;
    }

    let active = true;
    setStaffLoading(true);
    const loadStaff = async () => {
      try {
        const response = await fetch("/api/admin/staff", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load staff.");
        if (active) {
          setStaff(body.staff);
          setStaffError("");
        }
      } catch (error) {
        if (active) setStaffError(error.message);
      } finally {
        if (active) setStaffLoading(false);
      }
    };

    void loadStaff();
    const interval = window.setInterval(loadStaff, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Orders") {
      return undefined;
    }

    let active = true;
    setOrdersLoading(true);
    setOrderRidersLoading(true);
    const loadOrders = async () => {
      try {
        const response = await fetch("/api/admin/orders", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load orders.");
        if (active) {
          setAdminOrders(body.orders);
          setOrdersError("");
        }
      } catch (error) {
        if (active) setOrdersError(error.message);
      } finally {
        if (active) setOrdersLoading(false);
      }
    };
    const loadOrderRiders = async () => {
      try {
        const response = await fetch("/api/admin/staff", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load riders.");
        if (active) {
          setOrderRiders((body.staff || []).filter((member) => member.role === "rider"));
          setOrderRidersError("");
        }
      } catch (error) {
        if (active) {
          setOrderRiders([]);
          setOrderRidersError(error.message);
        }
      } finally {
        if (active) setOrderRidersLoading(false);
      }
    };

    void loadOrders();
    void loadOrderRiders();
    const interval = window.setInterval(loadOrders, 15_000);
    const ridersInterval = window.setInterval(loadOrderRiders, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearInterval(ridersInterval);
    };
  }, [activeSection, session]);

  useEffect(() => {
    if (session?.user.app_metadata?.role !== "admin" || activeSection !== "Earnings") {
      return undefined;
    }

    let active = true;
    setEarningsLoading(true);
    const loadEarnings = async () => {
      try {
        const response = await fetch(`/api/admin/earnings?date=${encodeURIComponent(earningsDate)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load earnings.");
        if (active) {
          setEarningsData(body);
          setEarningsError("");
        }
      } catch (error) {
        if (active) setEarningsError(error.message);
      } finally {
        if (active) setEarningsLoading(false);
      }
    };

    void loadEarnings();
    const interval = window.setInterval(loadEarnings, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [activeSection, earningsDate, session]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setMessage("Could not sign out.");
  }

  async function cancelAdminOrder(order) {
    if (!session?.access_token || orderCancellingId) return;
    const cancellationReason = orderCancelReason.trim();
    if (cancellationReason.length < 3) {
      setOrderActionError("Enter a cancellation reason (at least 3 characters).");
      return;
    }

    setOrderCancellingId(order.id);
    setOrderActionError("");
    setOrderActionMessage("");
    try {
      const response = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          orderId: order.id,
          status: "cancelled",
          cancellationReason
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not cancel this order.");
      setAdminOrders((current) => current.map((item) =>
        item.id === order.id ? { ...item, ...body.order, deliveryOtp: null } : item
      ));
      setOrderCancelTargetId("");
      setOrderCancelReason("");
      setOrderActionMessage(body.order.refund_status === "pending"
        ? `${order.order_number} cancelled. Refund is pending.`
        : `${order.order_number} cancelled.`);
      if (body.notificationWarning) setOrderActionError(body.notificationWarning);
    } catch (error) {
      setOrderActionError(error.message);
    } finally {
      setOrderCancellingId("");
    }
  }

  async function assignAdminOrderRider(order) {
    const riderId = orderRiderSelection[order.id];
    if (!session?.access_token || !riderId || orderRiderAssigningId) return;

    setOrderRiderAssigningId(order.id);
    setOrderActionError("");
    setOrderActionMessage("");
    try {
      const response = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ orderId: order.id, riderId })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not assign this rider.");
      setAdminOrders((current) => current.map((item) =>
        item.id === order.id
          ? {
            ...item,
            ...body.order,
            status: body.order.workflow_status || item.status
          }
          : item
      ));
      setOrderRiderSelection((current) => ({ ...current, [order.id]: "" }));
      const rider = orderRiders.find((item) => item.id === riderId);
      setManualRiderOffers((current) => ({
        ...current,
        [order.id]: { riderId, expiresAt: Date.now() + 120_000 }
      }));
      setOrderActionMessage(
        `Manual offer for ${order.order_number} sent to ${rider?.email || "the rider"}.`
      );
    } catch (error) {
      setOrderActionError(error.message);
    } finally {
      setOrderRiderAssigningId("");
    }
  }

  async function updateOrderSettlement(order, action) {
    if (!session?.access_token || settlementUpdatingOrderId) return;
    const riderPayout = action === "rider_payout";

    setSettlementUpdatingOrderId(order.id);
    setEarningsError("");
    try {
      const response = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          orderId: order.id,
          ...(riderPayout
            ? { riderPayoutAction: "mark_paid" }
            : { settlementAction: action })
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update settlement.");
      setEarningsData((current) => current && ({
        ...current,
        orders: current.orders.map((item) =>
          item.id === order.id ? { ...item, ...result.order } : item
        )
      }));
    } catch (error) {
      setEarningsError(error.message);
    } finally {
      setSettlementUpdatingOrderId("");
    }
  }

  async function settleEarningGroup(action, riderId = "") {
    if (!session?.access_token || bulkSettlementUpdating || settlementUpdatingOrderId) return;
    setBulkSettlementUpdating(true);
    setEarningsError("");
    try {
      const response = await fetch("/api/admin/earnings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          date: earningsDate,
          action,
          ...(action === "settle_rider" ? { riderId } : {})
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not settle this group.");
      const updatedById = new Map((body.updatedOrders || []).map((order) => [order.id, order]));
      setEarningsData((current) => current && ({
        ...current,
        orders: current.orders.map((order) => ({
          ...order,
          ...(updatedById.get(order.id) || {})
        }))
      }));
      setPendingBulkSettlement("");
      if (body.skippedCount) {
        setEarningsError(`${body.skippedCount} order${body.skippedCount === 1 ? " was" : "s were"} updated elsewhere; review the refreshed totals.`);
      }
    } catch (error) {
      setEarningsError(error.message);
    } finally {
      setBulkSettlementUpdating(false);
    }
  }

  async function assignStaffRole(event) {
    event.preventDefault();
    if (!session?.access_token || staffSaving) return;
    setStaffSaving(true);
    setStaffError("");
    try {
      const response = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ email: staffEmail, role: staffRole })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not assign staff access.");
      setStaff((current) => [
        ...current.filter((member) => member.id !== body.staff.id),
        body.staff
      ]);
      setStaffEmail("");
    } catch (error) {
      setStaffError(error.message);
    } finally {
      setStaffSaving(false);
    }
  }

  async function createStaffAccount(event) {
    event.preventDefault();
    if (!session?.access_token || staffSaving) return;
    setStaffSaving(true);
    setStaffError("");
    try {
      const response = await fetch("/api/admin/staff", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          email: newStaffEmail,
          password: newStaffPassword,
          role: newStaffRole
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not create staff account.");
      setStaff((current) => [...current, body.staff]);
      setNewStaffEmail("");
      setNewStaffPassword("");
      setNewStaffRole("kitchen");
    } catch (error) {
      setStaffError(error.message);
    } finally {
      setStaffSaving(false);
    }
  }

  async function removeStaffAccess(member) {
    if (!session?.access_token || staffRemovingId) return;
    setStaffRemovingId(member.id);
    setStaffError("");
    try {
      const response = await fetch("/api/admin/staff", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ userId: member.id })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not remove staff access.");
      setStaff((current) => current.filter((item) => item.id !== member.id));
      setStaffRemovalConfirmId("");
    } catch (error) {
      setStaffError(error.message);
    } finally {
      setStaffRemovingId("");
    }
  }

  function useNotificationTemplate(template) {
    setNotificationTitle(template.title);
    setNotificationBody(template.body);
    setNotificationResult("");
  }

  async function sendNotification(event) {
    event.preventDefault();
    if (!session?.access_token) return;

    setNotificationSending(true);
    setNotificationResult("");
    setNotificationsError("");
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          title: notificationTitle,
          body: notificationBody,
          audience: notificationAudience
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send this notification.");
      setNotificationResult(result.message);
    } catch (error) {
      setNotificationsError(error.message);
    } finally {
      setNotificationSending(false);
    }
  }

  async function saveNotificationSchedule(schedule) {
    if (!session?.access_token || savingScheduleId) return;

    setSavingScheduleId(schedule.id);
    setNotificationsError("");
    setNotificationResult("");
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          id: schedule.id,
          sendTime: schedule.send_time.slice(0, 5),
          title: schedule.title,
          body: schedule.body,
          active: schedule.active
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this schedule.");
      setNotificationSchedules((current) => current.map((item) =>
        item.id === result.schedule.id ? result.schedule : item
      ));
      setNotificationResult(`${schedule.label} schedule saved.`);
    } catch (error) {
      setNotificationsError(error.message);
    } finally {
      setSavingScheduleId("");
    }
  }

  function openMenuEditor(item) {
    const basePrice = item.base_price_inr ?? item.price_inr ?? "";
    const displayPrice = item.display_price_inr ?? item.price_inr ?? basePrice;
    setMenuEditError("");
    setMenuEditor({
      item,
      basePrice,
      markup: item.commission_exempt === true || item.quote_only
        ? "0"
        : String(Math.max(0, Number(displayPrice || 0) - Number(basePrice || 0))),
      description: item.description || "",
      quoteOnly: item.quote_only === true,
      imageFile: null
    });
  }

  async function saveMenuEdit(event) {
    event.preventDefault();
    if (!menuEditor || !session?.access_token) return;

    const basePrice = Number(menuEditor.basePrice);
    if (!menuEditor.quoteOnly && (!Number.isInteger(basePrice) || basePrice < 0)) {
      setMenuEditError("Enter a non-negative whole-number base price.");
      return;
    }
    const markup = Number(menuEditor.markup);
    if (!menuEditor.quoteOnly && menuEditor.item.commission_exempt !== true &&
        (!Number.isInteger(markup) || markup < 0)) {
      setMenuEditError("Enter a non-negative whole-number markup.");
      return;
    }

    setMenuSaving(true);
    setMenuEditError("");
    try {
      const imageUrl = menuEditor.imageFile
        ? await uploadMenuImage(menuEditor.imageFile, session.access_token)
        : undefined;
      const response = await fetch("/api/admin/menu", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          id: menuEditor.item.id,
          description: menuEditor.description,
          quoteOnly: menuEditor.quoteOnly,
          ...(menuEditor.quoteOnly ? {} : {
            basePriceInr: basePrice,
            markupInr: menuEditor.item.commission_exempt === true ? 0 : markup
          }),
          ...(imageUrl ? { imageUrl } : {})
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update this menu item.");
      setMenuItems((items) => items.map((item) => item.id === body.item.id ? body.item : item));
      setMenuEditor(null);
    } catch (error) {
      setMenuEditError(error.message);
    } finally {
      setMenuSaving(false);
    }
  }

  async function toggleMenuItemActive(item) {
    if (!session?.access_token || menuUpdatingItemId) return;
    setMenuUpdatingItemId(item.id);
    setMenuError("");
    try {
      const response = await fetch("/api/admin/menu", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ id: item.id, active: !item.active })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update item availability.");
      setMenuItems((items) => items.map((current) => current.id === body.item.id ? body.item : current));
    } catch (error) {
      setMenuError(error.message);
    } finally {
      setMenuUpdatingItemId("");
    }
  }

  const earningsOrders = earningsData?.orders || [];
  const cafeOrdersPending = earningsOrders.filter((order) => order.kitchen_settlement_status !== "settled");
  const cafeSettlementTotal = earningsOrders.reduce((sum, order) => sum + order.cafe_earning_inr, 0);
  const cafeSettledTotal = earningsOrders
    .filter((order) => order.kitchen_settlement_status === "settled")
    .reduce((sum, order) => sum + order.cafe_earning_inr, 0);
  const cafePendingTotal = cafeOrdersPending.reduce((sum, order) => sum + order.cafe_earning_inr, 0);
  const cafeBlockedCount = cafeOrdersPending.filter((order) =>
    order.payment_method === "cod"
      ? order.cod_cash_status !== "received_by_admin" || order.payment_status !== "not_required"
      : order.payment_method !== "razorpay" || order.payment_status !== "paid"
  ).length;
  const riderSettlementGroups = Array.from(earningsOrders.reduce((groups, order) => {
    const key = order.assigned_rider_id || "unassigned";
    const group = groups.get(key) || {
      id: order.assigned_rider_id,
      email: order.assigned_rider_email || "Unassigned",
      orders: []
    };
    group.orders.push(order);
    groups.set(key, group);
    return groups;
  }, new Map()).values()).map((group) => ({
    ...group,
    total: group.orders.reduce((sum, order) => sum + order.rider_earning_inr, 0),
    settled: group.orders
      .filter((order) => order.rider_payout_status === "paid")
      .reduce((sum, order) => sum + order.rider_earning_inr, 0),
    pending: group.orders
      .filter((order) => order.rider_payout_status !== "paid")
      .reduce((sum, order) => sum + order.rider_earning_inr, 0),
    pendingOrders: group.orders.filter((order) => order.rider_payout_status !== "paid")
  }));

  if (!authReady) return null;

  if (!session) {
    return (
      <main className="portal admin-panel">
        <section className="portal-card">
          {supabase
            ? <PasswordLogin supabase={supabase} onMessage={setMessage} />
            : <p>{message || "Admin access is not configured yet."}</p>}
          {supabase && message && <p role="status" className="portal-muted">{message}</p>}
        </section>
      </main>
    );
  }

  if (session.user.app_metadata?.role !== "admin") {
    return (
      <main className="portal admin-panel">
        <section className="portal-card">
          <p>This account does not have the Nighters admin role.</p>
          <button disabled={!supabase} onClick={signOut}>Sign out</button>
          {message && <p role="status" className="portal-muted">{message}</p>}
        </section>
      </main>
    );
  }

  return (
    <>
      <main className="portal admin-panel" aria-label="Admin dashboard">
        {message && <p role="status" className="portal-error">{message}</p>}
        {activeSection === "Dashboard" ? (
          <section className={styles.dashboard}>
            <h1>Dashboard</h1>
            <div className={styles.summaryCards}>
              {[
                ["Total orders", summary?.totalOrders],
                ["Current orders", summary?.currentOrders],
                ["Delivered orders", summary?.deliveredOrders]
              ].map(([label, count]) => (
                <article className={styles.summaryCard} key={label}>
                  <span>{label}</span>
                  <strong>{count ?? (summaryError ? "—" : "Loading…")}</strong>
                </article>
              ))}
            </div>
            {summaryError && <p role="status" className="portal-error">{summaryError}</p>}
          </section>
        ) : activeSection === "Orders" ? (
          <section className={styles.orders}>
            <h1>Orders</h1>
            {ordersError && <p role="status" className="portal-error">{ordersError}</p>}
            {orderRidersError && <p role="status" className="portal-error">{orderRidersError}</p>}
            {orderActionError && <p role="alert" className="portal-error">{orderActionError}</p>}
            {orderActionMessage && <p role="status" className="portal-success">{orderActionMessage}</p>}
            {ordersLoading && !adminOrders.length
              ? <p className="portal-muted">Loading orders…</p>
              : adminOrders.length
                ? adminOrders.map((order) => {
                  const hasLocation = Number.isFinite(order.delivery_latitude) &&
                    Number.isFinite(order.delivery_longitude);
                  const statusLabel = ORDER_STATUS_LABELS[order.status] ||
                    order.status.replaceAll("_", " ");
                  const manualOffer = manualRiderOffers[order.id];
                  const manualOfferPending = manualOffer?.expiresAt > Date.now();
                  const manualOfferRider = orderRiders.find(
                    (rider) => rider.id === manualOffer?.riderId
                  );
                  return (
                    <article className={`portal-card ${styles.orderCard}`} key={order.id}>
                      <div className={styles.orderHeading}>
                        <h2>{order.order_number}</h2>
                        <span
                          className={`${styles.statusBadge} ${styles[ORDER_STATUS_CLASSES[order.status]] || ""}`}
                          aria-label={`Order status: ${statusLabel}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <p><strong>{order.customer_name}</strong>{order.customer_phone ? ` · ${order.customer_phone}` : ""}</p>
                      <p>{order.delivery_address}</p>
                      <p className="portal-muted">
                        ₹{order.total_inr} · {order.payment_method || "Payment not listed"} ·{" "}
                        {new Date(order.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      </p>
                      {order.assigned_rider_id && (
                        <p className="portal-muted">
                          Assigned rider · {orderRiders.find((rider) => rider.id === order.assigned_rider_id)?.email || "Assigned"}
                        </p>
                      )}
                      {!order.assigned_rider_id &&
                        ["accepted", "preparing", "ready"].includes(order.status) && (
                          manualOfferPending ? (
                            <p className="portal-muted">
                              Manual offer sent to {manualOfferRider?.email || "the rider"} · awaiting response.
                            </p>
                          ) : <div className={styles.orderRiderAssignment}>
                            <label>
                              Assign a rider
                              <select
                                value={orderRiderSelection[order.id] || ""}
                                disabled={orderRidersLoading || Boolean(orderRiderAssigningId)}
                                onChange={(event) => setOrderRiderSelection((current) => ({
                                  ...current,
                                  [order.id]: event.target.value
                                }))}
                              >
                                <option value="">
                                  {orderRidersLoading
                                    ? "Loading riders…"
                                    : orderRiders.length
                                      ? "Select rider"
                                      : "No rider accounts found"}
                                </option>
                                {orderRiders.map((rider) => (
                                  <option
                                    key={rider.id}
                                    value={rider.id}
                                    disabled={!rider.available}
                                  >
                                    {rider.email || "Rider"} · {!rider.available
                                      ? "busy"
                                      : rider.online
                                        ? "online"
                                        : "offline"}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              disabled={!orderRiderSelection[order.id] ||
                                Boolean(orderRiderAssigningId) ||
                                orderRidersLoading}
                              onClick={() => void assignAdminOrderRider(order)}
                            >
                              {orderRiderAssigningId === order.id ? "Assigning…" : "Assign rider"}
                            </button>
                          </div>
                        )}
                      {order.deliveryOtp && (
                        <p className="portal-success">Delivery OTP · <strong>{order.deliveryOtp}</strong> · Valid until delivery</p>
                      )}
                      {order.status === "cancelled" && order.refund_status === "pending" && (
                        <p className="portal-error">Refund pending · process the paid-order refund separately.</p>
                      )}
                      {!["delivered", "rejected", "cancelled"].includes(order.status) && (
                        orderCancelTargetId === order.id
                          ? (
                            <form
                              className={styles.cancelOrderForm}
                              onSubmit={(event) => {
                                event.preventDefault();
                                void cancelAdminOrder(order);
                              }}
                            >
                              <label>
                                Cancellation reason
                                <textarea
                                  required
                                  minLength={3}
                                  maxLength={300}
                                  rows={2}
                                  value={orderCancelReason}
                                  onChange={(event) => setOrderCancelReason(event.target.value)}
                                />
                              </label>
                              {order.payment_status === "paid" && (
                                <p className="portal-muted">The order will be cancelled and its refund marked pending.</p>
                              )}
                              <div>
                                <button type="submit" disabled={Boolean(orderCancellingId)}>
                                  {orderCancellingId === order.id ? "Cancelling…" : "Confirm cancellation"}
                                </button>
                                <button
                                  type="button"
                                  className={styles.cancelOrderSecondary}
                                  disabled={Boolean(orderCancellingId)}
                                  onClick={() => {
                                    setOrderCancelTargetId("");
                                    setOrderCancelReason("");
                                    setOrderActionError("");
                                  }}
                                >
                                  Keep order
                                </button>
                              </div>
                            </form>
                          )
                          : (
                            <button
                              type="button"
                              className={styles.cancelOrderButton}
                              disabled={Boolean(orderCancellingId)}
                              onClick={() => {
                                setOrderCancelTargetId(order.id);
                                setOrderCancelReason("");
                                setOrderActionError("");
                              }}
                            >
                              Cancel order
                            </button>
                          )
                      )}
                      {hasLocation ? (
                        <>
                          <button
                            type="button"
                            className={styles.mapButton}
                            onClick={() => setOpenMapOrderId((current) => current === order.id ? "" : order.id)}
                          >
                            {openMapOrderId === order.id ? "Hide map" : "Show map"}
                          </button>
                          {openMapOrderId === order.id && (
                            <DeliveryMap
                              mode="track"
                              destination={{ latitude: order.delivery_latitude, longitude: order.delivery_longitude }}
                              kitchen={order.kitchen}
                              routeFromKitchen
                            />
                          )}
                        </>
                      ) : <p className="portal-muted">No delivery location is available for this order.</p>}
                      <section className={styles.orderReview}>
                        <h3>Customer review</h3>
                        {order.review ? (
                          <>
                            <p><strong>{order.review.rating}/5</strong>{order.review.review ? ` · ${order.review.review}` : ""}</p>
                            {order.review.rider_rating && (
                              <p className="portal-muted">
                                Rider · {order.review.rider_rating}/5
                                {order.review.rider_review ? ` · ${order.review.rider_review}` : ""}
                              </p>
                            )}
                            {order.review.staff_reply && <p className="portal-muted">Reply · {order.review.staff_reply}</p>}
                          </>
                        ) : <p className="portal-muted">No review yet.</p>}
                      </section>
                    </article>
                  );
                })
                : <p className="portal-muted">No orders yet.</p>}
          </section>
        ) : activeSection === "Earnings" ? (
          <section className={styles.earnings}>
            <header className={styles.earningsHeader}>
              <div>
                <h1>Earnings &amp; settlements</h1>
                <p className={styles.menuIntro}>Delivered orders, grouped by the delivery date in India.</p>
              </div>
              <label className={styles.menuEditorField}>
                Date
                <input
                  type="date"
                  value={earningsDate}
                  onChange={(event) => setEarningsDate(event.target.value)}
                />
              </label>
            </header>
            {earningsError && <p role="alert" className="portal-error">{earningsError}</p>}
            <div className={styles.summaryCards}>
              {[
                ["Cafe", earningsData?.summary?.cafe],
                ["Rider", earningsData?.summary?.rider],
                ["Platform", earningsData?.summary?.platform]
              ].map(([label, amount]) => (
                <article className={styles.summaryCard} key={label}>
                  <span>{label} earnings</span>
                  <strong>{amount === undefined ? "—" : `₹${amount}`}</strong>
                </article>
              ))}
            </div>
            <div className={styles.earningTabs} role="tablist" aria-label="Earnings category">
              {[
                ["cafe", "Cafe"],
                ["rider", "Rider"],
                ["platform", "Platform"]
              ].map(([type, label]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={earningType === type}
                  className={earningType === type ? styles.earningTabActive : styles.earningTab}
                  key={type}
                  onClick={() => setEarningType(type)}
                >
                  {label}
                </button>
              ))}
            </div>
            {!earningsLoading && earningsOrders.length > 0 && earningType === "cafe" && (
              <article className={`portal-card ${styles.settlementGroup}`}>
                <header>
                  <div>
                    <h2>Cafe · all delivered orders</h2>
                    <p className="portal-muted">{earningsOrders.length} orders for this date</p>
                  </div>
                  <strong>₹{cafeSettlementTotal}</strong>
                </header>
                <p>Settled ₹{cafeSettledTotal} · Remaining ₹{cafePendingTotal}</p>
                {cafePendingTotal > 0 && cafeBlockedCount > 0 && (
                  <p className="portal-muted">
                    {cafeBlockedCount} order{cafeBlockedCount === 1 ? " is" : "s are"} waiting for payment/COD confirmation.
                  </p>
                )}
                {pendingBulkSettlement === "cafe"
                  ? (
                    <div className={styles.earningConfirmation} role="group" aria-label="Confirm cafe settlement">
                      <span>Settle all {cafeOrdersPending.length} eligible cafe orders for ₹{cafePendingTotal}?</span>
                      <button
                        type="button"
                        disabled={bulkSettlementUpdating}
                        onClick={() => void settleEarningGroup("settle_cafe")}
                      >
                        {bulkSettlementUpdating ? "Settling…" : "Confirm cafe settlement"}
                      </button>
                      <button type="button" disabled={bulkSettlementUpdating} onClick={() => setPendingBulkSettlement("")}>
                        Cancel
                      </button>
                    </div>
                  )
                  : cafePendingTotal > 0 && cafeBlockedCount === 0 && (
                    <button
                      type="button"
                      disabled={bulkSettlementUpdating || Boolean(settlementUpdatingOrderId)}
                      onClick={() => setPendingBulkSettlement("cafe")}
                    >
                      Settle all cafe orders · ₹{cafePendingTotal}
                    </button>
                  )}
              </article>
            )}
            {!earningsLoading && earningsOrders.length > 0 && earningType === "rider" && (
              <div className={styles.settlementGroups}>
                {riderSettlementGroups.map((group) => (
                  <article className={`portal-card ${styles.settlementGroup}`} key={group.id || "unassigned"}>
                    <header>
                      <div>
                        <h2>{group.email}</h2>
                        <p className="portal-muted">{group.orders.length} orders</p>
                      </div>
                      <strong>₹{group.total}</strong>
                    </header>
                    <p>Paid ₹{group.settled} · Remaining ₹{group.pending}</p>
                    {group.id && group.pending > 0 && (
                      pendingBulkSettlement === group.id
                        ? (
                          <div className={styles.earningConfirmation} role="group" aria-label={`Confirm payout for ${group.email}`}>
                            <span>Record payment for {group.pendingOrders.length} orders · ₹{group.pending}?</span>
                            <button
                              type="button"
                              disabled={bulkSettlementUpdating}
                              onClick={() => void settleEarningGroup("settle_rider", group.id)}
                            >
                              {bulkSettlementUpdating ? "Settling…" : "Confirm rider settlement"}
                            </button>
                            <button type="button" disabled={bulkSettlementUpdating} onClick={() => setPendingBulkSettlement("")}>
                              Cancel
                            </button>
                          </div>
                        )
                        : (
                          <button
                            type="button"
                            disabled={bulkSettlementUpdating || Boolean(settlementUpdatingOrderId)}
                            onClick={() => setPendingBulkSettlement(group.id)}
                          >
                            Settle rider · ₹{group.pending}
                          </button>
                        )
                    )}
                    {!group.id && <p className="portal-muted">Assign a rider before recording payout.</p>}
                  </article>
                ))}
              </div>
            )}
            {!earningsLoading && earningsOrders.length > 0 && earningType === "platform" && (
              <article className={`portal-card ${styles.settlementGroup}`}>
                <h2>Platform total · ₹{earningsData.summary.platform}</h2>
                <p className="portal-muted">Combined platform earnings for all delivered orders on this date.</p>
              </article>
            )}
            {earningsLoading && !earningsData
              ? <p className="portal-muted">Loading earnings…</p>
              : earningsData?.orders?.length
                ? earningsData.orders.map((order) => {
                  const amount = earningType === "cafe"
                    ? order.cafe_earning_inr
                    : earningType === "rider"
                      ? order.rider_earning_inr
                      : order.platform_earning_inr;
                  const canRecordCash = order.payment_method === "cod" &&
                    order.cod_cash_status !== "received_by_admin" &&
                    [null, "pending_rider", "received_by_rider"].includes(order.cod_cash_status);
                  const canSettleCafe = order.kitchen_settlement_status !== "settled" &&
                    (order.payment_method === "cod"
                      ? order.cod_cash_status === "received_by_admin" && order.payment_status === "not_required"
                      : order.payment_status === "paid");
                  return (
                    <article className={`portal-card ${styles.earningOrder}`} key={order.id}>
                      <header>
                        <div>
                          <h2>{order.order_number}</h2>
                          <p className="portal-muted">
                            {order.customer_name} · Delivered{" "}
                            {order.delivered_at
                              ? new Date(order.delivered_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                              : "date unavailable"}
                          </p>
                        </div>
                        <strong>₹{amount}</strong>
                      </header>
                      <p>
                        {earningType === "cafe"
                          ? `Cafe settlement · ${order.kitchen_settlement_status || "pending"}`
                          : earningType === "rider"
                            ? `${order.assigned_rider_email || "No rider assigned"} · ${order.rider_payout_status || "pending"}`
                            : "Platform earnings · informational"}
                      </p>
                      {earningType === "cafe" && order.payment_method === "cod" && (
                        <p className="portal-muted">
                          COD cash · {order.cod_cash_status || "not recorded"}
                        </p>
                      )}
                      {earningType === "cafe" && (
                        <div className={styles.earningActions}>
                          {canRecordCash && (
                            <button
                              type="button"
                              disabled={Boolean(settlementUpdatingOrderId) || bulkSettlementUpdating}
                              onClick={() => void updateOrderSettlement(order, "cash_received")}
                            >
                              {settlementUpdatingOrderId === order.id ? "Saving…" : "Record COD received"}
                            </button>
                          )}
                          {canSettleCafe && (
                            <button
                              type="button"
                              disabled={Boolean(settlementUpdatingOrderId) || bulkSettlementUpdating}
                              onClick={() => void updateOrderSettlement(order, "kitchen_settled")}
                            >
                              {settlementUpdatingOrderId === order.id ? "Saving…" : "Mark cafe settled"}
                            </button>
                          )}
                          {order.kitchen_settlement_status === "settled" && (
                            <span className="portal-success">Settled</span>
                          )}
                        </div>
                      )}
                      {earningType === "rider" && order.assigned_rider_id && (
                        order.rider_payout_status === "paid"
                          ? <p className="portal-success">Rider payout recorded</p>
                          : pendingRiderPayoutOrder?.id === order.id
                            ? (
                              <div className={styles.earningConfirmation} role="group" aria-label="Confirm rider payout">
                                <span>Confirm payment of ₹{order.rider_earning_inr} to this rider?</span>
                                <button
                                  type="button"
                                  disabled={Boolean(settlementUpdatingOrderId) || bulkSettlementUpdating}
                                  onClick={() => {
                                    void updateOrderSettlement(order, "rider_payout");
                                    setPendingRiderPayoutOrder(null);
                                  }}
                                >
                                  Confirm paid
                                </button>
                                <button
                                  type="button"
                                  disabled={bulkSettlementUpdating}
                                  onClick={() => setPendingRiderPayoutOrder(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            )
                            : (
                              <button
                                type="button"
                                disabled={bulkSettlementUpdating || Boolean(settlementUpdatingOrderId)}
                                onClick={() => setPendingRiderPayoutOrder(order)}
                              >
                                Record rider payment
                              </button>
                            )
                      )}
                    </article>
                  );
                })
                : <p className="portal-muted">{earningsLoading ? "Loading earnings…" : "No delivered orders for this date."}</p>}
          </section>
        ) : activeSection === "Rider" ? (
          <section className={styles.riders}>
            <h1>Riders</h1>
            {ridersError && <p role="status" className="portal-error">{ridersError}</p>}
            {ridersLoading && !riders.length
              ? <p className="portal-muted">Loading riders…</p>
              : riders.length
                ? riders.map((rider) => {
                  const activityLabel = !rider.online
                    ? "Not signed in"
                    : rider.available
                      ? rider.orders.some((order) => order.status === "out_for_delivery")
                        ? "Delivering · can accept one next order"
                        : "Signed in · available"
                      : "Signed in · handling an order";
                  return (
                    <article className={`portal-card ${styles.riderCard}`} key={rider.id}>
                      <header className={styles.riderHeading}>
                        <h2>{rider.email}</h2>
                        <span className={`${styles.statusBadge} ${rider.online ? styles.statusReady : styles.statusClosed}`}>
                          {rider.online ? "Signed in" : "Offline"}
                        </span>
                      </header>
                      <p className="portal-muted">{activityLabel}</p>

                      <section className={styles.riderSubsection}>
                        <h3>Current orders</h3>
                        {rider.orders.length
                          ? rider.orders.map((order) => {
                            const statusClass = ORDER_STATUS_CLASSES[order.status];
                            return (
                              <article className={styles.riderOrder} key={order.id}>
                                <div className={styles.orderHeading}>
                                  <strong>{order.orderNumber}</strong>
                                  <span className={`${styles.statusBadge} ${styles[statusClass] || ""}`}>
                                    {RIDER_ORDER_STATUS_LABELS[order.status] || order.status.replaceAll("_", " ")}
                                  </span>
                                </div>
                                <p>{order.customerName}</p>
                                <p className="portal-muted">Rider accepted the offer</p>
                                {order.deliveryOtp && (
                                  <p className="portal-success">Delivery OTP · <strong>{order.deliveryOtp}</strong></p>
                                )}
                              </article>
                            );
                          })
                          : <p className="portal-muted">No active assigned orders.</p>}
                      </section>

                      {rider.offers.length > 0 && (
                        <section className={styles.riderSubsection}>
                          <h3>Recent offers · 7 days</h3>
                          {rider.offers.map((offer) => (
                            <article className={styles.riderOrder} key={offer.id}>
                              <div className={styles.orderHeading}>
                                <strong>{offer.orderNumber}</strong>
                                <span className={`${styles.statusBadge} ${
                                  offer.state === "offered" ? styles.statusNew : styles.statusClosed
                                }`}>
                                  {RIDER_OFFER_STATE_LABELS[offer.state] || offer.state}
                                </span>
                              </div>
                              <p>{offer.customerName}</p>
                              {offer.rejectionReason && <p className="portal-muted">Reason: {offer.rejectionReason}</p>}
                            </article>
                          ))}
                        </section>
                      )}

                      {rider.deliveredOrders.length > 0 && (
                        <section className={styles.riderSubsection}>
                          <h3>Delivered · last 30 days</h3>
                          {rider.deliveredOrders.map((order) => (
                            <article className={styles.riderOrder} key={order.id}>
                              <div className={styles.orderHeading}>
                                <strong>{order.orderNumber}</strong>
                                <span className={`${styles.statusBadge} ${styles.statusDelivered}`}>Delivered</span>
                              </div>
                              <p>{order.customerName}</p>
                              <p className="portal-muted">Rider accepted the offer</p>
                            </article>
                          ))}
                        </section>
                      )}
                    </article>
                  );
                })
                : <p className="portal-muted">No rider accounts found.</p>}
          </section>
        ) : activeSection === "Staff" ? (
          <section className={styles.staff}>
            <h1>Staff</h1>
            <p className={styles.menuIntro}>
              Create accounts, assign access to existing users, or remove staff access. Removing access keeps the account and order history.
            </p>
            {staffError && <p role="alert" className="portal-error">{staffError}</p>}
            <div className={styles.staffForms}>
              <form className={`portal-card ${styles.staffForm}`} onSubmit={createStaffAccount}>
                <h2>Create staff account</h2>
                <label className={styles.menuEditorField}>
                  Email
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={newStaffEmail}
                    onChange={(event) => setNewStaffEmail(event.target.value)}
                  />
                </label>
                <label className={styles.menuEditorField}>
                  Password
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newStaffPassword}
                    onChange={(event) => setNewStaffPassword(event.target.value)}
                  />
                </label>
                <label className={styles.menuEditorField}>
                  Role
                  <select value={newStaffRole} onChange={(event) => setNewStaffRole(event.target.value)}>
                    <option value="kitchen">Kitchen</option>
                    <option value="rider">Rider</option>
                  </select>
                </label>
                <button type="submit" disabled={staffSaving}>
                  {staffSaving ? "Saving…" : "Create account"}
                </button>
              </form>
              <form className={`portal-card ${styles.staffForm}`} onSubmit={assignStaffRole}>
                <h2>Assign access to existing account</h2>
                <label className={styles.menuEditorField}>
                  Account email
                  <input
                    type="email"
                    required
                    value={staffEmail}
                    onChange={(event) => setStaffEmail(event.target.value)}
                    placeholder="The user must have signed in once"
                  />
                </label>
                <label className={styles.menuEditorField}>
                  Role
                  <select value={staffRole} onChange={(event) => setStaffRole(event.target.value)}>
                    <option value="kitchen">Kitchen</option>
                    <option value="rider">Rider</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <button type="submit" disabled={staffSaving}>
                  {staffSaving ? "Saving…" : "Assign role"}
                </button>
              </form>
            </div>
            <h2>Staff accounts · {staff.length}</h2>
            {staffLoading && !staff.length
              ? <p className="portal-muted">Loading staff…</p>
              : staff.length
                ? (
                  <div className={styles.staffList}>
                    {staff.map((member) => (
                      <article className={`portal-card ${styles.staffMember}`} key={member.id}>
                        <div>
                          <strong>{member.email}</strong>
                          <span>{member.role}{member.role === "rider" ? ` · ${member.online ? "online" : "offline"}` : ""}</span>
                        </div>
                        {["kitchen", "rider"].includes(member.role) && (
                          staffRemovalConfirmId === member.id
                            ? (
                              <div className={styles.staffConfirm}>
                                <span>Remove role and keep this account as a customer?</span>
                                <button
                                  type="button"
                                  disabled={Boolean(staffRemovingId)}
                                  onClick={() => void removeStaffAccess(member)}
                                >
                                  {staffRemovingId === member.id ? "Removing…" : "Confirm remove"}
                                </button>
                                <button type="button" onClick={() => setStaffRemovalConfirmId("")}>
                                  Cancel
                                </button>
                              </div>
                            )
                            : (
                              <button
                                type="button"
                                disabled={Boolean(staffRemovingId)}
                                onClick={() => setStaffRemovalConfirmId(member.id)}
                              >
                                Remove access
                              </button>
                            )
                        )}
                      </article>
                    ))}
                  </div>
                )
                : <p className="portal-muted">No staff accounts found.</p>}
          </section>
        ) : activeSection === "Menu" ? (
          <section className={styles.adminMenu}>
            <h1>Menu</h1>
            <p className={styles.menuIntro}>Menu items and details currently shown on the homepage.</p>
            {menuError && <p role="status" className="portal-error">{menuError}</p>}
            {menuLoading && !menuItems.length
              ? <p className="portal-muted">Loading menu…</p>
              : menuItems.length
                ? [...new Set(menuItems.map((item) => item.category))].map((category) => (
                  <section className={styles.menuCategory} key={category}>
                    <h2>{category}</h2>
                    <div className={styles.menuGrid}>
                      {menuItems.filter((item) => item.category === category).map((item) => {
                        const basePrice = item.base_price_inr ?? item.price_inr;
                        const displayPrice = item.commission_exempt === true
                          ? basePrice
                          : item.display_price_inr ?? basePrice;
                        const markup = Number.isFinite(Number(displayPrice)) && Number.isFinite(Number(basePrice))
                          ? Number(displayPrice) - Number(basePrice)
                          : 0;
                        return (
                          <article className={`portal-card ${styles.menuCard}`} key={item.id}>
                            <div className={styles.menuImageWrap}>
                              {item.image_url
                                ? <img className={styles.menuImage} src={item.image_url} alt={item.name} loading="lazy" />
                                : <span className={styles.menuImagePlaceholder}>No photo</span>}
                              <span className={`${styles.menuAvailability} ${
                                item.active ? styles.menuAvailable : styles.menuHidden
                              }`}>
                                {item.active ? "On homepage" : "Hidden from homepage"}
                              </span>
                            </div>
                            <div className={styles.menuCardContent}>
                              <div className={styles.menuItemHeading}>
                                <h3>{item.name}</h3>
                                {item.subcategory && <span>{item.subcategory}</span>}
                              </div>
                              <p className={styles.menuDescription}>
                                {item.description || "No description added."}
                              </p>
                              <div className={styles.menuPrice}>
                                {item.quote_only
                                  ? <strong>Price on request</strong>
                                  : (
                                    <>
                                      <strong>₹{displayPrice}</strong>
                                      <small>₹{basePrice} base + ₹{markup} markup</small>
                                    </>
                                  )}
                              </div>
                              <div className={styles.menuActions}>
                                <button type="button" onClick={() => openMenuEditor(item)}>Edit details</button>
                                <button
                                  type="button"
                                  onClick={() => void toggleMenuItemActive(item)}
                                  disabled={menuUpdatingItemId === item.id || Boolean(menuUpdatingItemId)}
                                >
                                  {menuUpdatingItemId === item.id
                                    ? "Updating…"
                                    : item.active ? "Hide from homepage" : "Show on homepage"}
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))
                : <p className="portal-muted">No menu items found.</p>}
            {menuEditor && (
              <div className={styles.menuEditorBackdrop}>
                <section
                  className={styles.menuEditor}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="menu-editor-title"
                >
                  <header className={styles.menuEditorHeader}>
                    <h2 id="menu-editor-title">Edit {menuEditor.item.name}</h2>
                    <button
                      type="button"
                      onClick={() => setMenuEditor(null)}
                      disabled={menuSaving}
                    >
                      Cancel
                    </button>
                  </header>
                  <form onSubmit={saveMenuEdit}>
                    <label className={styles.menuEditorField}>
                      Base price (₹)
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={menuEditor.basePrice}
                        onChange={(event) => setMenuEditor((current) => ({
                          ...current,
                          basePrice: event.target.value
                        }))}
                        disabled={menuEditor.quoteOnly}
                      />
                      <small>Customer price = base price + markup.</small>
                    </label>
                    <label className={styles.menuEditorField}>
                      Markup (₹)
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={menuEditor.markup}
                        onChange={(event) => setMenuEditor((current) => ({
                          ...current,
                          markup: event.target.value
                        }))}
                        disabled={menuEditor.quoteOnly || menuEditor.item.commission_exempt === true}
                      />
                      <small>
                        {menuEditor.item.commission_exempt === true
                          ? "Markup is disabled for this commission-exempt item."
                          : `Customer price: ₹${(Number(menuEditor.basePrice) || 0) + (Number(menuEditor.markup) || 0)}`}
                      </small>
                    </label>
                    <label className={styles.menuEditorCheckbox}>
                      <input
                        type="checkbox"
                        checked={menuEditor.quoteOnly}
                        onChange={(event) => setMenuEditor((current) => ({
                          ...current,
                          quoteOnly: event.target.checked
                        }))}
                      />
                      Show as “Price on request”
                    </label>
                    <label className={styles.menuEditorField}>
                      Description
                      <textarea
                        maxLength={500}
                        rows={4}
                        value={menuEditor.description}
                        onChange={(event) => setMenuEditor((current) => ({
                          ...current,
                          description: event.target.value
                        }))}
                      />
                    </label>
                    <label className={styles.menuEditorField}>
                      Replace photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        onChange={(event) => setMenuEditor((current) => ({
                          ...current,
                          imageFile: event.target.files?.[0] || null
                        }))}
                      />
                      <small>{menuEditor.imageFile?.name || "JPG, PNG, WebP or AVIF · max 8 MB"}</small>
                    </label>
                    {menuEditError && <p role="alert" className="portal-error">{menuEditError}</p>}
                    <div className={styles.menuEditorActions}>
                      <button type="button" onClick={() => setMenuEditor(null)} disabled={menuSaving}>
                        Cancel
                      </button>
                      <button type="submit" disabled={menuSaving}>
                        {menuSaving ? "Saving…" : "Save changes"}
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </section>
        ) : activeSection === "Send notification" ? (
          <section className={styles.notifications}>
            <h1>Send notification</h1>
            <p className={styles.menuIntro}>
              Custom pushes can go out immediately. Automatic messages go to customers daily at the saved India time.
            </p>
            {notificationsError && <p role="alert" className="portal-error">{notificationsError}</p>}
            {notificationResult && <p role="status" className="portal-success">{notificationResult}</p>}

            <section className={styles.notificationSchedules}>
              <h2>Daily automatic messages · India time</h2>
              <p className={styles.menuIntro}>
                Five daily customer pushes: 8 AM, 6 PM, midnight, 2 AM and 4 AM. Change any time or message below.
              </p>
              {notificationsLoading
                ? <p className="portal-muted">Loading schedules…</p>
                : notificationSchedules.length
                  ? notificationSchedules.map((schedule) => (
                    <article className={`portal-card ${styles.notificationSchedule}`} key={schedule.id}>
                      <header>
                        <div>
                          <h3>{schedule.label}</h3>
                          <p className="portal-muted">Customers · repeats daily · Asia/Kolkata</p>
                        </div>
                        <label className={styles.menuEditorCheckbox}>
                          <input
                            type="checkbox"
                            checked={schedule.active}
                            onChange={(event) => setNotificationSchedules((current) => current.map((item) =>
                              item.id === schedule.id ? { ...item, active: event.target.checked } : item
                            ))}
                          />
                          Enabled
                        </label>
                      </header>
                      <label className={styles.menuEditorField}>
                        Scheduled time
                        <input
                          type="time"
                          value={schedule.send_time.slice(0, 5)}
                          onChange={(event) => setNotificationSchedules((current) => current.map((item) =>
                            item.id === schedule.id ? { ...item, send_time: `${event.target.value}:00` } : item
                          ))}
                        />
                      </label>
                      <label className={styles.menuEditorField}>
                        Load a message template
                        <select
                          value=""
                          onChange={(event) => {
                            const template = NOTIFICATION_TEMPLATES.find((item) => item.id === event.target.value);
                            if (!template) return;
                            setNotificationSchedules((current) => current.map((item) =>
                              item.id === schedule.id
                                ? { ...item, title: template.title, body: template.body }
                                : item
                            ));
                          }}
                        >
                          <option value="" disabled>Choose a prefilled message</option>
                          {NOTIFICATION_TEMPLATES.map((template) => (
                            <option value={template.id} key={template.id}>{template.title}</option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.menuEditorField}>
                        Notification title
                        <input
                          required
                          minLength={2}
                          maxLength={80}
                          value={schedule.title}
                          onChange={(event) => setNotificationSchedules((current) => current.map((item) =>
                            item.id === schedule.id ? { ...item, title: event.target.value } : item
                          ))}
                        />
                      </label>
                      <label className={styles.menuEditorField}>
                        Message
                        <textarea
                          required
                          minLength={2}
                          maxLength={240}
                          rows={3}
                          value={schedule.body}
                          onChange={(event) => setNotificationSchedules((current) => current.map((item) =>
                            item.id === schedule.id ? { ...item, body: event.target.value } : item
                          ))}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void saveNotificationSchedule(schedule)}
                        disabled={Boolean(savingScheduleId)}
                      >
                        {savingScheduleId === schedule.id ? "Saving…" : "Save schedule"}
                      </button>
                    </article>
                  ))
                  : <p className="portal-muted">No automatic schedules found. Apply the notification schedule migration to enable them.</p>}
            </section>

            <section className={`portal-card ${styles.notificationComposer}`}>
              <h2>Custom notification</h2>
              <form onSubmit={sendNotification}>
                <label className={styles.menuEditorField}>
                  Title
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    value={notificationTitle}
                    onChange={(event) => setNotificationTitle(event.target.value)}
                    placeholder="Write a catchy title"
                  />
                </label>
                <label className={styles.menuEditorField}>
                  Message
                  <textarea
                    required
                    minLength={2}
                    maxLength={240}
                    rows={3}
                    value={notificationBody}
                    onChange={(event) => setNotificationBody(event.target.value)}
                    placeholder="Write your notification message"
                  />
                </label>
                <label className={styles.menuEditorField}>
                  Audience
                  <select
                    value={notificationAudience}
                    onChange={(event) => setNotificationAudience(event.target.value)}
                  >
                    <option value="customers">Customers</option>
                    <option value="staff">Staff</option>
                    <option value="everyone">Everyone</option>
                  </select>
                </label>
                <button type="submit" disabled={notificationSending}>
                  {notificationSending ? "Sending…" : "Send now"}
                </button>
              </form>
            </section>

            <section className={styles.notificationTemplates}>
              <h2>10 ready-to-use messages</h2>
              <div className={styles.notificationTemplateGrid}>
                {NOTIFICATION_TEMPLATES.map((template) => (
                  <article className={`portal-card ${styles.notificationTemplate}`} key={template.id}>
                    <h3>{template.title}</h3>
                    <p>{template.body}</p>
                    <button type="button" onClick={() => useNotificationTemplate(template)}>
                      Use in custom message
                    </button>
                  </article>
                ))}
              </div>
            </section>
          </section>
        ) : activeSection === "User" ? (
          <section className={styles.usersPage}>
            <header className={styles.usersHeader}>
              <div>
                <h1>Users</h1>
                <p className={styles.menuIntro}>
                  {customers.length.toLocaleString("en-IN")} registered customers
                </p>
              </div>
            </header>
            {customersError && <p role="alert" className="portal-error">{customersError}</p>}
            {customersLoading && !customers.length
              ? <p className="portal-muted">Loading users…</p>
              : customers.length
                ? (
                  <div className={styles.usersTableWrap}>
                    <table className={styles.usersTable}>
                      <thead>
                        <tr>
                          <th scope="col">User</th>
                          <th scope="col">Login type</th>
                          <th scope="col">Status</th>
                          <th scope="col">Last active</th>
                          <th scope="col">Orders</th>
                          <th scope="col">Member since</th>
                          <th scope="col">WhatsApp</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customers.map((customer) => {
                          const whatsappUrl = getWhatsAppUrl(customer.phone, customer.name);
                          const loginType = customer.providers?.length
                            ? customer.providers.map((provider) => LOGIN_PROVIDER_LABELS[provider] || provider).join(", ")
                            : "Unknown";
                          return (
                            <tr key={customer.id}>
                              <td>
                                <strong>{customer.name || customer.username || "Unnamed user"}</strong>
                                {customer.email && <span>{customer.email}</span>}
                                {customer.phone && <span>{customer.phone}</span>}
                              </td>
                              <td>{loginType}</td>
                              <td>
                                <span className={`${styles.userActivityBadge} ${
                                  customer.isActive ? styles.userActive : styles.userInactive
                                }`}>
                                  {customer.isActive ? "Active now" : "Inactive"}
                                </span>
                              </td>
                              <td>
                                {customer.lastActiveAt
                                  ? new Date(customer.lastActiveAt).toLocaleString("en-IN", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    timeZone: "Asia/Kolkata"
                                  })
                                  : "No activity recorded"}
                              </td>
                              <td>{Number(customer.orderCount || 0).toLocaleString("en-IN")}</td>
                              <td>
                                {customer.createdAt
                                  ? new Date(customer.createdAt).toLocaleDateString("en-IN", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                    timeZone: "Asia/Kolkata"
                                  })
                                  : "—"}
                              </td>
                              <td>
                                {whatsappUrl
                                  ? (
                                    <a
                                      className={styles.whatsappButton}
                                      href={whatsappUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      Message
                                    </a>
                                  )
                                  : <span className="portal-muted">No phone</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
                : <p className="portal-muted">No users found.</p>}
          </section>
        ) : (
          <section className={styles.placeholder}>
            <h1>{activeSection}</h1>
          </section>
        )}
      </main>
      <button
        type="button"
        className={styles.menuToggle}
        aria-label={menuOpen ? "Close admin menu" : "Open admin menu"}
        aria-expanded={menuOpen}
        aria-controls="admin-menu"
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span />
        <span />
        <span />
      </button>
      {menuOpen && (
        <>
          <button
            type="button"
            className={styles.backdrop}
            aria-label="Close admin menu"
            onClick={() => setMenuOpen(false)}
          />
          <aside id="admin-menu" className={styles.drawer} aria-label="Admin menu">
            <header className={styles.drawerHeader}>
              <strong>Menu</strong>
              <button type="button" className={styles.closeButton} onClick={() => setMenuOpen(false)}>
                Close
              </button>
            </header>
            <nav className={styles.menuItems} aria-label="Admin sections">
              {ADMIN_SECTIONS.map((section) => (
                <button
                  type="button"
                  className={section === activeSection ? styles.menuItemActive : styles.menuItem}
                  aria-current={section === activeSection ? "page" : undefined}
                  key={section}
                  onClick={() => {
                    setActiveSection(section);
                    setMenuOpen(false);
                  }}
                >
                  {section}
                </button>
              ))}
            </nav>
            <button type="button" className={styles.logoutButton} onClick={signOut}>
              Log out
            </button>
          </aside>
        </>
      )}
    </>
  );
}
