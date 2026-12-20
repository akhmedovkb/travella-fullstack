// Keep each tariff in its quoted currency until the customer selects a display currency.
export function sumAmounts(rows) {
  const amounts = {};
  for (const { amount, currency } of rows) {
    const value = Number(amount);
    if (!Number.isFinite(value) || !value) continue;
    const code = String(currency || "UZS").trim().toUpperCase();
    amounts[code] = (amounts[code] || 0) + value;
  }
  return amounts;
}

export function convertAmounts(amounts, target, usdRate) {
  let total = 0;
  for (const [currency, amount] of Object.entries(amounts)) {
    if (currency === target) total += amount;
    else if (!(Number.isFinite(usdRate) && usdRate > 0)) return null;
    else if (currency === "USD" && target === "UZS") total += amount * usdRate;
    else if (currency === "UZS" && target === "USD") total += amount / usdRate;
    else return null;
  }
  return total;
}

export function formatAmounts(amounts, target, usdRate) {
  const value = convertAmounts(amounts, target, usdRate);
  const format = (number, code) => number.toLocaleString(code === "USD" ? "en-US" : "ru-RU",
    { maximumFractionDigits: 2 }) + " " + code;
  return value === null
    ? Object.entries(amounts).map(([code, amount]) => format(amount, code)).join(" + ")
    : format(value, target);
}
