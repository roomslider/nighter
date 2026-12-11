import assert from "node:assert/strict";
import test from "node:test";
import { formatNominatimLocation, placeFromFeature } from "./geocoding.js";

test("formats a GPS address with house number, street, and colony", () => {
  const location = formatNominatimLocation({
    address: {
      house_number: "24",
      road: "Scheme 54 Road",
      neighbourhood: "Vijay Nagar",
      city: "Indore",
      state: "Madhya Pradesh",
      postcode: "452010"
    }
  });

  assert.deepEqual(location, {
    primary: "24 Scheme 54 Road",
    secondary: "Vijay Nagar, Indore, Madhya Pradesh, 452010",
    hasHouseNumber: true
  });
});

test("uses street and colony when map data has no house number", () => {
  const location = formatNominatimLocation({
    address: {
      road: "AB Road",
      suburb: "Bhawarkuan",
      city: "Indore",
      state: "Madhya Pradesh"
    }
  });

  assert.deepEqual(location, {
    primary: "AB Road",
    secondary: "Bhawarkuan, Indore, Madhya Pradesh",
    hasHouseNumber: false
  });
});

test("includes Photon house number and neighbourhood in checkout addresses", () => {
  const place = placeFromFeature({
    properties: {
      name: "Building",
      housenumber: "24",
      street: "Scheme 54 Road",
      neighbourhood: "Vijay Nagar",
      district: "Indore",
      city: "Indore",
      state: "Madhya Pradesh",
      postcode: "452010",
      country: "India"
    },
    geometry: { coordinates: [75.8935, 22.7533] }
  });

  assert.equal(place.shortAddress, "24 Scheme 54 Road, Vijay Nagar, Indore, Madhya Pradesh");
  assert.equal(place.fullAddress, "Building, 24 Scheme 54 Road, Vijay Nagar, Indore, Madhya Pradesh, 452010, India");
  assert.equal(place.hasHouseNumber, true);
});
