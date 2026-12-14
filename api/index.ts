import type { Request, Response } from "express";
import { createApp } from "../src/app.js";
import { connectDb } from "../src/config/db.js";

const app = createApp();

// Vercel starts a fresh function for each cold request. The database connection must be made here,
// because server.ts (which connects on startup) does not run on Vercel. The connection is reused while the function is warm.
let connecting: Promise<unknown> | null = null;

export default async function handler(req: Request, res: Response) {
  try {
    connecting ??= connectDb();
    await connecting;
  } catch (error) {
    connecting = null;
    console.error("[vercel] database connection failed", error);
    res.status(503).json({ error: "The service is temporarily unavailable. Please try again." });
    return;
  }
  return app(req, res);
}
