import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Store } from "../../models/Store.js";

export function toPublicStore(store: {
  _id: unknown;
  name: string;
  code: string;
  address: string;
  phone: string;
  status: string;
  gstEnabled: boolean;
  gstin: string;
  stateCode: string;
  priceIncludesGst?: boolean;
  maxDiscountPercent?: number;
  invoicePrefix?: string;
  createdAt?: Date;
}) {
  return {
    id: String(store._id),
    name: store.name,
    code: store.code,
    address: store.address,
    phone: store.phone,
    status: store.status,
    gstEnabled: store.gstEnabled,
    gstin: store.gstin,
    stateCode: store.stateCode,
    priceIncludesGst: store.priceIncludesGst ?? true,
    maxDiscountPercent: store.maxDiscountPercent ?? 0,
    invoicePrefix: store.invoicePrefix ?? "",
    createdAt: store.createdAt,
  };
}

function assertGstConsistent(gstEnabled: boolean, gstin: string, stateCode: string) {
  if (gstEnabled && (!gstin || !stateCode)) {
    throw new HttpError(422, "Please check the highlighted fields.", {
      gstin: gstEnabled && !gstin ? ["GSTIN is required when GST is enabled"] : [],
      stateCode: gstEnabled && !stateCode ? ["State code is required when GST is enabled"] : [],
    });
  }
}

export async function listStores() {
  const stores = await Store.find().sort({ name: 1 }).lean();
  return stores.map(toPublicStore);
}

// Any signed-in user can see the names of active stores, e.g. to choose a transfer destination.
// No GST, address or status details are included.
export async function listStoreDirectory() {
  const stores = await Store.find({ status: "active" }).sort({ name: 1 }).select("name code").lean();
  return stores.map((store) => ({ id: String(store._id), name: store.name, code: store.code }));
}

export async function getStore(id: string) {
  const store = await Store.findById(id).lean();
  if (!store) throw new HttpError(404, "Store not found.");
  return toPublicStore(store);
}

export async function createStore(actor: AuthUser, input: {
  name: string; code: string; address: string; phone: string; gstin: string; stateCode: string;
}) {
  if (await Store.exists({ code: input.code })) {
    throw new HttpError(409, `Store code ${input.code} is already in use.`);
  }
  // GST starts disabled. The superadmin enables it separately after the store is set up.
  const store = await Store.create({ ...input, gstEnabled: false });
  await writeAudit({ actor, action: "store_created", target: store.code, storeId: String(store._id) });
  return toPublicStore(store);
}

export async function updateStore(actor: AuthUser, id: string, changes: Record<string, unknown>) {
  const store = await Store.findById(id);
  if (!store) throw new HttpError(404, "Store not found.");

  const next = {
    gstEnabled: typeof changes.gstEnabled === "boolean" ? changes.gstEnabled : store.gstEnabled,
    gstin: typeof changes.gstin === "string" ? changes.gstin : store.gstin,
    stateCode: typeof changes.stateCode === "string" ? changes.stateCode : store.stateCode,
  };
  assertGstConsistent(next.gstEnabled, next.gstin, next.stateCode);

  Object.assign(store, changes);
  await store.save();

  const changed = Object.keys(changes).join(", ");
  await writeAudit({ actor, action: "store_updated", target: store.code, details: changed, storeId: id });
  if ("gstEnabled" in changes) {
    await writeAudit({ actor, action: "gst_setting_changed", target: store.code, details: `gstEnabled=${changes.gstEnabled}`, storeId: id });
  }
  return toPublicStore(store);
}
