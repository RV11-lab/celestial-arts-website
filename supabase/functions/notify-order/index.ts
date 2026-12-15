// Emails the studio when a new order or custom request arrives.
// Called by a database trigger with {"id": <order id>}. It only ever emails
// about an existing order that has not been announced yet, so calling it
// directly cannot send anything new or reveal any data.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ST = ["Order received", "Payment confirmed", "Being made by hand", "Finishing and gift boxing", "Dispatched", "Delivered"];

Deno.serve(async (req) => {
  let id = 0;
  try { id = Number((await req.json()).id); } catch { /* ignore */ }
  if (!id) return new Response("bad request", { status: 400 });

  const { data: o } = await db.from("orders").select("*").eq("id", id).is("notified_at", null).maybeSingle();
  if (!o) return new Response("nothing to send");

  const { data: admins } = await db.from("studio_admins").select("user_id");
  const to: string[] = [];
  for (const a of admins ?? []) {
    const { data } = await db.auth.admin.getUserById(a.user_id);
    if (data?.user?.email) to.push(data.user.email);
  }
  const key = Deno.env.get("RESEND_API_KEY");
  if (!to.length || !key) return new Response("not configured", { status: 500 });

  const items = (o.items ?? []).map((i: { n: string; q: number }) => `${i.n} x ${i.q}`).join(", ");
  const kind = o.kind === "custom" ? "custom request" : "order";
  const pay = o.pay === "upi" ? `UPI${o.upi_ref ? " (ref " + o.upi_ref + ")" : ""}` : o.pay === "quote" ? "Send a quote" : "Contact to arrange payment";
  const text = [
    `New ${kind} ${o.order_no}`, "", items, `Total: Rs ${o.total}${o.kind === "custom" ? " (estimate)" : ""}`, `Payment: ${pay}`, "",
    `Name: ${o.name}`, `WhatsApp: ${o.phone}  https://wa.me/91${o.phone}`, o.email ? `Email: ${o.email}` : "",
    o.addr ? `Address: ${o.addr}, ${o.city ?? ""} ${o.pin ?? ""}` : "", o.note ? `Note: ${o.note}` : "", "",
    `Status: ${ST[o.status]}. Manage it on your Studio orders page.`,
  ].filter((l) => l !== null).join("\n");

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Celestial Arts website <onboarding@resend.dev>", to, subject: `New ${kind} ${o.order_no} · Rs ${o.total}`, text }),
  });
  if (!r.ok) return new Response("email failed: " + (await r.text()), { status: 502 });
  await db.from("orders").update({ notified_at: new Date().toISOString() }).eq("id", id);
  return new Response("sent");
});
