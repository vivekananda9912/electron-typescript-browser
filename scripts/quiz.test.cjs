const test = require("node:test");
const assert = require("node:assert/strict");
const { createQuizClient } = require("../build/src/quiz");

test("Supabase class access follows device rules and session lifetime", async t => {
  Object.assign(process.env, {
    SUPABASE_URL: "https://kvwjpzowmqhwlehrbxwx.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_KIOSK_EMAIL: "test@example.invalid",
    SUPABASE_KIOSK_PASSWORD: "test"
  });
  let active = true, leaves = 0;
  const rules = [{ domain: "example.com", blocked: false }, { domain: "private.example.com", blocked: true }];
  t.mock.method(global, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.includes("/token?")) return Response.json({ access_token: "test", expires_in: 3600 });
    assert.equal(options.headers.Authorization, "Bearer test");
    if (url.endsWith("join_class")) return Response.json(body.p_code === "LIVE"
      ? { student_session: "session", class_code: "Math" } : { error: "Unavailable" });
    assert.equal(body.p_student, "session");
    if (url.endsWith("heartbeat")) return Response.json({ active, lease_seconds: 120 });
    if (url.endsWith("website_rules")) return Response.json(rules);
    assert.ok(url.endsWith("leave_class"));
    leaves++;
    return new Response(null, { status: 204 });
  });
  const client = createQuizClient();
  const url = "https://www.example.com";
  assert.equal(client.allows(url), false);
  assert.equal((await client.join("BAD", "Student", "1")).error, "Unavailable");
  assert.deepEqual(await client.join("LIVE", "Student", "1"), { name: "Math", sites: ["example.com"] });
  assert.equal(client.allows(url), true);
  assert.equal(client.allows("https://private.example.com"), false);
  assert.equal(client.allows("https://anotherexample.com"), false);
  rules[0].blocked = true;
  assert.deepEqual(await client.sync(), []);
  assert.equal(client.allows(url), false);
  active = false;
  assert.equal(await client.sync(), null);
  assert.equal(leaves, 1);
  active = true;
  await client.join("LIVE", "Student", "1");
  await client.leave();
  assert.equal(leaves, 2);
  assert.equal(client.allows(url), false);
});
