import { sql } from "drizzle-orm";
import { getDb } from "../db.js";
import { financeStagingOrigin } from "../finance/posting.js";

async function setup() {
  if (process.env.APP_BASE_URL?.trim() !== financeStagingOrigin ||
      !process.env.DATABASE_URL || process.env.DATABASE_URL !== process.env.JAWSDB_URL) {
    throw new Error("Schrool staging database configuration required.");
  }
  const db = await getDb();
  await db.execute(sql`CREATE TABLE IF NOT EXISTS finance_journal (
    source VARCHAR(191) NOT NULL PRIMARY KEY,
    entry_json LONGTEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS tutor_earning_sources (
    booking_id INT NOT NULL PRIMARY KEY,
    tutor_id INT NOT NULL,
    basis VARCHAR(20) NOT NULL,
    effective_date VARCHAR(10) NOT NULL,
    evidence VARCHAR(191) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);
  const [tables] = await db.execute(sql`SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('finance_journal','tutor_earning_sources')`);
  const rows = tables as Array<{ ENGINE: string }>;
  if (rows.length !== 2 || rows.some(row => row.ENGINE.toLowerCase() !== "innodb")) {
    throw new Error("Both finance tables must use InnoDB.");
  }
  console.log("Staging finance journal and tutor earning source tables ready.");
}

setup().then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
