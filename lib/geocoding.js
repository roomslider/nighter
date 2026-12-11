const PHOTON_URL = "https://photon.komoot.io";

function firstAddressPart(...parts) {
  return parts.find((part) => typeof part === "string" && part.trim())?.trim() || "";
}

function uniqueAddressParts(parts) {
  return parts.reduce((unique, part) => {
    const value = typeof part === "string" ? part.trim() : "";
    if (value && !unique.includes(value)) unique.push(value);
    return unique;
  }, []);
}

export function formatNominatimLocation(result) {
  const address = result?.address || {};
  const houseNumber = firstAddressPart(address.house_number);
  const street = firstAddressPart(
    address.road,
    address.pedestrian,
    address.footway,
    address.path,
    address.residential
  );
  const streetAddress = uniqueAddressParts([houseNumber, street]).join(" ");
  const area = firstAddressPart(
    address.neighbourhood,
    address.suburb,
    address.quarter,
    address.city_district,
    address.residential,
    address.village,
    address.town,
    address.city,
    address.county,
    result?.name
  );
  const city = firstAddressPart(
    address.city,
    address.town,
    address.village,
    address.municipality,
    address.county
  );
  const primary = streetAddress ||
    firstAddressPart(address.building, address.amenity) ||
    area ||
    firstAddressPart(result?.display_name?.split(",")[0]) ||
    "Address found";
  const secondary = uniqueAddressParts([
    area,
    city,
    address.state,
    address.postcode
  ]).filter((part) => part !== primary).join(", ") ||
    result?.display_name ||
    "Address found";

  return {
    primary,
    secondary,
    hasHouseNumber: Boolean(houseNumber)
  };
}

export function placeFromFeature(feature) {
  const properties = feature?.properties || {};
  const [longitude, latitude] = feature?.geometry?.coordinates || [];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("The location service returned an invalid place.");
  }

  const name = properties.name || properties.locality || properties.district ||
    properties.city || properties.state || "Selected location";
  const houseNumber = firstAddressPart(properties.housenumber, properties.house_number);
  const street = firstAddressPart(properties.street, properties.road);
  const streetAddress = uniqueAddressParts([houseNumber, street]).join(" ");
  const addressParts = uniqueAddressParts([
    streetAddress,
    properties.neighbourhood,
    properties.neighborhood,
    properties.suburb,
    properties.locality,
    properties.district,
    properties.city,
    properties.state
  ]).filter((part) => part !== name);
  const shortAddress = addressParts.join(", ") || properties.country || name;
  const fullAddress = uniqueAddressParts([
    name,
    ...addressParts,
    properties.postcode,
    properties.country
  ]).join(", ");

  return {
    name,
    shortAddress,
    fullAddress,
    hasHouseNumber: Boolean(houseNumber),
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
