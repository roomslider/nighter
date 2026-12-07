// Adjust these values here when delivery pricing changes.
export const DELIVERY_FEE_INR = 29;
export const FREE_DELIVERY_THRESHOLD_INR = 199;

export function deliveryFeeForSubtotal(subtotalInr) {
  return subtotalInr >= FREE_DELIVERY_THRESHOLD_INR ? 0 : DELIVERY_FEE_INR;
}
