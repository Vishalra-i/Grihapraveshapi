import type { ClientSession } from "mongoose";
import { Counter } from "../models/Counter.js";

export async function nextSequence(key: string, session?: ClientSession): Promise<number> {
  const counter = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session },
  ).lean();
  return counter!.seq;
}
