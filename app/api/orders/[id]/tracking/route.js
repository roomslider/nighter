import { getSupabaseAdmin } from "../../../../../lib/supabase-admin.js";
import { requireCustomer } from "../../../../../lib/auth.js";
import { jsonError } from "../../../../../lib/http.js";
import { workflowStatus } from "../../../../../lib/order-workflow.js";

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
      .select("id,order_number,status,workflow_status,delivery_latitude,delivery_longitude,customer_id,assigned_rider_id")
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

    const kitchen = {
      latitude: Number(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE || "22.6952336"),
      longitude: Number(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE || "75.8658768")
    };
    if (!Number.isFinite(kitchen.latitude) || !Number.isFinite(kitchen.longitude)) {
      kitchen.latitude = 22.6952336;
      kitchen.longitude = 75.8658768;
    }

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
