import { Resend } from "resend";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { renderInvoice, type Invoice } from "./invoice";
import { invoicePath, loadShopifyInvoiceOrder, prepareInvoice } from "./shopify-invoice";

export const invoiceBucket = "sonic-invoices";
let client: SupabaseClient | undefined;
function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("invoice_database_configuration");
  return client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
const jobs = () => database().from("sonic_invoice_jobs");

type Snapshot = { invoice: Invoice; email: string | null; from: string };
type Job = {
  order_id: string;
  queued_at: string;
  snapshot: Snapshot | null;
  storage_path: string | null;
  email_started_at: string | null;
  email_id: string | null;
  review_reason: string | null;
};

const columns = "order_id,queued_at,snapshot,storage_path,email_started_at,email_id,review_reason";

export function invoicingEnabled() {
  return process.env.SONIC_INVOICE_ENABLED === "true";
}

export async function enqueueInvoice(orderId: string) {
  const { error } = await jobs().upsert({ order_id: orderId }, {
    onConflict: "order_id", ignoreDuplicates: true,
  });
  if (error) throw new Error("invoice_queue_failed");
}

async function getJob(orderId: string): Promise<Job> {
  const { data, error } = await jobs().select(columns).eq("order_id", orderId).single();
  if (error || !data) throw new Error("invoice_job_unavailable");
  return data as Job;
}

async function markReview(orderId: string, reason: string, withoutSnapshot = false) {
  const update = jobs().update({
    review_reason: reason,
    ...(reason === "missing-recipient-email" ? { snapshot: null } : {}),
  }).eq("order_id", orderId).is("email_id", null);
  const { error } = await (withoutSnapshot ? update.is("snapshot", null) : update);
  if (error) throw new Error("invoice_review_update_failed");
}

async function freezeSnapshot(job: Job) {
  const activation = Date.parse(process.env.SONIC_INVOICE_FROM || "");
  const seller = process.env.SONIC_INVOICE_SELLER?.split("|").map(value => value.trim()).filter(Boolean);
  const from = process.env.SONIC_INVOICE_FROM_EMAIL?.trim();
  if (!Number.isFinite(activation) || !seller || seller.length < 3 || !from) {
    throw new Error("invoice_configuration");
  }
  const order = await loadShopifyInvoiceOrder(job.order_id);
  if (Date.parse(order.processedAt) < activation) {
    await markReview(job.order_id, "before-activation", true);
    return getJob(job.order_id);
  }
  const result = prepareInvoice(order, seller, process.env.SONIC_INVOICE_VAT_NUMBER?.trim(), job.queued_at);
  if ("review" in result) {
    await markReview(job.order_id, result.review, true);
    return getJob(job.order_id);
  }
  const { error } = await jobs().update({ snapshot: { ...result, from } })
    .eq("order_id", job.order_id).is("snapshot", null).is("storage_path", null).is("review_reason", null);
  if (error) throw new Error("invoice_snapshot_failed");
  return getJob(job.order_id);
}

export async function processInvoice(orderId: string) {
  let job = await getJob(orderId);
  if (job.email_id || job.review_reason) return;
  if (!job.snapshot) job = await freezeSnapshot(job);
  if (!job.snapshot || job.email_id || job.review_reason) return;

  const snapshot = job.snapshot;
  const path = invoicePath(orderId);
  const storage = database().storage.from(invoiceBucket);
  if (!job.storage_path) {
    const pdf = await renderInvoice(snapshot.invoice);
    const { error } = await storage.upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (error) {
      // The first worker may have stored the immutable PDF before recording it.
      const existing = await storage.download(path);
      if (existing.error || !existing.data) throw new Error("invoice_archive_failed");
    }
    const updated = await jobs().update({ storage_path: path, archived_at: new Date().toISOString() })
      .eq("order_id", orderId).is("storage_path", null);
    if (updated.error) throw new Error("invoice_archive_record_failed");
  }
  if (!snapshot.email) {
    await markReview(orderId, "missing-recipient-email");
    return;
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("invoice_mail_configuration");
  const { data: pdf, error: downloadError } = await storage.download(path);
  if (downloadError || !pdf) throw new Error("invoice_mail_attachment_unavailable");
  if (!job.email_started_at) {
    const { error } = await jobs().update({ email_started_at: new Date().toISOString() })
      .eq("order_id", orderId).is("email_started_at", null);
    if (error) throw new Error("invoice_email_claim_failed");
    job = await getJob(orderId);
  }
  if (job.email_id || job.review_reason) return;
  if (!job.email_started_at || Date.now() - Date.parse(job.email_started_at) >= 23 * 60 * 60 * 1000) {
    await markReview(orderId, "email-delivery-needs-reconciliation");
    return;
  }

  const { data, error } = await new Resend(key).emails.send({
    from: snapshot.from,
    to: snapshot.email,
    subject: "IUMATEC Rechnung " + snapshot.invoice.number,
    text: "Guten Tag\n\nIm Anhang findest du die Rechnung zu deiner Bestellung " +
      snapshot.invoice.orderName + ".\n\nFreundliche Grüsse\nIUMATEC Schweiz",
    attachments: [{
      filename: "Rechnung-" + snapshot.invoice.number + ".pdf",
      content: Buffer.from(await pdf.arrayBuffer()),
    }],
  }, { idempotencyKey: "sonic-invoice/" + orderId.split("/").pop() });
  if (error || !data?.id) throw new Error("invoice_email_failed");

  const updated = await jobs().update({
    email_id: data.id, sent_at: new Date().toISOString(), snapshot: null,
  }).eq("order_id", orderId).is("email_id", null);
  if (updated.error) throw new Error("invoice_email_record_failed");
}

export async function invoiceStatus(orderId: string) {
  const { data, error } = await jobs().select("archived_at,sent_at,review_reason")
    .eq("order_id", orderId).maybeSingle();
  if (error) throw new Error("invoice_status_failed");
  return data;
}

export async function downloadInvoice(orderId: string) {
  const path = invoicePath(orderId);
  const { data, error } = await jobs().select("storage_path")
    .eq("order_id", orderId).eq("storage_path", path).maybeSingle();
  if (error) throw new Error("invoice_status_failed");
  if (!data) return null;
  const download = await database().storage.from(invoiceBucket).download(path);
  if (download.error || !download.data) throw new Error("invoice_download_failed");
  return download.data;
}
