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
      })
    : null;
  return transporter;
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
 * Alerts the sales team about a new lead. Never throws: a mail outage must not
 * make the visitor's form submission fail. The lead is already safely stored.
 */
export async function notifyNewLead(lead: Pick<ILead, "type" | "name" | "phone" | "email" | "interest" | "message" | "projectName" | "visit" | "solar" | "quote"> & { _id: unknown }) {
  const tx = getTransporter();
  if (!tx || env.mail.notifyTo.length === 0) {
    logger.debug({ leadId: String(lead._id) }, "Lead notification skipped (SMTP not configured)");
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
  const html = `<h2 style="font-family:sans-serif">${TYPE_LABEL[lead.type]}</h2><table style="font-family:sans-serif;border-collapse:collapse">${rows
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
      subject: `${TYPE_LABEL[lead.type]}: ${lead.name.replace(/[\r\n]/g, " ")}`,
      html,
      ...(lead.email ? { replyTo: lead.email } : {}),
    });
    logger.info({ leadId: String(lead._id), to: env.mail.notifyTo, messageId: info.messageId }, "Lead notification sent");
  } catch (err) {
    logger.error({ err, leadId: String(lead._id) }, "Failed to send lead notification");
  }

  if (lead.email) await acknowledgeLead(tx, lead);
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
  } catch (err) {
    logger.error({ err, host: env.mail.host, user: env.mail.user }, "Email: SMTP login failed. Lead alerts will not be sent.");
  }
}
