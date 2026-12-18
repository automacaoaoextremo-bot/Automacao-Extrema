import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingOrder, positiveOrder, serviceOrder, communicationOrder, isArchived, arrivalWindowForDate } from "../src/lib/organizacao-em-harmonia/tucxa-ag39-order.ts";
test("booking order uses canonical number and legacy fallback", () => {
  assert.equal(bookingOrder({order: "7", confirmed_order: 3}), 7);
  assert.equal(bookingOrder({order: 0, confirmed_order: "4"}), 4);
  for (const invalid of [null, true, "", -1, 1.5, "1e3", [], {}]) assert.equal(positiveOrder(invalid), null);
});
test("booking order is independent of actual arrival", () => {
  assert.equal(serviceOrder("booking", {order: 3, arrivalOrder: null}), 3);
  assert.equal(serviceOrder("arrival", {order: 3, arrivalOrder: null}), null);
  assert.equal(serviceOrder("arrival", {order: 3, arrivalOrder: 7}), 7);
  assert.equal(communicationOrder("arrival", 5), null);
  assert.equal(communicationOrder("booking", 5), 5);
});
test("archive marker is distinct from ordinary cancellation", () => {
  assert.equal(isArchived({status: "cancelado"}), false);
  assert.equal(isArchived({ag38Exclusion: {at: "2026-12-18"}}), true);
});
test("2027 uses the agreed arrival deadline, 2026 retains configuration", () => {
  assert.equal(arrivalWindowForDate("2026-12-15", "18:00–19:20"), "18:00–19:20");
  assert.equal(arrivalWindowForDate("2027-01-04"), "18:30–19:10");
});
