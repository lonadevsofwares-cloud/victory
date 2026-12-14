require("dotenv").config();


const axios = require("axios");

const PAYMENT_API_URL =
    `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.payment_entry.process_pos_payment`;
const OUTSTANDING_INVOICES_API_URL =
    `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.payment_entry.get_outstanding_invoices`;
const MPESA_DRAFT_PAYMENTS_API_URL =
    `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.m_pesa.get_mpesa_draft_payments`;

const COOKIE = process.env.ERP_COOKIE;

const CSRF_TOKEN = process.env.ERP_CSRF_TOKEN;

async function getOutstandingInvoices(customer, amount) {
    try {
        const payload = new URLSearchParams({
            customer: customer,
            company: "Victory Farms Ltd",
            currency: "KES",
            pos_profile: "M/T1 - Sakina"
        });

        const API_URL =
            `${(process.env.ERP_BASE_URL || "").replace(/\/+$/, "")}/api/method/vf_pos.api.payment_entry.get_outstanding_invoices`;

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

        const invoice = response.data.message.find(
            item => Number(item.outstanding_amount) === Number(amount)
        ) || null;

        console.log(
            "Outstanding Invoice:",
            JSON.stringify(invoice, null, 2)
        );

        return invoice;

    } catch (error) {
        console.error("Outstanding invoices fetch failed:");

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


async function processPosPayment(amount) {
    try {

        const selectedInvoice = await getOutstandingInvoices(
            "",
            amount
        );

        console.log("Selected Invoice:", JSON.stringify(selectedInvoice, null, 2));

        if (!selectedInvoice) {
            throw new Error(`No outstanding invoice found for amount ${amount}.`);
        }

        const selectedMpesaPayment = await getMpesaDraftPayments(
            "",
            "",
            "",
            amount
        );

        console.log("Selected M-Pesa Payment:", JSON.stringify(selectedMpesaPayment, null, 2));

        if (!selectedMpesaPayment) {
            throw new Error(`No M-Pesa draft payment found for amount ${amount}.`);
        }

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

            selected_invoices: selectedInvoice ? [selectedInvoice] : [],

            selected_mpesa_payments: selectedMpesaPayment ? [selectedMpesaPayment] : [],

            total_selected_invoices: selectedInvoice?.outstanding_amount || 0,
            total_selected_mpesa_payments: selectedMpesaPayment?.amount || 0,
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
        process.exitCode = 1;
    }
}

processPosPayment(4689);
