require("dotenv").config();


const axios = require("axios");

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

async function getMpesaDraftPayments(
  modeOfPayment,
  fullName,
  mobileNo,
  amount
) {
  try {
    const payload = new URLSearchParams({
      company: "Victory Farms Ltd",
      mode_of_payment: modeOfPayment,
      full_name: fullName,
      mobile_no: mobileNo,
      payment_methods_list: JSON.stringify([
        "Mpesa Majengo-Sakina",
        "510008.85 - Mpesa-C2B Majengo Sakina - VFL"
      ])
    });

    const API_URL =
  `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.m_pesa.get_mpesa_draft_payments`;
    const response = await axios.post(
      API_URL,
      payload,
      {
        headers: {
          Accept: "application/json",
          "Content-Type":
            "application/x-www-form-urlencoded; charset=UTF-8",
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

    const payment = response.data.message.find(
      item => Math.abs(item.amount - amount) <= 1
    ) || null;

    console.log(
      "M-Pesa Draft Payments:",
      JSON.stringify(payment, null, 2)
    );

    return payment;

  } catch (error) {
    console.error("M-Pesa draft payments fetch failed:");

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

// Fetch M-Pesa draft payments
getMpesaDraftPayments(
  "",
  "",
  "",
  4689
);
