require("dotenv").config();


const axios = require("axios");

// =====================================================
// API CONFIGURATION
// =====================================================

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/erpnext.accounts.doctype.pos_invoice.pos_invoice.get_stock_availability`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

// =====================================================
// DEFAULT SETTINGS
// =====================================================

const SETTINGS = {
  itemCode: "Size 2 Gutted Fish",

  warehouse: "M/T1 Majengo-Sakina Branch - VFL",

  timeout: 30000
};



// =====================================================
// FETCH STOCK AVAILABILITY
// =====================================================

async function fetchStockAvailability(
  itemCode = SETTINGS.itemCode,
  warehouse = SETTINGS.warehouse
) {
  try {
    // Validate inputs
    if (!itemCode || typeof itemCode !== "string") {
      throw new Error("Valid item code is required.");
    }

    if (!warehouse || typeof warehouse !== "string") {
      throw new Error("Valid warehouse is required.");
    }

    // POST payload
    const payload = new URLSearchParams({
      item_code: itemCode,
      warehouse: warehouse
    });

    // Axios request
    const response = await axios.post(
      API_URL,
      payload,
      {
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Cookie: COOKIE,
          Origin: `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}`,
          Referer: `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/app/point-of-sale`,
          "X-Frappe-CSRF-Token": CSRF_TOKEN,
          "X-Requested-With": "XMLHttpRequest"
        },

        timeout: SETTINGS.timeout
      }
    );

    // Extract response
    const result = response.data;

    console.log("\n================================");
    console.log("       STOCK AVAILABILITY");
    console.log("================================");

    console.log("Item Code:", itemCode);
    console.log("Warehouse:", warehouse);

    console.log("\nAPI Response:");

    console.dir(result, {
      depth: null,
      colors: true
    });

    console.log("================================\n");

    return {
      success: true,
      itemCode,
      warehouse,
      data: result.message
    };

  } catch (error) {
    console.error("\nSTOCK AVAILABILITY ERROR");

    if (error.response) {
      console.error("HTTP Status:", error.response.status);

      console.error(
        "API Response:",
        error.response.data
      );
    } else {
      console.error("Message:", error.message);
    }

    return {
      success: false,
      error: error.message,
      status: error.response?.status || null
    };
  }
}

// =====================================================
// EXPORT FUNCTION
// =====================================================

module.exports = {
  fetchStockAvailability
};

// =====================================================
// EXAMPLE USAGE
// =====================================================

async function main() {

  const result = await fetchStockAvailability(
    "Size 2 Gutted Fish",
    "M/T1 Majengo-Sakina Branch - VFL"
  );

  if (result.success) {
    console.log("Stock request completed successfully.");
    console.log("Returned data:", result.data);
  }
}

// Run directly
if (require.main === module) {
  main();
}
