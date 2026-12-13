import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Item } from "../../models/Item.js";
import { SaleApproval } from "../../models/SaleApproval.js";
import { createInvoiceInTx, findShortages, invoiceView, resolveSalesStore, shortageMessage, type InvoiceInput } from "./invoices.service.js";

export function approvalView(a: {
  _id: unknown; storeId: unknown; status: string; request: unknown; shortages: unknown[];
  requestedByEmail: string; reviewedByEmail: string; reviewedAt?: Date | null; reviewNote: string; invoiceId?: unknown; createdAt?: Date;
}) {
  const request = a.request as InvoiceInput;
  return {
    id: String(a._id),
    storeId: String(a.storeId),
    status: a.status,
    requestedByEmail: a.requestedByEmail,
    lines: request.lines,
    paymentMode: request.paymentMode,
    customerName: request.customerName,
    shortages: a.shortages,
    reviewedByEmail: a.reviewedByEmail,
    reviewedAt: a.reviewedAt ?? null,
    reviewNote: a.reviewNote,
    invoiceId: a.invoiceId ? String(a.invoiceId) : null,
    createdAt: a.createdAt,
  };
}

// Sends a sale that needs more stock than the store has to the admin, without moving any stock.
export async function requestSaleApproval(actor: AuthUser, input: InvoiceInput) {
  const storeId = resolveSalesStore(actor, input.storeId);
  const merged = new Map<string, number>();
  for (const line of input.lines) merged.set(line.itemId, (merged.get(line.itemId) ?? 0) + line.quantity);
  const ids = [...merged.keys()].filter((id) => mongoose.isValidObjectId(id));
  const items = await Item.find({ _id: { $in: ids } }).lean();
  const info = new Map(items.map((i) => [String(i._id), { name: i.name, unit: i.unit }]));
  const shortages = await findShortages(storeId, [...merged].map(([itemId, quantity]) => ({ itemId, quantity })), info);

  if (shortages.length === 0) {
    throw new HttpError(422, "The store has enough stock for this sale. Create the sale directly instead of asking for approval.");
  }

  const approval = await SaleApproval.create({
    storeId,
    status: "pending",
    request: { ...input, storeId },
    shortages,
    requestedById: new mongoose.Types.ObjectId(actor.id),
    requestedByEmail: actor.email,
  });
  await writeAudit({ actor, action: "sale_approval_requested", target: String(approval._id), details: shortageMessage(shortages), storeId });
  return approvalView(approval.toObject());
}

export async function listSaleApprovals(actor: AuthUser, filter: { status?: string; storeId?: string }) {
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (actor.role === "superadmin") {
    if (filter.storeId && mongoose.isValidObjectId(filter.storeId)) query.storeId = new mongoose.Types.ObjectId(filter.storeId);
  } else {
    query.storeId = new mongoose.Types.ObjectId(actor.storeId!);
  }
  const rows = await SaleApproval.find(query).sort({ createdAt: -1 }).limit(200).lean();
  return rows.map(approvalView);
}

export async function getSaleApproval(actor: AuthUser, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Request not found.");
  const row = await SaleApproval.findById(id).lean();
  if (!row || (actor.role !== "superadmin" && String(row.storeId) !== actor.storeId)) throw new HttpError(404, "Request not found.");
  return approvalView(row);
}

// Approving creates the invoice and lets stock go below zero for these lines. This is the only way that happens.
export async function approveSaleApproval(actor: AuthUser, id: string, note: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Request not found.");
  const session = await mongoose.startSession();
  try {
    const holder: { approval?: InstanceType<typeof SaleApproval>; invoice?: unknown } = {};
    await session.withTransaction(async () => {
      const approval = await SaleApproval.findById(id).session(session);
      if (!approval) throw new HttpError(404, "Request not found.");
      if (approval.status !== "pending") throw new HttpError(409, `This request is already ${approval.status}.`);

      const invoice = await createInvoiceInTx(
        session,
        actor,
        String(approval.storeId),
        { ...(approval.request as InvoiceInput), note: `Approved by ${actor.email}${note ? `: ${note}` : ""}` },
        { allowNegative: true, approvedOversell: true },
      );

      approval.status = "approved";
      approval.reviewedById = new mongoose.Types.ObjectId(actor.id);
      approval.reviewedByEmail = actor.email;
      approval.reviewedAt = new Date();
      approval.reviewNote = note;
      approval.invoiceId = invoice._id;
      await approval.save({ session });
      holder.approval = approval;
      holder.invoice = invoice;
    });
    const approval = holder.approval;
    if (!approval) throw new HttpError(500, "Approval did not complete.");
    await writeAudit({ actor, action: "sale_approved", target: String(approval._id), details: note, storeId: String(approval.storeId) });
    return { approval: approvalView(approval.toObject()), invoice: invoiceView(holder.invoice as Parameters<typeof invoiceView>[0]) };
  } finally {
    await session.endSession();
  }
}

export async function rejectSaleApproval(actor: AuthUser, id: string, note: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Request not found.");
  const approval = await SaleApproval.findById(id);
  if (!approval) throw new HttpError(404, "Request not found.");
  if (approval.status !== "pending") throw new HttpError(409, `This request is already ${approval.status}.`);
  approval.status = "rejected";
  approval.reviewedById = new mongoose.Types.ObjectId(actor.id);
  approval.reviewedByEmail = actor.email;
  approval.reviewedAt = new Date();
  approval.reviewNote = note;
  await approval.save();
  await writeAudit({ actor, action: "sale_rejected", target: String(approval._id), details: note, storeId: String(approval.storeId) });
  return approvalView(approval.toObject());
}

export async function cancelSaleApproval(actor: AuthUser, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Request not found.");
  const approval = await SaleApproval.findById(id);
  if (!approval || (actor.role !== "superadmin" && String(approval.storeId) !== actor.storeId)) throw new HttpError(404, "Request not found.");
  if (approval.status !== "pending") throw new HttpError(409, `This request is already ${approval.status}.`);
  approval.status = "cancelled";
  await approval.save();
  await writeAudit({ actor, action: "sale_approval_cancelled", target: String(approval._id), storeId: String(approval.storeId) });
  return approvalView(approval.toObject());
}
