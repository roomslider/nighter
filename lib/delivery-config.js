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

export function distanceInKilometers(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine = Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function isDeliveryAvailable(location, hub = DELIVERY_HUB) {
  return Boolean(location) &&
    distanceInKilometers(hub, location) <= DELIVERY_RADIUS_KM;
}
