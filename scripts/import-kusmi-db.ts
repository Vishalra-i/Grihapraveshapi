// Adds Kunkuri stock into the database. Items are shared by all stores, so:
// - an item with the same name that already exists is reused, and only Kunkuri's stock row is added;
// - a new item gets the next free GP-### SKU.
// Run:  npx tsx --env-file=.env scripts/import-kunkuri-db.ts
// Safe to run again: a store that already has a stock row for an item is skipped.

import mongoose from "mongoose";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { Store } from "../src/models/Store.js";
import { Item } from "../src/models/Item.js";
import { Stock } from "../src/models/Stock.js";
import { StockLedger } from "../src/models/StockLedger.js";
import "../src/models/index.js";

const STORE_CODE = "KN";
const STORE_NAME = "Griha Pravesh Kunkuri";
const CATEGORY_ID = "6b1d4371aeb714ffd3e0e07c"; // existing 2x4 category
const SALE_PRICE = 400;     // used only for NEW items
const PURCHASE_PRICE = 240; // used only for NEW items

// [design, code, boxes]. Boxes of 0 are not added.
// const STOCK: [string, string, number][] = [
//   ["2x4", "Milos Toro", 81], ["2x4", "Luster Gold", 25], ["2x4", "ESPEROMatt", 29],
//   ["2x4", "Dolomit Grey", 19], ["2x4", "Rozzano Bianco", 153], ["2x4", "Galaxy Smoke", 46],
//   ["2x4", "Airezzo Azul", 109], ["2x4", "Antracita Grey", 160], ["2x4", "Arena Grey", 52],
//   ["2x4", "Sivora Pearl", 59], ["2x4", "Craft Mix", 0], ["2x4", "Windsor Grey", 15],
//   ["2x4", "Granite Cream Bull Body", 54], ["2x4", "Milton Bianco", 175], ["2x4", "Rosa Gold", 0],
//   ["2x4", "Venica Natural", 68], ["2x4", "Sheraton Grey", 90], ["2x4", "Plain White", 43],
//   ["2x4", "Roof Gold", 3], ["2x4", "E.N.D. Arc White", 120], ["2x4", "Azure Blue", 47],
//   ["2x4", "E.N.D. Flora Gold (C.R.)", 25], ["2x4", "Travento Rocker (C.R.)", 45], ["2x4", "Morzello ICE", 31],
//   ["2x4", "Soled Matt (C.R.)", 36], ["2x4", "Legancy Brown", 38], ["2x4", "R.D.X. Latina Grey (C.R.)", 36],
//   ["2x4", "Priston Bianco", 145], ["2x4", "Arescato Natural", 43], ["2x4", "Colonic White", 12],
//   ["2x4", "Dellux Bianco", 63], ["2x4", "QUdo Aqua", 7], ["2x4", "J-Asterix Dark Light", 4],
//   ["2x4", "Nakkashi 7010", 40],
// ];

//2*2
// const STOCK: [string, string, number][] = [
//   ["2x2", "Matt 138", 82],
//   ["2x2", "Matt 170", 54],
//   ["2x2", "Matt 405", 2],
//   ["2x2", "Matt 222", 0],
//   ["2x2", "Matt 8138", 3],
//   ["2x2", "Matt 8145", 5],
//   ["2x2", "Double Charge", 42],
//   ["2x2", "Matt 1169", 2],
// ];

// const STOCK: [string, string, number][] = [
//   ["16x16", "1604", 99],
//   ["16x16", "1622", 99],
//   ["16x16", "1617", 79],
//   ["16x16", "1625", 47],
//   ["16x16", "1628", 18],
//   ["16x16", "4007", 36],
//   ["16x16", "S-38", 3],
//   ["16x16", "S-43", 1],
// ];


// const STOCK: [string, string, number][] = [
//   // ["12x18", "3525", 86],
//   // ["12x18", "3525 HL1", 42],
//   // ["12x18", "3529 HL2", 34],
//   // ["12x18", "1308 HL1", 19],
//   // ["12x18", "1309", 12],
//   // ["12x18", "1270", 73],
//   // ["12x18", "743", 71],
//   // ["12x18", "643", 20],
//   // ["12x18", "1360", 22],
//   // ["12x18", "1751", 31],
//   // ["12x18", "1308 HL2", 2],
//   // ["12x18", "1633", 30],
//   // ["12x18", "1634", 60],
//   // ["12x18", "1270 HL1", 9],
//   // ["12x18", "1270 HL2", 1],
//   // ["12x18", "1820 HL1", 2],
//   // ["12x18", "1828", 1],
//   // ["12x18", "1325", 2],
//   // ["12x18", "2556", 19],
//   // ["12x18", "1523", 9],
//   // ["12x18", "2625 HL1", 19],
//   // ["12x18", "2625 HL2", 72],
//   // ["12x18", "1516", 50],
//   // ["12x18", "1516 HL3", 19],
//   // ["12x18", "1516 HL2", 5],
//   // ["12x18", "1326 HL2", 29],
//   // ["12x18", "1634 HL1", 12],
//   // ["12x18", "1634 HL2", 8],
//   // ["12x18", "1360 HL1", 27],
//   // ["12x18", "1360 HL2", 22],
//   // ["12x18", "1326 HL1", 27],
//   // ["12x18", "1326 HL2", 1],
//   // ["12x18", "1524", 55],
//   // ["12x18", "1524 HL1", 4],
//   // ["12x18", "1529 HL2", 10],
//   // ["12x18", "2626 HL1", 18],
//   // ["12x18", "2626 HL2", 21],
//   // ["12x18", "1310", 54],
//   // ["12x18", "1310 HL1", 2],
//   // ["12x18", "612", 18],
//   // ["12x18", "2553", 1],
//   // ["12x18", "1462 HL1", 1],
//   // ["12x18", "659", 2],["12x18", "1828 HL1", 2],
// ["12x18", "1828 HL2", 1],
// ];

const STOCK: [string, string, number][] = [
  ["12x12", "FL 1360", 9],
  ["12x12", "FL 1752", 13],
  ["12x12", "FL 1326", 3],
  ["12x12", "FL 3525", 4],
];

async function main() {
  await connectDb(env.MONGODB_URI, env.MONGODB_DB);

  const existingStore = await Store.findOne({ code: STORE_CODE });
  const store = (existingStore ?? (await Store.create({ name: STORE_NAME, code: STORE_CODE, status: "active" }))) as NonNullable<typeof existingStore>;
  if (!existingStore) console.log(`Created store ${STORE_CODE}`);

  // Existing items by name, and the highest GP number used so far.
  const all = await Item.find({}, { sku: 1, name: 1 }).lean();
  const byName = new Map(all.map((i) => [i.name.trim().toLowerCase(), i]));
  let nextNumber = all.reduce((max, i) => {
    const m = /^GP-(\d+)$/.exec(i.sku);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);

  let added = 0;
  for (const [design, code, qty] of STOCK) {
    const name = `${design} ${code}`;
    if (qty <= 0) {
      console.log(`${name}  0 box  not added`);
      continue;
    }

    let item = byName.get(name.toLowerCase());
    if (item) {
      console.log(`${item.sku}  ${name}  existing item`);
    } else {
      nextNumber += 1;
      const sku = `GP-${String(nextNumber).padStart(3, "0")}`;
      const created = (await Item.create({
        sku, name, categoryId: new mongoose.Types.ObjectId(CATEGORY_ID), unit: "box",
        salePrice: SALE_PRICE, purchasePrice: PURCHASE_PRICE, isActive: true,
      })) as unknown as { _id: mongoose.Types.ObjectId; sku: string };
      item = { _id: created._id, sku, name } as unknown as typeof item;
      byName.set(name.toLowerCase(), item!);
      console.log(`${sku}  ${name}  NEW item`);
    }

    if (await Stock.exists({ storeId: store._id, itemId: item!._id })) {
      console.log(`    already has a stock row at ${STORE_CODE}, skipped`);
      continue;
    }
    await Stock.create({ storeId: store._id, itemId: item!._id, quantity: qty, lowStockLevel: 0 });
    await StockLedger.create({
      storeId: store._id, itemId: item!._id, type: "opening", change: qty, balanceAfter: qty,
      reason: "Opening stock (Kunkuri import)", actorEmail: "import-kunkuri-db",
    });
    added += 1;
    console.log(`    ${qty} box added at ${STORE_CODE}`);
  }

  console.log(`\nDone. ${added} items added to ${STORE_CODE}.`);
  await disconnectDb();
}

main().catch(async (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  await disconnectDb();
  process.exit(1);
});