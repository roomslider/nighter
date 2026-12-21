import { requireCustomer } from "../../../lib/auth.js";
import { jsonError, readJson } from "../../../lib/http.js";
import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import {
  normalizeReferralCode,
  normalizeUsernameInput
} from "../../../lib/referral-wallet.js";

export const runtime = "nodejs";

const ADDRESS_TYPES = ["home", "office", "college", "pg", "hostel", "other"];
const ADDRESS_LABELS = {
  home: "Home",
  office: "Office",
  college: "College",
  pg: "PG",
  hostel: "Hostel"
};

function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : "";
}

function normalizeAddresses(value, defaultFirst = true) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return null;
  const requestedDefaultIndex = value.findIndex((entry) =>
    entry && typeof entry === "object" && entry.isDefault === true
  );
  const defaultIndex = requestedDefaultIndex >= 0
    ? requestedDefaultIndex
    : defaultFirst ? 0 : -1;
  const addresses = [];
  for (const [index, entry] of value.entries()) {
    if (!entry || typeof entry !== "object") return null;
    const type = clean(entry.type, 20).toLowerCase();
    const label = type === "other" ? clean(entry.label, 40) : ADDRESS_LABELS[type];
    const flatRoom = clean(entry.house || entry.flatRoom, 120);
    const floor = clean(entry.floor, 60);
    const area = clean(entry.area || entry.address, 300);
    const landmark = clean(entry.landmark, 120);
    const address = [flatRoom, floor, area, landmark].filter(Boolean).join(", ");
    const fullAddress = clean(entry.fullAddress, 500) || address;
    const hasLatitude = entry.latitude != null;
    const hasLongitude = entry.longitude != null;
    if (!ADDRESS_TYPES.includes(type) || !label || flatRoom.length < 1 || area.length < 2) return null;
    if (hasLatitude !== hasLongitude) return null;
    const normalized = {
      type,
      label,
      house: flatRoom,
      flatRoom,
      floor,
      area,
      landmark,
      address,
      fullAddress,
      isDefault: index === defaultIndex
    };
    if (hasLatitude) {
      if (typeof entry.latitude !== "number" || !Number.isFinite(entry.latitude) ||
          entry.latitude < -90 || entry.latitude > 90 ||
          typeof entry.longitude !== "number" || !Number.isFinite(entry.longitude) ||
          entry.longitude < -180 || entry.longitude > 180) return null;
      normalized.latitude = entry.latitude;
      normalized.longitude = entry.longitude;
    }
    addresses.push(normalized);
  }
  return addresses;
}

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("customer_profiles")
      .select("username,full_name,phone,age,addresses,referral_code,referred_by,profile_completed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    return Response.json({
      profile: data || null,
      account: {
        name: user.user_metadata?.full_name || user.user_metadata?.name || "",
        email: user.email || "",
        phone: normalizePhone(user.phone || user.user_metadata?.phone || "")
      }
    });
  } catch (error) {
    console.error("Could not load customer profile:", error.message);
    return jsonError("Could not load your profile.", 500);
  }
}

export async function POST(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  const input = await readJson(request);
  if (!input || typeof input !== "object") return jsonError("Invalid profile data.", 400);
  const fullName = clean(input.fullName || input.name, 80);
  const phone = normalizePhone(input.phone);
  const age = input.age === "" || input.age == null ? null : Number(input.age);
  const username = normalizeUsernameInput(input.username);
  const requestedReferral = input.referralCode == null || input.referralCode === ""
    ? ""
    : normalizeReferralCode(input.referralCode);
  const addresses = normalizeAddresses(input.addresses);
  if (fullName.length < 2) return jsonError("Enter your name.", 400);
  if (!phone) return jsonError("Enter a valid 10-digit Indian mobile number.", 400);
  if (!addresses) return jsonError("Add a flat, house, or room number and area for each saved address.", 400);
  if (age !== null && (!Number.isInteger(age) || age < 13 || age > 120)) {
    return jsonError("Enter a valid age.", 400);
  }
  if (!username || username.length > 40) {
    return jsonError("Enter a username.", 400);
  }
  if (input.referralCode != null && input.referralCode !== "" && !requestedReferral) {
    return jsonError("Enter a valid referral code.", 400);
  }
  if (!(user.phone_confirmed_at || user.email_confirmed_at)) {
    return jsonError("Verify your account before completing your profile.", 403);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc("complete_customer_profile", {
      p_user_id: user.id,
      p_username: username,
      p_full_name: fullName,
      p_phone: phone,
      p_age: age,
      p_addresses: addresses,
      p_referral_code: requestedReferral || null
    });
    if (error) {
      if (error.code === "23505") return jsonError("That username is already taken.", 409);
      if (error.message?.includes("username_immutable")) return jsonError("Your username cannot be changed.", 409);
      if (error.message?.includes("referral_code_invalid")) return jsonError("That referral code is not valid.", 400);
      if (error.message?.includes("referral_self_not_allowed")) return jsonError("You cannot use your own referral code.", 400);
      if (error.message?.includes("profile_unverified")) return jsonError("Verify your account before completing your profile.", 403);
      if (error.message?.includes("username_invalid")) return jsonError("Username must be 3-24 letters, numbers or underscores.", 400);
      throw error;
    }
    return Response.json({ profile: data });
  } catch (error) {
    console.error("Could not save customer profile:", error.message);
    return jsonError("Could not save your profile.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  const input = await readJson(request);
  if (!input || typeof input !== "object") return jsonError("Invalid address data.", 400);
  const fullName = clean(input.fullName, 80);
  const phone = normalizePhone(input.phone);
  const [address] = normalizeAddresses([input.address], false) || [];
  if (fullName.length < 2) return jsonError("Enter your name before saving this address.", 400);
  if (!phone) return jsonError("Enter a valid 10-digit Indian mobile number.", 400);
  if (!address) return jsonError("Enter a valid delivery address.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: loadError } = await supabase
      .from("customer_profiles")
      .select("id,username,full_name,phone,age,addresses,referral_code,referred_by,profile_completed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (loadError) throw loadError;

    const addresses = Array.isArray(current?.addresses)
      ? current.addresses.map((entry, index) => ({
        ...entry,
        isDefault: entry?.isDefault === true ||
          (!current.addresses.some((candidate) => candidate?.isDefault === true) && index === 0)
      }))
      : [];
    const addressKey = (entry) =>
      `${entry.type}:${entry.label}:${entry.house || entry.flatRoom || ""}:${entry.floor || ""}:${entry.area || entry.address}:${entry.landmark || ""}`
        .replace(/\s+/g, " ")
        .toLowerCase();
    const existingIndex = addresses.findIndex((entry) =>
      entry && typeof entry === "object" && addressKey(entry) === addressKey(address));
    if (existingIndex < 0 && addresses.length >= 8) {
      return jsonError("Your profile already has 8 saved addresses. Remove one from Profile first.", 409);
    }
    const nextAddresses = [...addresses];
    if (existingIndex >= 0) {
      nextAddresses[existingIndex] = {
        ...nextAddresses[existingIndex],
        ...address,
        isDefault: nextAddresses[existingIndex].isDefault === true
      };
    } else {
      nextAddresses.push({ ...address, isDefault: false });
    }
    if (!nextAddresses.some((entry) => entry.isDefault)) {
      nextAddresses[0] = { ...nextAddresses[0], isDefault: true };
    }
    const defaultIndex = nextAddresses.findIndex((entry) => entry.isDefault);
    for (const [index, entry] of nextAddresses.entries()) {
      if (entry.isDefault !== (index === defaultIndex)) {
        nextAddresses[index] = { ...entry, isDefault: index === defaultIndex };
      }
    }

    if (!current?.profile_completed_at) {
      const username = normalizeUsernameInput(input.username);
      const requestedReferral = input.referralCode == null || input.referralCode === ""
        ? ""
        : normalizeReferralCode(input.referralCode);
      if (!username || username.length > 40) {
        return jsonError("Choose a username to finish setting up your profile.", 400);
      }
      if (input.referralCode != null && input.referralCode !== "" && !requestedReferral) {
        return jsonError("Enter a valid referral code.", 400);
      }
      if (!(user.phone_confirmed_at || user.email_confirmed_at)) {
        return jsonError("Verify your account before completing your profile.", 403);
      }
      const { data, error } = await supabase.rpc("complete_customer_profile", {
        p_user_id: user.id,
        p_username: username,
        p_full_name: fullName,
        p_phone: phone,
        p_age: current?.age ?? null,
        p_addresses: nextAddresses,
        p_referral_code: requestedReferral || null
      });
      if (error) {
        if (error.code === "23505") return jsonError("That username is already taken.", 409);
        if (error.message?.includes("referral_code_invalid")) return jsonError("That referral code is not valid.", 400);
        if (error.message?.includes("referral_self_not_allowed")) return jsonError("You cannot use your own referral code.", 400);
        if (error.message?.includes("username_immutable")) return jsonError("Your username cannot be changed.", 409);
        if (error.message?.includes("profile_unverified")) return jsonError("Verify your account before completing your profile.", 403);
        if (error.message?.includes("username_invalid")) return jsonError("Username must be 3-24 letters, numbers or underscores.", 400);
        throw error;
      }
      return Response.json({ profile: data });
    }

    const profileValues = {
      full_name: fullName,
      phone,
      addresses: nextAddresses,
      updated_at: new Date().toISOString()
    };
    const save = current
      ? supabase
        .from("customer_profiles")
        .update(profileValues)
        .eq("id", user.id)
        .select("username,full_name,phone,age,addresses,referral_code,referred_by,profile_completed_at")
        .single()
      : supabase
        .from("customer_profiles")
        .insert({
          id: user.id,
          username: `nighter_${user.id.replaceAll("-", "").slice(0, 20)}`,
          age: null,
          ...profileValues
        })
        .select("username,full_name,phone,age,addresses,referral_code,referred_by,profile_completed_at")
        .single();
    const { data, error } = await save;
    if (error) {
      if (error.code === "23505") return jsonError("Could not create your profile username. Please save your profile and retry.", 409);
      throw error;
    }
    return Response.json({ profile: data });
  } catch (error) {
    console.error("Could not save checkout address to customer profile:", error.message);
    return jsonError("Order saved, but the address could not be saved to your profile.", 500);
  }
}
