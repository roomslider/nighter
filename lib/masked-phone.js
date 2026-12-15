export function maskPhoneSuffix(value) {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "••••";
}
