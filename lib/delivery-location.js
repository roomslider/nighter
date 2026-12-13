export const DELIVERY_LOCATION_COOKIE = "nighters-delivery-location";

export function hasValidDeliveryCoordinates(address) {
  return Boolean(
    address &&
    typeof address.latitude === "number" &&
    Number.isFinite(address.latitude) &&
    address.latitude >= -90 &&
    address.latitude <= 90 &&
    typeof address.longitude === "number" &&
    Number.isFinite(address.longitude) &&
    address.longitude >= -180 &&
    address.longitude <= 180
  );
}

export function getDefaultDeliveryAddress(addresses) {
  if (!Array.isArray(addresses)) return null;
  return addresses.find((address) =>
    address?.isDefault === true &&
    hasValidDeliveryCoordinates(address) &&
    typeof (address.house || address.flatRoom) === "string" &&
    (address.house || address.flatRoom).trim().length > 0 &&
    typeof address.area === "string" &&
    address.area.trim().length >= 2
  ) || null;
}

export function requiresDeliveryLocation(role) {
  return !["admin", "kitchen", "rider", "staff"].includes(role);
}
