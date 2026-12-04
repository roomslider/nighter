export function normalizeCouponCode(value) {
  if (typeof value !== "string") return "";
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9-]{3,32}$/.test(code) ? code : "";
}

export function isCouponActive(coupon, now = Date.now()) {
  return Boolean(coupon?.active) &&
    (!coupon.starts_at || new Date(coupon.starts_at).getTime() <= now) &&
    (!coupon.expires_at || new Date(coupon.expires_at).getTime() > now);
}

export function couponDiscountInr(coupon, subtotalInr) {
  if (!Number.isInteger(subtotalInr) || subtotalInr < coupon.minimum_subtotal_inr) return 0;
  const amount = coupon.discount_type === "percent"
    ? Math.floor(subtotalInr * coupon.discount_value / 100)
    : coupon.discount_value;
  return Math.min(subtotalInr, Math.max(0, amount));
}
