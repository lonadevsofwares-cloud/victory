
require("dotenv").config();
const axios = require("axios");

const API_URL =
  `${process.env.ERP_URL}/api/method/vf_pos.api.m_pesa.get_mpesa_draft_payments`;

const payload = {
  company: "Victory Farms Ltd",
  mode_of_payment: "Mpesa",
  full_name: "CUSTOMER FULL NAME",
  mobile_no: "CUSTOMER PHONE NUMBER",
  payment_methods_list: [
    "Mpesa Majengo-Sakina",
    "510008.85 - Mpesa-C2B Majengo Sakina - VFL"
  ]
};

async function getMpesaDraftPayments() {
  try {
    const response = await axios.post(API_URL, payload, {
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Cookie: process.env.ERP_COOKIE,
        "X-Frappe-CSRF-Token": process.env.ERP_CSRF_TOKEN,
        Origin: process.env.ERP_URL,
        Referer: `${process.env.ERP_URL}/`
      },
      timeout: 30000
    });

    console.log("HTTP Status:", response.status);
    console.log(
      "Response:",
      JSON.stringify(response.data, null, 2)
    );

    return response.data;
  } catch (error) {
    if (error.response) {
      console.error("HTTP Status:", error.response.status);
      console.error(
        "ERPNext Error:",
        JSON.stringify(error.response.data, null, 2)
      );
    } else {
      console.error("Request Error:", error.message);
    }
  }
}

getMpesaDraftPayments();
