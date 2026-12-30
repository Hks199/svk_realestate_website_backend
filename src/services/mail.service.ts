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
    await tx.sendMail({
      from: env.mail.from,
      to: env.mail.notifyTo,
      subject: `${TYPE_LABEL[lead.type]}: ${lead.name.replace(/[\r\n]/g, " ")}`,
      html,
      ...(lead.email ? { replyTo: lead.email } : {}),
    });
  } catch (err) {
    logger.error({ err, leadId: String(lead._id) }, "Failed to send lead notification");
  }
}
