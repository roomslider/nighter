export function normalizeUsername(value) {
  if (typeof value !== "string") return "";
  const username = value.trim().toLowerCase();
  return /^[a-z0-9_]{3,24}$/.test(username) ? username : "";
}

export function normalizeUsernameInput(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function normalizeReferralCode(value) {
  if (typeof value !== "string") return "";
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9]{3,40}$/.test(code) ? code : "";
}

export function walletCreditForOrder(balanceInr, orderTotalInr) {
  if (!Number.isInteger(balanceInr) || !Number.isInteger(orderTotalInr)) return 0;
  return Math.max(0, Math.min(balanceInr, orderTotalInr));
}
