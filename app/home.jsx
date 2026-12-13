"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./home.module.css";
import { useCart, useMenu, useMenuItemUpdater } from "./app-providers";
import { createBrowserClient } from "@supabase/ssr";
import { dashboardPathForRole } from "../lib/role-routing.js";
import { uploadMenuImage } from "../lib/cloudinary-upload.js";
import { formatNominatimLocation } from "../lib/geocoding.js";

const FOOD_ART = ["🥟", "🍔", "🌯", "🥪", "🍫", "🍜", "🍝", "🍟", "🥟", "🧀", "🍕", "🍫", "🥖", "🥤", "☕", "🍱"];
const CATEGORY_ART = ["🌙", "🍜", "🥪", "🍟", "🍰", "🥤", "🍔", "✨"];
const CRAVING_CARD_MESSAGES = [
  { eyebrow: "CRAVINGS? SAY LESS.", headline: "Midnight munchies? Bet.", tagline: "Night Rider's on the way, no cap 🔥" },
  { eyebrow: "HUNGRY? IT'S GIVING...", headline: "Main-character munchies.", tagline: "Night Rider understood the assignment 💅" },
  { eyebrow: "LOWKEY HUNGRY?", headline: "Highkey need a snack.", tagline: "Night Rider coming in clutch 🔥" },
  { eyebrow: "SNACK ATTACK? VALID.", headline: "It's a whole mood.", tagline: "Night Rider's got the vibes, fr." },
  { eyebrow: "CRAVING HOURS? SLAY.", headline: "Midnight snack era.", tagline: "Night Rider on the way, no cap 🚀" }
];

function itemPrice(item, line) {
  return (item.price || 0) + (line?.cheese ? 19 : 0) + (line?.paneer ? 19 : 0);
}

function itemCategory(item) {
  return item.subcategory || item.category.replace(/ \(.*/, "");
}

export default function NightersHome() {
  const router = useRouter();
  const menu = useMenu();
  const updateMenuItem = useMenuItemUpdater();
  const { cart, cartLoaded, setQuantity } = useCart();
  const [search, setSearch] = useState("");
  const searchInputRef = useRef(null);
  const cartBarRef = useRef(null);
  const [cravingMessageIndex, setCravingMessageIndex] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedItem, setSelectedItem] = useState(null);
  const [detailImageError, setDetailImageError] = useState(false);
  const [cartPulse, setCartPulse] = useState(0);
  const [editingMenuItem, setEditingMenuItem] = useState(null);
  const [editPrice, setEditPrice] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editQuoteOnly, setEditQuoteOnly] = useState(false);
  const [editImageFile, setEditImageFile] = useState(null);
  const [editImagePreview, setEditImagePreview] = useState("");
  const [savingMenuItem, setSavingMenuItem] = useState(false);
  const [menuEditorMessage, setMenuEditorMessage] = useState("");
  const [location, setLocation] = useState({ primary: "Location not set", secondary: "Allow access to show your area" });
  const [locating, setLocating] = useState(false);
  const [showAddressSheet, setShowAddressSheet] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [addressLoadError, setAddressLoadError] = useState("");
  const [showWelcome, setShowWelcome] = useState(false);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [currentOrder, setCurrentOrder] = useState(null);
  const [floatingMode, setFloatingMode] = useState("track");
  const floatingTouchStartRef = useRef(null);
  const cravingMessage = CRAVING_CARD_MESSAGES[cravingMessageIndex];

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setCravingMessageIndex((index) => (index + 1) % CRAVING_CARD_MESSAGES.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function focusMenuSearch() {
      searchInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInputRef.current?.focus();
    }
    window.addEventListener("nighters:focus-menu-search", focusMenuSearch);
    return () => window.removeEventListener("nighters:focus-menu-search", focusMenuSearch);
  }, []);

  const lines = Object.values(cart);
  const itemCount = lines.reduce((total, line) => total + line.quantity, 0);
  const subtotal = lines.reduce((total, line) => {
    const item = menu.flatMap((category) => category.items).find((entry) => entry.id === line.id);
    return total + (item ? itemPrice(item, line) * line.quantity : 0);
  }, 0);
  const orderTotal = itemCount ? subtotal : 0;
  const cartBarEmpty = !cartLoaded || itemCount === 0;
  const floatingBarEmpty = !currentOrder && cartBarEmpty;
  const selectedArtIndex = selectedItem
    ? Math.max(0, menu.flatMap((category) => category.items).findIndex((item) => item.id === selectedItem.id)) % FOOD_ART.length
    : 0;

  const filteredMenu = useMemo(() => {
    const query = search.trim().toLowerCase();
    return menu
      .filter((category) => selectedCategory === "all" || category.name === selectedCategory)
      .map((category) => ({
        ...category,
        items: category.items.filter((item) =>
          !query ||
          item.name.toLowerCase().includes(query) ||
          item.subcategory.toLowerCase().includes(query) ||
          category.name.toLowerCase().includes(query)
        )
      }));
  }, [menu, search, selectedCategory]);

  const requestLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setLocation({ primary: "Location unavailable", secondary: "This browser does not support location access." });
      return;
    }

    setLocating(true);
    setLocation({ primary: "Finding your location…", secondary: "Allow access in your browser" });
    let position;
    try {
      position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 0
        });
      });
    } catch (error) {
      console.error("Could not get the current location.", error);
      setLocation({
        primary: "Could not get location",
        secondary: error.code === 1
          ? "Allow location access in browser settings."
          : error.code === 3 ? "Location request timed out. Tap to retry." : "Check location services and tap to retry."
      });
      setLocating(false);
      return;
    }
    try {
      localStorage.setItem("nighters-location-enabled", "yes");
      localStorage.setItem("nighters-user-location", JSON.stringify({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      }));
    } catch (error) {
      console.warn("Could not save location preferences.", error);
    }

    try {
      const query = new URLSearchParams({
        format: "jsonv2",
        lat: String(position.coords.latitude),
        lon: String(position.coords.longitude),
        zoom: "18",
        addressdetails: "1"
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error(`OpenStreetMap lookup returned HTTP ${response.status}`);
      const result = await response.json();
      const nextLocation = formatNominatimLocation(result);
      setLocation(nextLocation);
      try {
        localStorage.setItem("nighters-delivery-area", JSON.stringify(nextLocation));
      } catch (error) {
        console.warn("Could not save the delivery area.", error);
      }
    } catch (error) {
      console.error("Could not look up the current address with OpenStreetMap.", error);
      setLocation({ primary: "Address unavailable", secondary: "Could not look up this address. Tap to retry." });
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    try {
      const savedArea = localStorage.getItem("nighters-delivery-area");
      if (savedArea) {
        const parsed = JSON.parse(savedArea);
        if (typeof parsed.primary === "string" && typeof parsed.secondary === "string") setLocation(parsed);
      }
      if (localStorage.getItem("nighters-welcome-seen") !== "yes") {
        setShowWelcome(true);
      } else if (localStorage.getItem("nighters-location-enabled") === "yes") {
        requestLocation();
      }
    } catch (error) {
      console.warn("Could not restore location preferences.", error);
      setShowWelcome(true);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setAuthReady(true);
      return;
    }
    const client = createBrowserClient(url, key);
    client.auth.getSession().then(({ data, error }) => {
      if (error) console.warn("Could not check the saved sign-in session.", error);
      setSession(data.session);
      setAuthReady(true);
    }).catch((error) => {
      console.error("Could not check the saved sign-in session.", error);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, [requestLocation]);

  useEffect(() => {
    if (!session?.access_token) {
      setSavedAddresses([]);
      setAddressLoadError("");
      return undefined;
    }

    let active = true;
    fetch("/api/profile", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load saved addresses.");
      if (active) {
        setSavedAddresses(Array.isArray(result.profile?.addresses) ? result.profile.addresses : []);
        setAddressLoadError("");
      }
    }).catch((error) => {
      if (active) setAddressLoadError(error.message || "Could not load saved addresses.");
    });

    return () => { active = false; };
  }, [session?.access_token]);

  useEffect(() => {
    if (!session?.access_token) {
      setCurrentOrder(null);
      setFloatingMode("cart");
      return undefined;
    }

    let active = true;
    const activeStatuses = new Set([
      "pending_payment",
      "placed",
      "accepted",
      "preparing",
      "ready",
      "picked_up",
      "out_for_delivery"
    ]);

    const loadCurrentOrder = async () => {
      try {
        const response = await fetch("/api/orders", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load current order.");
        if (!active) return;
        const nextOrder = Array.isArray(result.orders)
          ? result.orders.find((order) => activeStatuses.has(order.status))
          : null;
        setCurrentOrder(nextOrder || null);
        setFloatingMode(nextOrder ? "track" : "cart");
      } catch (error) {
        if (active) {
          console.warn("Could not load the current order.", error);
          setCurrentOrder(null);
        }
      }
    };

    loadCurrentOrder();
    const refresh = window.setInterval(loadCurrentOrder, 30_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [session?.access_token]);

  const role = session?.user?.app_metadata?.role;
  const staffDashboard = role === "kitchen" || role === "rider"
    ? dashboardPathForRole(role)
    : null;
  useEffect(() => {
    if (staffDashboard) router.replace(staffDashboard);
  }, [router, staffDashboard]);

  useEffect(() => {
    if (!selectedItem && !editingMenuItem && !showAddressSheet) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedItem(null);
        setEditingMenuItem(null);
        setShowAddressSheet(false);
      }
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectedItem, editingMenuItem, showAddressSheet]);

  useEffect(() => {
    if (!editImageFile || !editingMenuItem) {
      setEditImagePreview("");
      return undefined;
    }
    const preview = URL.createObjectURL(editImageFile);
    setEditImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [editImageFile, editingMenuItem]);

  function dismissWelcome() {
    try {
      localStorage.setItem("nighters-welcome-seen", "yes");
    } catch (error) {
      console.warn("Could not save welcome preferences.", error);
    }
    setShowWelcome(false);
  }

  function chooseSavedAddress(address, index) {
    const house = address.house || address.flatRoom || "";
    const area = address.area || address.address || address.fullAddress || "";
    const nextLocation = {
      primary: area || `${address.label || "Saved"} address`,
      secondary: [house, address.floor, address.landmark && `Near ${address.landmark}`].filter(Boolean).join(", "),
      hasHouseNumber: Boolean(house)
    };
    setLocation(nextLocation);
    try {
      localStorage.setItem("nighters-selected-profile-address-v1", String(index));
      localStorage.removeItem("nighters-checkout-address-v1");
      localStorage.setItem("nighters-delivery-area", JSON.stringify(nextLocation));
      setAddressLoadError("");
      setShowAddressSheet(false);
    } catch (error) {
      console.warn("Could not save the selected delivery address.", error);
      setAddressLoadError("This address is selected for now, but could not be saved on this device.");
    }
  }

  function flyToCart(trigger) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const origin = trigger?.closest("[data-flight-origin]");
    const source = origin?.querySelector("img[data-flight-image]") ||
      origin?.querySelector("[data-flight-image]");
    const cartBar = cartBarRef.current;
    if (!source || !cartBar) return;

    const sourceRect = source.getBoundingClientRect();
    const cartRect = cartBar.getBoundingClientRect();
    const hiddenOffset = cartBar.dataset.empty === "true" ? cartRect.height + 24 : 0;
    const deltaX = cartRect.left + cartRect.width * 0.82 - (sourceRect.left + sourceRect.width / 2);
    const destinationTop = cartRect.top - hiddenOffset;
    const deltaY = destinationTop + cartRect.height * 0.68 - (sourceRect.top + sourceRect.height / 2);
    const arcHeight = Math.min(110, Math.max(42, Math.hypot(deltaX, deltaY) * 0.14));
    const flyingImage = source.cloneNode(true);
    flyingImage.removeAttribute("data-flight-image");
    flyingImage.className = styles.flyClone;
    flyingImage.setAttribute("aria-hidden", "true");
    Object.assign(flyingImage.style, {
      left: `${sourceRect.left}px`,
      top: `${sourceRect.top}px`,
      width: `${sourceRect.width}px`,
      height: `${sourceRect.height}px`
    });
    flyingImage.style.setProperty("--fly-x", `${deltaX}px`);
    flyingImage.style.setProperty("--fly-y", `${deltaY}px`);
    flyingImage.style.setProperty("--fly-mid-x", `${deltaX * 0.52}px`);
    flyingImage.style.setProperty("--fly-mid-y", `${deltaY * 0.52 - arcHeight}px`);
    document.body.append(flyingImage);
    window.requestAnimationFrame(() => flyingImage.classList.add(styles.flyCloneActive));
    window.setTimeout(() => flyingImage.remove(), 650);
  }

  function addOrChange(item, delta, trigger) {
    const line = cart[item.id];
    setQuantity(item.id, (line?.quantity || 0) + delta);
    if (delta > 0) {
      flyToCart(trigger);
      setCartPulse((pulse) => pulse + 1);
    }
  }

  function openItemDetails(item) {
    setDetailImageError(false);
    setSelectedItem(item);
  }

  function openMenuEditor(item) {
    setEditingMenuItem(item);
    setEditPrice(item.basePrice == null ? "" : String(item.basePrice));
    setEditDescription(item.description || "");
    setEditQuoteOnly(item.quoteOnly);
    setEditImageFile(null);
    setMenuEditorMessage("");
  }

  async function saveMenuItemEdit(event) {
    event.preventDefault();
    if (!editingMenuItem || !session?.access_token) return;

    const priceInr = Number(editPrice);
    if (!editQuoteOnly && (!Number.isInteger(priceInr) || priceInr < 0)) {
      setMenuEditorMessage("Enter a non-negative whole-number price.");
      return;
    }

    setSavingMenuItem(true);
    setMenuEditorMessage("");
    try {
      const imageUrl = editImageFile
        ? await uploadMenuImage(editImageFile, session.access_token)
        : undefined;
      const response = await fetch("/api/admin/menu", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          id: editingMenuItem.id,
          description: editDescription,
          quoteOnly: editQuoteOnly,
          ...(editQuoteOnly ? {} : { priceInr }),
          ...(imageUrl ? { imageUrl } : {})
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this menu item.");
      updateMenuItem({
        id: result.item.id,
        description: result.item.description,
        basePrice: result.item.base_price_inr ?? result.item.price_inr,
        price: result.item.display_price_inr ?? result.item.price_inr,
        markupPrice: (result.item.display_price_inr ?? result.item.price_inr) -
          (result.item.base_price_inr ?? result.item.price_inr),
        quoteOnly: result.item.quote_only,
        imageUrl: result.item.image_url || ""
      });
      setMenuEditorMessage(`${editingMenuItem.name} updated.`);
      setEditingMenuItem(null);
    } catch (error) {
      setMenuEditorMessage(error.message);
    } finally {
      setSavingMenuItem(false);
    }
  }

  if (!authReady || staffDashboard) {
    return <main className={styles.home} aria-busy="true" />;
  }

  function handleFloatingTouchStart(event) {
    floatingTouchStartRef.current = event.touches[0]?.clientX ?? null;
  }

  function handleFloatingTouchEnd(event) {
    if (floatingTouchStartRef.current === null) return;
    const endX = event.changedTouches[0]?.clientX;
    if (!Number.isFinite(endX)) return;
    const distance = endX - floatingTouchStartRef.current;
    floatingTouchStartRef.current = null;
    if (Math.abs(distance) < 36) return;
    if (distance < 0 && currentOrder) setFloatingMode("cart");
    if (distance > 0 && currentOrder) setFloatingMode("track");
  }

  function currentOrderStatusLabel(status) {
    const labels = {
      pending_payment: "Payment pending",
      placed: "Order received",
      accepted: "Order accepted",
      preparing: "Being prepared",
      ready: "Ready for pickup",
      picked_up: "Rider picked up",
      out_for_delivery: "Out for delivery"
    };
    return labels[status] || "Track order";
  }

  async function enquire(item) {
    setDetailImageError(false);
    const message = `Hi Nighters, I'd like to enquire about ${item.name} (${item.subcategory}). Please share the price and customisation options.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Nighters cake enquiry", text: message });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        setSelectedItem({ ...item, enquiryMessage: "Enquiry copied. Share it with Nighters to ask about pricing and customisation." });
      } else {
        setSelectedItem({ ...item, enquiryMessage: message });
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        console.error("Could not share the cake enquiry.", error);
        setSelectedItem({ ...item, enquiryMessage: "Could not open sharing. Please try again." });
      }
    }
  }

  return (
    <div className={`${styles.home} customerTheme`}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <Link className={styles.brand} href="/" aria-label="Nighters home">
            <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
            <span>Nighters</span>
          </Link>
          <span className={styles.deliveryPromise}>Late-night delivery · Indore</span>
          <Link className={styles.profileButton} href="/profile" aria-label="Profile">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="3.3" />
              <path d="M5 20c.7-3.5 3.1-5.3 7-5.3s6.3 1.8 7 5.3" />
            </svg>
          </Link>
        </div>
        <button className={styles.location} type="button" onClick={() => setShowAddressSheet(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
          <span>
            <small>Deliver to</small>
            <strong>{location.primary}</strong>
            <small>{location.secondary}</small>
            {location.hasHouseNumber === false && location.primary !== "Location not set" && (
              <small>Add a house or flat number at checkout.</small>
            )}
          </span>
          <span className={styles.chevron} aria-hidden="true">⌄</span>
        </button>
      </header>
      {showAddressSheet && (
        <div className={styles.addressOverlay} role="presentation" onClick={() => setShowAddressSheet(false)}>
          <section
            className={styles.addressSheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="address-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className={styles.closeButton} onClick={() => setShowAddressSheet(false)} aria-label="Close address selector">×</button>
            <span className={styles.kicker}>DELIVERY LOCATION</span>
            <h2 id="address-sheet-title">Where should we deliver?</h2>
            <button
              type="button"
              className={styles.currentLocationChoice}
              onClick={async () => {
                await requestLocation();
                setShowAddressSheet(false);
              }}
              disabled={locating}
            >
              <span className={styles.addressChoiceIcon} aria-hidden="true">⌖</span>
              <span><strong>{locating ? "Finding your location…" : "Use current location"}</strong><small>Get your delivery area from GPS</small></span>
              <span aria-hidden="true">→</span>
            </button>
            {session ? (
              <>
                <h3 className={styles.savedAddressTitle}>Saved addresses</h3>
                {savedAddresses.length ? (
                  <div className={styles.savedAddressList}>
                    {savedAddresses.map((address, index) => (
                      <button
                        key={`${address.type}-${address.label}-${address.house || address.flatRoom}-${index}`}
                        type="button"
                        className={styles.savedAddressChoice}
                        onClick={() => chooseSavedAddress(address, index)}
                      >
                        <span className={styles.addressChoiceIcon} aria-hidden="true">{address.type === "work" || address.type === "office" ? "⌂" : "⌖"}</span>
                        <span>
                          <strong>{address.label || address.type || "Saved address"}{address.area ? ` · ${address.area}` : ""}</strong>
                          <small>{[address.house || address.flatRoom, address.floor, address.landmark && `Near ${address.landmark}`].filter(Boolean).join(", ")}</small>
                          {address.isDefault && <small className={styles.defaultAddressLabel}>Default address</small>}
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={styles.emptyAddressMessage}>No saved addresses yet. Add one from your profile.</p>
                )}
                {addressLoadError && <p className={styles.addressError} role="alert">{addressLoadError}</p>}
                <Link className={styles.manageAddresses} href="/profile" onClick={() => setShowAddressSheet(false)}>Manage saved addresses</Link>
              </>
            ) : (
              <div className={styles.addressSignIn}>
                <p>Sign in to choose one of your saved delivery addresses.</p>
                <Link href="/login?next=%2Fprofile" onClick={() => setShowAddressSheet(false)}>Sign in</Link>
              </div>
            )}
          </section>
        </div>
      )}

      <div className={styles.toolbar}>
        <label className={styles.searchWrap} htmlFor="menu-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          <input id="menu-search" ref={searchInputRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search biryani, rolls, maggi…" aria-label="Search menu" />
          {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search">×</button>}
        </label>
        <nav className={styles.tabs} aria-label="Menu categories">
          <button
            className={selectedCategory === "all" ? styles.activeTab : ""}
            type="button"
            onClick={() => setSelectedCategory("all")}
          >
            <span aria-hidden="true">✦</span> All
          </button>
          {menu.map((category, index) => (
            <button
              className={selectedCategory === category.name ? styles.activeTab : ""}
              key={category.name}
              type="button"
              onClick={() => setSelectedCategory(category.name)}
            >
              <span aria-hidden="true">{CATEGORY_ART[(index + 1) % CATEGORY_ART.length]}</span>
              {category.name.replace(/ \(.*/, "")}
            </button>
          ))}
        </nav>
      </div>

      <section className={styles.offerRail} aria-label="Delivery offers">
        <article className={`${styles.offerCard} ${styles.offerCravings}`}>
          <div className={styles.cravingContent} key={cravingMessageIndex}>
            <span>{cravingMessage.eyebrow}</span>
            <strong>{cravingMessage.headline}</strong>
            <small>{cravingMessage.tagline}</small>
          </div>
        </article>
        <article className={`${styles.offerCard} ${styles.offerDelivery}`}>
          <span>INSTANT DELIVERY</span>
          <strong>On orders of ₹99 or more</strong>
          <small className={styles.nightRider}>
            NIGHT RIDER <span className={styles.nightRiderFlame} aria-hidden="true">🔥</span>
          </small>
        </article>
        <article className={`${styles.offerCard} ${styles.offerCoupon}`}>
          <span>GOT A COUPON?</span>
          <strong>Apply it at checkout</strong>
          <small>See your eligible savings before you pay</small>
        </article>
        <article className={`${styles.offerCard} ${styles.offerNight}`}>
          <span>OPEN LATE</span>
          <strong>Your night-shift cravings, sorted</strong>
          <small>Freshly prepared by Nighters in Indore</small>
        </article>
      </section>

      <main className={styles.menu} id="menu">
        {filteredMenu.map((category, index) => {
          if (!category.items.length) return null;
          const isCakeCategory = category.name === "Cakes";
          const groups = [...new Set(category.items.map((item) => item.subcategory || ""))];
          return (
            <section id={`category-${index}`} data-index={index} className={styles.category} key={category.name}>
              <h2>{category.name}{category.hasAddons && <small>Add-ons: Cheese ₹19 · Paneer ₹19</small>}</h2>
              {isCakeCategory ? groups.map((group) => (
                <div key={group || "other"}>
                  <h3 className={styles.subheading}>{group}</h3>
                  <div className={styles.foodRow}>
                    {category.items.filter((item) => (item.subcategory || "") === group).map((item) => (
                      <ProductCard
                        key={item.id}
                        item={item}
                        artIndex={index}
                        isAdmin={role === "admin"}
                        line={cart[item.id]}
                        onDetail={() => openItemDetails(item)}
                        onEdit={() => openMenuEditor(item)}
                        onChange={(delta, trigger) => addOrChange(item, delta, trigger)}
                        onEnquire={() => enquire(item)}
                      />
                    ))}
                  </div>
                </div>
              )) : (
                <div className={styles.foodRow}>
                  {category.items.map((item) => (
                    <ProductCard
                      key={item.id}
                      item={item}
                      artIndex={index}
                      isAdmin={role === "admin"}
                      line={cart[item.id]}
                      onDetail={() => openItemDetails(item)}
                      onEdit={() => openMenuEditor(item)}
                      onChange={(delta, trigger) => addOrChange(item, delta, trigger)}
                      onEnquire={() => enquire(item)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {!filteredMenu.some((category) => category.items.length) && <p className={styles.noResults}>No items found.</p>}
      </main>
      {menuEditorMessage && !editingMenuItem && <p className={styles.menuEditorStatus} role="status">{menuEditorMessage}</p>}

      <footer className={styles.attribution}>
        <div className={styles.footerContent}>
          <section className={styles.footerBrand}>
            <Link href="/" className={styles.footerLogo}>Nighters</Link>
            <p>Late-night food, cakes, and treats in Indore, delivered by Nighters riders.</p>
          </section>
          <section className={styles.footerSupport}>
            <strong>Customer support</strong>
            <a href="tel:+919131181848">9131181848</a>
            <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>
            <span>Indore, Madhya Pradesh</span>
          </section>
          <nav className={styles.policyLinks} aria-label="Policies and support">
            <strong>Policies</strong>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/refunds">Refunds</Link>
            <Link href="/delivery">Delivery</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/flowchart">Site flowchart</Link>
          </nav>
        </div>
        <p className={styles.footerAttribution}>
          © Nighters · Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>
        </p>
      </footer>

      <Link
        ref={cartBarRef}
        className={`${styles.cartBar} ${floatingMode === "track" && currentOrder ? styles.trackBar : ""} ${floatingMode === "cart" && itemCount ? styles.cartBarUnlocked : ""}`}
        href={floatingMode === "track" && currentOrder ? "/current-order" : "/cart"}
        data-empty={floatingBarEmpty}
        aria-hidden={floatingBarEmpty}
        aria-label={floatingMode === "track" && currentOrder
          ? `Track order ${currentOrder.order_number}`
          : `View cart, ${itemCount} items, ₹${orderTotal}`}
        tabIndex={floatingBarEmpty ? -1 : 0}
        onTouchStart={handleFloatingTouchStart}
        onTouchEnd={handleFloatingTouchEnd}
      >
        <div className={`${styles.cartBarContent} ${cartPulse ? styles.cartBarPulse : ""}`} key={cartPulse}>
          {floatingMode === "track" && currentOrder ? (
            <>
              <div className={styles.trackProgress} aria-hidden="true"><span /></div>
              <div className={styles.trackBarSummary}>
                <div className={styles.trackBarInfo}>
                  <span className={styles.trackDot} aria-hidden="true" />
                  <div>
                    <strong>{currentOrderStatusLabel(currentOrder.status)}</strong>
                    <small>Order {currentOrder.order_number}</small>
                  </div>
                </div>
                <span className={styles.viewCart}>Track <span aria-hidden="true">→</span></span>
              </div>
            </>
          ) : (
            <>
              <div className={styles.cartBarSummary}>
                <div className={styles.cartBarInfo}>
                  <div className={styles.cartBarTotal}>
                    <span>
                      <span className={styles.cartCountFlip} key={itemCount}>{itemCount}</span>
                      {" "}item{itemCount === 1 ? "" : "s"}
                    </span>
                    <strong>₹{orderTotal}</strong>
                  </div>
                  <small>Delivery included</small>
                </div>
                <span className={styles.viewCart}>View cart <span aria-hidden="true">→</span></span>
              </div>
            </>
          )}
        </div>
      </Link>

      {selectedItem && (
        <div className={styles.overlay} role="presentation" onClick={() => setSelectedItem(null)}>
          <section className={styles.detailSheet} data-flight-origin role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={(event) => event.stopPropagation()}>
            <button className={styles.closeButton} type="button" onClick={() => setSelectedItem(null)} aria-label="Close details">×</button>
            <span className={styles.kicker}>{selectedItem.quoteOnly ? "CUSTOM ORDER" : "FOOD DETAILS"}</span>
            <h2 id="detail-title">{selectedItem.name}</h2>
            <div className={`${styles.detailArt} ${styles[`tone${selectedArtIndex % 6}`]}`}>
              {selectedItem.imageUrl && !detailImageError ? (
                <img
                  src={selectedItem.imageUrl}
                  alt=""
                  data-flight-image
                  onError={() => setDetailImageError(true)}
                />
              ) : (
                <span data-flight-image aria-hidden="true">{FOOD_ART[selectedArtIndex]}</span>
              )}
            </div>
            <p className={styles.detailCategory}>{itemCategory(selectedItem)}</p>
            <p className={styles.detailDescription}>
              {selectedItem.enquiryMessage || (selectedItem.quoteOnly
                ? "Custom designs and pricing are available on request. Share your preferred size, theme, date and message."
                : selectedItem.description || "Full ingredient details are not available yet.")}
            </p>
            {selectedItem.hasAddons && <p className={styles.detailCategory}>Optional add-ons: Cheese ₹19 · Paneer ₹19</p>}
            <div className={styles.detailPrice}>
              <span>Price</span>
              {selectedItem.quoteOnly ? <strong>Price on request</strong> : (
                <strong>
                  ₹{selectedItem.basePrice ?? selectedItem.price}
                  {Number(selectedItem.markupPrice ?? (selectedItem.price - (selectedItem.basePrice ?? selectedItem.price))) > 0
                    ? ` + ₹${selectedItem.markupPrice ?? (selectedItem.price - selectedItem.basePrice)} markup`
                    : ""}
                  {" = "}₹{selectedItem.price}
                </strong>
              )}
            </div>
            {selectedItem.quoteOnly ? (
              <button className={styles.detailAction} type="button" onClick={() => enquire(selectedItem)}>Enquire about this item</button>
            ) : (
              <button className={styles.detailAction} type="button" onClick={(event) => { addOrChange(selectedItem, 1, event.currentTarget); setSelectedItem(null); }}>
                Add to cart · ₹{selectedItem.price}
              </button>
            )}
          </section>
        </div>
      )}

      {editingMenuItem && (
        <div className={styles.menuEditorOverlay} role="presentation" onClick={() => setEditingMenuItem(null)}>
          <form
            className={styles.menuEditor}
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-editor-title"
            onSubmit={saveMenuItemEdit}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className={styles.closeButton} onClick={() => setEditingMenuItem(null)} aria-label="Close menu editor">×</button>
            <span className={styles.kicker}>ADMIN MENU EDIT</span>
            <h2 id="menu-editor-title">{editingMenuItem.name}</h2>
            <label className={styles.menuEditorField}>
              Description
              <textarea
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
                placeholder="Describe this menu item"
                maxLength={500}
              />
            </label>
            {(editImagePreview || editingMenuItem.imageUrl) ? (
              <img
                className={styles.menuEditorPreview}
                src={editImagePreview || editingMenuItem.imageUrl}
                alt=""
              />
            ) : (
              <div className={styles.menuEditorNoImage}>No product photo uploaded</div>
            )}
            <label className={styles.menuEditorField}>
              Price (₹)
              <input
                type="number"
                min="0"
                step="1"
                value={editPrice}
                disabled={editQuoteOnly}
                onChange={(event) => setEditPrice(event.target.value)}
                placeholder="Enter price"
              />
            </label>
            <label className={styles.menuEditorQuote}>
              <input
                type="checkbox"
                checked={editQuoteOnly}
                onChange={(event) => setEditQuoteOnly(event.target.checked)}
              />
              Price on request
            </label>
            <label className={styles.menuEditorField}>
              Product photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={(event) => setEditImageFile(event.target.files?.[0] || null)}
              />
            </label>
            <p className={styles.menuEditorHint}>JPG, PNG, WebP or AVIF · max 8 MB · stored in Cloudinary</p>
            {menuEditorMessage && <p className={styles.menuEditorError} role="status">{menuEditorMessage}</p>}
            <div className={styles.menuEditorActions}>
              <button type="submit" disabled={savingMenuItem}>
                {savingMenuItem ? "Saving…" : "Save changes"}
              </button>
              <button type="button" className={styles.menuEditorCancel} disabled={savingMenuItem} onClick={() => setEditingMenuItem(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {showWelcome && !session && (
        <div className={styles.welcomeOverlay} role="dialog" aria-modal="true" aria-labelledby="welcome-title">
          <section className={styles.welcomeCard}>
            <img className={styles.welcomeLogo} src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
            <span className={styles.kicker}>WELCOME TO NIGHTERS</span>
            <h2 id="welcome-title">Late-night cravings, meet your new favourite stop.</h2>
            <p>Nighters brings Indore comforting food, cakes and treats for the hours when cravings don’t wait. Pick what sounds good, add your delivery address and we’ll take it from there.</p>
            <p className={styles.welcomeHint}>Browse the menu without signing in. We’ll ask you to verify your phone only when you place an order.</p>
            <div className={styles.welcomeActions}>
              <button type="button" onClick={dismissWelcome}>Explore the menu</button>
              <button
                type="button"
                className={styles.welcomeSecondary}
                onClick={() => {
                  dismissWelcome();
                  setShowAddressSheet(true);
                }}
              >
                Choose delivery location
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/* From Uiverse.io by ElSombrero2 - https://uiverse.io/ElSombrero2/tricky-robin-67
 * MIT License, Copyright (c) ElSombrero2 (Rakotondrasoa Nirilala)
 */
function ProductCard({ item, line, artIndex, isAdmin, onDetail, onEdit, onChange, onEnquire }) {
  const [imageError, setImageError] = useState(false);
  const categoryIndex = artIndex % FOOD_ART.length;
  const basePrice = item.basePrice ?? item.price;
  const markupPrice = item.markupPrice ?? Math.max(0, item.price - basePrice);
  const declaredVeg = item.isVeg ?? item.is_veg ?? item.vegetarian;
  const declaredType = item.foodType ?? item.food_type;
  const foodType = typeof declaredVeg === "boolean"
    ? declaredVeg ? "Veg" : "Non-veg"
    : typeof declaredType === "string" && /^(veg|vegetarian|non.?veg|non.?vegetarian)$/i.test(declaredType)
      ? /non/i.test(declaredType) ? "Non-veg" : "Veg"
      : null;
  const unavailable = item.active === false;
  return (
    <article className={`${styles.foodCard} ${unavailable ? styles.unavailableFood : ""}`} data-flight-origin>
      <button className={`${styles.foodArt} ${styles[`tone${categoryIndex % 6}`]}`} type="button" onClick={onDetail} aria-label={`View ${item.name} details`}>
        <span className={styles.foodFlip}>
          <span className={styles.foodFlipFront}>
            {item.imageUrl && !imageError
              ? <img className={styles.foodImage} src={item.imageUrl} alt="" loading="lazy" data-flight-image onError={() => setImageError(true)} />
              : <span className={styles.foodEmoji} aria-hidden="true" data-flight-image>{FOOD_ART[categoryIndex] || "🎂"}</span>}
            {foodType && (
              <span className={`${styles.foodType} ${foodType === "Veg" ? styles.vegType : styles.nonVegType}`} aria-label={foodType}>
                <i aria-hidden="true" />{foodType}
              </span>
            )}
            <span className={styles.foodCategory}>{itemCategory(item)}</span>
          </span>
          <span className={styles.foodFlipBack} aria-hidden="true">
            <svg viewBox="0 0 50 50" fill="currentColor">
              <path d="M20.84375 0.03125C20.191406 0.0703125 19.652344 0.425781 19.21875 1.53125C18.988281 2.117188 18.5 3.558594 18.03125 4.9375C17.792969 5.636719 17.570313 6.273438 17.40625 6.75C17.390625 6.796875 17.414063 6.855469 17.40625 6.90625C17.398438 6.925781 17.351563 6.949219 17.34375 6.96875L17.25 7.25C18.566406 7.65625 19.539063 8.058594 19.625 8.09375C22.597656 9.21875 28.351563 11.847656 33.28125 16.78125C38.5 22 41.183594 28.265625 42.09375 30.71875C42.113281 30.761719 42.375 31.535156 42.75 32.84375C42.757813 32.839844 42.777344 32.847656 42.78125 32.84375C43.34375 32.664063 44.953125 32.09375 46.3125 31.625C47.109375 31.351563 47.808594 31.117188 48.15625 31C49.003906 30.714844 49.542969 30.292969 49.8125 29.6875C50.074219 29.109375 50.066406 28.429688 49.75 27.6875C49.605469 27.347656 49.441406 26.917969 49.25 26.4375C47.878906 23.007813 45.007813 15.882813 39.59375 10.46875C33.613281 4.484375 25.792969 1.210938 22.125 0.21875C21.648438 0.0898438 21.234375 0.0078125 20.84375 0.03125 Z M16.46875 9.09375L0.0625 48.625C-0.09375 48.996094 -0.00390625 49.433594 0.28125 49.71875C0.472656 49.910156 0.738281 50 1 50C1.128906 50 1.253906 49.988281 1.375 49.9375L40.90625 33.59375C40.523438 32.242188 40.222656 31.449219 40.21875 31.4375C39.351563 29.089844 36.816406 23.128906 31.875 18.1875C27.035156 13.34375 21.167969 10.804688 18.875 9.9375C18.84375 9.925781 17.8125 9.5 16.46875 9.09375 Z M17 16C19.761719 16 22 18.238281 22 21C22 23.761719 19.761719 26 17 26C15.140625 26 13.550781 24.972656 12.6875 23.46875L15.6875 16.1875C16.101563 16.074219 16.550781 16 17 16 Z M31 22C32.65625 22 34 23.34375 34 25C34 25.917969 33.585938 26.730469 32.9375 27.28125L32.90625 27.28125C33.570313 27.996094 34 28.949219 34 30C34 32.210938 32.210938 34 30 34C27.789063 34 26 32.210938 26 30C26 28.359375 26.996094 26.960938 28.40625 26.34375L28.3125 26.3125C28.117188 25.917969 28 25.472656 28 25C28 23.34375 29.34375 22 31 22 Z M21 32C23.210938 32 25 33.789063 25 36C25 36.855469 24.710938 37.660156 24.25 38.3125L20.3125 39.9375C18.429688 39.609375 17 37.976563 17 36C17 33.789063 18.789063 32 21 32 Z M9 34C10.65625 34 12 35.34375 12 37C12 38.65625 10.65625 40 9 40C7.902344 40 6.960938 39.414063 6.4375 38.53125L8.25 34.09375C8.488281 34.03125 8.742188 34 9 34Z" />
            </svg>
            <strong>View details</strong>
          </span>
        </span>
      </button>
      <div className={styles.foodCardBody}>
        <button className={styles.foodName} type="button" onClick={onDetail}>{item.name}</button>
        {item.description && <p className={styles.foodSummary}>{item.description}</p>}
        <div className={`${styles.foodCardFooter} ${item.quoteOnly ? styles.quoteFooter : ""}`}>
          <span className={styles.foodPrice}>
            {item.quoteOnly ? "Price on request" : (
              <>
                <strong>₹{item.price}</strong>
                <small>₹{basePrice} base + ₹{markupPrice} markup</small>
              </>
            )}
          </span>
          {!item.quoteOnly && (
            <span className={styles.itemRating}>
              {item.ratingCount > 0 ? `${Number(item.averageRating).toFixed(1)} ★` : "New"}
            </span>
          )}
          {line ? (
            <div className={styles.quantity}>
              <button type="button" onClick={(event) => onChange(-1, event.currentTarget)} aria-label={`Remove one ${item.name}`}>−</button>
              <span>{line.quantity}</span>
              <button type="button" onClick={(event) => onChange(1, event.currentTarget)} disabled={line.quantity >= 50 || unavailable} aria-label={`Add one ${item.name}`}>+</button>
            </div>
          ) : unavailable ? (
            <span className={styles.unavailableBadge}>Unavailable</span>
          ) : item.quoteOnly ? (
            <button className={styles.addButton} type="button" onClick={onEnquire}>Enquire</button>
          ) : (
            <button className={styles.addButton} type="button" onClick={(event) => onChange(1, event.currentTarget)} disabled={unavailable}>ADD</button>
          )}
        </div>
        {isAdmin && <button className={styles.adminMenuEdit} type="button" onClick={onEdit}>Edit price &amp; photo</button>}
      </div>
    </article>
  );
}
