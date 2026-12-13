import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../../config/env.js";
import { parse } from "../../lib/validate.js";
import { requireAuth } from "../../middleware/auth.js";
import { User } from "../../models/User.js";
import { Store } from "../../models/Store.js";
import { changePasswordSchema, loginSchema } from "./auth.schemas.js";
import { changePassword, login, toPublicUser } from "./auth.service.js";

export function authRouter(loginLimit = env.LOGIN_RATE_LIMIT) {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Please wait 15 minutes and try again." },
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const input = parse(loginSchema, req.body);
    res.json(await login(input.email, input.password));
  });

  router.get("/me", requireAuth, async (req, res) => {
    const user = await User.findById(req.auth!.id).lean();
    const store = req.auth!.storeId ? await Store.findById(req.auth!.storeId).select("name code status gstEnabled").lean() : null;
    res.json({
      user: user ? toPublicUser(user) : req.auth,
      store: store ? { id: String(store._id), name: store.name, code: store.code, status: store.status, gstEnabled: store.gstEnabled } : null,
    });
  });

  router.post("/change-password", requireAuth, async (req, res) => {
    const input = parse(changePasswordSchema, req.body);
    res.json(await changePassword(req.auth!.id, input.currentPassword, input.newPassword));
  });

  return router;
}
