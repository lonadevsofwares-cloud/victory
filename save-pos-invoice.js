require("dotenv").config();


const axios = require("axios");

// =====================================================
// API CONFIGURATION
// =====================================================

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/frappe.desk.form.save.savedocs`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

// =====================================================
// SAVE POS INVOICE
// =====================================================

async function savePOSInvoice(invoice) {
  try {
    if (!invoice || typeof invoice !== "object") {
      throw new Error("Invoice document is required.");
    }

    if (invoice.doctype !== "POS Invoice") {
      throw new Error("Document must be a POS Invoice.");
    }

    if (!invoice.customer) {
      throw new Error("Customer is required.");
    }

    if (!Array.isArray(invoice.items) || invoice.items.length === 0) {
      throw new Error("At least one invoice item is required.");
    }

    const payload = new URLSearchParams();

    payload.append("doc", JSON.stringify(invoice));
    payload.append("action", "Save");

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

        timeout: 30000
      }
    );

    const result = response.data;

    console.log("\n================================");
    console.log("       POS INVOICE SAVE");
    console.log("================================");

    console.dir(result, { depth: null });

    return {
      success: true,
      data: result.message || result
    };

  } catch (error) {
    console.error("\nPOS INVOICE SAVE FAILED");

    if (error.response) {
      console.error("HTTP Status:", error.response.status);
      console.dir(error.response.data, { depth: null });
    } else {
      console.error(error.message);
    }

    return {
      success: false,
      error: error.response?.data || error.message
    };
  }
}

// =====================================================
// EXPORT
// =====================================================

module.exports = {
  savePOSInvoice
};
