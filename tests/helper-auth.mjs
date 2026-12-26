import assert from "node:assert/strict";
import fs from "node:fs";
const origin = process.argv[2] || "http://127.0.0.1:3137";
assert(
  ["http://127.0.0.1:3137", "https://sonora.sthaarekh.com.np"].includes(origin),
);
const post = (action, body, cookie = "") =>
  fetch(origin + "/api/" + action, {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
const job = { id: "00000000000", format: "mp3" };
assert.equal((await post("mac-ticket", job)).status, 401);
assert.equal(
  (
    await fetch("http://127.0.0.1:48931/download", {
      method: "POST",
      headers: { origin: "https://example.org" },
      body: "{}",
    })
  ).status,
  403,
);
const login = await post("login", {
  password: fs.readFileSync(0, "utf8").trim(),
});
assert.equal(login.status, 200);
const cookie = login.headers.get("set-cookie").split(";")[0];
try {
  assert.equal(
    (await post("mac-ticket", { ...job, format: "exe" }, cookie)).status,
    400,
  );
  const issue = await post("mac-ticket", job, cookie);
  assert.equal(issue.status, 200);
  const { ticket } = await issue.json();
  const claims = await Promise.all([
    post("mac-claim", { ticket }),
    post("mac-claim", { ticket }),
  ]);
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 403]);
  assert.deepEqual(await claims.find((r) => r.ok).json(), job);
  console.log(
    "Verified owner check, origin rejection, format validation and single-use tickets.",
  );
} finally {
  await post("logout", {}, cookie);
}
