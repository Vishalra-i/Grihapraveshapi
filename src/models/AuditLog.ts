import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorEmail: { type: String, required: true, maxlength: 120 },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", default: null, index: true },
    action: { type: String, required: true, maxlength: 80 },
    target: { type: String, default: "", maxlength: 200 },
    details: { type: String, default: "", maxlength: 1000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;

export const AuditLog: Model<AuditLogDoc> =
  (mongoose.models.AuditLog as Model<AuditLogDoc>) || mongoose.model<AuditLogDoc>("AuditLog", auditLogSchema);
