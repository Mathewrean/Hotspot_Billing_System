require("dotenv").config();
const axios = require("axios");
const moment = require("moment");

const options = { timeout: 10000, maxRedirects: 0 };

function provider() {
  const env = process.env.MPESA_ENV || "sandbox";
  if (process.env.MPESA_ENABLED !== "true" || !["sandbox", "production"].includes(env)) return null;
  const { MPESA_CONSUMER_KEY: key, MPESA_CONSUMER_SECRET: secret,
    MPESA_SHORTCODE: shortCode, MPESA_PASSKEY: passKey } = process.env;
  if (!key || !secret || !shortCode || !passKey) return null;
  return { key, secret, shortCode, passKey,
    base: env === "sandbox" ? "https://sandbox.safaricom.co.ke" : "https://api.safaricom.co.ke" };
}

async function providerRequest(path, body) {
  const config = provider();
  if (!config) return null;
  try {
    const auth = Buffer.from(config.key + ":" + config.secret).toString("base64");
    const { data } = await axios.get(config.base + "/oauth/v1/generate?grant_type=client_credentials",
      { ...options, headers: { Authorization: "Basic " + auth } });
    if (typeof data?.access_token !== "string" || !data.access_token) return null;
    const Timestamp = moment().format("YYYYMMDDHHmmss");
    const Password = Buffer.from(config.shortCode + config.passKey + Timestamp).toString("base64");
    const response = await axios.post(config.base + path,
      { BusinessShortCode: config.shortCode, Password, Timestamp, ...body(config) },
      { ...options, headers: { Authorization: "Bearer " + data.access_token } });
    return response.data || null;
  } catch (_) {
    // Do not log provider payloads, credentials, customer details, or exception objects.
    return null;
  }
}

function isCheckoutId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function callbackUrl() {
  const callback = process.env.MPESA_CALLBACK_URL;
  try {
    const url = new URL(callback);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
    return url.href;
  } catch (_) { return null; }
}

async function stkPush(phone, amount, transactionId) {
  const callback = callbackUrl();
  if (!callback) return null;
  const response = await providerRequest("/mpesa/stkpush/v1/processrequest", (config) => ({
    TransactionType: "CustomerPayBillOnline",
    Amount: amount, PartyA: phone, PartyB: config.shortCode, PhoneNumber: phone,
    CallBackURL: callback, AccountReference: "WiFi Payment",
    TransactionDesc: "WiFi Payment - " + transactionId
  }));
  return String(response?.ResponseCode) === "0" && isCheckoutId(response.CheckoutRequestID)
    ? response : null;
}

async function queryStkPayment(checkoutId) {
  if (!isCheckoutId(checkoutId)) return null;
  const response = await providerRequest("/mpesa/stkpushquery/v1/query", () => ({
    CheckoutRequestID: checkoutId,
  }));
  if (response?.CheckoutRequestID !== checkoutId ||
      String(response.ResponseCode) !== "0" || String(response.ResultCode) !== "0") return null;
  return { checkoutId, amount: response.Amount };
}

module.exports = { stkPush, queryStkPayment, isCheckoutId, isPaymentConfigured: () => provider() !== null && callbackUrl() !== null };
