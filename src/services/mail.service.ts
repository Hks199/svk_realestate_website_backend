import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import type { ILead } from "../models/index.js";

let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  transporter = env.mail.host
    ? nodemailer.createTransport({
        host: env.mail.host,
        port: env.mail.port,
        secure: env.mail.secure,
        auth: env.mail.user ? { user: env.mail.user, pass: env.mail.pass } : undefined,
        // Fail fast (and visibly) when the host blocks SMTP, instead of hanging for minutes.
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      })
    : null;
  return transporter;
}

/* ───────── Delivery status (shown in the admin panel) ───────── */

type Outcome = { at: string; ok: boolean; detail: string };
const state: { login?: Outcome; lastSend?: Outcome } = {};

/** Gmail's reply without the noise, e.g. "535-5.7.8 Username and Password not accepted". */
function describe(err: unknown) {
  const e = err as { code?: string; responseCode?: number; response?: string; message?: string };
  return [e.code, e.responseCode, (e.response ?? e.message ?? String(err)).replace(/\s+/g, " ").slice(0, 300)].filter(Boolean).join(" · ");
}

function record(kind: "login" | "lastSend", ok: boolean, detail: string) {
  state[kind] = { at: new Date().toISOString(), ok, detail };
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const TYPE_LABEL: Record<ILead["type"], string> = {
  enquiry: "New enquiry",
  site_visit: "Site visit request",
  solar_quote: "Solar quote request",
  callback: "Callback request",
  construction_quote: "Construction quotation",
};

/**
 * Alerts the sales team about a lead. Never throws: a mail outage must not
 * make the visitor's form submission fail. The lead is already safely stored.
 * `repeat` is set when the same person sent the form again within 24 h (their lead was updated).
 */
export async function notifyNewLead(
  lead: Pick<ILead, "type" | "name" | "phone" | "email" | "interest" | "message" | "projectName" | "visit" | "solar" | "quote"> & { _id: unknown },
  opts: { repeat?: number } = {},
) {
  const tx = getTransporter();
  if (!tx || env.mail.notifyTo.length === 0) {
    logger.warn({ leadId: String(lead._id) }, "Lead notification skipped (SMTP not configured)");
    record("lastSend", false, "SMTP is not configured on the server (SMTP_HOST is empty)");
    return;
  }

  const rows: [string, string | undefined][] = [
    ["Name", lead.name],
    ["Phone", lead.phone],
    ["Email", lead.email],
    ["Interested in", lead.interest],
    ["Project", lead.projectName],
    ["Visit date", lead.visit?.preferredDate?.toDateString()],
    ["Time slot", lead.visit?.timeSlot],
    ["Solar", lead.solar ? `${lead.solar.segment}, bill ₹${lead.solar.monthlyBill.toLocaleString("en-IN")}/month` : undefined],
    ["Suggested system", lead.solar?.estimate ? `${lead.solar.estimate.systemKw} kW` : undefined],
    [
      "Quotation",
      lead.quote
        ? `${lead.quote.quoteNo}: ${lead.quote.packageName}, ${lead.quote.area.toLocaleString("en-IN")} sq ft at ₹${lead.quote.finalRate.toLocaleString("en-IN")}/sq ft = ₹${lead.quote.total.toLocaleString("en-IN")}`
        : undefined,
    ],
    ["Message", lead.message],
  ];
  const title = opts.repeat ? `${TYPE_LABEL[lead.type]} (sent again, ${opts.repeat}× in 24 h)` : TYPE_LABEL[lead.type];
  const html = `<h2 style="font-family:sans-serif">${title}</h2><table style="font-family:sans-serif;border-collapse:collapse">${rows
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#555">${k}</td><td style="padding:4px 0"><b>${escapeHtml(String(v))}</b></td></tr>`,
    )
    .join("")}</table>`;

  try {
    const info = await tx.sendMail({
      from: env.mail.from,
      to: env.mail.notifyTo,
      subject: `${opts.repeat ? "Repeat: " : ""}${TYPE_LABEL[lead.type]}: ${lead.name.replace(/[\r\n]/g, " ")}`,
      html,
      ...(lead.email ? { replyTo: lead.email } : {}),
    });
    logger.info({ leadId: String(lead._id), to: env.mail.notifyTo, messageId: info.messageId }, "Lead notification sent");
    record("lastSend", true, `Lead alert sent to ${env.mail.notifyTo.join(", ")}`);
  } catch (err) {
    logger.error({ err, leadId: String(lead._id) }, "Failed to send lead notification");
    record("lastSend", false, describe(err));
  }

  // The visitor is thanked once, not on every repeat.
  if (lead.email && !opts.repeat) await acknowledgeLead(tx, lead);
}

/** Admin panel: is e-mail set up, does the login work, and how did the last lead alert go? */
export async function mailStatus() {
  const tx = getTransporter();
  if (tx) {
    try {
      await tx.verify();
      record("login", true, "The mail server accepted the login");
    } catch (err) {
      record("login", false, describe(err));
    }
  }
  return {
    configured: Boolean(tx),
    host: env.mail.host,
    port: env.mail.port,
    secure: env.mail.secure,
    user: env.mail.user,
    passwordSet: Boolean(env.mail.pass),
    from: env.mail.from,
    notifyTo: env.mail.notifyTo,
    login: state.login ?? null,
    lastSend: state.lastSend ?? null,
  };
}

/** Admin panel "Send test email": throws with the mail server's own reason on failure. */
export async function sendTestMail() {
  const tx = getTransporter();
  if (!tx) throw new Error("SMTP is not configured on the server: set SMTP_HOST, SMTP_USER and SMTP_PASS (or SMTP_PASSWORD), then restart.");
  if (!env.mail.notifyTo.length) throw new Error("Nobody to send to: set LEAD_NOTIFY_TO (or SMTP_USER).");
  try {
    const info = await tx.sendMail({
      from: env.mail.from,
      to: env.mail.notifyTo,
      subject: "Test email from the Sunvika website",
      text: `This is a test from the Sunvika admin panel (${new Date().toISOString()}).\nIf you can read it, website lead alerts will reach this inbox.`,
    });
    record("lastSend", true, `Test email sent to ${env.mail.notifyTo.join(", ")}`);
    return { to: env.mail.notifyTo, messageId: info.messageId };
  } catch (err) {
    record("lastSend", false, describe(err));
    throw new Error(describe(err), { cause: err });
  }
}

const ACK_LINE: Record<ILead["type"], string> = {
  enquiry: "Our advisor will call you within one working day.",
  callback: "Our advisor will call you back within one working day.",
  site_visit: "Our team will call you shortly to confirm your site visit.",
  solar_quote: "Our solar advisor will call you with your quotation within one working day.",
  construction_quote: "Our team will call you to walk you through your quotation.",
};

/**
 * "We've received your request" to the visitor. Fixed wording (only their first name is
 * inserted, escaped and shortened), so the form can't be used to send arbitrary mail.
 */
async function acknowledgeLead(tx: Transporter, lead: Pick<ILead, "type" | "name" | "phone" | "email"> & { _id: unknown }) {
  const first = escapeHtml(lead.name.trim().split(/\s+/)[0]!.slice(0, 40));
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#1a1a2e">
  <h2 style="color:#01017C;margin:0 0 12px">Thank you, ${first}!</h2>
  <p style="margin:0 0 12px">We have received your request. ${ACK_LINE[lead.type]}</p>
  <p style="margin:0 0 12px">We will call you on <b>${escapeHtml(lead.phone)}</b>. If you need anything sooner, just reply to this email.</p>
  <p style="margin:24px 0 0;color:#555">Warm regards,<br><b style="color:#FC6A00">Sunvika Private Limited</b><br>
  <a href="https://sunvika.in" style="color:#01017C">sunvika.in</a></p>
</div>`;
  try {
    await tx.sendMail({
      from: env.mail.from,
      to: lead.email!,
      subject: "We have received your request | Sunvika",
      html,
      text: `Thank you, ${lead.name.trim().split(/\s+/)[0]!.slice(0, 40)}! We have received your request. ${ACK_LINE[lead.type]} We will call you on ${lead.phone}.\n\nSunvika Private Limited\nhttps://sunvika.in`,
      ...(env.mail.notifyTo[0] ? { replyTo: env.mail.notifyTo[0] } : {}),
    });
    logger.info({ leadId: String(lead._id) }, "Lead acknowledgement sent to visitor");
  } catch (err) {
    logger.error({ err, leadId: String(lead._id) }, "Failed to send acknowledgement to visitor");
  }
}

/** Logs at boot whether the mail server accepts the login, so a wrong password shows up at once. */
export async function checkMail() {
  const tx = getTransporter();
  if (!tx) {
    logger.warn("Email: SMTP not configured. Leads are saved, but nobody is emailed.");
    return;
  }
  try {
    await tx.verify();
    logger.info({ host: env.mail.host, user: env.mail.user, notifyTo: env.mail.notifyTo }, "Email: SMTP login OK");
    record("login", true, "The mail server accepted the login");
  } catch (err) {
    logger.error({ err, host: env.mail.host, user: env.mail.user }, "Email: SMTP login failed. Lead alerts will not be sent.");
    record("login", false, describe(err));
  }
}
