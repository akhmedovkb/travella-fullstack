import test from "node:test";
import assert from "node:assert/strict";
import { sumAmounts, convertAmounts, formatAmounts } from "../src/utils/tourAmounts.mjs";

test("a fixed $70 transfer stays $70 without an exchange rate", () => {
  const amounts = sumAmounts([{ amount: 70, currency: "USD" }, { amount: 0, currency: "UZS" }]);
  assert.equal(convertAmounts(amounts, "USD", 0), 70);
  assert.equal(convertAmounts(amounts, "UZS", 0), null);
  assert.equal(formatAmounts(amounts, "UZS", 0), "70 USD");
  assert.equal(convertAmounts(amounts, "UZS", 12500), 875000);
});

test("mixed tour costs require a rate and are converted only once", () => {
  const amounts = sumAmounts([{amount:70,currency:"usd"},{amount:125000},{amount:5,currency:"USD"}]);
  assert.equal(convertAmounts(amounts, "USD", 0), null);
  assert.equal(convertAmounts(amounts, "UZS", 0), null);
  assert.equal(convertAmounts(amounts, "USD", 12500), 85);
  assert.equal(convertAmounts(amounts, "UZS", 12500), 1062500);
  assert.equal(convertAmounts({EUR:10}, "USD", 12500), null);
  assert.equal(convertAmounts({UZS:200000}, "UZS", 0), 200000);
});
