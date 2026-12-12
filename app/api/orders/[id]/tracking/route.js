import { getSupabaseAdmin } from "../../../../../lib/supabase-admin.js";
import { requireCustomer } from "../../../../../lib/auth.js";
import { jsonError } from "../../../../../lib/http.js";
import { workflowStatus } from "../../../../../lib/order-workflow.js";
import { readDeliveryOtp } from "../../../../../lib/delivery-otp.js";
import { getKitchenLocation } from "../../../../../lib/kitchen-location.js";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const user = access.user;

  const { id } = await params;
  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id,order_number,status,workflow_status,delivery_latitude,delivery_longitude,customer_id,assigned_rider_id,estimated_ready_at,delivery_otp_ciphertext,delivery_otp_iv,delivery_otp_tag")
      .eq("id", id)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order || order.customer_id !== user.id) return jsonError("Order not found.", 404);
    const status = workflowStatus(order);
    let location = null;
    if (status === "out_for_delivery") {
      const { data, error: locationError } = await supabase
        .from("rider_locations")
        .select("latitude,longitude,updated_at")
        .eq("order_id", order.id)
        .maybeSingle();
      if (locationError) throw locationError;
      location = data;
    }

    const kitchen = await getKitchenLocation(supabase);

    let riderDetails = null;
    if (order.assigned_rider_id) {
      try {
        const { data: riderUser } = await supabase.auth.admin.getUserById(order.assigned_rider_id);
        if (riderUser?.user) {
          const riderMetadata = riderUser.user.user_metadata || {};
          const riderName =
            riderMetadata.full_name ||
            riderMetadata.name ||
            riderMetadata.display_name ||
            "Nighters rider";
          const riderPhone =
            riderUser.user.phone ||
            riderMetadata.phone ||
            "";
          riderDetails = { name: riderName, phone: riderPhone };
        }
      } catch (riderError) {
        console.warn("Could not load assigned rider details:", riderError.message);
      }
    }

    return Response.json({
      orderNumber: order.order_number,
      status,
      estimatedReadyAt: order.estimated_ready_at,
      deliveryOtp: status === "out_for_delivery" ? readDeliveryOtp(order.id, {
        ciphertext: order.delivery_otp_ciphertext,
        iv: order.delivery_otp_iv,
        tag: order.delivery_otp_tag
      }) : null,
      destination: order.delivery_latitude !== null && order.delivery_longitude !== null ? {
        latitude: order.delivery_latitude,
        longitude: order.delivery_longitude
      } : null,
      kitchen,
      riderDetails,
      rider: location ? {
        latitude: location.latitude,
        longitude: location.longitude,
        updatedAt: location.updated_at
      } : null
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load delivery tracking:", error.message);
    return jsonError("Could not load delivery tracking.", 500);
  }
}
