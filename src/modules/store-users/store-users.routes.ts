import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { createUserSchema, listUsersQuery, updateUserSchema } from "./store-users.schemas.js";
import { createUser, listUsers, updateUser } from "./store-users.service.js";

export const storeUsersRouter = Router();

storeUsersRouter.use(requireAuth);

// Superadmin sees everyone (optionally filtered by ?storeId=). Store managers see their own store's users.
storeUsersRouter.get("/", requirePermission("store-users:manage"), async (req, res) => {
  const query = parse(listUsersQuery, req.query);
  if (req.auth!.role !== "superadmin" && query.storeId && query.storeId !== req.auth!.storeId) {
    res.status(403).json({ error: "You can only view users of your own store." });
    return;
  }
  res.json({ users: await listUsers(req.auth!, query.storeId) });
});

storeUsersRouter.post("/", requirePermission("store-users:manage"), async (req, res) => {
  const input = parse(createUserSchema, req.body);
  res.status(201).json({ user: await createUser(req.auth!, input) });
});

storeUsersRouter.patch("/:id", requirePermission("store-users:manage"), async (req, res) => {
  const changes = parse(updateUserSchema, req.body);
  res.json({ user: await updateUser(req.auth!, req.params.id, changes) });
});
