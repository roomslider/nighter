const PHOTON_URL = "https://photon.komoot.io";

function placeFromFeature(feature) {
  const properties = feature?.properties || {};
  const [longitude, latitude] = feature?.geometry?.coordinates || [];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("The location service returned an invalid place.");
  }

  const name = properties.name || properties.locality || properties.district ||
    properties.city || properties.state || "Selected location";
  const addressParts = [
    properties.street,
    properties.district,
    properties.city,
    properties.state
  ].filter((part, index, parts) => part && part !== name && parts.indexOf(part) === index);
  const shortAddress = addressParts.join(", ") || properties.country || name;
  const fullAddress = [name, ...addressParts, properties.postcode, properties.country]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(", ");

  return {
    name,
    shortAddress,
    fullAddress,
    latitude,
    longitude
  };
}

async function readFeatures(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("The location service is unavailable. Try again.");
  const result = await response.json();
  return Array.isArray(result.features) ? result.features : [];
}

export async function searchPlaces(query, location, signal) {
  const url = new URL(`${PHOTON_URL}/api/`);
  url.search = new URLSearchParams({
    q: query,
    limit: "5",
    lang: "en",
    lat: String(location.latitude),
    lon: String(location.longitude)
  }).toString();
  return (await readFeatures(url, signal)).map(placeFromFeature);
}

export async function reverseGeocode(location, signal) {
  const url = new URL(`${PHOTON_URL}/reverse`);
  url.search = new URLSearchParams({
    lat: String(location.latitude),
    lon: String(location.longitude),
    lang: "en"
  }).toString();
  const features = await readFeatures(url, signal);
  if (!features.length) throw new Error("Could not find an address here. Move the map or search for an area.");
  return placeFromFeature(features[0]);
}
