const DEFAULT_HUB = {
  latitude: 22.6952336,
  longitude: 75.8658768
};

function coordinateFromEnv(value, fallback, min, max) {
  if (typeof value !== "string" || value.trim() === "") return fallback;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= min && coordinate <= max ? coordinate : fallback;
}

export const DELIVERY_HUB = {
  latitude: coordinateFromEnv(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE, DEFAULT_HUB.latitude, -90, 90),
  longitude: coordinateFromEnv(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE, DEFAULT_HUB.longitude, -180, 180)
};

export const DELIVERY_RADIUS_KM = 12;

function settingNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function deliveryConfigFromSettings(settings = {}) {
  const latitude = settingNumber(settings.kitchen_latitude);
  const longitude = settingNumber(settings.kitchen_longitude);
  const radiusKm = settingNumber(settings.delivery_radius_km);
  return {
    hub: {
      latitude: Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
        ? latitude
        : DELIVERY_HUB.latitude,
      longitude: Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
        ? longitude
        : DELIVERY_HUB.longitude
    },
    radiusKm: Number.isFinite(radiusKm) && radiusKm >= 1 && radiusKm <= 50
      ? radiusKm
      : DELIVERY_RADIUS_KM
  };
}

export function distanceInKilometers(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function isDeliveryAvailable(location, hub = DELIVERY_HUB, radiusKm = DELIVERY_RADIUS_KM) {
  return Boolean(location) &&
    Number.isFinite(location.latitude) && location.latitude >= -90 && location.latitude <= 90 &&
    Number.isFinite(location.longitude) && location.longitude >= -180 && location.longitude <= 180 &&
    Number.isFinite(hub?.latitude) && hub.latitude >= -90 && hub.latitude <= 90 &&
    Number.isFinite(hub?.longitude) && hub.longitude >= -180 && hub.longitude <= 180 &&
    Number.isFinite(radiusKm) && radiusKm >= 1 && radiusKm <= 50 &&
    distanceInKilometers(hub, location) <= radiusKm;
}
