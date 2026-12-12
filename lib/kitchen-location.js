const DEFAULT_KITCHEN_LOCATION = {
  latitude: 22.6952336,
  longitude: 75.8658768
};

function coordinate(value, fallback, min, max) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export async function getKitchenLocation(supabase) {
  const { data, error } = await supabase
    .from("app_settings")
    .select("key,value")
    .in("key", ["kitchen_latitude", "kitchen_longitude"]);
  if (error) throw error;

  const values = Object.fromEntries((data || []).map(({ key, value }) => [key, value]));
  const envLatitude = coordinate(
    process.env.NEXT_PUBLIC_KITCHEN_LATITUDE,
    DEFAULT_KITCHEN_LOCATION.latitude,
    -90,
    90
  );
  const envLongitude = coordinate(
    process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE,
    DEFAULT_KITCHEN_LOCATION.longitude,
    -180,
    180
  );

  return {
    latitude: coordinate(values.kitchen_latitude, envLatitude, -90, 90),
    longitude: coordinate(values.kitchen_longitude, envLongitude, -180, 180)
  };
}

export const DEFAULT_KITCHEN_COORDINATES = DEFAULT_KITCHEN_LOCATION;
