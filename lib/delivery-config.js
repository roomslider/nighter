const DEFAULT_HUB = {
  latitude: 22.6952336,
  longitude: 75.8658768
};

function coordinateFromEnv(value, fallback) {
  const coordinate = Number(value);
  return Number.isFinite(coordinate) ? coordinate : fallback;
}

// Update the environment coordinates and radius when the delivery hub changes.
export const DELIVERY_HUB = {
  latitude: coordinateFromEnv(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE, DEFAULT_HUB.latitude),
  longitude: coordinateFromEnv(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE, DEFAULT_HUB.longitude)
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

export function isDeliveryAvailable(location) {
  return Boolean(location) &&
    distanceInKilometers(DELIVERY_HUB, location) <= DELIVERY_RADIUS_KM;
}
