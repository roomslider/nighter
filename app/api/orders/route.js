import { randomBytes, randomUUID } from "node:crypto";
import Razorpay from "razorpay";
import { requireCustomer } from "../../../lib/auth.js";
import { jsonError, readJson } from "../../../lib/http.js";
import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { notifyCustomerOrderStatusSafely } from "../../../lib/customer-push.js";
import { notifyPendingKitchenOrders } from "../../../lib/kitchen-notifications.js";
import {
  deliveryFeeForSubtotal,
  deliveryPricingFromSettings,
  orderEarningsForItems
} from "../../../lib/order-pricing.js";
import { couponDiscountInr, isCouponActive, normalizeCouponCode } from "../../../lib/coupons.js";
import { canTransition, updateOrderWorkflow, workflowStatus } from "../../../lib/order-workflow.js";
import { MINIMUM_ORDER_TOTAL_INR } from "../../../lib/order-pricing.js";
import { createDeliveryOtp, readDeliveryOtp } from "../../../lib/delivery-otp.js";

export const runtime = "nodejs";

const ADDON_PRICE_INR = 19;

function cleanString(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : "";
}

function orderNumber() {
  return `NT-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function existingOrderResponse(order, user) {
  if (order.customer_id !== user.id) return jsonError("This order request key is already in use.", 409);
  const payment = order.payment_method === "razorpay" &&
    order.payment_status === "pending" &&
    order.razorpay_order_id
    ? {
        provider: "razorpay",
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: order.razorpay_order_id,
        amount: order.total_inr * 100,
        currency: "INR"
      }
    : null;
  const notificationWarning = order.notification_status === "failed"
    ? "Order saved, but the restaurant notification may need attention."
    : null;
  const safeOrder = { ...order };
  delete safeOrder.customer_id;
  return Response.json({ order: safeOrder, payment, duplicate: true, notificationWarning });
}

export async function POST(request) {
  const input = await readJson(request);
  if (!input || typeof input !== "object") return jsonError("Invalid request body.", 400);

  const name = cleanString(input.customer?.name, 80);
  const phone = normalizePhone(input.customer?.phone);
  const address = cleanString(input.customer?.address, 500);
  const notes = cleanString(input.customer?.notes, 500);
  const latitude = input.deliveryLocation?.latitude;
  const longitude = input.deliveryLocation?.longitude;
  const paymentMethod = input.paymentMethod;
  const requestedCouponCode = input.couponCode;
  const requestedWalletUsage = input.useWalletCredit;
  if (requestedCouponCode !== undefined && requestedCouponCode !== null &&
      typeof requestedCouponCode !== "string") {
    return jsonError("Coupon code must be text.", 400);
  }
  const couponCode = typeof requestedCouponCode === "string" && requestedCouponCode.trim()
    ? normalizeCouponCode(requestedCouponCode)
    : "";
  const idempotencyKey = cleanString(
    request.headers.get("idempotency-key") || input.idempotencyKey,
    100
  );
  const requestedItems = input.items;

  if (name.length < 2) return jsonError("Enter the customer’s name.", 400);
  if (!phone) return jsonError("Enter a valid 10-digit Indian mobile number.", 400);
  if (address.length < 8) return jsonError("Enter a complete delivery address.", 400);
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return jsonError("Choose your delivery location on the map.", 400);
  }
  if (paymentMethod !== "cod") return jsonError("Cash on delivery is the only available payment method right now.", 400);
  if (requestedWalletUsage !== undefined && typeof requestedWalletUsage !== "boolean") {
    return jsonError("Wallet usage must be enabled or disabled.", 400);
  }
  if (typeof requestedCouponCode === "string" && requestedCouponCode.trim() && !couponCode) {
    return jsonError("Coupon code format is invalid.", 400);
  }
  if (!/^[\w-]{8,100}$/.test(idempotencyKey)) return jsonError("A valid order request key is required.", 400);
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > 50) {
    return jsonError("The cart is empty or contains too many items.", 400);
  }

  const normalizedItems = [];
  for (const item of requestedItems) {
    const id = cleanString(item?.id, 160);
    const quantity = Number(item?.quantity);
    const cheese = Boolean(item?.addons?.cheese);
    const paneer = Boolean(item?.addons?.paneer);
    if (!id || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      return jsonError("The cart contains an invalid item or quantity.", 400);
    }
    normalizedItems.push({ id, quantity, cheese, paneer });
  }

  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Ordering is not available until the database is configured.", 503);
  }

  const { data: existingOrder, error: existingError } = await supabase
    .from("orders")
    .select("id,customer_id,order_number,status,workflow_status,payment_status,payment_method,total_inr,wallet_credit_inr,razorpay_order_id,notification_status")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existingError) {
    console.error("Could not check the order request key:", existingError.message);
    return jsonError("Could not create the order.", 500);
  }
  if (existingOrder) return existingOrderResponse(existingOrder, user);

  const itemIds = [...new Set(normalizedItems.map((item) => item.id))];
  const { data: menuRows, error: menuError } = await supabase
    .from("menu_items")
    .select("id,name,category,subcategory,price_inr,base_price_inr,display_price_inr,commission_exempt,quote_only,has_addons,active")
    .in("id", itemIds)
    .eq("active", true);
  if (menuError) {
    console.error("Could not validate menu prices:", menuError.message);
    return jsonError("Could not validate the cart against the current menu.", 500);
  }

  const { data: settingsRows, error: settingsError } = await supabase
    .from("app_settings")
    .select("key,value")
    .in("key", [
      "minimum_order_total",
      "free_delivery_threshold_inr", "delivery_fee_inr", "handling_charge_inr",
      "kitchen_commission_percent", "rider_share_percent", "platform_share_percent", "restaurant_open"
    ]);
  if (settingsError) {
    console.error("Could not load checkout pricing settings:", settingsError.message);
    return jsonError("Order pricing is unavailable.", 503);
  }
  const settings = Object.fromEntries((settingsRows || []).map(({ key, value }) => [key, value]));
  if (settings.restaurant_open === false) {
    return jsonError("The restaurant is closed right now. Please try again later.", 409);
  }
  const menuById = new Map(menuRows.map((item) => [item.id, item]));
  const orderItems = [];
  for (const requested of normalizedItems) {
    const menuItem = menuById.get(requested.id);
    if (!menuItem) return jsonError("A cart item is no longer available. Refresh the menu.", 409);
    if (menuItem.quote_only) return jsonError("Custom-order items need an enquiry, not checkout.", 400);
    if ((requested.cheese || requested.paneer) && !menuItem.has_addons) {
      return jsonError(`${menuItem.name} does not support add-ons.`, 400);
    }

    const addons = [];
    if (requested.cheese) addons.push({ name: "Cheese", price_inr: ADDON_PRICE_INR });
    if (requested.paneer) addons.push({ name: "Paneer", price_inr: ADDON_PRICE_INR });
    const basePrice = menuItem.base_price_inr ?? menuItem.price_inr;
    const commissionExempt = menuItem.commission_exempt === true;
    const displayPrice = commissionExempt
      ? basePrice
      : menuItem.display_price_inr ?? basePrice;
    const addonPrice = addons.reduce((sum, addon) => sum + addon.price_inr, 0);
    const baseUnitPrice = basePrice + addonPrice;
    const unitPrice = displayPrice + addonPrice;
    orderItems.push({
      menu_item_id: menuItem.id,
      name: menuItem.name,
      category: menuItem.category,
      subcategory: menuItem.subcategory,
      quantity: requested.quantity,
      addons,
      commission_exempt: commissionExempt,
      base_unit_price_inr: baseUnitPrice,
      unit_price_inr: unitPrice,
      markup_unit_price_inr: displayPrice - basePrice,
      base_line_total_inr: baseUnitPrice * requested.quantity,
      line_total_inr: unitPrice * requested.quantity
    });
  }

  const grossSubtotal = orderItems.reduce((sum, item) => sum + item.line_total_inr, 0);
  const deliveryPricing = deliveryPricingFromSettings(settings);
  const deliveryFee = deliveryFeeForSubtotal(grossSubtotal, deliveryPricing);
  const handlingFee = deliveryPricing.handlingChargeInr;
  let discount = 0;
  if (couponCode) {
    const { data: coupon, error: couponError } = await supabase
      .from("coupons")
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at")
      .eq("code", couponCode)
      .maybeSingle();
    if (couponError) {
      console.error("Could not validate checkout coupon:", couponError.message);
      return jsonError("Coupon validation is unavailable.", 503);
    }
    if (!coupon || !isCouponActive(coupon)) return jsonError("This coupon is not active.", 422);
    if (grossSubtotal < coupon.minimum_subtotal_inr) {
      return jsonError(`This coupon requires an items subtotal of at least ₹${coupon.minimum_subtotal_inr}.`, 422);
    }
    discount = couponDiscountInr(coupon, grossSubtotal);
  }
  const subtotal = grossSubtotal - discount;
  const total = subtotal + deliveryFee + handlingFee;
  const configuredMinimum = Number(settings.minimum_order_total);
  const minimumTotalInr = Number.isInteger(configuredMinimum) && configuredMinimum >= 0
    ? configuredMinimum
    : MINIMUM_ORDER_TOTAL_INR;
  if (total < minimumTotalInr) {
    return jsonError(`The minimum order total is ₹${minimumTotalInr}.`, 422, {
      amountToMinimum: minimumTotalInr - total,
      subtotal,
      deliveryFee,
      handlingFee
    });
  }
  const earnings = orderEarningsForItems(
    orderItems,
    Number(settings.kitchen_commission_percent ?? 30),
    Number(settings.rider_share_percent ?? 50)
  );
  if (paymentMethod === "razorpay" && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)) {
    return jsonError("Online payments are not configured yet.", 503);
  }

  const number = orderNumber();
  const id = randomUUID();
  let deliveryOtp;
  try {
    deliveryOtp = createDeliveryOtp(id);
  } catch (error) {
    console.error("Could not configure delivery verification:", error.message);
    return jsonError("Delivery verification is not configured.", 503);
  }
  let razorpayOrder = null;
  if (paymentMethod === "razorpay") {
    try {
      const razorpay = new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET
      });
      razorpayOrder = await razorpay.orders.create({
        amount: total * 100,
        currency: "INR",
        receipt: number,
        notes: { order_number: number }
      });
    } catch (error) {
      console.error("Razorpay order creation failed:", error.message);
      return jsonError("Could not start online payment. Try again or choose cash on delivery.", 502);
    }
  }

  const order = {
    id,
    order_number: number,
    idempotency_key: idempotencyKey,
    customer_id: user?.id || null,
    customer_name: name,
    customer_phone: phone,
    delivery_address: address,
    delivery_latitude: latitude,
    delivery_longitude: longitude,
    delivery_notes: notes,
    items: orderItems,
    subtotal_inr: subtotal,
    gross_subtotal_inr: grossSubtotal,
    base_subtotal_inr: earnings.baseSubtotalInr,
    markup_inr: earnings.markupInr,
    commission_inr: earnings.commissionInr,
    kitchen_earning_inr: earnings.kitchenEarningInr,
    rider_earning_inr: earnings.riderEarningInr,
    platform_earning_inr: earnings.platformEarningInr + handlingFee,
    discount_inr: discount,
    coupon_code: couponCode || null,
    delivery_fee_inr: deliveryFee,
    handling_fee_inr: handlingFee,
    total_inr: total,
    wallet_credit_inr: 0,
    payment_method: paymentMethod,
    payment_status: paymentMethod === "razorpay" ? "pending" : "not_required",
    status: paymentMethod === "razorpay" ? "pending_payment" : "placed",
    workflow_status: paymentMethod === "razorpay" ? "pending_payment" : "placed",
    refund_status: "none",
    cod_cash_status: paymentMethod === "cod" ? "pending_rider" : null,
    delivery_otp_hash: deliveryOtp?.hash || null,
    delivery_otp_ciphertext: deliveryOtp?.ciphertext || null,
    delivery_otp_iv: deliveryOtp?.iv || null,
    delivery_otp_tag: deliveryOtp?.tag || null,
    delivery_otp_attempts: 0,
    delivery_otp_verified_at: null,
    kitchen_settlement_status: "pending",
    razorpay_order_id: razorpayOrder?.id || null,
    notification_status: "pending"
  };

  const { data: savedOrderData, error: insertError } = await supabase.rpc(
    "place_order_with_wallet",
    { p_order: order, p_use_wallet: requestedWalletUsage === true }
  );
  if (insertError) {
    if (insertError.code === "23505") {
      const { data: concurrentOrder, error: concurrentError } = await supabase
        .from("orders")
        .select("id,customer_id,order_number,status,workflow_status,payment_status,payment_method,total_inr,wallet_credit_inr,razorpay_order_id,notification_status")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (!concurrentError && concurrentOrder) return existingOrderResponse(concurrentOrder, user);
    }
    if (insertError.message?.includes("wallet_balance_changed")) {
      return jsonError("Your wallet balance changed. Refresh checkout and try again.", 409);
    }
    console.error("Could not save the order:", insertError.message);
    return jsonError("Could not save the order. Please retry.", 500);
  }
  const savedOrderId = savedOrderData?.id;
  if (typeof savedOrderId !== "string") {
    console.error("The order wallet transaction returned no order ID.");
    return jsonError("Could not save the order. Please retry.", 500);
  }
  const { data: savedOrder, error: savedOrderError } = await supabase
    .from("orders")
    .select("id,order_number,status,workflow_status,payment_status,payment_method,total_inr,wallet_credit_inr,razorpay_order_id,notification_status")
    .eq("id", savedOrderId)
    .single();
  if (savedOrderError || !savedOrder) {
    console.error("Could not load the saved order:", savedOrderError?.message);
    return jsonError("Order saved, but its confirmation could not be loaded.", 500);
  }

  const { error: eventError } = await supabase.from("order_status_events").insert({
    order_id: savedOrder.id,
    status: savedOrder.workflow_status,
    note: paymentMethod === "cod" ? "Order placed; cash on delivery." : "Order created; awaiting payment."
  });
  if (eventError) console.error("Could not record initial order history:", eventError.message);
  if (paymentMethod === "cod") {
    await notifyCustomerOrderStatusSafely(supabase, user.id, number, "placed");
    try {
      await notifyPendingKitchenOrders(supabase);
    } catch (error) {
      console.error("Could not notify kitchen about the new order:", error.message);
    }
  }

  let notificationStatus = "pending";
  let notificationWarning = null;
  if (paymentMethod === "cod") {
    notificationStatus = "sent";
    const { error: notificationError } = await supabase
      .from("orders")
      .update({ notification_status: notificationStatus })
      .eq("id", savedOrder.id);
    if (notificationError) console.error("Could not save the notification status:", notificationError.message);
  }

  return Response.json({
    order: savedOrder,
    payment: razorpayOrder ? {
      provider: "razorpay",
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency
    } : null,
    notificationWarning
  }, { status: 201 });
}

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Order history is not available until the database is configured.", 503);
  }

  const { data, error } = await supabase
    .from("orders")
    .select("id,customer_id,order_number,customer_name,customer_phone,delivery_address,items,subtotal_inr,gross_subtotal_inr,discount_inr,coupon_code,delivery_fee_inr,handling_fee_inr,total_inr,wallet_credit_inr,payment_method,payment_status,status,workflow_status,rejection_reason,refund_status,created_at,delivery_latitude,delivery_longitude,estimated_ready_at,delivery_otp_ciphertext,delivery_otp_iv,delivery_otp_tag,order_status_events(status,note,created_at),order_reviews(id)")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("Could not load customer order history:", error.message);
    return jsonError("Could not load order history.", 500);
  }
  const orders = data.map((order) => {
    const status = workflowStatus(order);
    const safeOrder = {
      ...order,
      status,
      deliveryOtp: status === "out_for_delivery" ? readDeliveryOtp(order.id, {
        ciphertext: order.delivery_otp_ciphertext,
        iv: order.delivery_otp_iv,
        tag: order.delivery_otp_tag
      }) : null,
      has_review: Array.isArray(order.order_reviews) && order.order_reviews.length > 0
    };
    delete safeOrder.customer_id;
    delete safeOrder.delivery_otp_ciphertext;
    delete safeOrder.delivery_otp_iv;
    delete safeOrder.delivery_otp_tag;
    delete safeOrder.order_reviews;
    return safeOrder;
  });
  return Response.json({ orders }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.orderId !== "string" || input.action !== "cancel") {
    return jsonError("Order cancellation request is invalid.", 400);
  }
  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,order_number,customer_id,status,workflow_status,payment_status")
      .eq("id", input.orderId)
      .eq("customer_id", access.user.id)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) return jsonError("Order not found.", 404);
    if (workflowStatus(current) !== "placed" || !canTransition("placed", "cancelled")) {
      return jsonError("Orders can only be cancelled before the kitchen accepts them.", 409);
    }
    const order = await updateOrderWorkflow(supabase, current, "cancelled", {
      fields: {
        assigned_rider_id: null,
        ...(current.payment_status === "paid" ? { refund_status: "pending" } : {})
      },
      note: "Customer cancelled before kitchen acceptance."
    });
    if (!order) return jsonError("The order was accepted by the kitchen before cancellation completed.", 409);
    const customerNotification = await notifyCustomerOrderStatusSafely(
      supabase,
      access.user.id,
      current.order_number,
      "cancelled"
    );
    return Response.json({ order, customerNotification });
  } catch (error) {
    console.error("Could not cancel customer order:", error.message);
    return jsonError("Could not cancel this order.", 500);
  }
}
