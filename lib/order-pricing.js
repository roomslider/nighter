// Delivery is currently included in item pricing; no fee is charged separately.
export const DELIVERY_FEE_INR = 0;
export const FREE_DELIVERY_THRESHOLD_INR = 0;
export const MINIMUM_ORDER_TOTAL_INR = 99;

export function deliveryFeeForSubtotal() {
  return DELIVERY_FEE_INR;
}

export function markupForBasePrice(basePriceInr, settings = {}) {
  const base = Number(basePriceInr);
  const value = Number(settings.markupValue ?? settings.markup_value ?? 0);
  const type = settings.markupType ?? settings.markup_type ?? "fixed";
  if (!Number.isInteger(base) || base < 0 || !Number.isFinite(value) || value < 0) return 0;
  return type === "percent" ? Math.round(base * value / 100) : Math.round(value);
}

export function displayPriceForBase(basePriceInr, settings = {}) {
  if (basePriceInr === null || basePriceInr === undefined || basePriceInr === "") return null;
  const base = Number(basePriceInr);
  return Number.isInteger(base) && base >= 0
    ? base + markupForBasePrice(base, settings)
    : null;
}

export function orderEarnings(baseSubtotalInr, markupInr, commissionPercent = 30, riderSharePercent = 50) {
  const base = Math.max(0, Math.round(Number(baseSubtotalInr) || 0));
  const markup = Math.max(0, Math.round(Number(markupInr) || 0));
  const commission = Math.round(base * Math.min(100, Math.max(0, Number(commissionPercent) || 0)) / 100);
  const kitchen = base - commission;
  const platformGross = commission + markup;
  const rider = Math.round(platformGross * Math.min(100, Math.max(0, Number(riderSharePercent) || 0)) / 100);
  return {
    commissionInr: commission,
    kitchenEarningInr: kitchen,
    riderEarningInr: rider,
    platformEarningInr: platformGross - rider
  };
}

export function orderEarningsForItems(items, commissionPercent = 30, riderSharePercent = 50) {
  const commissionRate = Math.min(100, Math.max(0, Number(commissionPercent) || 0));
  const riderRate = Math.min(100, Math.max(0, Number(riderSharePercent) || 0));
  let baseSubtotalInr = 0;
  let markupInr = 0;
  let commissionableBaseInr = 0;

  for (const item of items || []) {
    const quantity = Math.max(0, Math.round(Number(item.quantity) || 0));
    const baseLine = Math.max(0, Math.round(Number(item.base_line_total_inr ??
      Number(item.base_unit_price_inr || 0) * quantity) || 0));
    const markupLine = item.commission_exempt
      ? 0
      : Math.max(0, Math.round(Number(item.markup_line_total_inr ??
        Number(item.markup_unit_price_inr || 0) * quantity) || 0));
    baseSubtotalInr += baseLine;
    markupInr += markupLine;
    if (!item.commission_exempt) commissionableBaseInr += baseLine;
  }

  const commissionInr = Math.round(commissionableBaseInr * commissionRate / 100);
  const kitchenEarningInr = baseSubtotalInr - commissionInr;
  const platformGrossInr = commissionInr + markupInr;
  const riderEarningInr = Math.round(platformGrossInr * riderRate / 100);
  return {
    commissionInr,
    kitchenEarningInr,
    riderEarningInr,
    platformEarningInr: platformGrossInr - riderEarningInr,
    baseSubtotalInr,
    markupInr
  };
}
