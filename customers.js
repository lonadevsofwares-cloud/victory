require("dotenv").config();


const axios = require("axios");

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/frappe.desk.search.search_link`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

async function searchCustomers(searchTerm = "07") {
  try {
    const filters = {
      customer_group: [
        "in",
        [
          "Distributor",
          "Hotels & Restaurants",
          "Walk-In (Direct consumer)",
          "Market Women",
          "Reward 1",
          "Reward 2",
          "Nov Promo Redeemed"
        ]
      ]
    };

    const payload = new URLSearchParams({
      txt: searchTerm,
      doctype: "Customer",
      reference_doctype: "",
      page_length: "10",
      filters: JSON.stringify(filters)
    });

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

    console.log("Status:", response.status);

    console.log(
      "Customer Results:",
      JSON.stringify(response.data, null, 2)
    );

    return response.data;

  } catch (error) {
    console.error("Customer search failed:");

    if (error.response) {
      console.error("Status:", error.response.status);
      console.error("Response:", error.response.data);
    } else {
      console.error(error.message);
    }
  }
}

// Search customers starting with 07
searchCustomers("07");
