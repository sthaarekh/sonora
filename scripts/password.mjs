import { hash } from "@node-rs/argon2";
import { readFileSync, writeFileSync } from "node:fs";
const pass = readFileSync(0, "utf8").replace(/\r?\n$/, "");
if (pass.length < 12 || pass.length > 512)
  throw Error("Use 12–512 characters.");
const encoded = Buffer.from(
  await hash(pass, { memoryCost: 65536, timeCost: 3, algorithm: 2 }),
).toString("base64");
const env = readFileSync(".env", "utf8").replace(/^OWNER_HASH=.*\n?/gm, "");
writeFileSync(".env", env.trimEnd() + "\nOWNER_HASH=" + encoded + "\n", {
  mode: 0o600,
});
console.log(
  "Updated .env. Restart the web server and revoke old sessions if rotating.",
);
