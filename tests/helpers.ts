import request from "supertest";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { hashPassword } from "../src/lib/password.js";
import { User } from "../src/models/User.js";
import { Store } from "../src/models/Store.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Category } from "../src/models/Category.js";
import { Item } from "../src/models/Item.js";
import { Stock } from "../src/models/Stock.js";
import { StockLedger } from "../src/models/StockLedger.js";
import { StockTransfer } from "../src/models/StockTransfer.js";
import { Counter } from "../src/models/Counter.js";
import { Customer } from "../src/models/Customer.js";
import { CustomerLedger } from "../src/models/CustomerLedger.js";
import { Invoice } from "../src/models/Invoice.js";
import { SaleApproval } from "../src/models/SaleApproval.js";
import { Purchase } from "../src/models/Purchase.js";
import { PurchaseRequest } from "../src/models/PurchaseRequest.js";
import "../src/models/index.js";

export const SUPER_EMAIL = "admin@grihapravesh.site";
export const SUPER_PASSWORD = "Super-Test-Password-2026";
export const app = createApp({ loginLimit: 1000 });

export async function resetDb(): Promise<void> {
  await connectDb();
  // Clear documents rather than dropping the database: dropping on a replica set can leave the
  // database "being dropped" for a moment, which breaks the next collection creation.
  const models: mongoose.Model<any>[] = [
    User, Store, AuditLog, Category, Item, Stock, StockLedger, StockTransfer, Counter,
    Customer, CustomerLedger, Invoice, SaleApproval, Purchase, PurchaseRequest,
  ];
  for (const model of models) {
    await model.init();
    await model.deleteMany({});
  }
  await User.create({
    email: SUPER_EMAIL,
    name: "Super Admin",
    role: "superadmin",
    storeId: null,
    passwordHash: await hashPassword(SUPER_PASSWORD),
    mustChangePassword: false,
  });
}

export async function closeDb(): Promise<void> {
  await disconnectDb();
}

export async function signIn(email: string, password: string) {
  return request(app).post("/api/auth/login").send({ email, password });
}

export async function tokenFor(email: string, password: string): Promise<string> {
  const res = await signIn(email, password);
  if (res.status !== 200) throw new Error(`Sign-in failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token as string;
}
