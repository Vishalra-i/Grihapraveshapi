import { z } from "zod";
import { HttpError } from "./errors.js";

// Parses input with a Zod schema and turns failures into a 422 response with per-field messages.
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(422, "Please check the highlighted fields.", z.flattenError(result.error).fieldErrors);
  }
  return result.data;
}
