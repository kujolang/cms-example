import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  operations,
  controls,
  command,
  localInstant,
  publicAuditPath,
} from "../lib/live-plugins.ts";
import { execute, projectLive, trustedOrigin } from "../lib/live-server.ts";
const catalog = JSON.parse(
  readFileSync(new URL("../lib/plugin-defaults.json", import.meta.url)),
);
assert.equal(Object.keys(operations).length, 50);
assert.deepEqual(Object.keys(catalog).sort(), Object.keys(operations).sort());
for (const [key, ops] of Object.entries(operations))
  test(key + " has a closed management contract", () => {
    assert.ok(ops.length);
    for (const [i, op] of ops.entries()) {
      const input = Object.fromEntries(
        controls(op).map(({ key, type }) => [
          key,
          type === "controls"
            ? JSON.stringify([
                { key: "email", type: "email", label: "Email", required: true },
              ])
            : type === "file"
              ? "{}"
              : type === "number"
                ? "1"
                : type === "datetime"
                  ? "2026-12-16T17:00:00.000Z"
                  : type.includes(",")
                    ? type.split(",")[0]
                    : "example",
        ]),
      );
      const action = command(key, i, input);
      assert.match(
        action.path,
        /^(?:\/v1\/|\/popup\/|cms:|host:|link:\/|audit:)/,
      );
      assert.ok(!action.path.includes(":record"));
      assert.ok(["GET", "POST", "PATCH"].includes(action.method));
      assert.throws(() =>
        command(key, i, { ...input, origin: "https://example.test" }),
      );
      if (Object.hasOwn(input, "record"))
        assert.throws(() => command(key, i, { ...input, record: "../people" }));
      for (const field of controls(op)) {
        if (field.type !== "optional")
          assert.throws(() => command(key, i, { ...input, [field.key]: "" }));
      }
    }
  });
test("data boundaries exclude secrets, unbounded pages, private origins and cross-origin operations", async () => {
  const result = projectLive({
    token: "redacted",
    service_url: "https://private.example",
    items: Array(70).fill({
      id: 2,
      password: "redacted",
      name: "cms_session_example",
    }),
  });
  assert.equal(result.items.length, 50);
  assert.deepEqual(result.items[0], { id: 2 });
  assert.equal(Object.keys(result).length, 1);
  for (const host of [
    "file:///tmp",
    "http://external.example",
    "https://x.example/a",
    "https://user@x.example",
    "https://x.example?next=evil",
  ])
    assert.throws(() => trustedOrigin(host));
  assert.equal(trustedOrigin("http://127.0.0.1:4000"), "http://127.0.0.1:4000");
  assert.throws(() => command("__proto__", 0, {}));
  assert.throws(() => command("crm", 100, {}));
  for (const headers of [
    {},
    { origin: "https://other.example", "x-studio-operation": "1" },
    { origin: "https://studio.example" },
  ])
    assert.equal(
      (
        await execute(
          new Request("https://studio.example/api/cms/plugin-operations", {
            method: "POST",
            headers,
          }),
        )
      ).status,
      403,
    );
});
test("reviewed changes preserve their concurrency tokens", () => {
  assert.deepEqual(
    command("comments", 1, {
      record: "comment-id",
      version: "2",
      state: "approved",
    }),
    {
      method: "POST",
      path: "/v1/moderation/comment-id",
      body: { version: 2, state: "approved" },
    },
  );
  assert.equal(
    command("newsletter", 1, {
      subject: "001",
      body: "Test message",
      segment: "all",
    }).body.subject,
    "001",
  );
  assert.throws(() =>
    command("forms_builder", 1, {
      key: "apply",
      label: "Application",
      fields: "[]",
      revision: "0",
      published: "yes",
    }),
  );
});

test("schedules preserve the browser instant and reject nonexistent local times", () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = "America/Detroit";
    const at = localInstant("2026-12-16T17:00");
    assert.equal(at, "2026-12-16T22:00:00.000Z");
    assert.throws(() => localInstant("2026-03-08T02:30"));
    process.env.TZ = "UTC";
    assert.deepEqual(command("newsletter", 3, { record: "demo", at }).body, {
      at,
    });
    assert.throws(() =>
      command("newsletter", 3, { record: "demo", at: "2026-12-16T17:00" }),
    );
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});
test("operators can distinguish queued, accepted, delivered and bounced mail and trace outstanding payments", () => {
  const metrics = {
    queued: 4,
    processed: 3,
    deliveries: { accepted: 3, pending: 1 },
    provider_outcomes: { delivered: 2, bounced: 1 },
    paid: 2,
    undelivered: 1,
    pending_refunds: 1,
    incomplete: 2,
  };
  assert.deepEqual(projectLive({ ...metrics, token: "omitted" }), metrics);
  assert.deepEqual(command("payments", 3, { request_id: "refund-18" }).body, {
    request_id: "refund-18",
  });
});
test("editorial review retains evidence and questions without exposing private email", () => {
  const report = {
    review_required: true,
    citations: [{ id: 1, quote: "The doors open at nine." }],
    open_questions: ["Which day?"],
  };
  assert.deepEqual(
    projectLive({ ...report, email: "person@example.org" }),
    report,
  );
});

test("the public page check stays on the selected site", () => {
  for (const path of ["/", "/articles", "/pages/about"])
    assert.equal(publicAuditPath(path), path);
  for (const path of [
    "//elsewhere",
    "/cms",
    "/pages/../cms",
    "https://example.org/",
  ])
    assert.throws(() => publicAuditPath(path));
  assert.ok(projectLive({ proposal: "a".repeat(501) }).proposal.endsWith("…"));
});
