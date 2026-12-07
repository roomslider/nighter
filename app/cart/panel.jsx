"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Script from "next/script";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useCart, useMenu } from "../app-providers";
import DeliveryMap from "../maps/delivery-map";
import { deliveryFeeForSubtotal } from "../../lib/order-pricing.js";
import checkoutStyles from "./checkout-extra.module.css";
import styles from "./cart.module.css";

const MINIMUM_TOTAL = 150;
const ADDON_PRICE = 19;
const MAX_SUGGESTION_EXTRA = 50;
const DEFAULT_CITY = "Indore";
const POLICY_CONSENT_KEY = "nighters-policy-consent-v1";
const ACTIVE_ORDER_STATUSES = [
  "pending_payment",
  "placed",
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "out_for_delivery"
];
const ADDRESS_TYPES = [
  ["home", "Home"],
  ["office", "Office"],
  ["college", "College"],
  ["pg", "PG"],
  ["hostel", "Hostel"],
  ["other", "Other"]
];

function formatSavedAddress(address) {
  const parts = getSavedAddressParts(address);
  return [parts.flatRoom, parts.area]
    .filter(Boolean)
    .join("\n");
}

function getSavedAddressParts(address) {
  return {
    flatRoom: address.flatRoom || "",
    area: address.area || address.address || ""
  };
}

function formatDeliveryAddress(customer) {
  return [customer.flatRoom, customer.area, DEFAULT_CITY]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

function priceFor(item, line) {
  return item.price + (line.cheese ? ADDON_PRICE : 0) + (line.paneer ? ADDON_PRICE : 0);
}

function distanceInMeters(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
}

export default function CartPanel() {
  const router = useRouter();
  const menu = useMenu();
  const { cart, setQuantity, toggleAddon, removeItem, clearCart } = useCart();
  const [customer, setCustomer] = useState({
    name: "",
    phone: "",
    flatRoom: "",
    area: "",
    notes: ""
  });
  const [profileUsername, setProfileUsername] = useState("");
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [addressSelection, setAddressSelection] = useState("new");
  const [newAddressType, setNewAddressType] = useState("home");
  const [newAddressLabel, setNewAddressLabel] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [currentOrder, setCurrentOrder] = useState(null);
  const [currentOrderMessage, setCurrentOrderMessage] = useState("");
  const [deliveryPin, setDeliveryPin] = useState(null);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [pendingDeliveryPin, setPendingDeliveryPin] = useState(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("razorpay");
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const requestKey = useRef({ key: "", fingerprint: "" });
  const locationRequestStarted = useRef(false);
  const manuallySelectedPin = useRef(false);
  const addressPinRequired = useRef(false);
  const deliveryAddressTouched = useRef(false);

  useEffect(() => {
    try {
      setPolicyAccepted(localStorage.getItem(POLICY_CONSENT_KEY) === "accepted");
    } catch (storageError) {
      console.warn("Could not load saved policy consent.", storageError);
    }
  }, []);

  function updatePolicyConsent(accepted) {
    setPolicyAccepted(accepted);
    try {
      if (accepted) {
        localStorage.setItem(POLICY_CONSENT_KEY, "accepted");
      } else {
        localStorage.removeItem(POLICY_CONSENT_KEY);
      }
    } catch (storageError) {
      console.warn("Could not save policy consent.", storageError);
    }
  }

  const itemsById = useMemo(
    () => new Map(menu.flatMap((category) => category.items).map((item) => [item.id, item])),
    [menu]
  );
  const lines = Object.values(cart).map((line) => ({ line, item: itemsById.get(line.id) }));
  const unavailable = lines.filter(({ item }) => !item || item.quoteOnly || !Number.isInteger(item.price));
  const subtotal = lines.reduce((total, { line, item }) =>
    item && !item.quoteOnly && Number.isInteger(item.price)
      ? total + priceFor(item, line) * line.quantity
      : total, 0);
  const itemCount = lines.reduce((total, { line }) => total + line.quantity, 0);
  const couponIsCurrent = appliedCoupon?.subtotalInr === subtotal &&
    appliedCoupon.code === couponCode.trim().toUpperCase();
  const discount = couponIsCurrent ? appliedCoupon.discountInr : 0;
  const deliveryFee = deliveryFeeForSubtotal(subtotal);
  const total = itemCount ? subtotal + deliveryFee - discount : 0;
  const remaining = Math.max(0, MINIMUM_TOTAL - total);
  const formattedDeliveryAddress = formatDeliveryAddress(customer);
  const suggestedBundle = useMemo(() => {
    if (!remaining) return null;
    const candidates = menu.flatMap((category) => category.items)
      .filter((item) => item.active !== false && !item.quoteOnly &&
        Number.isInteger(item.price) && item.price > 0 &&
        item.price <= remaining + MAX_SUGGESTION_EXTRA)
      .map((item) => ({
        item,
        capacity: Math.max(0, 50 - (cart[item.id]?.quantity || 0))
      }))
      .filter((candidate) => candidate.capacity > 0);
    if (!candidates.length) return null;

    const maxTotal = remaining + MAX_SUGGESTION_EXTRA;
    const combinations = Array(maxTotal + 1).fill(null);
    combinations[0] = { count: 0, quantities: {} };

    for (let amount = 0; amount <= maxTotal; amount += 1) {
      const combination = combinations[amount];
      if (!combination) continue;
      for (const candidate of candidates) {
        const quantity = combination.quantities[candidate.item.id] || 0;
        if (quantity >= candidate.capacity) continue;
        const nextAmount = amount + candidate.item.price;
        if (nextAmount > maxTotal) continue;
        const nextCount = combination.count + 1;
        if (!combinations[nextAmount] || nextCount < combinations[nextAmount].count) {
          combinations[nextAmount] = {
            count: nextCount,
            quantities: { ...combination.quantities, [candidate.item.id]: quantity + 1 }
          };
        }
      }
    }

    const totalPrice = combinations.findIndex((combination, amount) =>
      amount >= remaining && combination);
    if (totalPrice < 0) return null;
    const combination = combinations[totalPrice];
    return {
      totalPrice,
      items: candidates
        .filter(({ item }) => combination.quantities[item.id])
        .map(({ item }) => ({ item, quantity: combination.quantities[item.id] }))
    };
  }, [cart, menu, remaining]);

  const requestCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationMessage("This browser cannot access your location. Choose your delivery point on the map.");
      return;
    }
    setPinBusy(true);
    setLocationMessage("Finding your current location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const location = { latitude: coords.latitude, longitude: coords.longitude };
        setCurrentLocation(location);
        if (manuallySelectedPin.current) {
          setLocationMessage("Your current location is shown on the map. Your selected delivery pin is unchanged.");
        } else {
          setDeliveryPin(location);
          setPendingDeliveryPin(null);
          setLocationMessage("Your current location is set as the delivery location.");
        }
        setPinBusy(false);
      },
      (locationError) => {
        setLocationMessage(`${locationError.message || "Could not read your location."} Choose a point on the map or try again.`);
        setPinBusy(false);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  }, []);

  useEffect(() => {
    if (locationRequestStarted.current) return;
    locationRequestStarted.current = true;
    requestCurrentLocation();
  }, [requestCurrentLocation]);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setAuthMessage("Customer sign-in is not configured yet.");
      setAuthReady(true);
      return;
    }
    const client = createBrowserClient(url, key);
    client.auth.getSession().then(({ data, error }) => {
      if (error) setAuthMessage("Could not load your sign-in session.");
      setSession(data.session);
      setAuthReady(true);
      if (data.session?.access_token) {
        fetch("/api/profile", {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          cache: "no-store"
        }).then(async (response) => {
          const body = await response.json();
          if (!response.ok) throw new Error(body.error || "Could not load your saved address.");
          const addresses = Array.isArray(body.profile?.addresses) ? body.profile.addresses : [];
          setProfileUsername(body.profile?.username || "");
          setSavedAddresses(addresses);
          setCustomer((current) => ({
            ...current,
            name: body.profile?.full_name || body.account.name || current.name,
            phone: body.profile?.phone || body.account.phone || current.phone
          }));
          if (addresses.length && !deliveryAddressTouched.current) {
            const first = addresses[0];
            setAddressSelection("0");
            setNewAddressType(first.type || "home");
            setNewAddressLabel(first.label || "");
            const firstAddressParts = getSavedAddressParts(first);
            setCustomer((current) => deliveryAddressTouched.current
              ? current
              : { ...current, ...firstAddressParts });
            addressPinRequired.current = true;
            setDeliveryPin(null);
            if (Number.isFinite(first.latitude) && Number.isFinite(first.longitude)) {
              requestDeliveryPinChange({
                latitude: first.latitude,
                longitude: first.longitude
              });
            } else {
              manuallySelectedPin.current = true;
              setDeliveryPin(null);
              setLocationMessage("Saved address loaded. Choose its map location or use your current location to confirm the delivery pin.");
            }
          }
        }).catch((profileError) => {
          setProfileMessage(profileError.message || "Could not load your saved address.");
        });
      }
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      setCurrentOrder(null);
      setCurrentOrderMessage("");
      return;
    }
    let active = true;
    const loadCurrentOrder = async () => {
      try {
        const response = await fetch("/api/orders", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load your current order.");
        if (!Array.isArray(body.orders)) throw new Error("Could not read your current order.");
        if (active) {
          setCurrentOrder(body.orders.find((order) => ACTIVE_ORDER_STATUSES.includes(order.status)) || null);
          setCurrentOrderMessage("");
        }
      } catch (orderError) {
        if (active) setCurrentOrderMessage(orderError.message || "Could not load your current order.");
      }
    };
    loadCurrentOrder();
    const refresh = window.setInterval(loadCurrentOrder, 30000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [session]);

  function updateCustomer(field, value) {
    if (["flatRoom", "area"].includes(field)) deliveryAddressTouched.current = true;
    setCustomer((current) => ({ ...current, [field]: value }));
  }

  function selectDeliveryAddress(value) {
    deliveryAddressTouched.current = true;
    setAddressSelection(value);
    if (value === "new") {
      setCustomer((current) => ({ ...current, flatRoom: "", area: "" }));
      setNewAddressType("home");
      setNewAddressLabel("");
      addressPinRequired.current = true;
      manuallySelectedPin.current = true;
      setDeliveryPin(null);
      setPendingDeliveryPin(null);
      setLocationMessage("Choose the new address on the map or use your current location before placing the order.");
      return;
    }

    const savedAddress = savedAddresses[Number(value)];
    if (!savedAddress) return;
    setCustomer((current) => ({ ...current, ...getSavedAddressParts(savedAddress) }));
    setNewAddressType(savedAddress.type || "home");
    setNewAddressLabel(savedAddress.label || "");
    addressPinRequired.current = true;
    setDeliveryPin(null);
    if (Number.isFinite(savedAddress.latitude) && Number.isFinite(savedAddress.longitude)) {
      requestDeliveryPinChange({
        latitude: savedAddress.latitude,
        longitude: savedAddress.longitude
      });
    } else {
      manuallySelectedPin.current = true;
      setDeliveryPin(null);
      setPendingDeliveryPin(null);
      setLocationMessage("This saved address has no map pin yet. Choose its location on the map or use your current location.");
    }
  }

  function editDeliveryAddress(field, value) {
    if (addressSelection !== "new") {
      const selected = savedAddresses[Number(addressSelection)];
      if (selected && value !== getSavedAddressParts(selected)[field]) {
        setNewAddressType(selected.type || "home");
        setNewAddressLabel(selected.label || "");
        setAddressSelection("new");
        addressPinRequired.current = true;
        manuallySelectedPin.current = true;
        setDeliveryPin(null);
        setPendingDeliveryPin(null);
        setLocationMessage("Address changed. Choose its map location or use your current location.");
      }
    }
    updateCustomer(field, value);
  }

  function addSuggestedBundle() {
    if (!suggestedBundle) return;
    for (const { item, quantity } of suggestedBundle.items) {
      setQuantity(item.id, (cart[item.id]?.quantity || 0) + quantity);
    }
  }

  async function applyCoupon() {
    setCouponBusy(true);
    setCouponMessage("");
    setError("");
    try {
      const response = await fetch("/api/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode, subtotalInr: subtotal })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not apply coupon.");
      setAppliedCoupon({
        code: body.coupon.code,
        discountInr: body.discount_inr,
        subtotalInr: subtotal
      });
      setCouponMessage(`Coupon applied — ₹${body.discount_inr} off.`);
    } catch (couponError) {
      setAppliedCoupon(null);
      setCouponMessage(couponError.message || "Could not apply coupon.");
    } finally {
      setCouponBusy(false);
    }
  }

  function requestDeliveryPinChange(location) {
    manuallySelectedPin.current = true;
    setPendingDeliveryPin(location);
    setLocationMessage("");
  }

  function confirmDeliveryPin() {
    if (!pendingDeliveryPin) return;
    setDeliveryPin(pendingDeliveryPin);
    setPendingDeliveryPin(null);
    addressPinRequired.current = false;
    setLocationMessage("Delivery location confirmed.");
  }

  function cancelDeliveryPinChange() {
    setPendingDeliveryPin(null);
    if (addressPinRequired.current) {
      setDeliveryPin(null);
      setLocationMessage("Choose the map location for this address or use your current location.");
      return;
    }
    if (!deliveryPin && currentLocation) {
      manuallySelectedPin.current = false;
      setDeliveryPin(currentLocation);
      setLocationMessage("Your current location is set as the delivery location.");
      return;
    }
    if (!deliveryPin) manuallySelectedPin.current = false;
    setLocationMessage(deliveryPin
      ? "Your current delivery location is unchanged."
      : "No delivery location is selected. Use your current location or choose a point on the map.");
  }

  function showReceipt(order, warning) {
    clearCart();
    requestKey.current = { key: "", fingerprint: "" };
    const params = new URLSearchParams({ order: order.id });
    if (warning) params.set("notice", warning);
    router.push(`/current-order?${params.toString()}`);
  }

  async function saveCheckoutAddress() {
    if (!session?.access_token || !deliveryPin) return "";
    const selected = addressSelection === "new"
      ? null
      : savedAddresses[Number(addressSelection)];
    const savedParts = selected ? getSavedAddressParts(selected) : null;
    const isUneditedSavedAddress = savedParts &&
      ["flatRoom", "area"].every((field) => customer[field] === savedParts[field]);
    const type = isUneditedSavedAddress ? selected.type : newAddressType;
    const label = isUneditedSavedAddress
      ? selected.label
      : type === "other"
        ? newAddressLabel.trim()
        : ADDRESS_TYPES.find(([addressType]) => addressType === type)?.[1] || "Home";
    const address = isUneditedSavedAddress
      ? { ...selected, landmark: "" }
      : {
        type,
        label,
        flatRoom: customer.flatRoom.trim(),
        area: customer.area.trim(),
        landmark: ""
      };
    address.latitude = deliveryPin.latitude;
    address.longitude = deliveryPin.longitude;

    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          fullName: customer.name,
          phone: customer.phone,
          address
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save your address.");
      setSavedAddresses(body.profile.addresses);
      setProfileUsername(body.profile.username);
      return "";
    } catch (saveError) {
      const warning = `Order placed, but the address could not be saved to your profile: ${saveError.message}`;
      setProfileMessage(warning);
      return warning;
    }
  }

  async function submitOrder(event) {
    event.preventDefault();
    if (!itemCount || remaining > 0 || unavailable.length || !session || !deliveryPin || pendingDeliveryPin) return;
    if (formattedDeliveryAddress.length < 8) {
      setError("Add enough flat/room or area details to locate your delivery address.");
      return;
    }
    if (couponCode.trim() && !couponIsCurrent) {
      setError("Apply the coupon again after changing the cart.");
      return;
    }

    const payload = {
      customer: {
        name: customer.name,
        phone: customer.phone,
        address: formattedDeliveryAddress,
        notes: customer.notes
      },
      deliveryLocation: deliveryPin,
      paymentMethod,
      couponCode: couponIsCurrent ? appliedCoupon.code : "",
      items: lines.map(({ line }) => ({
        id: line.id,
        quantity: line.quantity,
        addons: { cheese: line.cheese, paneer: line.paneer }
      }))
    };
    const fingerprint = JSON.stringify(payload);
    if (!requestKey.current.key || requestKey.current.fingerprint !== fingerprint) {
      requestKey.current = {
        key: window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        fingerprint
      };
    }

    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
          "Idempotency-Key": requestKey.current.key
        },
        body: JSON.stringify({ ...payload, idempotencyKey: requestKey.current.key })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not submit this order.");

      if (result.payment) {
        if (typeof window.Razorpay !== "function") {
          throw new Error("Online payment did not load. Retry in a moment or choose cash on delivery.");
        }
        const checkout = new window.Razorpay({
          key: result.payment.keyId,
          amount: result.payment.amount,
          currency: result.payment.currency,
          order_id: result.payment.orderId,
          name: "Nighters",
          description: `Order ${result.order.order_number}`,
          prefill: { name: customer.name, contact: customer.phone },
          theme: { color: "#ff8a1f" },
          handler: async (paymentResponse) => {
            try {
              const verificationResponse = await fetch("/api/payments/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(paymentResponse)
              });
              const verified = await verificationResponse.json();
              if (!verificationResponse.ok) throw new Error(verified.error || "Payment verification failed.");
              const addressWarning = await saveCheckoutAddress();
              showReceipt(
                verified.order,
                [verified.notificationWarning, addressWarning].filter(Boolean).join(" ")
              );
            } catch (verificationError) {
              setError(verificationError.message);
            }
          },
          modal: {
            ondismiss: () => setError("Payment was not completed. Your cart is saved; retry to continue payment.")
          }
        });
        checkout.open();
        return;
      }

      if (result.duplicate && result.order.payment_status === "pending") {
        throw new Error("This order is still awaiting payment. Retry online payment.");
      }
      const addressWarning = await saveCheckoutAddress();
      showReceipt(
        result.order,
        [result.notificationWarning, addressWarning].filter(Boolean).join(" ")
      );
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
      <div className={styles.heading}>
        <Link className={styles.backButton} href="/" aria-label="Back to menu">‹</Link>
        <h1>Your cart</h1>
      </div>
      {currentOrder ? (
        <section className={styles.currentOrderBanner} aria-live="polite">
          <div>
            <strong>Current order in progress</strong>
            <span>{currentOrder.order_number} · {currentOrder.status.replaceAll("_", " ")}</span>
          </div>
          <Link href="/current-order">Track order</Link>
        </section>
      ) : currentOrderMessage ? (
        <p className={styles.currentOrderError} role="status">
          {currentOrderMessage} <Link href="/current-order">Open current order</Link>
        </p>
      ) : null}
      <section className={styles.minimum}>
        <p>{!itemCount
          ? `Add items to reach the ₹${MINIMUM_TOTAL} minimum (delivery included).`
          : remaining
            ? `Add ₹${remaining} more to reach the ₹${MINIMUM_TOTAL} minimum order.`
            : "Minimum reached — you're ready to order!"}</p>
        <div className={styles.progress}><span style={{ width: `${Math.min(total / MINIMUM_TOTAL * 100, 100)}%` }} /></div>
      </section>

      {!itemCount ? (
        <p className={styles.empty}>Your cart is empty. Add something tasty to get started.</p>
      ) : (
        <>
          <div className={styles.checkoutLayout}>
            <div className={styles.orderColumn}>
              <section className={styles.lines} aria-label="Cart items">
                {lines.map(({ line, item }) => item ? (
                  <article className={styles.line} key={line.id}>
                    <div className={styles.lineInfo}>
                      <strong>{item.name}</strong>
                      {(item.description || line.cheese || line.paneer) && (
                        <small>{[item.description, line.cheese && "+ Cheese", line.paneer && "+ Paneer"].filter(Boolean).join(" · ")}</small>
                      )}
                      {item.hasAddons && !item.quoteOnly && (
                        <div className={styles.addons}>
                          <button className={line.cheese ? styles.addonSelected : ""} type="button" onClick={() => toggleAddon(item.id, "cheese")}>+ Cheese ₹19</button>
                          <button className={line.paneer ? styles.addonSelected : ""} type="button" onClick={() => toggleAddon(item.id, "paneer")}>+ Paneer ₹19</button>
                        </div>
                      )}
                      <span className={styles.linePrice}>{item.quoteOnly ? "Price on request" : `₹${priceFor(item, line) * line.quantity}`}</span>
                    </div>
                    <div className={styles.quantity}>
                      <button type="button" onClick={() => setQuantity(line.id, line.quantity - 1)} aria-label={`Remove one ${item.name}`}>−</button>
                      <span>{line.quantity}</span>
                      <button type="button" onClick={() => setQuantity(line.id, line.quantity + 1)} disabled={line.quantity >= 50} aria-label={`Add one ${item.name}`}>+</button>
                    </div>
                  </article>
                ) : (
                  <article className={styles.line} key={line.id}>
                    <div className={styles.lineInfo}><strong>Item no longer available</strong><small>Remove it to continue.</small></div>
                    <button className={styles.removeButton} type="button" onClick={() => removeItem(line.id)}>Remove</button>
                  </article>
                ))}
              </section>
              {remaining > 0 && suggestedBundle && (
                <section className={styles.suggestions} aria-label="Suggested items to reach the minimum order">
                  <div className={styles.suggestionHeading}>
                    <strong>₹{remaining} more to reach the ₹{MINIMUM_TOTAL} minimum</strong>
                    <span>
                      Suggested add-on total: ₹{suggestedBundle.totalPrice}
                      {suggestedBundle.totalPrice > remaining && ` (₹${suggestedBundle.totalPrice - remaining} extra)`}
                    </span>
                  </div>
                  <div className={styles.suggestionItems}>
                    {suggestedBundle.items.map(({ item, quantity }) => (
                      <div className={styles.suggestionItem} key={item.id}>
                        <span>{item.name}{quantity > 1 ? ` × ${quantity}` : ""}</span>
                        <strong>₹{item.price * quantity}</strong>
                      </div>
                    ))}
                  </div>
                  <button className={styles.addSuggestions} type="button" onClick={addSuggestedBundle}>
                    Add suggested items
                  </button>
                </section>
              )}
              <section className={styles.couponEntry} aria-label="Coupon code">
                <label htmlFor="coupon-code">Coupon code</label>
                <div>
                  <input
                    id="coupon-code"
                    maxLength={32}
                    value={couponCode}
                    onChange={(event) => {
                      setCouponCode(event.target.value.toUpperCase());
                      setAppliedCoupon(null);
                      setCouponMessage("");
                    }}
                    placeholder="Enter coupon code"
                  />
                  <button type="button" disabled={couponBusy || !couponCode.trim()} onClick={applyCoupon}>
                    {couponBusy ? "Checking…" : "Apply"}
                  </button>
                </div>
                {appliedCoupon && !couponIsCurrent
                  ? <p role="status">Cart changed — apply the coupon again.</p>
                  : couponMessage && <p role="status">{couponMessage}</p>}
              </section>
              <section className={styles.summary} aria-label="Order total">
                <div><span>Items subtotal</span><strong>₹{subtotal}</strong></div>
                {discount > 0 && <div><span>Coupon discount</span><strong>−₹{discount}</strong></div>}
                <div><span>Delivery</span><strong className={deliveryFee === 0 ? styles.freeDelivery : ""}>{deliveryFee === 0 ? "FREE" : `₹${deliveryFee}`}</strong></div>
                <div className={styles.total}><span>Total (delivery included)</span><strong>₹{total}</strong></div>
              </section>
            </div>

            <form className={styles.checkoutForm} onSubmit={submitOrder}>
              <h2>Delivery details</h2>
              <section className={checkoutStyles.signInBox}>
                <h3>Customer</h3>
                {!authReady ? <p>Checking your account…</p> : session ? (
                  <p>{profileUsername ? `@${profileUsername}` : "Username not set"}</p>
                ) : (
                  <>
                    <p>Sign in to place your order and track delivery.</p>
                    <Link className={styles.primaryButton} href="/login?next=%2Fcart">Continue to sign in</Link>
                    {authMessage && <p role="status">{authMessage}</p>}
                  </>
                )}
              </section>
              <div className={styles.fields}>
                <label>Name<input autoComplete="name" required minLength={2} maxLength={80} value={customer.name} onChange={(event) => updateCustomer("name", event.target.value)} /></label>
                <label>Mobile number<input type="tel" inputMode="tel" autoComplete="tel" required placeholder="10-digit Indian number" value={customer.phone} onChange={(event) => updateCustomer("phone", event.target.value)} /></label>
                {savedAddresses.length > 0 && (
                  <label className={styles.wide}>Saved delivery address
                    <select value={addressSelection} onChange={(event) => selectDeliveryAddress(event.target.value)}>
                      {savedAddresses.map((address, index) => (
                        <option value={String(index)} key={`${address.type}-${address.label}-${index}`}>
                          {address.label} — {formatSavedAddress(address).replaceAll("\n", ", ")}
                        </option>
                      ))}
                      <option value="new">Enter a new address</option>
                    </select>
                  </label>
                )}
                {addressSelection === "new" && (
                  <>
                    <label className={styles.wide}>Save new address as
                      <select value={newAddressType} onChange={(event) => setNewAddressType(event.target.value)}>
                        {ADDRESS_TYPES.map(([type, label]) => <option value={type} key={type}>{label}</option>)}
                      </select>
                    </label>
                    {newAddressType === "other" && (
                      <label className={styles.wide}>Address label
                        <input required maxLength={40} value={newAddressLabel} onChange={(event) => setNewAddressLabel(event.target.value)} placeholder="e.g. Parents' home" />
                      </label>
                    )}
                  </>
                )}
                <label className={styles.wide}>Flat / room number (optional)
                  <input maxLength={120} value={customer.flatRoom} onChange={(event) => editDeliveryAddress("flatRoom", event.target.value)} placeholder="Flat 12, Room 4" />
                </label>
                <label className={styles.wide}>Area / colony / hostel
                  <input required minLength={2} maxLength={300} autoComplete="address-level3" value={customer.area} onChange={(event) => editDeliveryAddress("area", event.target.value)} placeholder="Area, colony or hostel name" />
                </label>
                <p className={styles.wide}>Delivery city is Indore by default; no city or PIN code needed.</p>
                {profileMessage && <p className={`${styles.wide} ${styles.error}`} role="status">{profileMessage}</p>}
                <div className={`${styles.wide} ${checkoutStyles.locationPicker}`}>
                  <strong>Delivery location pin</strong>
                  <p>Tap the map to set the exact destination, or use your current location.</p>
                  <DeliveryMap
                    mode="pin"
                    destination={deliveryPin}
                    currentLocation={currentLocation}
                    pendingDestination={pendingDeliveryPin}
                    kitchen={{
                      latitude: Number(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE || "22.6952336"),
                      longitude: Number(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE || "75.8658768")
                    }}
                    onPick={requestDeliveryPinChange}
                  />
                  {locationMessage && <p className={checkoutStyles.locationMessage} role="status">{locationMessage}</p>}
                  {pendingDeliveryPin && (
                    <>
                      <p className={checkoutStyles.locationMessage} role="status">
                        {currentLocation
                          ? `The selected delivery location is ${distanceInMeters(currentLocation, pendingDeliveryPin)} m from your current location. Confirm this location?`
                          : "Your current location is unavailable, so the distance cannot be checked. Confirm this delivery location?"}
                      </p>
                      <div className={checkoutStyles.locationActions}>
                        <button type="button" onClick={confirmDeliveryPin}>Confirm delivery location</button>
                        <button type="button" onClick={cancelDeliveryPinChange}>Cancel</button>
                      </div>
                    </>
                  )}
                  <button type="button" onClick={() => {
                    manuallySelectedPin.current = false;
                    addressPinRequired.current = false;
                    requestCurrentLocation();
                  }} disabled={pinBusy}>
                    {pinBusy ? "Getting location…" : "Use my current location"}
                  </button>
                </div>
                <label className={styles.wide}>Delivery notes (optional)<input maxLength={500} placeholder="Gate, floor, or other instructions" value={customer.notes} onChange={(event) => updateCustomer("notes", event.target.value)} /></label>
                <label className={styles.wide}>Payment method
                  <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                    <option value="razorpay">Pay online · UPI / card / netbanking</option>
                    <option value="cod">Cash on delivery</option>
                  </select>
                </label>
              </div>
              <label className={checkoutStyles.policyConsent}>
                <input
                  type="checkbox"
                  required
                  checked={policyAccepted}
                  onChange={(event) => updatePolicyConsent(event.target.checked)}
                />
                <span>
                  I agree to the <Link href="/terms">Terms</Link> and <Link href="/refunds">Refund Policy</Link>,
                  and have read the <Link href="/privacy">Privacy Policy</Link>.
                </span>
              </label>
              {unavailable.length > 0 && <p className={styles.error}>Remove quote-only or unavailable items before checkout.</p>}
              {error && <p className={styles.error} role="alert">{error}</p>}
              <button className={styles.primaryButton} type="submit" disabled={busy || !session || !deliveryPin || pendingDeliveryPin || !itemCount || remaining > 0 || unavailable.length > 0}>
                {busy ? "Submitting order…" : !session ? "Sign in to place order" : pendingDeliveryPin ? "Confirm delivery location to continue" : !deliveryPin ? "Set delivery pin to continue" : !itemCount ? "Add items to continue" : remaining ? `Add ₹${remaining} more to order` : `Place order · ₹${total}`}
              </button>
            </form>
          </div>
          {remaining > 0 && (
            <aside className={styles.cartMinimumBar} role="status">
              <span>Add ₹{remaining} more to get order</span>
              <Link href="/">Add more</Link>
            </aside>
          )}
          <Link className={styles.secondaryButton} href="/">Add more items</Link>
        </>
      )}
    </main>
  );
}
