"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCart, useMenu } from "../app-providers";
import {
  DELIVERY_FEE_INR,
  FREE_DELIVERY_THRESHOLD_INR,
  HANDLING_CHARGE_INR
} from "../../lib/order-pricing.js";
import styles from "./cart.module.css";

const DEFAULT_MINIMUM_TOTAL = 99;
const ADDON_PRICE = 19;
const MAX_SUGGESTION_EXTRA = 50;

function priceFor(item, line) {
  return item.price + (line.cheese ? ADDON_PRICE : 0) + (line.paneer ? ADDON_PRICE : 0);
}

export default function CartPanel({ onCheckout }) {
  const menu = useMenu();
  const { cart, setQuantity, toggleAddon, removeItem } = useCart();
  const [minimumTotal, setMinimumTotal] = useState(DEFAULT_MINIMUM_TOTAL);
  const [deliveryPricing, setDeliveryPricing] = useState({
    freeDeliveryThresholdInr: FREE_DELIVERY_THRESHOLD_INR,
    deliveryFeeInr: DELIVERY_FEE_INR,
    handlingChargeInr: HANDLING_CHARGE_INR
  });
  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((response) => response.json())
      .then((settings) => {
        const minimum = Number(settings.minimumOrderTotalInr);
        if (active && Number.isInteger(minimum) && minimum >= 0) setMinimumTotal(minimum);
        const freeDeliveryThresholdInr = Number(settings.freeDeliveryThresholdInr);
        const deliveryFeeInr = Number(settings.deliveryFeeInr);
        const handlingChargeInr = Number(settings.handlingChargeInr);
        if (active && [freeDeliveryThresholdInr, deliveryFeeInr, handlingChargeInr]
          .every((amount) => Number.isInteger(amount) && amount >= 0)) {
          setDeliveryPricing({
            freeDeliveryThresholdInr,
            deliveryFeeInr,
            handlingChargeInr
          });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  const itemsById = useMemo(
    () => new Map(menu.flatMap((category) => category.items).map((item) => [item.id, item])),
    [menu]
  );
  const lines = Object.values(cart).map((line) => ({ line, item: itemsById.get(line.id) }));
  const unavailable = lines.filter(({ item }) => !item || item.quoteOnly || !Number.isInteger(item.price));
  const subtotal = lines.reduce((amount, { line, item }) =>
    item && !item.quoteOnly && Number.isInteger(item.price)
      ? amount + priceFor(item, line) * line.quantity
      : amount, 0);
  const itemCount = lines.reduce((amount, { line }) => amount + line.quantity, 0);
  const deliveryFee = subtotal < deliveryPricing.freeDeliveryThresholdInr
    ? deliveryPricing.deliveryFeeInr
    : 0;
  const handlingCharge = itemCount ? deliveryPricing.handlingChargeInr : 0;
  const total = itemCount ? subtotal + deliveryFee + handlingCharge : 0;
  const remaining = Math.max(0, minimumTotal - total);
  const freeDeliveryRemaining = Math.max(
    0,
    deliveryPricing.freeDeliveryThresholdInr - subtotal
  );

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

  function addSuggestedBundle() {
    if (!suggestedBundle) return;
    for (const { item, quantity } of suggestedBundle.items) {
      setQuantity(item.id, (cart[item.id]?.quantity || 0) + quantity);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.heading}>
        <Link className={styles.backButton} href="/" aria-label="Back to menu">‹</Link>
        <h1>Your cart</h1>
      </div>

      <section className={styles.minimum}>
        <p>{!itemCount
          ? `Add items to reach the ₹${minimumTotal} minimum.`
          : remaining
            ? `Add ₹${remaining} more to reach the ₹${minimumTotal} minimum order.`
            : "Minimum reached — you're ready to order!"}</p>
        <div className={styles.progress}>
          <span style={{ width: `${minimumTotal ? Math.min(total / minimumTotal * 100, 100) : 100}%` }} />
        </div>
      </section>
      {itemCount > 0 && deliveryPricing.freeDeliveryThresholdInr > 0 &&
        deliveryPricing.deliveryFeeInr > 0 && (
          <section className={styles.minimum} aria-label="Free delivery progress">
            <p>{freeDeliveryRemaining
              ? `Add ₹${freeDeliveryRemaining} more for free delivery.`
              : "Free delivery unlocked!"}</p>
            <div className={styles.progress}>
              <span style={{
                width: `${Math.min(
                  subtotal / deliveryPricing.freeDeliveryThresholdInr * 100,
                  100
                )}%`
              }} />
            </div>
          </section>
        )}

      {!itemCount ? (
        <p className={styles.empty}>Your cart is empty. Add something tasty to get started.</p>
      ) : (
        <>
          <div className={styles.checkoutLayout}>
            <div className={styles.orderColumn}>
              <section className={styles.lines} aria-label="Cart items">
                {lines.map(({ line, item }) => item ? (
                  <article className={styles.line} key={line.id}>
                    <div className={styles.lineImage} aria-hidden="true">
                      {item.imageUrl
                        ? <img src={item.imageUrl} alt="" loading="lazy" />
                        : <span>🍽️</span>}
                    </div>
                    <div className={styles.lineInfo}>
                      <strong>{item.name}</strong>
                      {(item.description || line.cheese || line.paneer) && (
                        <small>{[item.description, line.cheese && "+ Cheese", line.paneer && "+ Paneer"].filter(Boolean).join(" · ")}</small>
                      )}
                      <small className={styles.priceBreakdown}>
                        ₹{item.basePrice ?? item.price} base
                        {Number(item.markupPrice ?? 0) > 0 && ` + ₹${item.markupPrice} markup`}
                        {line.cheese || line.paneer ? " + add-ons" : ""}
                      </small>
                      {item.hasAddons && !item.quoteOnly && (
                        <div className={styles.addons}>
                          <button
                            className={line.cheese ? styles.addonSelected : ""}
                            type="button"
                            onClick={() => toggleAddon(item.id, "cheese")}
                          >
                            + Cheese ₹19
                          </button>
                          <button
                            className={line.paneer ? styles.addonSelected : ""}
                            type="button"
                            onClick={() => toggleAddon(item.id, "paneer")}
                          >
                            + Paneer ₹19
                          </button>
                        </div>
                      )}
                      <span className={styles.linePrice}>
                        {item.quoteOnly ? "Price on request" : `₹${priceFor(item, line) * line.quantity}`}
                      </span>
                    </div>
                    <div className={styles.quantity}>
                      <button
                        type="button"
                        onClick={() => setQuantity(line.id, line.quantity - 1)}
                        aria-label={`Remove one ${item.name}`}
                      >
                        −
                      </button>
                      <span>{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity(line.id, line.quantity + 1)}
                        disabled={line.quantity >= 50}
                        aria-label={`Add one ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </article>
                ) : (
                  <article className={styles.line} key={line.id}>
                    <div className={styles.lineInfo}>
                      <strong>Item no longer available</strong>
                      <small>Remove it to continue.</small>
                    </div>
                    <button className={styles.removeButton} type="button" onClick={() => removeItem(line.id)}>
                      Remove
                    </button>
                  </article>
                ))}
              </section>

              {remaining > 0 && suggestedBundle && (
                <section className={styles.suggestions} aria-label="Suggested items to reach the minimum order">
                  <div className={styles.suggestionHeading}>
                    <strong>₹{remaining} more to reach the ₹{minimumTotal} minimum</strong>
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
            </div>

            <section className={styles.summary} aria-label="Order total">
              <div><span>Items subtotal</span><strong>₹{subtotal}</strong></div>
              <div>
                <span>Delivery fee</span>
                <strong className={deliveryFee === 0 ? styles.freeDelivery : undefined}>
                  {deliveryFee === 0 ? "Free" : `₹${deliveryFee}`}
                </strong>
              </div>
              <div><span>Handling charge</span><strong>₹{handlingCharge}</strong></div>
              <div className={styles.total}><span>Total</span><strong>₹{total}</strong></div>
            </section>
          </div>

          {unavailable.length > 0 && (
            <p className={styles.error}>Remove quote-only or unavailable items before checkout.</p>
          )}
          {remaining > 0 && (
            <aside className={styles.cartMinimumBar} role="status">
              <span>Add ₹{remaining} more to get order</span>
              <Link href="/">Add more</Link>
            </aside>
          )}
          <button
            className={styles.primaryButton}
            type="button"
            disabled={!onCheckout || Boolean(unavailable.length || remaining > 0)}
            onClick={onCheckout}
          >
            Continue to delivery details
          </button>
          <Link className={styles.secondaryButton} href="/">Add more items</Link>
        </>
      )}
    </main>
  );
}
