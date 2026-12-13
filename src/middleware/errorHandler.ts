import type { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/errors.js";

export function notFound(req: Request, res: Response): void {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, ...(error.details ? { details: error.details } : {}) });
    return;
  }

  const err = error as { type?: string; code?: number; name?: string };
  if (err.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON." });
    return;
  }
  if (err.type === "entity.too.large") {
    res.status(413).json({ error: "The request is too large." });
    return;
  }
  if (err.code === 11000) {
    res.status(409).json({ error: "This record already exists." });
    return;
  }

  console.error("[api] unhandled error", error);
  res.status(500).json({ error: "Something went wrong. Please try again shortly." });
}
