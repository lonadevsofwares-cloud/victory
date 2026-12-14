require("dotenv").config();


const axios = require("axios");

// =====================================================
// API CONFIGURATION
// =====================================================

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/frappe.desk.reportview.get_list`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

// =====================================================
// SETTINGS
// =====================================================

const SETTINGS = {
  limit: 20,

  fields: [
    "name",
    "grand_total",
    "status",
    "posting_date",
    "posting_time",
    "currency"
  ],

  doctype: "POS Invoice",

  timeout: 30000
};

// =====================================================
// DATE HELPERS
// =====================================================

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function subtractDuration(durationTitle, number) {
  const date = new Date();

  switch (durationTitle.toLowerCase()) {
    case "day":
    case "days":
      date.setDate(date.getDate() - number);
      break;

    case "week":
    case "weeks":
      date.setDate(date.getDate() - number * 7);
      break;

    case "month":
    case "months": {
      const originalDay = date.getDate();

      date.setDate(1);
      date.setMonth(date.getMonth() - number);

      const lastDay = new Date(
        date.getFullYear(),
        date.getMonth() + 1,
        0
      ).getDate();

      date.setDate(Math.min(originalDay, lastDay));
      break;
    }

    case "year":
    case "years": {
      const originalMonth = date.getMonth();
      const originalDay = date.getDate();

      date.setDate(1);
      date.setFullYear(date.getFullYear() - number);
      date.setMonth(originalMonth);

      const lastDay = new Date(
        date.getFullYear(),
        originalMonth + 1,
        0
      ).getDate();

      date.setDate(Math.min(originalDay, lastDay));
      break;
    }

    default:
      throw new Error(
        "Invalid duration. Use day, week, month, or year."
      );
  }

  return formatDate(date);
}

// =====================================================
// FETCH POS INVOICES
// =====================================================

async function fetchPOSInvoices(
  durationTitle,
  number,
  custId,
  options = {}
) {
  try {
    // -------------------------------------------------
    // VALIDATION
    // -------------------------------------------------

    if (!custId || typeof custId !== "string") {
      throw new Error("A valid customer ID is required.");
    }

    if (!CSRF_TOKEN || CSRF_TOKEN === "YOUR_CURRENT_CSRF_TOKEN") {
      throw new Error("Please provide your current CSRF token.");
    }

    const duration = String(durationTitle || "").toLowerCase();

    const validDurations = [
      "day", "days",
      "week", "weeks",
      "month", "months",
      "year", "years",
      "all",
      "custom"
    ];

    if (!validDurations.includes(duration)) {
      throw new Error(
        "Duration must be day, week, month, year, all, or custom."
      );
    }

    if (
      duration !== "all" &&
      duration !== "custom" &&
      (!Number.isInteger(number) || number < 1)
    ) {
      throw new Error(
        "Duration number must be a positive integer."
      );
    }

    // -------------------------------------------------
    // DATE RANGE
    // -------------------------------------------------

    const today = formatDate(new Date());

    let startDate = null;
    let endDate = today;

    if (duration === "custom") {
      startDate = options.startDate;
      endDate = options.endDate;

      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        throw new Error(
          "Custom dates must use YYYY-MM-DD format."
        );
      }

      if (startDate > endDate) {
        throw new Error(
          "Start date cannot be after end date."
        );
      }
    } else if (duration !== "all") {
      startDate = subtractDuration(duration, number);
    }

    // -------------------------------------------------
    // FILTERS
    // -------------------------------------------------

    const filters = {
      customer: custId,
      docstatus: 1
    };

    if (startDate && endDate) {
      filters.posting_date = [
        "between",
        [startDate, endDate]
      ];
    }

    // -------------------------------------------------
    // API PARAMETERS
    // -------------------------------------------------

    const params = {
      filters: JSON.stringify(filters),

      fields: JSON.stringify(SETTINGS.fields),

      limit: options.limit || SETTINGS.limit,

      doctype: SETTINGS.doctype,

      _: Date.now()
    };

    // -------------------------------------------------
    // AXIOS REQUEST
    // -------------------------------------------------

    const response = await axios.get(API_URL, {
      params,

      headers: {
        Accept: "application/json",
        Cookie: COOKIE,
        Origin: `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}`,
        Referer: `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/app/point-of-sale`,
        "X-Frappe-CSRF-Token": CSRF_TOKEN,
        "X-Requested-With": "XMLHttpRequest"
      },

      timeout: SETTINGS.timeout
    });

    // -------------------------------------------------
    // RESPONSE
    // -------------------------------------------------

    const invoices = response.data?.message || [];

    if (!Array.isArray(invoices)) {
      throw new Error("Unexpected ERPNext API response.");
    }

    const totalAmount = invoices.reduce(
      (sum, invoice) =>
        sum + Number(invoice.grand_total || 0),
      0
    );

    const result = {
      success: true,

      customer: custId,

      duration:
        duration === "all"
          ? "All dates"
          : duration === "custom"
            ? "Custom date range"
            : `${number} ${duration}`,

      startDate,
      endDate,

      totalInvoices: invoices.length,

      totalAmount,

      currency: invoices[0]?.currency || null,

      invoices
    };

    // -------------------------------------------------
    // DISPLAY RESULTS
    // -------------------------------------------------

    console.log("\n====================================");
    console.log("       POS INVOICE REPORT");
    console.log("====================================");

    console.log("Customer:", result.customer);
    console.log("Duration:", result.duration);
    console.log("Start Date:", result.startDate || "All dates");
    console.log("End Date:", result.endDate || "No limit");
    console.log("Total Invoices:", result.totalInvoices);
    console.log("Total Amount:", result.totalAmount);
    console.log("Currency:", result.currency || "N/A");

    console.log("====================================\n");

    console.table(invoices);

    return result;

  } catch (error) {
    console.error("\nPOS INVOICE ERROR");

    if (error.response) {
      console.error("HTTP Status:", error.response.status);
      console.error("API Response:", error.response.data);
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
// DATE VALIDATION
// =====================================================

function isValidDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

// =====================================================
// EXPORT FUNCTION
// =====================================================

module.exports = {
  fetchPOSInvoices
};

// =====================================================
// EXAMPLE USAGE
// =====================================================

async function main() {

  // Last 1 day
  // const result = await fetchPOSInvoices(
  //   "day", 1, "VF-CUST-2023-00082"
  // );

  // Last 2 weeks
  // const result = await fetchPOSInvoices(
  //   "week", 2, "VF-CUST-2023-00082"
  // );

  // Last 3 months
  const result = await fetchPOSInvoices(
    "month",
    1,
    "VF-CUST-2023-00082"
  );

  // Last 1 year
  // const result = await fetchPOSInvoices(
  //   "year", 1, "VF-CUST-2023-00082"
  // );

  // All dates
  // const result = await fetchPOSInvoices(
  //   "all", null, "VF-CUST-2023-00082"
  // );

  // Custom dates
  // const result = await fetchPOSInvoices(
  //   "custom",
  //   null,
  //   "VF-CUST-2023-00082",
  //   {
  //     startDate: "2026-11-01",
  //     endDate: "2026-12-13"
  //   }
  // );

  // Custom limit
  // const result = await fetchPOSInvoices(
  //   "month", 1, "VF-CUST-2023-00082",
  //   { limit: 100 }
  // );

  if (result.success) {
    console.log("\nSuccessfully fetched invoices.");
    console.log("Total:", result.totalAmount);
  }
}

// Run only when executing this file directly.
if (require.main === module) {
  main();
}
