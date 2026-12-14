require("dotenv").config();


"use strict";

/**
 * VICTORY FARMS - ERPNext POS INVOICE CREATOR
 *
 * Install:
 *   npm install axios
 *
 * Creates a DRAFT POS Invoice.
 * Does not submit the invoice or record a payment.
 */

const axios = require("axios");
const crypto = require("crypto");
const readline = require("readline/promises");
const { stdin: input, stdout: output } = require("process");

// =====================================================
// 1. CONFIGURATION
// =====================================================

const BASE_URL = `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}`;

const CONFIG = {
  posProfile: "M/T1 - Sakina",
  company: "Victory Farms Ltd",
  priceList: "MSA",

  warehouse: "M/T1 Majengo-Sakina Branch - VFL",

  costCenter:
    "410005 - Mombasa Region M/T1 Majengo Sakina - VFL",

  customerGroups: [
    "Distributor",
    "Hotels & Restaurants",
    "Walk-In (Direct consumer)",
    "Market Women",
    "Reward 1",
    "Reward 2",
    "Nov Promo Redeemed",
  ],

  // Payment modes copied from your reference invoice.
  // Both remain zero because this script creates an unpaid draft.

  payments: [
    {
      mode_of_payment: "Mpesa Majengo-Sakina",
      account: "Mpesa-Mpesa - Majengo Sakina - VFL",
      type: "Phone",
      default: 1,
    },
    {
      mode_of_payment:
        "510008.85 - Mpesa-C2B Majengo Sakina - VFL",
      account:
        "510008.85 - Mpesa-C2B Majengo Sakina - VFL",
      type: "Bank",
      default: 0,
    },
  ],

  tax: {
    itemTaxTemplate: "VAT Zero Rated",
    accountHead: "740001 - VAT Control Account - VFL",
    description: "740001 - VAT Control Account",
    rate: 0,
    costCenter: "Main - VFL",
    accountCurrency: "KES",
  },

  accounts: {
    income: "100001 - Sales Income - VFL",
    expense: "120004 - Cost of Goods Sold - VFL",
    receivable: "520001 - Trade Receivables - VFL",
    changeAccount: "600017 - Customer Advances - VFL",
    writeOffAccount: "5218 - Write Off - VFL",
    writeOffCostCenter: "Main - VFL",
  },

  customPosTerritory: "Majengo Sakina Branch",
  letterHead: "Standard",
  timeout: 30000,
};

// =====================================================
// 2. AUTHENTICATION
// =====================================================

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

const ERP_USER =
  process.env.ERP_USER ||
  "sakina-sales@victoryfarmskenya.com";

if (!COOKIE || !CSRF_TOKEN) {
  throw new Error(
    "Missing credentials. Set ERP_COOKIE and ERP_CSRF_TOKEN first."
  );
}

const client = axios.create({
  baseURL: BASE_URL,
  timeout: CONFIG.timeout,

  headers: {
    Accept: "application/json",
    Cookie: COOKIE,
    "X-Frappe-CSRF-Token": CSRF_TOKEN,
    "X-Requested-With": "XMLHttpRequest",
    Origin: BASE_URL,
    Referer: `${BASE_URL}/app/point-of-sale`,
  },
});

// =====================================================
// 3. GENERAL HELPERS
// =====================================================

function newName(prefix) {
  return `new-${prefix}-${crypto
    .randomBytes(5)
    .toString("hex")}`;
}

function money(value) {
  return Math.round(
    (Number(value) + Number.EPSILON) * 100
  ) / 100;
}

function kenyaDateTime() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const p = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return {
    posting_date: `${p.year}-${p.month}-${p.day}`,
    posting_time:
      `${p.hour}:${p.minute}:${p.second}`,
  };
}

async function postMethod(method, data) {
  const form = new URLSearchParams();

  for (const [key, value] of Object.entries(data)) {
    form.append(
      key,
      typeof value === "string"
        ? value
        : JSON.stringify(value)
    );
  }

  const response = await client.post(
    `/api/method/${method}`,
    form,
    {
      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded; charset=UTF-8",
      },
    }
  );

  return response.data.message;
}

async function getResource(doctype, name) {
  const response = await client.get(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`
  );

  return response.data.data;
}

// =====================================================
// 4. CUSTOMER SEARCH
// =====================================================

async function findCustomer(phone) {
  const filters = {
    customer_group: [
      "in",
      CONFIG.customerGroups,
    ],
  };

  const result = await postMethod(
    "frappe.desk.search.search_link",
    {
      txt: phone,
      doctype: "Customer",
      reference_doctype: "",
      page_length: "10",
      filters: JSON.stringify(filters),
    }
  );

  if (!Array.isArray(result) || result.length === 0) {
    throw new Error(
      `No customer found for phone: ${phone}`
    );
  }

  if (result.length > 1) {
    console.log("\nMultiple customers found:");

    console.table(
      result.map((customer) => ({
        customer: customer.description,
        id: customer.value,
      }))
    );

    throw new Error(
      "Multiple customers matched. Use a more specific phone number."
    );
  }

  const customer = await getResource(
    "Customer",
    result[0].value
  );

  console.log("\nCustomer:", customer.customer_name);
  console.log("Customer ID:", customer.name);

  return customer;
}

// =====================================================
// 5. POS ITEM SEARCH
// =====================================================

async function findItem(itemCode) {
  const result = await postMethod(
    "erpnext.selling.page.point_of_sale.point_of_sale.get_items",
    {
      start: "0",
      page_length: "100",
      price_list: CONFIG.priceList,
      item_group: "All Item Groups",
      search_term: itemCode,
      pos_profile: CONFIG.posProfile,
    }
  );

  const items = result?.items || [];

  const item = items.find(
    (entry) => entry.item_code === itemCode
  );

  if (!item) {
    throw new Error(
      `Item not found in POS: ${itemCode}`
    );
  }

  return item;
}

// =====================================================
// 6. STOCK AVAILABILITY
// =====================================================

async function checkStock(itemCode) {
  const result = await postMethod(
    "erpnext.accounts.doctype.pos_invoice.pos_invoice.get_stock_availability",
    {
      item_code: itemCode,
      warehouse: CONFIG.warehouse,
    }
  );

  const availableQty = Array.isArray(result)
    ? Number(result[0])
    : Number(
        result?.actual_qty ??
        result?.available_qty ??
        0
      );

  if (!Number.isFinite(availableQty)) {
    throw new Error(
      `Could not retrieve stock for ${itemCode}`
    );
  }

  return availableQty;
}

// =====================================================
// 7. ITEM MASTER AND COMPANY DEFAULTS
// =====================================================

async function getItemMaster(itemCode) {
  return getResource("Item", itemCode);
}

function getCompanyDefaults(item, company) {
  return (
    item.item_defaults?.find(
      (row) => row.company === company
    ) || {}
  );
}

function getItemTaxTemplate(item, company) {
  const row = item.taxes?.find(
    (tax) => tax.company === company
  );

  return (
    row?.item_tax_template ||
    CONFIG.tax.itemTaxTemplate
  );
}

// =====================================================
// 8. BUILD INVOICE ITEMS
// =====================================================

async function buildInvoiceItems(
  requestedItems,
  invoiceName,
  postingDate
) {
  const rows = [];

  for (let index = 0; index < requestedItems.length; index++) {
    const { itemCode, qty } = requestedItems[index];

    const [posItem, itemMaster, availableQty] =
      await Promise.all([
        findItem(itemCode),
        getItemMaster(itemCode),
        checkStock(itemCode),
      ]);

    if (qty > availableQty) {
      throw new Error(
        `Insufficient stock for ${itemCode}. ` +
        `Available: ${availableQty}, requested: ${qty}`
      );
    }

    const rate = Number(
      posItem.price_list_rate ??
      posItem.rate ??
      0
    );

    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error(
        `Invalid selling price for ${itemCode}`
      );
    }

    const defaults = getCompanyDefaults(
      itemMaster,
      CONFIG.company
    );

    const amount = money(rate * qty);
    const weightPerUnit = Number(
      itemMaster.weight_per_unit || 0
    );

    const rowName = newName("pos-invoice-item");

    const row = {
      docstatus: 0,
      doctype: "POS Invoice Item",
      name: rowName,

      __islocal: 1,
      __unsaved: 1,

      owner: ERP_USER,
      has_item_scanned: 0,

      item_code: itemCode,
      item_name:
        posItem.item_name ||
        itemMaster.item_name ||
        itemCode,

      description:
        posItem.description ||
        itemMaster.description ||
        itemCode,

      image:
        posItem.item_image ||
        itemMaster.image ||
        null,

      stock_uom:
        posItem.stock_uom ||
        itemMaster.stock_uom,

      uom:
        posItem.uom ||
        posItem.stock_uom ||
        itemMaster.stock_uom,

      conversion_factor: 1,

      qty,
      rate,
      price_list_rate: rate,
      base_price_list_rate: rate,
      base_rate: rate,

      amount,
      base_amount: amount,
      net_rate: rate,
      net_amount: amount,
      base_net_rate: rate,
      base_net_amount: amount,

      discount_percentage: 0,
      discount_amount: 0,

      warehouse: CONFIG.warehouse,
      actual_qty: availableQty,
      stock_qty: qty,

      weight_per_unit: weightPerUnit,
      weight_uom: itemMaster.weight_uom || "",
      total_weight: weightPerUnit * qty,

      income_account:
        defaults.income_account ||
        CONFIG.accounts.income,

      expense_account:
        defaults.expense_account ||
        CONFIG.accounts.expense,

      cost_center:
        defaults.cost_center ||
        CONFIG.costCenter,

      item_tax_template: getItemTaxTemplate(
        itemMaster,
        CONFIG.company
      ),

      item_tax_rate: JSON.stringify({
        [CONFIG.tax.accountHead]: CONFIG.tax.rate,
      }),

      item_group:
        itemMaster.item_group ||
        posItem.item_group ||
        "",

      brand: itemMaster.brand || null,

      batch_no: "",
      barcode: posItem.barcode || null,

      is_free_item: 0,
      grant_commission: 1,
      delivered_by_supplier: 0,
      is_fixed_asset: 0,
      enable_deferred_revenue: 0,
      use_serial_batch_fields: 1,
      allow_zero_valuation_rate: 0,

      update_stock: 0,
      has_serial_no: itemMaster.has_serial_no || 0,
      has_batch_no: itemMaster.has_batch_no || 0,

      transaction_date: postingDate,

      pricing_rules: "",
      margin_type: "",
      mapped_additional_discount_amount: 0,
      distributed_discount_amount: 0,
      margin_rate_or_amount: 0,
      rate_with_margin: rate,
      base_rate_with_margin: rate,
      stock_uom_rate: rate,

      custom_no_of_pieces: 0,

      parent: invoiceName,
      parentfield: "items",
      parenttype: "POS Invoice",
      idx: index + 1,

      child_docname: rowName,
    };

    rows.push(row);

    console.log(
      `Added ${itemCode}: ${qty} ${row.uom} ` +
      `@ KES ${rate} = KES ${amount}`
    );

    console.log(
      `  Available stock: ${availableQty} ${row.stock_uom}`
    );
  }

  return rows;
}

// =====================================================
// 9. BUILD TAX ROW
// =====================================================

function buildTaxes(invoiceName, items, total) {
  const itemWiseTaxDetail = {};

  for (const item of items) {
    itemWiseTaxDetail[item.item_code] = [
      CONFIG.tax.rate,
      0,
    ];
  }

  return [
    {
      docstatus: 0,
      doctype: "Sales Taxes and Charges",
      name: newName("sales-taxes-and-charges"),

      __islocal: 1,
      __unsaved: 1,

      owner: ERP_USER,

      charge_type: "On Net Total",
      included_in_print_rate: 0,
      included_in_paid_amount: 0,
      dont_recompute_tax: 0,

      account_head: CONFIG.tax.accountHead,
      description: CONFIG.tax.description,
      rate: CONFIG.tax.rate,

      account_currency: CONFIG.tax.accountCurrency,
      cost_center: CONFIG.tax.costCenter,
      pos_profile: CONFIG.posProfile,

      item_wise_tax_detail:
        JSON.stringify(itemWiseTaxDetail),

      net_amount: total,
      base_net_amount: total,

      tax_amount: 0,
      base_tax_amount: 0,

      tax_amount_after_discount_amount: 0,
      base_tax_amount_after_discount_amount: 0,

      total,
      base_total: total,

      parent: invoiceName,
      parentfield: "taxes",
      parenttype: "POS Invoice",
      idx: 1,
    },
  ];
}

// =====================================================
// 10. BUILD PAYMENT ROWS
// =====================================================

function buildPayments(invoiceName) {
  if (!CONFIG.payments.length) {
    throw new Error(
      "No payment modes configured."
    );
  }

  return CONFIG.payments.map((payment, index) => ({
    docstatus: 0,
    doctype: "Sales Invoice Payment",
    name: newName("sales-invoice-payment"),

    __islocal: 1,
    __unsaved: 1,

    idx: index + 1,
    default: payment.default,

    mode_of_payment: payment.mode_of_payment,

    // Zero because this invoice is unpaid.
    amount: 0,
    base_amount: 0,

    account: payment.account,
    type: payment.type,

    parent: invoiceName,
    parentfield: "payments",
    parenttype: "POS Invoice",
  }));
}

// =====================================================
// 11. BUILD COMPLETE POS INVOICE
// =====================================================

async function buildInvoice(customer, requestedItems) {
  const {
    posting_date,
    posting_time,
  } = kenyaDateTime();

  const invoiceName = newName("pos-invoice");

  const items = await buildInvoiceItems(
    requestedItems,
    invoiceName,
    posting_date
  );

  const total = money(
    items.reduce(
      (sum, item) => sum + item.amount,
      0
    )
  );

  const totalQty = items.reduce(
    (sum, item) => sum + item.qty,
    0
  );

  const totalWeight = items.reduce(
    (sum, item) => sum + item.total_weight,
    0
  );

  const invoice = {
    docstatus: 0,
    doctype: "POS Invoice",
    name: invoiceName,

    __islocal: 1,
    __unsaved: 1,
    __run_link_triggers: 1,

    owner: ERP_USER,
    naming_series: "ACC-PSINV-.YYYY.-",

    pos_profile: CONFIG.posProfile,
    is_pos: 1,
    is_return: 0,

    update_billed_amount_in_sales_order: 0,
    update_billed_amount_in_delivery_note: 1,

    company: CONFIG.company,

    posting_date,
    posting_time,
    set_posting_time: 0,

    currency: "KES",
    selling_price_list: CONFIG.priceList,
    price_list_currency: "KES",

    ignore_pricing_rule: 0,
    conversion_rate: 1,
    plc_conversion_rate: 1,

    customer: customer.name,
    customer_name: customer.customer_name,
    customer_group: customer.customer_group,
    territory: customer.territory || "",

    contact_mobile:
      customer.mobile_no ||
      customer.phone ||
      "",

    items,

    pricing_rules: [],
    packed_items: [],
    timesheets: [],

    taxes: buildTaxes(
      invoiceName,
      items,
      total
    ),

    payments: buildPayments(invoiceName),

    total_billing_amount: 0,

    redeem_loyalty_points: 0,
    loyalty_points: 0,
    loyalty_amount: 0,

    apply_discount_on: "Grand Total",

    allocate_advances_automatically: 0,
    advances: [],
    payment_schedule: [],

    total_qty: total,
    total_net_weight: totalWeight,

    total: total,
    net_total: total,
    base_total: total,
    base_net_total: total,

    total_taxes_and_charges: 0,
    base_total_taxes_and_charges: 0,

    grand_total: total,
    base_grand_total: total,

    rounded_total: total,
    base_rounded_total: total,

    rounding_adjustment: 0,
    base_rounding_adjustment: 0,

    outstanding_amount: total,
    paid_amount: 0,
    base_paid_amount: 0,

    total_advance: 0,
    change_amount: 0,
    base_change_amount: 0,

    account_for_change_amount:
      CONFIG.accounts.changeAccount,

    write_off_outstanding_amount_automatically: 0,
    write_off_amount: 0,
    base_write_off_amount: 0,

    write_off_account:
      CONFIG.accounts.writeOffAccount,

    write_off_cost_center:
      CONFIG.accounts.writeOffCostCenter,

    debit_to: CONFIG.accounts.receivable,

    letter_head: CONFIG.letterHead,
    group_same_items: 0,

    is_discounted: 0,
    status: "Draft",

    party_account_currency: "KES",
    is_opening: "No",

    sales_team: [],

    set_warehouse: CONFIG.warehouse,
    cost_center: CONFIG.costCenter,

    idx: 0,
    sms_sent: 0,

    custom_is_credit_sale: 0,
    custom_pos_territory:
      CONFIG.customPosTerritory,

    discount_amount: 0,
    base_discount_amount: 0,
    additional_discount_percentage: 0,

    amount_eligible_for_commission: 0,
    commission_rate: 0,
    total_commission: 0,

    taxes_and_charges: "",

    campaign: null,
    due_date: posting_date,
  };

  // Correct total quantity independently of the monetary total.
  invoice.total_qty = totalQty;

  return invoice;
}

// =====================================================
// 12. SAVE DRAFT IN ERPNext
// =====================================================

async function saveInvoice(invoice) {
  const form = new URLSearchParams();

  form.append("doc", JSON.stringify(invoice));
  form.append("action", "Save");

  const response = await client.post(
    "/api/method/frappe.desk.form.save.savedocs",
    form,
    {
      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded; charset=UTF-8",
      },
    }
  );

  return response.data;
}

// =====================================================
// 13. INPUT VALIDATION
// =====================================================

function parseItems(inputText) {
  const items = inputText
    .split(",")
    .map((entry) => {
      const separator = entry.lastIndexOf(":");

      if (separator < 1) {
        return {
          itemCode: "",
          qty: NaN,
        };
      }

      return {
        itemCode: entry
          .slice(0, separator)
          .trim(),

        qty: Number(
          entry.slice(separator + 1).trim()
        ),
      };
    });

  if (
    items.length === 0 ||
    items.some(
      (item) =>
        !item.itemCode ||
        !Number.isFinite(item.qty) ||
        item.qty <= 0
    )
  ) {
    throw new Error(
      "Invalid item format. Example: Size 2 Gutted Fish:0.3"
    );
  }

  const codes = items.map(
    (item) => item.itemCode
  );

  if (new Set(codes).size !== codes.length) {
    throw new Error(
      "Duplicate item codes detected. Combine their quantities."
    );
  }

  return items;
}

// =====================================================
// 14. MAIN PROGRAM
// =====================================================

async function main() {
  const rl = readline.createInterface({
    input,
    output,
  });

  try {
    console.log("\n======================================");
    console.log("     VICTORY FARMS POS INVOICE");
    console.log("======================================");

    const phone = (
      await rl.question(
        "\nCustomer phone number: "
      )
    ).trim();

    if (!phone) {
      throw new Error(
        "Customer phone number is required."
      );
    }

    const itemsInput = await rl.question(
      "\nItems (ITEM-CODE:QTY, ITEM-CODE:QTY): "
    );

    const requestedItems = parseItems(itemsInput);

    console.log("\nSearching customer...");

    const customer = await findCustomer(phone);

    console.log("\nBuilding invoice...");

    const invoice = await buildInvoice(
      customer,
      requestedItems
    );

    console.log("\n======================================");
    console.log("           INVOICE PREVIEW");
    console.log("======================================");

    console.log(
      "Customer:",
      invoice.customer_name
    );

    console.log(
      "Customer ID:",
      invoice.customer
    );

    console.log(
      "Invoice:",
      invoice.name
    );

    console.log(
      "POS Profile:",
      invoice.pos_profile
    );

    console.log(
      "Warehouse:",
      invoice.set_warehouse
    );

    console.log(
      "Total quantity:",
      invoice.total_qty
    );

    console.log(
      "Grand total:",
      `KES ${invoice.grand_total}`
    );

    console.log(
      "Paid amount:",
      `KES ${invoice.paid_amount}`
    );

    console.log(
      "Outstanding:",
      `KES ${invoice.outstanding_amount}`
    );

    console.log(
      "Payment rows:",
      invoice.payments.length
    );

    console.log(
      "Tax rows:",
      invoice.taxes.length
    );

    console.log("\nItems:");

    console.table(
      invoice.items.map((item) => ({
        item: item.item_code,
        quantity: item.qty,
        uom: item.uom,
        rate: item.rate,
        amount: item.amount,
        available: item.actual_qty,
      }))
    );

    const confirmation = (
      await rl.question(
        "\nSave this invoice as a DRAFT? (yes/no): "
      )
    )
      .trim()
      .toLowerCase();

    if (confirmation !== "yes") {
      console.log("\nCancelled. No invoice saved.");
      return;
    }

    console.log("\nSaving invoice to ERPNext...");

    const result = await saveInvoice(invoice);

    console.log("\n======================================");
    console.log("           ERPNext RESPONSE");
    console.log("======================================");

    console.dir(result, {
      depth: null,
    });

    const savedDoc =
      result?.docs?.[0] ||
      result?.doc ||
      result?.message;

    if (savedDoc?.name) {
      console.log(
        "\nSaved invoice:",
        savedDoc.name
      );
    }

    console.log(
      "\nSave request completed. Verify the document in ERPNext."
    );

    console.log(
      "The invoice was not submitted or marked as paid."
    );
  } catch (error) {
    console.error("\nPOS INVOICE FAILED:");

    console.error(
      "Message:",
      error.response?.data?.exception ||
      error.response?.data?._server_messages ||
      error.response?.data?.message ||
      error.message
    );

    if (error.response) {
      console.error(
        "\nHTTP Status:",
        error.response.status
      );

      console.dir(
        error.response.data,
        { depth: null }
      );
    }
  } finally {
    rl.close();
  }
}

main();
