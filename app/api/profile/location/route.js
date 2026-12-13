import { NextResponse } from "next/server";
import { getDefaultDeliveryAddress, DELIVERY_LOCATION_COOKIE } from "../../../../lib/delivery-location.js";
import { requireCustomer } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";

export const runtime = "nodejs";

const COOKIE_OPTIONS = {
  httpOnly: true,
  maxAge: 60 * 60 * 24 * 365,
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production"
};

function setLocationCookie(response, userId, complete) {
  response.cookies.set(
    DELIVERY_LOCATION_COOKIE,
    complete ? userId : "",
    { ...COOKIE_OPTIONS, maxAge: complete ? COOKIE_OPTIONS.maxAge : 0 }
  );
  return response;
}

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data: profile, error } = await supabase
      .from("customer_profiles")
      .select("addresses")
      .eq("id", access.user.id)
      .maybeSingle();
    if (error) throw error;

    const address = getDefaultDeliveryAddress(profile?.addresses);
    const response = NextResponse.json({ address });
    return setLocationCookie(response, access.user.id, Boolean(address));
  } catch (error) {
    console.error("Could not check the saved delivery location:", error.message);
    return jsonError("Could not check your saved delivery location.", 500);
  }
}

export async function PUT(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const house = clean(input?.house, 120);
  const area = clean(input?.area, 300);
  const { latitude, longitude } = input || {};
  if (!house || area.length < 2) {
    return jsonError("Enter your flat or house number and colony.", 400);
  }
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) ||
    latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) ||
    longitude < -180 || longitude > 180
  ) {
    return jsonError("Allow GPS location to continue.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: loadError } = await supabase
      .from("customer_profiles")
      .select("username,full_name,phone,age,addresses")
      .eq("id", access.user.id)
      .maybeSingle();
    if (loadError) throw loadError;

    const previousAddresses = Array.isArray(current?.addresses) ? current.addresses : [];
    const defaultIndex = Math.max(0, previousAddresses.findIndex((address) => address?.isDefault === true));
    const address = {
      type: "home",
      label: "Home",
      house,
      flatRoom: house,
      floor: "",
      area,
      landmark: "",
      address: `${house}, ${area}`,
      fullAddress: `${house}, ${area}`,
      latitude,
      longitude,
      isDefault: true
    };
    const addresses = previousAddresses.length
      ? previousAddresses.map((existing, index) => index === defaultIndex
        ? address
        : { ...existing, isDefault: false })
      : [address];
    const metadata = access.user.user_metadata || {};
    const metadataPhone = typeof metadata.phone === "string" ? clean(metadata.phone, 40) : "";
    const profile = {
      id: access.user.id,
      username: current?.username || `nighter_${access.user.id.replaceAll("-", "").slice(0, 20)}`,
      full_name: current?.full_name || clean(metadata.full_name || metadata.name, 80),
      phone: current?.phone || access.user.phone || metadataPhone,
      age: current?.age ?? null,
      addresses,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from("customer_profiles")
      .upsert(profile, { onConflict: "id" })
      .select("addresses")
      .single();
    if (error) {
      if (error.code === "23505") {
        return jsonError("Could not create your profile. Please retry.", 409);
      }
      throw error;
    }

    const savedAddress = getDefaultDeliveryAddress(data.addresses);
    if (!savedAddress) throw new Error("The delivery location was not saved correctly.");
    const response = NextResponse.json({ address: savedAddress });
    return setLocationCookie(response, access.user.id, true);
  } catch (error) {
    console.error("Could not save the delivery location:", error.message);
    return jsonError("Could not save your delivery location.", 500);
  }
}
