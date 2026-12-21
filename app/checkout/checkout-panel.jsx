"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import Script from "next/script";
import { createBrowserClient } from "@supabase/ssr";
import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart, useMenu } from "../app-providers";
import { NativeStaff } from "../../lib/native-staff-plugin.js";
import { walletCreditForOrder } from "../../lib/referral-wallet.js";
import { getDefaultDeliveryAddress } from "../../lib/delivery-location.js";
import OrderSummary from "./order-summary";
import {
  DELIVERY_FEE_INR,
  FREE_DELIVERY_THRESHOLD_INR,
  HANDLING_CHARGE_INR,
  MINIMUM_ORDER_TOTAL_INR
} from "../../lib/order-pricing.js";
import { DELIVERY_HUB, isDeliveryAvailable } from "../../lib/delivery-config.js";
import { reverseGeocode } from "../../lib/geocoding.js";
import styles from "./checkout.module.css";

const MapPicker = dynamic(() => import("./map-picker"), {
  ssr: false,
  loading: () => <div className={styles.mapLoading}>Loading map…</div>
});

const CHECKOUT_RETURN_KEY = "nighters-checkout-return";
const CHECKOUT_DRAFT_ADDRESS_KEY = "nighters-checkout-address-draft-v2";
const POLICY_CONSENT_KEY = "nighters-policy-consent-v1";
const ADDON_PRICE_INR = 19;
const INITIAL_CENTER = {
  latitude: DELIVERY_HUB.latitude,
  longitude: DELIVERY_HUB.longitude
};

function isCheckoutAddress(value) {
  return value && typeof value === "object" &&
    typeof value.house === "string" &&
    typeof value.area === "string" &&
    typeof value.name === "string" &&
    typeof value.phone === "string" &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng);
}

function addressText(address) {
  return [
    address.house,
    address.floor && `${address.floor} floor`,
    address.area,
    address.landmark && `Near ${address.landmark}`
  ].filter(Boolean).join(", ");
}

function formatCurrency(value) {
  return `₹${value.toLocaleString("en-IN")}`;
}

export default function CheckoutPanel({ onOrderPlaced }) {
  const router = useRouter();
  const menu = useMenu();
  const { cart, cartLoaded, setQuantity, toggleAddon, clearCart } = useCart();
  const areaWasEdited = useRef(false);
  const locationSelectedRef = useRef(false);
  const locationRequestId = useRef(0);
  const requestKey = useRef({ key: "", fingerprint: "" });
  const supabase = useRef(null);

  const [step, setStep] = useState("confirm");
  const [locationChoice, setLocationChoice] = useState("somewhere_else");
  const [mapCenter, setMapCenter] = useState(INITIAL_CENTER);
  const [deliveryHub, setDeliveryHub] = useState(DELIVERY_HUB);
  const [location, setLocation] = useState(null);
  const [locationSelected, setLocationSelected] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [locationBusy, setLocationBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [savedAddress, setSavedAddress] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [addressDraft, setAddressDraft] = useState({
    house: "",
    area: "",
    landmark: "",
    name: "",
    phone: ""
  });
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [walletBalanceInr, setWalletBalanceInr] = useState(0);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState("");
  const [useWalletCredit, setUseWalletCredit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [minimumTotalInr, setMinimumTotalInr] = useState(MINIMUM_ORDER_TOTAL_INR);
  const [freeDeliveryThresholdInr, setFreeDeliveryThresholdInr] = useState(
    FREE_DELIVERY_THRESHOLD_INR
  );
  const [deliveryFeeBelowThresholdInr, setDeliveryFeeBelowThresholdInr] = useState(
    DELIVERY_FEE_INR
  );
  const [handlingChargeInr, setHandlingChargeInr] = useState(HANDLING_CHARGE_INR);
  const [restaurantOpen, setRestaurantOpen] = useState(true);

  const itemsById = useMemo(
    () => new Map(menu.flatMap((category) => category.items).map((item) => [item.id, item])),
    [menu]
  );
  const lines = useMemo(() => Object.values(cart).map((line) => ({
    line,
    item: itemsById.get(line.id)
  })), [cart, itemsById]);
  const itemCount = lines.reduce((amount, { line }) => amount + line.quantity, 0);
  const unavailable = lines.some(({ item }) => !item || item.quoteOnly || !Number.isInteger(item.price));
  const subtotal = lines.reduce((amount, { line, item }) => item && !item.quoteOnly && Number.isInteger(item.price)
    ? amount + (item.price + (line.cheese ? ADDON_PRICE_INR : 0) +
      (line.paneer ? ADDON_PRICE_INR : 0)) * line.quantity
    : amount, 0);
  const couponIsCurrent = appliedCoupon?.subtotalInr === subtotal &&
    appliedCoupon.code === couponCode.trim().toUpperCase();
  const discount = couponIsCurrent ? appliedCoupon.discountInr : 0;
  const deliveryFeeInr = freeDeliveryThresholdInr > 0 &&
    subtotal < freeDeliveryThresholdInr
    ? deliveryFeeBelowThresholdInr
    : 0;
  const total = subtotal - discount + deliveryFeeInr + handlingChargeInr;
  const walletCreditInr = useWalletCredit
    ? walletCreditForOrder(walletBalanceInr, total)
    : 0;
  const payableTotal = total - walletCreditInr;
  const serviceable = locationSelected && !locationBusy &&
    isDeliveryAvailable(mapCenter, deliveryHub);
  const canStartOrder = Boolean(
    session?.access_token && cartLoaded && lines.length &&
    !unavailable && total >= minimumTotalInr && policyAccepted &&
    !busy && restaurantOpen
  );

  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load order settings.");
        const minimum = Number(result.minimumOrderTotalInr);
        if (active && Number.isInteger(minimum) && minimum >= 0) setMinimumTotalInr(minimum);
        const freeThreshold = Number(result.freeDeliveryThresholdInr);
        const belowThresholdFee = Number(result.deliveryFeeInr);
        const handlingCharge = Number(result.handlingChargeInr);
        if (active && [freeThreshold, belowThresholdFee, handlingCharge]
          .every((amount) => Number.isInteger(amount) && amount >= 0)) {
          setFreeDeliveryThresholdInr(freeThreshold);
          setDeliveryFeeBelowThresholdInr(belowThresholdFee);
          setHandlingChargeInr(handlingCharge);
        }
        if (active) setRestaurantOpen(result.restaurantOpen !== false);
        const latitude = Number(result.kitchenLatitude);
        const longitude = Number(result.kitchenLongitude);
        if (active && Number.isFinite(latitude) && Number.isFinite(longitude)) {
          const hub = { latitude, longitude };
          setDeliveryHub(hub);
          setMapCenter((current) => locationSelectedRef.current ? current : hub);
        }
      })
      .catch((settingError) => {
        if (active) console.warn("Could not load the minimum order setting.", settingError);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session?.access_token) return;
    let active = true;
    setWalletLoading(true);
    fetch("/api/wallet", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load wallet.");
      const balance = Number(result.balanceInr);
      if (!Number.isInteger(balance) || balance < 0) {
        throw new Error("Wallet balance returned an invalid amount.");
      }
      if (active) {
        setWalletBalanceInr(balance);
        setWalletError("");
      }
    }).catch((loadError) => {
      if (active) setWalletError(loadError.message || "Could not load wallet.");
    }).finally(() => {
      if (active) setWalletLoading(false);
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    let active = true;
    try {
      const savedDraft = JSON.parse(sessionStorage.getItem(CHECKOUT_DRAFT_ADDRESS_KEY) || "null");
      if (isCheckoutAddress(savedDraft)) {
        setSavedAddress(savedDraft);
        areaWasEdited.current = true;
        setAddressDraft({
          house: savedDraft.house,
          area: savedDraft.area,
          landmark: savedDraft.landmark || "",
          name: savedDraft.name,
          phone: savedDraft.phone
        });
        setMapCenter({ latitude: savedDraft.lat, longitude: savedDraft.lng });
        locationSelectedRef.current = true;
        setLocationSelected(true);
        setLocation({
          name: savedDraft.area,
          shortAddress: savedDraft.area,
          fullAddress: savedDraft.area,
          latitude: savedDraft.lat,
          longitude: savedDraft.lng
        });
      }
      setPolicyAccepted(localStorage.getItem(POLICY_CONSENT_KEY) === "accepted");
      if (sessionStorage.getItem(CHECKOUT_RETURN_KEY) === "confirm") {
        setStep("confirm");
        sessionStorage.removeItem(CHECKOUT_RETURN_KEY);
      }
    } catch (storageError) {
      console.warn("Could not restore saved checkout details.", storageError);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setAuthError("Customer sign-in is not configured yet.");
      setAuthReady(true);
      return () => { active = false; };
    }

    const client = createBrowserClient(url, key);
    supabase.current = client;
    client.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setAuthError("Could not load your sign-in session.");
      setSession(data.session);
      setAuthReady(true);
    }).catch((sessionError) => {
      if (!active) return;
      setAuthError(sessionError.message || "Could not load your sign-in session.");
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
    if (!session?.access_token) return;
    let active = true;
    fetch("/api/profile", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load your profile.");
      if (!active) return;
      const name = result.profile?.full_name || result.account?.name || "";
      const phone = result.profile?.phone || result.account?.phone || "";
      setAddressDraft((current) => ({
        ...current,
        name: current.name || name,
        phone: current.phone || phone
      }));

      const defaultAddress = getDefaultDeliveryAddress(result.profile?.addresses);
      let hasCheckoutDraft = false;
      try {
        hasCheckoutDraft = isCheckoutAddress(
          JSON.parse(sessionStorage.getItem(CHECKOUT_DRAFT_ADDRESS_KEY) || "null")
        );
      } catch (storageError) {
        console.warn("Could not check the saved checkout address.", storageError);
      }
      if (defaultAddress && !hasCheckoutDraft && !locationSelectedRef.current) {
        const address = {
          type: defaultAddress.type || "home",
          house: defaultAddress.house || defaultAddress.flatRoom,
          floor: defaultAddress.floor || "",
          landmark: defaultAddress.landmark || "",
          name,
          phone,
          area: defaultAddress.area,
          lat: defaultAddress.latitude,
          lng: defaultAddress.longitude
        };
        setSavedAddress(address);
        areaWasEdited.current = true;
        locationSelectedRef.current = true;
        setLocationSelected(true);
        setMapCenter({ latitude: address.lat, longitude: address.lng });
        setLocation({
          name: address.area,
          shortAddress: address.area,
          fullAddress: addressText(address),
          latitude: address.lat,
          longitude: address.lng
        });
        setAddressDraft((current) => ({
          ...current,
          house: current.house || address.house,
          area: current.area || address.area,
          name: current.name || name,
          phone: current.phone || phone
        }));
      }
    }).catch((profileError) => {
      if (active) setToast(profileError.message || "Could not load your profile.");
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!locationSelected) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLocationLoading(true);
      setLocationError("");
      try {
        const place = await reverseGeocode(mapCenter, controller.signal);
        setLocation({
          ...place,
          latitude: mapCenter.latitude,
          longitude: mapCenter.longitude
        });
        if (!areaWasEdited.current) {
          setAddressDraft((current) => ({
            ...current,
            area: place.name || place.shortAddress
          }));
        }
      } catch (error) {
        if (error.name !== "AbortError") {
          setLocation(null);
          setLocationError(error.message || "Could not look up this address.");
        }
      } finally {
        if (!controller.signal.aborted) setLocationLoading(false);
      }
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [locationSelected, mapCenter.latitude, mapCenter.longitude]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (step === "confirm") window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    if (step !== "location") return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !busy) setStep("confirm");
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [busy, step]);

  const updateMapCenter = useCallback((center) => {
    areaWasEdited.current = false;
    locationSelectedRef.current = true;
    setLocationSelected(true);
    setLocationLoading(true);
    setLocationError("");
    setMapCenter(center);
  }, []);

  function chooseSomewhereElse() {
    locationRequestId.current += 1;
    setLocationBusy(false);
    setLocationLoading(false);
    setLocationChoice("somewhere_else");
    setLocationSelected(false);
    locationSelectedRef.current = false;
    areaWasEdited.current = false;
    setMapCenter(deliveryHub);
    setLocation(null);
    setLocationError("");
    setAddressDraft((current) => ({ ...current, area: "" }));
    setError("");
    setToast("");
  }

  async function useCurrentLocation() {
    setLocationChoice("current_location");
    const requestId = ++locationRequestId.current;
    setLocationLoading(false);
    locationSelectedRef.current = false;
    setLocationSelected(false);
    setLocation(null);
    setLocationError("");
    areaWasEdited.current = false;
    setAddressDraft((current) => ({ ...current, area: "" }));
    setToast("");
    if (!navigator.geolocation) {
      setToast("Location is unavailable in this browser.");
      return;
    }
    setLocationBusy(true);
    if (Capacitor.isNativePlatform()) {
      try {
        await NativeStaff.requestLocationPermission();
      } catch {
        if (requestId === locationRequestId.current) {
          setLocationBusy(false);
          setToast("Allow location access in Android settings to use your current location.");
        }
        return;
      }
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (requestId !== locationRequestId.current) return;
        setLocationBusy(false);
        updateMapCenter({ latitude: coords.latitude, longitude: coords.longitude });
      },
      (geoError) => {
        if (requestId !== locationRequestId.current) return;
        setLocationBusy(false);
        setToast(geoError.code === 1
          ? "Location access was denied. Allow it in your browser settings."
          : geoError.message || "Could not get your current location.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 }
    );
  }

  function confirmLocation() {
    if (!locationSelected || !serviceable) {
      setError("Select a delivery location inside our service area.");
      return;
    }
    if (!addressDraft.house.trim() || !addressDraft.area.trim()) {
      setError("Add your flat, house, PG, and colony/locality.");
      return;
    }
    if (addressDraft.name.trim().length < 2) {
      setError("Enter the receiver's name.");
      return;
    }
    if (!/^[6-9]\d{9}$/.test(addressDraft.phone)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    const address = {
      type: "home",
      house: addressDraft.house.trim(),
      floor: "",
      landmark: addressDraft.landmark.trim(),
      name: addressDraft.name.trim(),
      phone: addressDraft.phone,
      area: addressDraft.area.trim(),
      lat: mapCenter.latitude,
      lng: mapCenter.longitude
    };

    try {
      sessionStorage.setItem(CHECKOUT_DRAFT_ADDRESS_KEY, JSON.stringify(address));
    } catch (storageError) {
      if (!session?.access_token) {
        setToast("Could not keep this draft for sign-in. Please sign in, then confirm your address.");
        return;
      }
      setToast(`This address could not be kept in this tab: ${storageError.message}`);
    }

    setSavedAddress(address);
    setError("");
    void placeOrder(address);
  }

  function openLocationPopup() {
    locationRequestId.current += 1;
    setLocationBusy(false);
    setLocationLoading(false);
    setError("");
    setToast("");
    setLocationError("");
    if (savedAddress && isCheckoutAddress(savedAddress)) {
      setLocationChoice("current_location");
      locationSelectedRef.current = true;
      setLocationSelected(true);
      areaWasEdited.current = true;
      setMapCenter({ latitude: savedAddress.lat, longitude: savedAddress.lng });
      setLocation({
        name: savedAddress.area,
        shortAddress: savedAddress.area,
        fullAddress: addressText(savedAddress),
        latitude: savedAddress.lat,
        longitude: savedAddress.lng
      });
      setAddressDraft((current) => ({
        ...current,
        house: savedAddress.house,
        area: savedAddress.area,
        landmark: savedAddress.landmark || "",
        name: savedAddress.name || current.name,
        phone: savedAddress.phone || current.phone
      }));
    } else {
      setLocationChoice("somewhere_else");
      locationSelectedRef.current = false;
      setLocationSelected(false);
      setMapCenter(deliveryHub);
      setLocation(null);
      areaWasEdited.current = false;
      setAddressDraft((current) => ({ ...current, area: "" }));
    }
    setStep("location");
  }

  async function applyCoupon() {
    setCouponBusy(true);
    setCouponMessage("");
    try {
      const response = await fetch("/api/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode, subtotalInr: subtotal })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not apply this coupon.");
      setAppliedCoupon({
        code: result.coupon.code,
        discountInr: result.discount_inr,
        subtotalInr: subtotal
      });
      setCouponMessage(`Coupon applied — ${formatCurrency(result.discount_inr)} off.`);
    } catch (couponError) {
      setAppliedCoupon(null);
      setCouponMessage(couponError.message || "Could not apply this coupon.");
    } finally {
      setCouponBusy(false);
    }
  }

  function updateCoupon(value) {
    setCouponCode(value);
    setAppliedCoupon(null);
    setCouponMessage("");
  }

  function acceptPolicy(accepted) {
    setPolicyAccepted(accepted);
    try {
      if (accepted) localStorage.setItem(POLICY_CONSENT_KEY, "accepted");
      else localStorage.removeItem(POLICY_CONSENT_KEY);
    } catch (storageError) {
      setToast(`Could not save your policy consent: ${storageError.message}`);
    }
  }

  function continueToLogin() {
    try {
      sessionStorage.setItem(CHECKOUT_RETURN_KEY, "confirm");
    } catch (storageError) {
      console.warn("Could not preserve the checkout step.", storageError);
    }
    router.push("/login?next=%2Fcart%3Fcheckout%3D1");
  }

  function finishOrder(order, notice = "") {
    clearCart();
    requestKey.current = { key: "", fingerprint: "" };
    try {
      sessionStorage.removeItem(CHECKOUT_DRAFT_ADDRESS_KEY);
    } catch (storageError) {
      console.warn("Could not clear the confirmed checkout address.", storageError);
    }
    if (onOrderPlaced) {
      onOrderPlaced(order, notice);
      return;
    }
    const params = new URLSearchParams({ order: order.id });
    if (notice) params.set("notice", notice);
    router.replace(`/current-order?${params.toString()}`);
  }

  async function placeOrder(addressToUse = savedAddress) {
    setError("");
    if (!session?.access_token) {
      setToast("Verify your phone number to place your order.");
      return;
    }
    if (!addressToUse || !serviceable || !cartLoaded || !lines.length) return;
    if (!addressToUse.house.trim()) {
      setError("Add your flat, house, or room number to the delivery address.");
      return;
    }
    if (unavailable) {
      setError("Remove unavailable or price-on-request items before checkout.");
      return;
    }
    if (!policyAccepted) {
      setError("Accept the Terms and Refund Policy to continue.");
      return;
    }
    if (total < minimumTotalInr) {
      setError(`The minimum order total is ${formatCurrency(minimumTotalInr)}.`);
      return;
    }
    if (couponCode.trim() && !couponIsCurrent) {
      setError("Apply the coupon again after changing the cart.");
      return;
    }

    const payload = {
      customer: {
        name: addressToUse.name,
        phone: addressToUse.phone,
        address: addressText(addressToUse),
        notes: ""
      },
      deliveryLocation: {
        latitude: addressToUse.lat,
        longitude: addressToUse.lng
      },
      paymentMethod: "cod",
      couponCode: couponIsCurrent ? appliedCoupon.code : "",
      useWalletCredit,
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
      if (!response.ok) throw new Error(result.error || "Could not place your order.");

      if (result.payment) {
        if (typeof window.Razorpay !== "function") {
          throw new Error("UPI checkout did not load. Retry or choose cash on delivery.");
        }
        const checkout = new window.Razorpay({
          key: result.payment.keyId,
          amount: result.payment.amount,
          currency: result.payment.currency,
          order_id: result.payment.orderId,
          name: "Nighters",
          description: `Order ${result.order.order_number}`,
          prefill: { name: addressToUse.name, contact: addressToUse.phone },
          theme: { color: "#ff8a1f" },
          handler: async (paymentResponse) => {
            setBusy(true);
            try {
              const verificationResponse = await fetch("/api/payments/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(paymentResponse)
              });
              const verified = await verificationResponse.json();
              if (!verificationResponse.ok) {
                throw new Error(verified.error || "Payment verification failed.");
              }
              finishOrder(verified.order, verified.notificationWarning || "");
            } catch (verificationError) {
              setError(verificationError.message || "Payment verification failed.");
            } finally {
              setBusy(false);
            }
          },
          modal: {
            ondismiss: () => setToast("Payment was not completed. Your cart is saved; retry to continue.")
          }
        });
        checkout.open();
        return;
      }

      if (result.duplicate && result.order.payment_status === "pending") {
        throw new Error("This order is still awaiting payment. Retry UPI checkout.");
      }
      finishOrder(result.order, result.notificationWarning || "");
    } catch (orderError) {
      setError(orderError.message || "Could not place your order.");
    } finally {
      setBusy(false);
    }
  }

  return (
      <main className={`${styles.confirmScreen} customerTheme`}>
        <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
        <header className={styles.confirmHeader}>
          <div>
            <span className={styles.kicker}>NIGHTERS · INDORE</span>
            <h1>Your order</h1>
          </div>
        </header>

        {!restaurantOpen && (
          <p className={styles.errorText} role="status">The restaurant is closed right now. Check back later.</p>
        )}

        {!cartLoaded ? <p className={styles.loadingText}>Loading your cart…</p> : !lines.length ? (
          <section className={styles.emptyCart}>
            <p>Your cart is empty.</p>
            <Link href="/">Add items to continue</Link>
          </section>
        ) : (
          <OrderSummary
            lines={lines}
            setQuantity={setQuantity}
            toggleAddon={toggleAddon}
            subtotal={subtotal}
            discount={discount}
            deliveryFee={deliveryFeeInr}
            handlingCharge={handlingChargeInr}
            total={total}
            payableTotal={payableTotal}
            walletCreditInr={walletCreditInr}
            walletBalanceInr={walletBalanceInr}
            walletLoading={walletLoading}
            walletError={walletError}
            useWalletCredit={useWalletCredit}
            onWalletCreditChange={setUseWalletCredit}
            couponCode={couponCode}
            onCouponChange={updateCoupon}
            onApplyCoupon={applyCoupon}
            couponBusy={couponBusy}
            couponMessage={appliedCoupon && !couponIsCurrent
              ? "Cart changed — apply the coupon again."
              : couponMessage}
          />
        )}

        {unavailable && lines.length > 0 && (
          <p className={styles.errorText} role="alert">Remove unavailable or price-on-request items before checkout.</p>
        )}
        {total < minimumTotalInr && lines.length > 0 && (
          <p className={styles.errorText} role="status">
            Add {formatCurrency(minimumTotalInr - total)} more to reach the minimum order.
          </p>
        )}
        {authError && <p className={styles.errorText} role="status">{authError}</p>}
        {!authReady ? (
          <p className={styles.loadingText}>Checking your account…</p>
        ) : !session ? (
          <button type="button" className={styles.secondaryButton} onClick={continueToLogin}>
            Continue with phone verification
          </button>
        ) : null}
        <label className={styles.policyConsent}>
          <input
            type="checkbox"
            checked={policyAccepted}
            onChange={(event) => acceptPolicy(event.target.checked)}
          />
          <span>
            I agree to the <Link href="/terms">Terms</Link> and <Link href="/refunds">Refund Policy</Link>,
            and have read the <Link href="/privacy">Privacy Policy</Link>.
          </span>
        </label>
        {error && <p className={styles.errorText} role="alert">{error}</p>}
        {toast && <div className={styles.toast} role="alert">{toast}</div>}

        <div className={styles.stickyBar}>
          <span>Total <strong>{formatCurrency(payableTotal)}</strong></span>
          {session ? (
            <button type="button" disabled={!canStartOrder} onClick={openLocationPopup}>
              {busy ? "Placing order…" : "Place order"}
            </button>
          ) : (
            <button type="button" disabled={!authReady} onClick={continueToLogin}>
              Verify phone
            </button>
          )}
        </div>
        {step === "location" && (
          <div className={styles.locationOverlay}>
            <section
              className={styles.locationDialog}
              role="dialog"
              aria-modal="true"
              aria-labelledby="delivery-location-title"
            >
              <header className={styles.locationDialogHeader}>
                <div>
                  <span className={styles.kicker}>DELIVERY LOCATION</span>
                  <h2 id="delivery-location-title">Where should we deliver?</h2>
                </div>
                <button
                  type="button"
                  className={styles.backButton}
                  onClick={() => setStep("confirm")}
                  aria-label="Close location selection"
                >
                  ×
                </button>
              </header>

              <div className={styles.locationDialogBody}>
                <div className={styles.locationChoices} role="group" aria-label="Choose a delivery location">
                  <button
                    type="button"
                    className={locationChoice === "current_location" ? styles.locationChoiceActive : ""}
                    aria-pressed={locationChoice === "current_location"}
                    onClick={useCurrentLocation}
                    disabled={locationBusy}
                  >
                    <strong>{locationBusy ? "Finding location…" : "Current location"}</strong>
                    <small>Use your phone’s location</small>
                  </button>
                  <button
                    type="button"
                    className={locationChoice === "somewhere_else" ? styles.locationChoiceActive : ""}
                    aria-pressed={locationChoice === "somewhere_else"}
                    onClick={chooseSomewhereElse}
                  >
                    <strong>Somewhere else</strong>
                    <small>Choose a pin on the Indore map</small>
                  </button>
                </div>

                <div className={styles.locationMap}>
                  <MapPicker center={mapCenter} onCenterChange={updateMapCenter} />
                </div>
                <span className={styles.cardLabel}>
                  {locationChoice === "somewhere_else"
                    ? "Tap the map or move the pin to your delivery spot."
                    : locationSelected
                      ? "Your selected location is shown on the map. Move the pin to adjust it."
                      : "Use Current location or move the pin to choose your delivery spot."}
                </span>
                {locationChoice === "current_location" && (
                  <div className={styles.currentLocationStatus} aria-live="polite">
                    {locationBusy ? (
                      <p>Finding your current location…</p>
                    ) : locationSelected && location ? (
                      <p>{location.fullAddress || location.shortAddress}</p>
                    ) : (
                      <p>Tap “Current location” to find your position.</p>
                    )}
                  </div>
                )}

                {locationLoading ? (
                  <div className={styles.skeletonBlock} aria-label="Looking up the selected area">
                    <i /><i />
                  </div>
                ) : locationError ? (
                  <p className={styles.locationError} role="alert">
                    Could not identify the area automatically. Enter it below to continue.
                  </p>
                ) : locationChoice === "somewhere_else" && locationSelected && location ? (
                  <p className={styles.addressPreview}>{location.fullAddress || location.shortAddress}</p>
                ) : null}
                {locationSelected && (
                  <p className={serviceable ? styles.serviceAvailable : styles.serviceUnavailable} role="status">
                    {serviceable ? "Delivery available here" : "We don’t deliver here yet. Choose another location."}
                  </p>
                )}

                {locationSelected && (
                  <div className={styles.locationAddressFields}>
                    <span className={styles.cityTag}>Indore</span>
                    <label className={styles.floatingField}>
                      <input
                        id="checkout-house"
                        autoComplete="address-line1"
                        value={addressDraft.house}
                        onChange={(event) => setAddressDraft((current) => ({ ...current, house: event.target.value }))}
                        placeholder=" "
                        maxLength={120}
                      />
                      <span>Flat / house / PG *</span>
                    </label>
                    <label className={styles.floatingField}>
                      <input
                        id="checkout-area"
                        autoComplete="address-level2"
                        value={addressDraft.area}
                        onChange={(event) => {
                          areaWasEdited.current = true;
                          setAddressDraft((current) => ({ ...current, area: event.target.value }));
                        }}
                        placeholder=" "
                        maxLength={120}
                      />
                      <span>Colony / area *</span>
                    </label>
                    <label className={styles.floatingField}>
                      <input
                        id="checkout-landmark"
                        value={addressDraft.landmark}
                        onChange={(event) => setAddressDraft((current) => ({ ...current, landmark: event.target.value }))}
                        placeholder=" "
                        maxLength={120}
                      />
                      <span>Nearby landmark (optional)</span>
                    </label>
                    <label className={styles.floatingField}>
                      <input
                        id="checkout-name"
                        autoComplete="name"
                        value={addressDraft.name}
                        onChange={(event) => setAddressDraft((current) => ({ ...current, name: event.target.value }))}
                        placeholder=" "
                        maxLength={80}
                      />
                      <span>Receiver name *</span>
                    </label>
                    <label className={styles.floatingField}>
                      <input
                        id="checkout-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        value={addressDraft.phone}
                        onChange={(event) => setAddressDraft((current) => ({
                          ...current,
                          phone: event.target.value.replace(/\D/g, "").slice(0, 10)
                        }))}
                        placeholder=" "
                        maxLength={10}
                      />
                      <span>Phone number *</span>
                    </label>
                  </div>
                )}
                {error && <p className={styles.errorText} role="alert">{error}</p>}
                {toast && <p className={styles.locationToast} role="alert">{toast}</p>}
              </div>

              <footer className={styles.locationDialogFooter}>
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={
                    busy || !serviceable || locationLoading ||
                    !addressDraft.house.trim() || !addressDraft.area.trim() ||
                    addressDraft.name.trim().length < 2 || !/^[6-9]\d{9}$/.test(addressDraft.phone)
                  }
                  onClick={confirmLocation}
                >
                  {busy ? "Placing order…" : "Confirm & place order"}
                </button>
              </footer>
            </section>
          </div>
        )}
    </main>
  );
}
