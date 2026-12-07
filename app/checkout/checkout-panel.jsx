"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import Script from "next/script";
import { createBrowserClient } from "@supabase/ssr";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart, useMenu } from "../app-providers";
import AddressSheet from "./address-sheet";
import OrderSummary from "./order-summary";
import { deliveryFeeForSubtotal } from "../../lib/order-pricing.js";
import { DELIVERY_HUB, isDeliveryAvailable } from "../../lib/delivery-config.js";
import { reverseGeocode, searchPlaces } from "../../lib/geocoding.js";
import styles from "./checkout.module.css";

const MapPicker = dynamic(() => import("./map-picker"), {
  ssr: false,
  loading: () => <div className={styles.mapLoading}>Loading map…</div>
});

const ADDRESS_STORAGE_KEY = "nighters-checkout-address-v1";
const CHECKOUT_RETURN_KEY = "nighters-checkout-return";
const POLICY_CONSENT_KEY = "nighters-policy-consent-v1";
const MINIMUM_TOTAL_INR = 150;
const ADDON_PRICE_INR = 19;
const ESTIMATED_DELIVERY_MINUTES = 40;
const INITIAL_CENTER = {
  latitude: DELIVERY_HUB.latitude,
  longitude: DELIVERY_HUB.longitude
};

function isSavedAddress(value) {
  return value && typeof value === "object" &&
    typeof value.house === "string" &&
    typeof value.name === "string" &&
    typeof value.phone === "string" &&
    typeof value.fullAddress === "string" &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng);
}

function addressText(address) {
  return [
    address.house,
    address.floor && `${address.floor} floor`,
    address.fullAddress,
    address.landmark && `Near ${address.landmark}`
  ].filter(Boolean).join(", ");
}

function formatCurrency(value) {
  return `₹${value.toLocaleString("en-IN")}`;
}

function etaLabel() {
  return new Date(Date.now() + ESTIMATED_DELIVERY_MINUTES * 60_000)
    .toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

export default function CheckoutPanel() {
  const router = useRouter();
  const menu = useMenu();
  const { cart, cartLoaded, setQuantity, clearCart } = useCart();
  const searchInput = useRef(null);
  const requestKey = useRef({ key: "", fingerprint: "" });
  const supabase = useRef(null);

  const [step, setStep] = useState("location");
  const [mapCenter, setMapCenter] = useState(INITIAL_CENTER);
  const [geocodeVersion, setGeocodeVersion] = useState(0);
  const [location, setLocation] = useState(null);
  const [locationLoading, setLocationLoading] = useState(true);
  const [locationError, setLocationError] = useState("");
  const [mapDragging, setMapDragging] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [locationBusy, setLocationBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [savedAddress, setSavedAddress] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileWarning, setProfileWarning] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);

  const itemsById = useMemo(
    () => new Map(menu.flatMap((category) => category.items).map((item) => [item.id, item])),
    [menu]
  );
  const lines = useMemo(() => Object.values(cart).map((line) => ({
    line,
    item: itemsById.get(line.id)
  })), [cart, itemsById]);
  const unavailable = lines.some(({ item }) => !item || item.quoteOnly || !Number.isInteger(item.price));
  const subtotal = lines.reduce((amount, { line, item }) => item && !item.quoteOnly && Number.isInteger(item.price)
    ? amount + (item.price + (line.cheese ? ADDON_PRICE_INR : 0) +
      (line.paneer ? ADDON_PRICE_INR : 0)) * line.quantity
    : amount, 0);
  const deliveryFee = deliveryFeeForSubtotal(subtotal);
  const couponIsCurrent = appliedCoupon?.subtotalInr === subtotal &&
    appliedCoupon.code === couponCode.trim().toUpperCase();
  const discount = couponIsCurrent ? appliedCoupon.discountInr : 0;
  const total = subtotal + deliveryFee - discount;
  const serviceable = location && !locationLoading && !locationError && isDeliveryAvailable(location);

  useEffect(() => {
    let active = true;
    try {
      const storedAddress = JSON.parse(localStorage.getItem(ADDRESS_STORAGE_KEY) || "null");
      if (isSavedAddress(storedAddress)) {
        setSavedAddress(storedAddress);
        setMapCenter({ latitude: storedAddress.lat, longitude: storedAddress.lng });
      }
      setPolicyAccepted(localStorage.getItem(POLICY_CONSENT_KEY) === "accepted");
      if (sessionStorage.getItem(CHECKOUT_RETURN_KEY) === "confirm" && isSavedAddress(storedAddress)) {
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
      setProfileName(result.profile?.full_name || result.account?.name || "");
      setProfilePhone(result.profile?.phone || result.account?.phone || "");
    }).catch((profileError) => {
      if (active) setToast(profileError.message || "Could not load your profile.");
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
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
  }, [mapCenter.latitude, mapCenter.longitude, geocodeVersion]);

  useEffect(() => {
    const query = searchValue.trim();
    if (query.length < 2) {
      setSearchResults([]);
      setSearchBusy(false);
      setSearchError("");
      return undefined;
    }

    const controller = new AbortController();
    setSearchBusy(true);
    setSearchError("");
    const timer = window.setTimeout(async () => {
      try {
        setSearchResults(await searchPlaces(query, mapCenter, controller.signal));
      } catch (error) {
        if (error.name !== "AbortError") {
          setSearchResults([]);
          setSearchError(error.message || "Could not search for that place.");
        }
      } finally {
        if (!controller.signal.aborted) setSearchBusy(false);
      }
    }, 400);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchValue, mapCenter.latitude, mapCenter.longitude]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (step === "confirm") window.scrollTo(0, 0);
  }, [step]);

  const updateMapCenter = useCallback((center) => {
    setLocationLoading(true);
    setLocationError("");
    setMapCenter(center);
    setGeocodeVersion((version) => version + 1);
  }, []);

  function chooseSearchResult(place) {
    setLocation(place);
    setLocationError("");
    setSearchValue("");
    setSearchResults([]);
    updateMapCenter({ latitude: place.latitude, longitude: place.longitude });
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setToast("Location is unavailable in this browser.");
      return;
    }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocationBusy(false);
        updateMapCenter({ latitude: coords.latitude, longitude: coords.longitude });
      },
      (geoError) => {
        setLocationBusy(false);
        setToast(geoError.code === 1
          ? "Location access was denied. Allow it in your browser settings."
          : geoError.message || "Could not get your current location.");
      },
      { enableHighAccuracy: true, timeout: 12_000 }
    );
  }

  async function saveAddress(form) {
    if (!location || !serviceable) throw new Error("Choose a serviceable delivery location first.");
    const address = {
      type: form.type,
      house: form.house.trim(),
      floor: form.floor.trim(),
      landmark: form.landmark.trim(),
      name: form.name.trim(),
      phone: form.phone,
      area: location.name,
      fullAddress: location.fullAddress || location.shortAddress,
      lat: location.latitude,
      lng: location.longitude
    };

    let localSaveError = "";
    try {
      localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(address));
    } catch (storageError) {
      localSaveError = storageError.message || "Browser storage is unavailable.";
    }

    if (localSaveError && !session?.access_token) {
      throw new Error(`Could not save your address on this device: ${localSaveError}`);
    }

    setSavedAddress(address);
    setProfileName(address.name);
    setProfilePhone(address.phone);
    setProfileWarning("");
    setStep("confirm");
    setError("");

    if (session?.access_token) {
      try {
        const response = await fetch("/api/profile", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`
          },
          body: JSON.stringify({
            fullName: address.name,
            phone: address.phone,
            address: {
              ...address,
              type: address.type === "work" ? "office" : address.type,
              label: address.type === "work" ? "Work" :
                address.type.charAt(0).toUpperCase() + address.type.slice(1),
              latitude: address.lat,
              longitude: address.lng
            }
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not sync your address to your profile.");
      } catch (syncError) {
        setProfileWarning(localSaveError
          ? `Could not save the address on this device or sync it to your profile: ${syncError.message}`
          : `The address is saved on this device, but profile sync failed: ${syncError.message}`);
      }
    } else if (localSaveError) {
      setProfileWarning(`The address could not be saved to your profile or device: ${localSaveError}`);
    }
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
    router.push("/login?next=%2Fcheckout");
  }

  function finishOrder(order, notice = "") {
    clearCart();
    requestKey.current = { key: "", fingerprint: "" };
    setCompletedOrder({
      number: order.order_number,
      id: order.id,
      eta: etaLabel(),
      notice
    });
    setStep("success");
  }

  async function placeOrder() {
    setError("");
    if (!session?.access_token) {
      setToast("Sign in to place your order.");
      return;
    }
    if (!savedAddress || !serviceable || !cartLoaded || !lines.length) return;
    if (unavailable) {
      setError("Remove unavailable or price-on-request items before checkout.");
      return;
    }
    if (!policyAccepted) {
      setError("Accept the Terms and Refund Policy to continue.");
      return;
    }
    if (total < MINIMUM_TOTAL_INR) {
      setError(`The minimum order total is ${formatCurrency(MINIMUM_TOTAL_INR)} including delivery.`);
      return;
    }
    if (couponCode.trim() && !couponIsCurrent) {
      setError("Apply the coupon again after changing the cart.");
      return;
    }

    const payload = {
      customer: {
        name: savedAddress.name,
        phone: savedAddress.phone,
        address: addressText(savedAddress),
        notes: ""
      },
      deliveryLocation: {
        latitude: savedAddress.lat,
        longitude: savedAddress.lng
      },
      paymentMethod: paymentMethod === "upi" ? "razorpay" : "cod",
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
          prefill: { name: savedAddress.name, contact: savedAddress.phone },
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

  const addressTypeLabel = savedAddress?.type === "work"
    ? "Work"
    : savedAddress?.type === "other"
      ? "Other"
      : "Home";

  if (step === "success" && completedOrder) {
    return (
      <main className={styles.successScreen}>
        <section className={styles.successCard} aria-live="polite">
          <div className={styles.successMark} aria-hidden="true">✓</div>
          <p className={styles.eyebrow}>ORDER CONFIRMED</p>
          <h1>Your order is on its way</h1>
          <p>Order ID</p>
          <strong className={styles.orderNumber}>{completedOrder.number}</strong>
          <p>Estimated delivery by <strong>{completedOrder.eta}</strong></p>
          {completedOrder.notice && <p className={styles.notice} role="status">{completedOrder.notice}</p>}
          <Link className={styles.primaryButton} href={`/current-order?order=${encodeURIComponent(completedOrder.id)}`}>
            Track order
          </Link>
          <Link className={styles.secondaryButton} href="/">Back to menu</Link>
        </section>
      </main>
    );
  }

  if (step === "confirm") {
    const canPlaceOrder = Boolean(
      session?.access_token && savedAddress && serviceable && cartLoaded &&
      lines.length && !unavailable && total >= MINIMUM_TOTAL_INR && policyAccepted && !busy
    );

    return (
      <main className={styles.confirmScreen}>
        <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
        <header className={styles.confirmHeader}>
          <button type="button" className={styles.backButton} onClick={() => setStep("location")} aria-label="Back to delivery location">
            ‹
          </button>
          <h1>Order confirmation</h1>
        </header>

        <section className={styles.deliveryCard}>
          <div className={styles.deliveryCardTitle}>
            <span className={styles.addressTag}>{addressTypeLabel}</span>
            <button type="button" onClick={() => setStep("location")}>Change</button>
          </div>
          <p>{addressText(savedAddress || {})}</p>
          <small>{savedAddress?.name} · {savedAddress?.phone}</small>
        </section>

        {!cartLoaded ? <p className={styles.loadingText}>Loading your cart…</p> : !lines.length ? (
          <section className={styles.emptyCart}>
            <p>Your cart is empty.</p>
            <Link href="/">Add items to continue</Link>
          </section>
        ) : (
          <OrderSummary
            lines={lines}
            setQuantity={setQuantity}
            subtotal={subtotal}
            deliveryFee={deliveryFee}
            discount={discount}
            total={total}
            couponCode={couponCode}
            onCouponChange={updateCoupon}
            onApplyCoupon={applyCoupon}
            couponBusy={couponBusy}
            couponMessage={appliedCoupon && !couponIsCurrent
              ? "Cart changed — apply the coupon again."
              : couponMessage}
            paymentMethod={paymentMethod}
            onPaymentMethodChange={setPaymentMethod}
          />
        )}

        {profileWarning && <p className={styles.errorText} role="status">{profileWarning}</p>}
        {unavailable && lines.length > 0 && (
          <p className={styles.errorText} role="alert">Remove unavailable or price-on-request items before checkout.</p>
        )}
        {total < MINIMUM_TOTAL_INR && lines.length > 0 && (
          <p className={styles.errorText} role="status">
            Add {formatCurrency(MINIMUM_TOTAL_INR - total)} more to reach the minimum order.
          </p>
        )}
        {authError && <p className={styles.errorText} role="status">{authError}</p>}
        {!authReady ? (
          <p className={styles.loadingText}>Checking your account…</p>
        ) : !session ? (
          <button type="button" className={styles.secondaryButton} onClick={continueToLogin}>
            Sign in to place your order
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
          <span>Total <strong>{formatCurrency(total)}</strong></span>
          {session ? (
            <button type="button" disabled={!canPlaceOrder} onClick={placeOrder}>
              {busy ? "Placing order…" : "Place order"}
            </button>
          ) : (
            <button type="button" disabled={!authReady} onClick={continueToLogin}>
              Sign in
            </button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className={styles.locationScreen}>
      <MapPicker
        center={mapCenter}
        onCenterChange={updateMapCenter}
        onDraggingChange={setMapDragging}
        dragging={mapDragging}
      />
      <header className={styles.locationHeader}>
        <button type="button" className={styles.backButton} onClick={() => router.push("/cart")} aria-label="Back to cart">
          ‹
        </button>
        <h1>Confirm delivery location</h1>
      </header>

      <div className={styles.searchArea}>
        <div className={styles.searchBox}>
          <span aria-hidden="true">⌕</span>
          <input
            ref={searchInput}
            type="search"
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="Search for area, street name…"
            aria-label="Search for area or street"
            aria-expanded={searchResults.length > 0}
            aria-controls="place-suggestions"
          />
          {searchBusy && <span className={styles.searchSpinner} aria-label="Searching" />}
        </div>
        {(searchResults.length > 0 || searchError) && (
          <div className={styles.searchDropdown} id="place-suggestions" role="listbox">
            {searchResults.map((place, index) => (
              <button
                type="button"
                role="option"
                aria-selected="false"
                key={`${place.latitude}-${place.longitude}-${index}`}
                onClick={() => chooseSearchResult(place)}
              >
                <strong>{place.name}</strong>
                <span>{place.shortAddress}</span>
              </button>
            ))}
            {searchError && <p role="status">{searchError}</p>}
          </div>
        )}
      </div>

      <button
        type="button"
        className={styles.currentLocation}
        onClick={useCurrentLocation}
        disabled={locationBusy}
      >
        <span aria-hidden="true">◎</span>
        {locationBusy ? "Finding your location…" : "Use current location"}
      </button>

      <section className={styles.locationCard} aria-live="polite">
        <span className={styles.cardLabel}>Delivering your order to</span>
        {locationLoading ? (
          <div className={styles.skeletonBlock} aria-label="Loading address">
            <i /><i /><i />
          </div>
        ) : locationError ? (
          <p className={styles.locationError}>{locationError}</p>
        ) : (
          <>
            <div className={styles.areaRow}>
              <strong>{location?.name || "Selected area"}</strong>
              <button type="button" onClick={() => searchInput.current?.focus()}>Change</button>
            </div>
            <p className={styles.addressPreview}>{location?.fullAddress || location?.shortAddress}</p>
          </>
        )}
        {!locationLoading && !locationError && location && (
          <p className={serviceable ? styles.serviceAvailable : styles.serviceUnavailable}>
            {serviceable ? "Delivery available here" : "We don't deliver here yet"}
          </p>
        )}
        <button
          type="button"
          className={styles.primaryButton}
          disabled={!serviceable}
          onClick={() => {
            if (!serviceable) return;
            setStep("address");
          }}
        >
          Confirm location &amp; proceed
        </button>
      </section>

      {step === "address" && (
        <div className={styles.sheetBackdrop} role="presentation">
          <AddressSheet
            location={location}
            initialAddress={savedAddress}
            profileName={profileName}
            profilePhone={profilePhone}
            onBack={() => setStep("location")}
            onSave={saveAddress}
            onToast={setToast}
          />
        </div>
      )}
      {toast && <div className={styles.toast} role="alert">{toast}</div>}
    </main>
  );
}
