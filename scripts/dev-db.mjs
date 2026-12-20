import pg from "pg";
import { readFileSync } from "node:fs";
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
if (!(await client.query(`SELECT to_regclass('"Entry"') AS name`)).rows[0].name)
  await client.query(
    readFileSync("prisma/migrations/001/migration.sql", "utf8"),
  );
await client.end();
