import test from "node:test";
import assert from "node:assert/strict";
import { studioDate } from "../lib/studio-date.ts";
test("Studio dates agree for Kujo timestamps, milliseconds and ISO strings", () => {
  for (const value of [
    1797444409,
    "1797444409.0",
    1797444409000,
    "1797444409000",
    new Date(1797444409000).toISOString(),
  ]) {
    assert.equal(studioDate(value), "Dec 16, 2026");
    assert.equal(studioDate(value, true), "Dec 16, 2026 · 18:06:49 UTC");
  }
  for (const value of ["", null, "invalid", false, Infinity, "1e999"])
    assert.equal(studioDate(value), "—");
  assert.equal(studioDate("2026-12-15T22:00:00-05:00"), "Dec 16, 2026");
  assert.equal(studioDate(0), "Jan 1, 1970");
});
