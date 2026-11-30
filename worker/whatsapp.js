/* DotCom by Arshees — WhatsApp messages (official WhatsApp Cloud API, Meta), to the PATIENT and to the DOCTOR.
 *
 * Patient (ONE message with English first, then Malayalam; no language choice):
 *   received, confirmed, reminder24 (day before), reminder30 (30 min before), cancelled (declined / cancelled by the clinic),
 *   medicine (payment link, patient only), followup (medicines ending: ONLY when the doctor added a follow-up date)
 * Doctor (English, to the doctor's own "whatsapp" number in DOCTORS_JSON; skipped if no number):
 *   d_request (new booking, check payment), d_cancelled, d_rescheduled (by the patient),
 *   d_reminder24, d_reminder30, d_medpaid (patient says the medicine payment is done)
 * Every message names the clinic and carries the website address.
 *
 * OFF by default. Sends only when WA_ENABLED = "true" and WA_PHONE_ID + secret WA_TOKEN are set.
 * Templates must be created and approved in Meta first: see whatsapp-templates.md.
 * A failed send never stops a booking; "Send link" in the dashboard (the doctor's own WhatsApp) stays as the backup.
 */
import { roomLink } from "./mail.js";

export const waOn = env => String(env.WA_ENABLED) === "true" && !!env.WA_PHONE_ID && !!env.WA_TOKEN;
/* Fast2SMS sends only to Indian numbers ("International message are restricted"), so a number from
   anywhere else is left to email and to the doctor's own WhatsApp ("Send link" in the dashboard). */
export const waReaches = (env, phone) => {
  const d = String(phone || "").replace(/\D/g, "");
  if (String(env.WA_INTERNATIONAL) === "true") return d.length >= 10;
  return /^91[6-9]\d{9}$/.test(d) || /^[6-9]\d{9}$/.test(d);     // a bare 10-digit Indian mobile counts too
};

const clean = s => String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 300) || "-";
function dt(iso, tz) {
  const f = o => new Intl.DateTimeFormat("en-IN", Object.assign({ timeZone: tz }, o)).format(new Date(iso));
  return { day: f({ weekday: "short", day: "numeric", month: "short" }), time: f({ hour: "numeric", minute: "2-digit" }) };
}
/* Patient templates are bilingual: body = English part (variables 1..h), Malayalam part (h+1..2h), then the shared lines (link, clinic, website).
   So params = [...head, ...head, ...tail]. Doctor templates are English only. */
const bi = (name, head, tail) => ({ name, params: [...head, ...head, ...tail] });
/* -> { name, params, doctor } for a template, or null */
export function waMessage(env, doc, b, kind) {
  const tz = env.TIMEZONE || "Asia/Kolkata";
  const clinic = env.CLINIC_NAME || "Online Clinic";
  const site = String(env.SITE_URL || "").replace(/\/?$/, "/");
  const { day, time } = dt(b.start, tz);
  const who = b.name || "Patient", dr = doc.name || "the doctor", svc = b.title || "consultation";
  const room = roomLink(env, doc, b);
  const manage = b.t ? `${site}manage.html?d=${encodeURIComponent(doc.id)}&b=${encodeURIComponent(b.uid)}&t=${encodeURIComponent(b.t)}` : site;
  const book = `${site}?doctor=${encodeURIComponent(doc.id)}`;
  const dash = site + "doctor.html", host = roomLink(env, doc, b, true);
  switch (kind) {
    case "received":   return bi("booking_received", [who, svc, dr, day, time], [clinic, site]);
    case "confirmed":  return bi("booking_confirmed", [who, svc, dr, day, time], [room, clinic, site]);
    case "reminder24": return bi("reminder_24h", [who, dr, day, time], [room, clinic, site]);
    case "reminder30": return bi("reminder_30m", [who, dr, time], [room, clinic, site]);
    case "cancelled":  return bi("booking_cancelled", [who, svc, dr, day, time], [book, clinic, site]);
    case "medicine":   return b.med ? bi("medicine_payment", [who, String(b.med.amount), dr], [manage, clinic, site]) : null;
    case "followup": {     // the doctor set a follow-up review date; sent only when a date was added
      if (!b.fu) return null;
      const f = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(b.fu.date + "T12:00:00Z"));
      return bi("follow_up", [who, dr, f, day], [book, clinic, site]);
    }
    // ---- to the doctor (English) ----
    case "d_request":    return { doctor: true, name: "doctor_new_request", params: [dr, who, svc, day, time, dash, clinic, site] };
    case "d_cancelled":  return { doctor: true, name: "doctor_patient_cancelled", params: [dr, who, day, time, dash, clinic, site] };
    case "d_rescheduled":return { doctor: true, name: "doctor_time_changed", params: [dr, who, day, time, dash, clinic, site] };
    case "d_reminder24": return { doctor: true, name: "doctor_reminder_24h", params: [dr, who, day, time, host, clinic, site] };
    case "d_reminder30": return { doctor: true, name: "doctor_reminder_30m", params: [dr, who, time, host, clinic, site] };
    case "d_medpaid":    return b.med ? { doctor: true, name: "doctor_medicine_paid", params: [dr, who, String(b.med.amount), b.med.ref ? "UPI ref " + String(b.med.ref).replace(/^•+/, "xxxx") : "no UPI ref given", dash, clinic, site] } : null;
  }
  return null;
}
export async function sendWhatsApp(env, doc, b, kind) {
  if (!waOn(env)) return { skipped: true };
  const m = waMessage(env, doc, b, kind); if (!m) return { skipped: true };
  const to = String(m.doctor ? doc.whatsapp : b.phone || "").replace(/\D/g, "");
  if (to.length < 10) return { skipped: true };
  /* Default = Meta's own address. To send through Fast2SMS (same message format), set the plain variables
     WA_API_BASE = "https://www.fast2sms.com/dev/whatsapp/v26.0" and WA_AUTH_STYLE = "raw", and put the Fast2SMS API key in the secret WA_TOKEN. */
  const base = String(env.WA_API_BASE || "https://graph.facebook.com/v21.0").replace(/\/+$/, "");
  const auth = env.WA_AUTH_STYLE === "raw" ? env.WA_TOKEN : "Bearer " + env.WA_TOKEN;
  const note = async (status, detail) => {                       // a short record of the last few sends, so a missing message can be traced (no patient details, only the last 4 digits)
    try {
      const log = (await env.PUSH.get("wa:sent", "json")) || [];
      log.unshift({ at: Date.now(), kind, tpl: m.name, to: "…" + to.slice(-4), status, detail: String(detail || "").slice(0, 160) });
      await env.PUSH.put("wa:sent", JSON.stringify(log.slice(0, 12)), { expirationTtl: 30 * 86400 });
    } catch (e) {}
  };
  if (!waReaches(env, to)) { await note(0, "skipped: not an Indian number"); return { skipped: true, outsideIndia: true }; }
  const r = await fetch(`${base}/${encodeURIComponent(env.WA_PHONE_ID)}/messages`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template",
      template: { name: m.name, language: { code: env.WA_TEMPLATE_LANG || "en" },
        components: [{ type: "body", parameters: m.params.map(t => ({ type: "text", text: clean(t) })) }] } })
  });
  if (!r.ok) { const t = (await r.text()).slice(0, 200); await note(r.status, t); throw new Error("whatsapp " + r.status + " " + t); }
  await note(200, "sent");
  return { ok: true };
}
