"use client";

import Link from "next/link";
import styles from "./checkout.module.css";
import { FREE_DELIVERY_THRESHOLD_INR } from "../../lib/order-pricing.js";

export default function OrderSummary({
  lines,
  setQuantity,
  toggleAddon,
  subtotal,
  deliveryFee,
  discount,
  total,
  couponCode,
  onCouponChange,
  onApplyCoupon,
  couponBusy,
  couponMessage,
  paymentMethod,
  onPaymentMethodChange
}) {
  return (
    <>
      <section className={styles.orderItems} aria-label="Order items">
        {lines.map(({ line, item }) => (
          <article className={styles.orderItem} key={line.id}>
            <div className={styles.orderItemImage} aria-hidden="true">
              {item?.imageUrl
                ? <img src={item.imageUrl} alt="" loading="lazy" />
                : <span>🍽️</span>}
            </div>
            <div className={styles.orderItemInfo}>
              <strong>{item?.name || "Item no longer available"}</strong>
              {(line.cheese || line.paneer) && (
                <small>{[line.cheese && "Cheese", line.paneer && "Paneer"].filter(Boolean).join(" · ")}</small>
              )}
              {item?.hasAddons && !item.quoteOnly && (
                <div className={styles.orderAddons} aria-label={`Add-ons for ${item.name}`}>
                  <button
                    className={line.cheese ? styles.addonSelected : ""}
                    type="button"
                    aria-pressed={Boolean(line.cheese)}
                    onClick={() => toggleAddon(line.id, "cheese")}
                  >
                    Cheese · ₹19
                  </button>
                  <button
                    className={line.paneer ? styles.addonSelected : ""}
                    type="button"
                    aria-pressed={Boolean(line.paneer)}
                    onClick={() => toggleAddon(line.id, "paneer")}
                  >
                    Paneer · ₹19
                  </button>
                </div>
              )}
              <span>₹{item ? (item.price + (line.cheese ? 19 : 0) + (line.paneer ? 19 : 0)) * line.quantity : 0}</span>
            </div>
            <div className={styles.quantity}>
              <button
                type="button"
                aria-label={`Remove one ${item?.name || "item"}`}
                onClick={() => setQuantity(line.id, line.quantity - 1)}
              >
                −
              </button>
              <span aria-live="polite">{line.quantity}</span>
              <button
                type="button"
                aria-label={`Add one ${item?.name || "item"}`}
                disabled={line.quantity >= 50}
                onClick={() => setQuantity(line.id, line.quantity + 1)}
              >
                +
              </button>
            </div>
          </article>
        ))}
      </section>

      <section className={styles.couponBox} aria-label="Coupon code">
        <label htmlFor="checkout-coupon">Coupon code</label>
        <div>
          <input
            id="checkout-coupon"
            value={couponCode}
            maxLength={32}
            onChange={(event) => onCouponChange(event.target.value.toUpperCase())}
            placeholder="Enter coupon code"
          />
          <button type="button" disabled={couponBusy || !couponCode.trim()} onClick={onApplyCoupon}>
            {couponBusy ? "Checking…" : "Apply"}
          </button>
        </div>
        {couponMessage && <p role="status">{couponMessage}</p>}
        {discount > 0 && (
          <span className={styles.couponApplied} role="status">
            ✓ {couponCode.trim().toUpperCase()} applied · save ₹{discount}
          </span>
        )}
      </section>

      <section className={styles.bill} aria-label="Bill summary">
        <h2>Bill summary</h2>
        <div><span>Item total</span><strong>₹{subtotal}</strong></div>
        <div><span>Delivery fee</span><strong>{deliveryFee ? `₹${deliveryFee}` : "FREE"}</strong></div>
        <p className={styles.deliveryHint}>
          {subtotal < FREE_DELIVERY_THRESHOLD_INR
            ? `Add ₹${FREE_DELIVERY_THRESHOLD_INR - subtotal} more for free delivery`
            : "Free delivery unlocked"}
        </p>
        {discount > 0 && <div><span>Discount</span><strong>−₹{discount}</strong></div>}
        <div className={styles.grandTotal}><span>Grand total</span><strong>₹{total}</strong></div>
      </section>

      <fieldset className={styles.paymentMethods}>
        <legend>Payment method</legend>
        <label>
          <input
            type="radio"
            name="checkout-payment"
            value="cod"
            checked={paymentMethod === "cod"}
            onChange={() => onPaymentMethodChange("cod")}
          />
          <span>Cash on delivery</span>
        </label>
        <label>
          <input
            type="radio"
            name="checkout-payment"
            value="upi"
            checked={paymentMethod === "upi"}
            onChange={() => onPaymentMethodChange("upi")}
          />
          <span>UPI</span>
        </label>
      </fieldset>
      <Link className={styles.addMoreLink} href="/">Add more items</Link>
    </>
  );
}
