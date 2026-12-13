import { connectDb, disconnectDb } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/password.js";
import { User } from "../src/models/User.js";
import "../src/models/index.js";

const BLOCKED = new Set(["12345678", "123456789012", "password"]);

async function main() {
  const email = (process.env.SUPERADMIN_EMAIL ?? "").trim().toLowerCase();
  const name = (process.env.SUPERADMIN_NAME ?? "Super Admin").trim();
  const password = process.env.SUPERADMIN_INITIAL_PASSWORD ?? "";

  if (!email) throw new Error("Set SUPERADMIN_EMAIL in .env");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`SUPERADMIN_INITIAL_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (BLOCKED.has(password)) throw new Error("SUPERADMIN_INITIAL_PASSWORD is too common. Choose a stronger one.");

  await connectDb(env.MONGODB_URI, env.MONGODB_DB);
  if (await User.exists({ role: "superadmin" })) {
    console.log("A superadmin already exists. Nothing changed.");
  } else {
    await User.create({ email, name, role: "superadmin", storeId: null, passwordHash: await hashPassword(password), mustChangePassword: true });
    console.log(`Created superadmin ${email}. Sign in and change the password.`);
  }
  await disconnectDb();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
