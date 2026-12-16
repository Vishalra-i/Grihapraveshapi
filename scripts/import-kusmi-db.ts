// Adds Kusmi opening stock straight into the database, using the same models as the API.
// Run:  npm run -s tsx -- --env-file=.env scripts/import-kusmi-db.ts   (or: npx tsx --env-file=.env scripts/import-kusmi-db.ts)
// Existing SKUs are skipped, so it is safe to run again.

import mongoose from "mongoose";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { Store } from "../src/models/Store.js";
import { Category } from "../src/models/Category.js";
import { Item } from "../src/models/Item.js";
import { Stock } from "../src/models/Stock.js";
import { StockLedger } from "../src/models/StockLedger.js";
import "../src/models/index.js";

const STORE_CODE = "KUSMI";
const STORE_NAME = "Griha Pravesh Kusmi";
const SALE_PRICE = 900;
const PURCHASE_PRICE = 640;

// [design, code, boxes]. "Nil" rows are not included.
//12*18 & 12*12 stock data
// const STOCK: [string, string, number][] = [
//   ["12x18", "1022 HL1", 47], ["12x18", "1022 HL2", 4], ["12x18", "1022 LT", 118],
//   ["12x18", "1103 DK", 60], ["12x18", "1103 HL1", 20], ["12x18", "1103 HL2", 19], ["12x18", "1103 LT", 106],
//   ["12x18", "1170 DK", 52], ["12x18", "1170 HL1", 34], ["12x18", "1170 LT", 53],
//   ["12x18", "16307 DK", 99], ["12x18", "16307 HL1A", 41], ["12x18", "16307 HL1B", 40], ["12x18", "16307 LT", 86],
//   ["12x18", "18363 DK", 86], ["12x18", "18363 HL1", 20],
//   ["12x18", "18468 HL2", 30], ["12x18", "18468 LT", 5], ["12x18", "18468 DK", 71],
//   ["12x18", "18486 HL1", 94], ["12x18", "18486 LT", 92],
//   ["12x18", "18505 DK", 71], ["12x18", "18505 LT", 67],
//   ["12x18", "18706 DK", 105], ["12x18", "18706 HL1", 80], ["12x18", "18706 LT", 60],
//   ["12x18", "28486 DK", 151], ["12x18", "30044 DK", 53], ["12x18", "30044 HL1", 2], ["12x18", "30044 HL2", 3], ["12x18", "30044 LT", 60],
//   ["12x18", "EV 2181", 120], ["12x18", "EV 22052", 145], ["12x18", "EV 22101", 120],
//   ["12x12", "18173 FL", 8], ["12x12", "18307 FL", 67], ["12x12", "18363 FL", 19],
//   ["12x12", "18468 FL", 14], ["12x12", "18486 FL", 43], ["12x12", "18505 FL", 1], ["12x12", "18706 FL", 10],
// ];

//284 stock data
const STOCK: [string, string, number][] = [
  ["2x4", "Sierra Pearl", 89], ["2x4", "Antracita Grey", 130], ["2x4", "Marzelo TCE", 203],
  ["2x4", "Melton Bianco", 149], ["2x4", "Sigma Pearl", 28], ["2x4", "Deluxe Bianco", 147],
  ["2x4", "Prixton Bianco", 120], ["2x4", "Taurus Aqua", 35], ["2x4", "Modena Smoke", 123],
  ["2x4", "Carving 7009", 23], ["2x4", "Carving 7001", 10], ["2x4", "Eling Shine", 28],
  ["2x4", "Rexa Gold", 2], ["2x4", "Sara Bianco DC", 14], ["2x4", "Gorgeous Aqua Gold", 5],
];

async function main() {
  await connectDb(env.MONGODB_URI, env.MONGODB_DB);

  // Store: use the existing one, or create it.
  const existingStore = await Store.findOne({ code: STORE_CODE });
  const store = (existingStore ?? (await Store.create({ name: STORE_NAME, code: STORE_CODE, status: "active" }))) as NonNullable<typeof existingStore>;
  if (!existingStore) console.log(`Created store ${STORE_CODE}`);

  // Categories
  // const categoryIds: Record<string, mongoose.Types.ObjectId> = {};
  // for (const design of ["12x18", "12x12"]) {
  //   const name = `Tiles ${design}`;
  //   const slug = name.toLowerCase().replace(/\s+/g, "-");
  //   const existing = await Category.findOne({ slug });
  //   const category = (existing ?? (await Category.create({ name, slug, sortOrder: 0, isActive: true }))) as NonNullable<typeof existing>;
  //   categoryIds[design] = category._id as mongoose.Types.ObjectId;
  // }

  // Items, stock and opening ledger. Existing SKUs are skipped.
  let added = 0;
  for (let i = 0; i < STOCK.length; i++) {
    const [design, code, qty] = STOCK[i]!;
    const sku = `TP-${String(i + 1).padStart(3, "0")}`;
    const name = `${design} ${code}`;

    if (await Item.exists({ sku: sku })) {
      console.log(`${sku}  ${name}  already exists, skipped`);
      continue;
    }

    const item = (await Item.create({
      sku,
      name,
      categoryId: new mongoose.Types.ObjectId("6b1d4371aeb714ffd3e0e07c"),
      unit: "box",
      salePrice: SALE_PRICE,
      purchasePrice: PURCHASE_PRICE,
      isActive: true,
    })) as unknown as { _id: mongoose.Types.ObjectId };
    await Stock.create({ storeId: store._id, itemId: item._id, quantity: qty, lowStockLevel: 0 });
    await StockLedger.create({
      storeId: store._id,
      itemId: item._id,
      type: "opening",
      change: qty,
      balanceAfter: qty,
      reason: "Opening stock (Kusmi import)",
      actorEmail: "import-kusmi-db",
    });
    added += 1;
    console.log(`${sku}  ${name}  ${qty} box  added`);
  }

  console.log(`\nDone. ${added} items added to ${STORE_CODE}.`);
  await disconnectDb();
}

main().catch(async (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  await disconnectDb();
  process.exit(1);
});