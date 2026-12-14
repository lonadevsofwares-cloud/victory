require("dotenv").config();


const axios = require("axios");
const crypto = require("crypto");

const BASE_URL = `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}`;

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/frappe.desk.search.search_link`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

const client = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: {
    Accept: "application/json",
    Cookie: COOKIE,
    "X-Frappe-CSRF-Token": CSRF_TOKEN,
    "X-Requested-With": "XMLHttpRequest",
    Origin: BASE_URL,
    Referer: `${BASE_URL}/app/point-of-sale`
  }
});

function getKenyaDateTime() {
  const now = new Date();

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);

  const values = Object.fromEntries(
    parts.map(part => [part.type, part.value])
  );

  return {
    posting_date: `${values.year}-${values.month}-${values.day}`,
    posting_time: `${values.hour}:${values.minute}:${values.second}`
  };
}

async function generatePOSInvoice() {
  try {
    // Verify the ERPNext session and retrieve the logged-in user.
    const userResponse = await client.get(
      "/api/method/frappe.auth.get_logged_user"
    );

    const owner = userResponse.data.message;

    const { posting_date, posting_time } =
      getKenyaDateTime();

    const invoiceName =
      `new-pos-invoice-${crypto.randomBytes(5).toString("hex")}`;

    const invoice = {
      docstatus: 0,
      doctype: "POS Invoice",
      name: invoiceName,

      __islocal: 1,
      __unsaved: 1,

      owner,
      naming_series: "ACC-PSINV-.YYYY.-",

      pos_profile: "M/T1 - Sakina",
      is_pos: 1,
      is_return: 0,

      update_billed_amount_in_sales_order: 0,
      update_billed_amount_in_delivery_note: 1,

      company: "Victory Farms Ltd",

      posting_date,
      posting_time,
      set_posting_time: 0,

      currency: "KES",
      selling_price_list: "Ecommerce Integrations - Ignore",
      price_list_currency: "KES",
      ignore_pricing_rule: 0,

      items: [],
      pricing_rules: [],
      packed_items: [],
      timesheets: [],

      total_billing_amount: 0,
      taxes: [],

      redeem_loyalty_points: 0,
      apply_discount_on: "Grand Total",

      allocate_advances_automatically: 0,
      advances: [],
      payment_schedule: [],
      payments: [],

      write_off_outstanding_amount_automatically: 0,

      letter_head: "Standard",
      group_same_items: 0,
      customer_group: "Walk-In (Direct consumer)",

      is_discounted: 0,
      status: "Draft",
      party_account_currency: "KES",
      is_opening: "No",

      sales_team: [],
      __run_link_triggers: 1
    };

    console.log("Generated POS Invoice:");
    console.log(JSON.stringify(invoice, null, 2));

    return invoice;

  } catch (error) {
    console.error("Invoice generation failed:");

    if (error.response) {
      console.error("Status:", error.response.status);
      console.error("Response:", error.response.data);
    } else {
      console.error(error.message);
    }
  }
}

generatePOSInvoice();
