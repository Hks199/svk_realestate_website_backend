import { Schema, model, type Types } from "mongoose";

export const AUDIT_ACTIONS = ["create", "update", "delete"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = ["project", "service", "testimonial", "lead", "user", "site", "media", "estimator", "quotation"] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

/** Who changed what, and when. Written after every successful change made through the admin panel. */
export interface IAuditLog {
  actor: Types.ObjectId;
  actorName: string;
  actorRole: string;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string;
  label?: string;
  method: string;
  path: string;
  requestId?: string;
  createdAt: Date;
}

const AUDIT_RETENTION_DAYS = 365;

const auditLogSchema = new Schema<IAuditLog>(
  {
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, trim: true, maxlength: 100 },
    actorRole: { type: String, trim: true, maxlength: 20 },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    entity: { type: String, enum: AUDIT_ENTITIES, required: true },
    entityId: { type: String, trim: true, maxlength: 40 },
    label: { type: String, trim: true, maxlength: 160 },
    method: { type: String, maxlength: 10 },
    path: { type: String, maxlength: 200 },
    requestId: { type: String, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);

// Old entries expire automatically.
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: AUDIT_RETENTION_DAYS * 86_400 });
auditLogSchema.index({ entity: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });

export const AuditLog = model<IAuditLog>("AuditLog", auditLogSchema, "audit_logs");
