// Roles and permissions. Store access is additionally scoped to the user's store ID in every query.
export const ROLES = ["superadmin", "storeManager", "associate"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "stores:manage",
  "store:read",
  "store-users:manage",
  "catalogue:manage",
  "stock:view",
  "stock:adjust",
  "transfers:request",
  "transfers:review",
  "sales:create",
  "sales:cancel",
  "customers:manage",
  "purchases:create",
  "purchase-requests:manage",
  "dashboard:store",
  "reports:view",
  "day-closing:manage",
  "expenses:manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  superadmin: PERMISSIONS,
  storeManager: [
    "store:read", "store-users:manage", "stock:view", "stock:adjust", "transfers:request",
    "sales:create", "sales:cancel", "customers:manage", "purchases:create", "purchase-requests:manage", "dashboard:store", "reports:view", "day-closing:manage", "expenses:manage",
  ],
  associate: ["store:read", "stock:view", "sales:create", "customers:manage", "reports:view", "expenses:manage"],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
