const advertisedMbps = Object.freeze({ 10: 2, 15: 3, 20: 4, 30: 5 });
const packages = Object.freeze({ 10: 1, 15: 4, 20: 12, 30: 24 });

function amountInKes(value) {
  if (typeof value !== "number" &&
      (typeof value !== "string" || !/^\d{1,8}(?:\.0{1,2})?$/.test(value))) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function packageHours(amount) {
  return Object.hasOwn(packages, amount) ? packages[amount] : null;
}

function normalizeMac(value) {
  if (typeof value !== "string") return null;
  const mac = value.toUpperCase().replace(/-/g, ":");
  if (!/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) ||
      mac === "00:00:00:00:00:00" || (parseInt(mac.slice(0, 2), 16) & 1)) return null;
  return mac;
}

module.exports = { advertisedMbps, amountInKes, packageHours, normalizeMac };
