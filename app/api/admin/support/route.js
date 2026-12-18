import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import {
  postSupportTicketMessage,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  validateSupportMessage
} from "../../../../lib/support.js";

export const runtime = "nodejs";

const PAGE_SIZE = 500;
const UUID_PATTERN = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const TICKET_COLUMNS = "id,customer_id,order_id,subject,status,priority,assigned_to,created_at,updated_at";

function supportRpcError(error) {
  if (error.code === "P0002") return jsonError("Support ticket not found.", 404);
  if (error.code === "22023") return jsonError("Support message is invalid.", 400);
  return null;
}

async function loadAllTickets(supabase, status) {
  const tickets = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = supabase
      .from("support_tickets")
      .select(TICKET_COLUMNS)
      .order("updated_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw error;
    tickets.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return tickets;
  }
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const ticketId = url.searchParams.get("ticketId");
  const status = url.searchParams.get("status") || "all";
  if (ticketId && !UUID_PATTERN.test(ticketId)) return jsonError("Choose a valid support ticket.", 400);
  if (!ticketId && ![...SUPPORT_STATUSES, "all"].includes(status)) {
    return jsonError("Choose a valid support status.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    if (ticketId) {
      const { data: ticket, error } = await supabase
        .from("support_tickets")
        .select(TICKET_COLUMNS)
        .eq("id", ticketId)
        .maybeSingle();
      if (error) throw error;
      if (!ticket) return jsonError("Support ticket not found.", 404);
      const { data: messages, error: messagesError } = await supabase
        .from("support_ticket_messages")
        .select("id,ticket_id,sender_id,sender_role,body,created_at")
        .eq("ticket_id", ticketId)
        .order("created_at");
      if (messagesError) throw messagesError;
      return Response.json({ ticket, messages: messages || [] }, { headers: { "Cache-Control": "no-store" } });
    }

    const tickets = await loadAllTickets(supabase, status);
    const customerIds = [...new Set(tickets.map(({ customer_id }) => customer_id))];
    let profileById = new Map();
    if (customerIds.length) {
      const { data: profiles, error } = await supabase
        .from("customer_profiles")
        .select("id,full_name")
        .in("id", customerIds);
      if (error) throw error;
      profileById = new Map((profiles || []).map(({ id, full_name }) => [id, full_name]));
    }
    return Response.json({
      tickets: tickets.map((ticket) => ({
        ...ticket,
        customer_name: profileById.get(ticket.customer_id) || "Customer"
      }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin support tickets:", error.message);
    return jsonError("Could not load support tickets.", 500);
  }
}

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.ticketId !== "string" || !UUID_PATTERN.test(input.ticketId)) {
    return jsonError("Choose a valid support ticket.", 400);
  }
  if (!validateSupportMessage(input.body)) {
    return jsonError("Message must be between 1 and 2000 characters.", 400);
  }

  try {
    const message = await postSupportTicketMessage(getSupabaseAdmin(), {
      ticketId: input.ticketId,
      senderId: access.user.id,
      senderRole: "admin",
      body: input.body
    });
    return Response.json({ message });
  } catch (error) {
    console.error("Could not save admin support reply:", error.message);
    const response = supportRpcError(error);
    return response || jsonError("Could not send the support reply.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.ticketId !== "string" || !UUID_PATTERN.test(input.ticketId)) {
    return jsonError("Choose a valid support ticket.", 400);
  }

  const updates = { updated_at: new Date().toISOString() };
  if (input.status !== undefined) {
    if (!SUPPORT_STATUSES.includes(input.status)) {
      return jsonError("Choose a valid support status.", 400);
    }
    updates.status = input.status;
  }
  if (input.priority !== undefined) {
    if (!SUPPORT_PRIORITIES.includes(input.priority)) {
      return jsonError("Choose a valid support priority.", 400);
    }
    updates.priority = input.priority;
  }
  if (input.assignedTo !== undefined) {
    if (input.assignedTo !== null &&
        (typeof input.assignedTo !== "string" || !UUID_PATTERN.test(input.assignedTo))) {
      return jsonError("Choose a valid admin assignee.", 400);
    }
    if (input.assignedTo) {
      try {
        const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(input.assignedTo);
        if (error) throw error;
        if (!data.user) return jsonError("Admin assignee not found.", 404);
        if (data.user.app_metadata?.role !== "admin") {
          return jsonError("Support tickets can only be assigned to an admin account.", 400);
        }
      } catch (error) {
        console.error("Could not validate support ticket assignee:", error.message);
        return jsonError("Could not validate the admin assignee.", 500);
      }
    }
    updates.assigned_to = input.assignedTo;
  }
  if (Object.keys(updates).length === 1) {
    return jsonError("No supported support-ticket updates were supplied.", 400);
  }

  try {
    const { data, error } = await getSupabaseAdmin()
      .from("support_tickets")
      .update(updates)
      .eq("id", input.ticketId)
      .select(TICKET_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError("Support ticket not found.", 404);
    return Response.json({ ticket: data });
  } catch (error) {
    console.error("Could not update admin support ticket:", error.message);
    return jsonError("Could not update the support ticket.", 500);
  }
}
