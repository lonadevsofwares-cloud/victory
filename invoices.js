require("dotenv").config();


const axios = require("axios");

const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.payment_entry.process_pos_payment`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

async function processPosPayment() {
  try {
    const payload = {
      customer: "VF-CUST-2026-17804",
      company: "Victory Farms Ltd",
      currency: "KES",

      payment_methods: [
        {
          mode_of_payment: "Mpesa Majengo-Sakina",
          amount: 0,
          row_id: "0242e203cf"
        },
        {
          mode_of_payment:
            "510008.85 - Mpesa-C2B Majengo Sakina - VFL",
          amount: 0,
          row_id: "c5tfc28vut"
        }
      ],

      selected_invoices: [
        {
          name: "ACC-PSINV-2026-1165073",
          customer: "VF-CUST-2026-17804",
          customer_name: "Linet",
          outstanding_amount: 167,
          grand_total: 6567.5,
          due_date: "2026-12-07",
          posting_date: "2026-12-07",
          currency: "KES",
          pos_profile: "M/T1 - Sakina"
        }
      ],

      selected_mpesa_payments: [
        {
          name: "MPRE-26-12-056344",
          transid: "ULDBB63JIK",
          mobile_no:
            "6f2500260de3a25ab9e91251e154eb284c4022578f663799ef754a516289a41a",
          full_name: "Risper",
          posting_date: "2026-12-13",
          amount: 48,
          currency: "KES",
          mode_of_payment:
            "510008.85 - Mpesa-C2B Majengo Sakina - VFL",
          company: "Victory Farms Ltd"
        }
      ],

      total_selected_invoices: 167,
      total_selected_mpesa_payments: 48,
      total_payment_methods: 0
    };

    const response = await axios.post(
      API_URL,
      payload,
      {
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Cookie: COOKIE,
          Origin: `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}`,
          Referer:
            `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/app/point-of-sale`,
          "X-Frappe-CSRF-Token": CSRF_TOKEN,
          "X-Requested-With": "XMLHttpRequest"
        },
        timeout: 30000
      }
    );

    console.log("Status:", response.status);

    console.log(
      "POS Payment Result:",
      JSON.stringify(response.data, null, 2)
    );

    return response.data;

  } catch (error) {
    console.error("POS payment processing failed:");

    if (error.response) {
      console.error("Status:", error.response.status);

      console.error(
        "Response:",
        JSON.stringify(error.response.data, null, 2)
      );
    } else {
      console.error(error.message);
    }
  }
}

processPosPayment();
