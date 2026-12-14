
require("dotenv").config();

const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");

const ERP_URL = (process.env.ERP_URL || "").replace(/\/+$/, "");
const ERP_EMAIL = process.env.ERP_EMAIL;
const ERP_PASSWORD = process.env.ERP_PASSWORD;

const CHROME_PATH =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const ENDPOINT =
  "/api/method/frappe.client.validate_link";

const OUTPUT_FILE = path.join(
  __dirname,
  "validate-link-response.json"
);

const PAYLOAD = {
  doctype: "POS Profile",
  docname: "M/T1 - Sakina",
  fields: ["custom_pos_territory"],
};

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

function log(message) {
  console.log(
    `[${new Date().toLocaleTimeString()}] ${message}`
  );
}

function parsePayload(postData) {
  const params = new URLSearchParams(postData || "");
  const result = Object.fromEntries(params.entries());

  if (typeof result.fields === "string") {
    try {
      result.fields = JSON.parse(result.fields);
    } catch {
      // Keep original value.
    }
  }

  return result;
}

function isTargetRequest(request) {
  if (
    !request.url().includes(ENDPOINT) ||
    request.method() !== "POST"
  ) {
    return false;
  }

  const payload = parsePayload(request.postData());

  return (
    payload.doctype === PAYLOAD.doctype &&
    payload.docname === PAYLOAD.docname &&
    Array.isArray(payload.fields) &&
    payload.fields.includes("custom_pos_territory")
  );
}

function getHeader(headers, name) {
  const key = Object.keys(headers).find(
    (header) => header.toLowerCase() === name.toLowerCase()
  );

  return key ? headers[key] : null;
}

// --------------------------------------------------
// MAIN
// --------------------------------------------------

async function main() {
  let browser;

  try {
    // --------------------------------------------------
    // 1. VALIDATE CONFIGURATION
    // --------------------------------------------------

    if (!ERP_URL || !ERP_EMAIL || !ERP_PASSWORD) {
      throw new Error(
        "Missing ERP_URL, ERP_EMAIL or ERP_PASSWORD in .env"
      );
    }

    if (!fs.existsSync(CHROME_PATH)) {
      throw new Error(`Chrome not found: ${CHROME_PATH}`);
    }

    log("Starting Victory Farms ERP integration");

    // --------------------------------------------------
    // 2. LAUNCH CHROME
    // --------------------------------------------------

    log("Launching installed Google Chrome");

    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: false,
      defaultViewport: null,
      timeout: 60000,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
      ],
    });

    const page = await browser.newPage();

    page.setDefaultTimeout(60000);
    page.setDefaultNavigationTimeout(90000);

    // --------------------------------------------------
    // 3. OPEN LOGIN PAGE
    // --------------------------------------------------

    log("Opening ERP login page");

    await page.goto(
      `${ERP_URL}/login?redirect-to=%2Fapp%2Fpoint-of-sale`,
      {
        waitUntil: "domcontentloaded",
      }
    );

    await page.waitForSelector("#login_email", {
      visible: true,
    });

    // --------------------------------------------------
    // 4. LOGIN
    // --------------------------------------------------

    log("Entering ERP credentials");

    await page.locator("#login_email").fill(ERP_EMAIL);
    await page.locator("#login_password").fill(ERP_PASSWORD);

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/method/erpnext.selling.page.point_of_sale.point_of_sale.get_items") &&
        response.request().method() === "POST",
      { timeout: 60000 }
    );

    await page.click(".btn-login");

    const response = await responsePromise;

    const request = response.request();

    console.log(`Request URL: ${request.url()}`);
    console.log(
      `Request method: ${request.method()}`
    );

    
    // --------------------------------------------------
    // 8. EXTRACT REQUEST DETAILS
    // --------------------------------------------------

    const requestHeaders = request.headers();

    const requestURL = new URL(request.url());

     const requestDetails = {
      url: request.url(),

      method: request.method(),

      http2PseudoHeaders: {
        ":authority": requestURL.host,
        ":method": request.method(),
        ":path": requestURL.pathname + requestURL.search,
        ":scheme": requestURL.protocol.replace(":", ""),
      },

      headers: requestHeaders,

      payload: parsePayload(request.postData()),
    };

    // --------------------------------------------------
    // 9. EXTRACT RESPONSE HEADERS
    // --------------------------------------------------

    const responseHeaders = response.headers();

    const responseHeadersArray =
      typeof response.headersArray === "function"
        ? await response.headersArray()
        : Object.entries(responseHeaders).map(
            ([name, value]) => ({ name, value })
          );

    const responseDetails = {
      status: response.status(),
      statusText: response.statusText(),
      headers: responseHeaders,
      headersArray: responseHeadersArray,
    };

    // --------------------------------------------------
    // 10. EXTRACT SESSION CREDENTIALS
    // --------------------------------------------------

    log("Extracting authenticated session");

    const cookies = await page.browserContext().cookies(ERP_URL);

    const sidCookie = cookies.find(
      (cookie) => cookie.name === "sid"
    );

    const csrfCookie = cookies.find(
      (cookie) => cookie.name === "csrf_token"
    );

    const csrfToken =
      getHeader(requestHeaders, "x-frappe-csrf-token") ||
      (await page.evaluate(() => window.csrf_token || null)) ||
      csrfCookie?.value ||
      null;

    const sessionDetails = {
      authenticated: Boolean(
        sidCookie?.value &&
        sidCookie.value !== "Guest"
      ),

      sid: sidCookie?.value || null,

      csrfToken,

      cookieHeader:
        getHeader(requestHeaders, "cookie") || null,

      cookies: cookies.map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        httpOnly: cookie.httpOnly,
        secure: cookie.secure,
        sameSite: cookie.sameSite,
        expires: cookie.expires,
      })),
    };

    // --------------------------------------------------
    // 11. BUILD COMPLETE RESULT
    // --------------------------------------------------

    const result = {
      success: true,

      COOKIE: sessionDetails.cookieHeader,

      CSRF_TOKEN: sessionDetails.csrfToken,
    };

    // --------------------------------------------------
    // 12. SAVE JSON
    // --------------------------------------------------

    fs.writeFileSync(
      OUTPUT_FILE,
      JSON.stringify(result, null, 2),
      "utf8"
    );

    log("====================================");
    log("ERP REQUEST COMPLETED SUCCESSFULLY");
    log("====================================");

    log(`Output: ${OUTPUT_FILE}`);

    log(`Authenticated: ${sessionDetails.authenticated}`);

    log(`SID available: ${Boolean(sessionDetails.sid)}`);

    log(`CSRF available: ${Boolean(sessionDetails.csrfToken)}`);

    log(`HTTP status: ${response.status()}`);

    let loginData;

    try {
      loginData = await response.json();


    } catch {
      throw new Error("Invalid ERP login response");
    }

    log(`Login HTTP status: ${response.status()}`);

    if (
      !response.ok()) {
      throw new Error(
        `Login failed`
      );
    }

    log("Authentication successful");


    log("Frappe initialized successfully");

    return result;

  } catch (error) {
    console.error("\n========== ERP ERROR ==========");
    console.error(error.message);

    throw error;

  } finally {
    if (browser) {
      log("Closing Chrome");

      await browser.close().catch(() => {});
    }
  }
}

// --------------------------------------------------
// EXECUTE
// --------------------------------------------------

main().catch(() => {
  process.exitCode = 1;
});
