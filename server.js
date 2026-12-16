
require("dotenv").config();

const express = require("express");
const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

// ==================================================
// CONFIGURATION
// ==================================================

const app = express();

app.use(cors({
  origin: "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-API-Key",
  ],
}));

app.use(express.json());

const PORT = process.env.PORT || 3000;

const ERP_URL = (process.env.ERP_URL || "").replace(/\/+$/, "");

const ERP_EMAIL = process.env.ERP_EMAIL;

const ERP_PASSWORD = process.env.ERP_PASSWORD;

const HEADLESS = process.env.HEADLESS !== "false";

const ENDPOINT =
  "/api/method/frappe.client.validate_link";

const LOGIN_ENDPOINT =
  "/api/method/erpnext.selling.page.point_of_sale.point_of_sale.get_items";

const OUTPUT_DIRECTORY = path.join(__dirname, "data");

const OUTPUT_FILE = path.join(
  OUTPUT_DIRECTORY,
  "validate-link-response.json"
);

// ==================================================
// TARGET PAYLOAD
// ==================================================

const PAYLOAD = {
  doctype: "POS Profile",
  docname: "M/T1 - Sakina",
  fields: ["custom_pos_territory"],
};

// ==================================================
// GLOBAL STATE
// ==================================================

// Prevent concurrent browser sessions.
let scrapingPromise = null;

// ==================================================
// LOGGING
// ==================================================

function log(message) {
  console.log(
    `[${new Date().toLocaleString()}] ${message}`
  );
}

// ==================================================
// FILE SYSTEM HELPERS
// ==================================================

function ensureOutputDirectory() {
  if (!fs.existsSync(OUTPUT_DIRECTORY)) {
    fs.mkdirSync(OUTPUT_DIRECTORY, {
      recursive: true,
    });
  }
}

function saveJSON(data) {
  ensureOutputDirectory();

  const temporaryFile = `${OUTPUT_FILE}.tmp`;

  fs.writeFileSync(
    temporaryFile,
    JSON.stringify(data, null, 2),
    "utf8"
  );

  fs.renameSync(temporaryFile, OUTPUT_FILE);
}

function readJSON() {
  try {
    if (!fs.existsSync(OUTPUT_FILE)) {
      return null;
    }

    const content = fs.readFileSync(
      OUTPUT_FILE,
      "utf8"
    );

    const data = JSON.parse(content);

    if (
      !data ||
      data.success !== true ||
      typeof data.COOKIE !== "string" ||
      !data.COOKIE ||
      typeof data.CSRF_TOKEN !== "string" ||
      !data.CSRF_TOKEN
    ) {
      return null;
    }

    return data;

  } catch (error) {
    log(`JSON read error: ${error.message}`);

    return null;
  }
}

// ==================================================
// REQUEST HELPERS
// ==================================================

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

function getHeader(headers, name) {
  const key = Object.keys(headers).find(
    (header) =>
      header.toLowerCase() === name.toLowerCase()
  );

  return key ? headers[key] : null;
}

// ==================================================
// ERP CONFIGURATION VALIDATION
// ==================================================

function validateConfiguration() {
  if (!ERP_URL || !ERP_EMAIL || !ERP_PASSWORD) {
    throw new Error(
      "Missing ERP_URL, ERP_EMAIL or ERP_PASSWORD in .env"
    );
  }

}

// ==================================================
// SCRAPING FUNCTION
// ==================================================

async function scrapeERP() {
  let browser;

  try {
    // ----------------------------------------------
    // 1. VALIDATE CONFIGURATION
    // ----------------------------------------------

    validateConfiguration();

    log("Starting ERP integration");

    // ----------------------------------------------
    // 2. LAUNCH CHROME
    // ----------------------------------------------

    log("Launching Google Chrome");

    const browser = await puppeteer.launch({
      headless: true,
      timeout: 60000,
      args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--disable-extensions",
          "--disable-background-networking",
          "--disable-default-apps",
          "--disable-sync",
          "--no-first-run",
          "--no-zygote",
          "--single-process",
      ],
    });

    const page = await browser.newPage();

    page.setDefaultTimeout(60000);

    page.setDefaultNavigationTimeout(90000);

    // ----------------------------------------------
    // 3. OPEN ERP LOGIN PAGE
    // ----------------------------------------------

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

    // ----------------------------------------------
    // 4. ENTER CREDENTIALS
    // ----------------------------------------------

    log("Entering ERP credentials");

    await page.locator("#login_email").fill(ERP_EMAIL);

    await page.locator("#login_password").fill(ERP_PASSWORD);

    // ----------------------------------------------
    // 5. WAIT FOR AUTHENTICATED ERP REQUEST
    // ----------------------------------------------

    log("Waiting for ERP authentication");

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(LOGIN_ENDPOINT) &&
        response.request().method() === "POST",
      {
        timeout: 60000,
      }
    );

    await page.click(".btn-login");

    const response = await responsePromise;

    // ----------------------------------------------
    // 6. VALIDATE LOGIN RESPONSE
    // ----------------------------------------------

    log("ERP response received");

    if (!response.ok()) {
      throw new Error(
        `ERP authentication failed: HTTP ${response.status()}`
      );
    }

    let loginData;

    try {
      loginData = await response.json();
    } catch {
      throw new Error(
        "Invalid ERP login response"
      );
    }

    // ----------------------------------------------
    // 7. EXTRACT REQUEST DETAILS
    // ----------------------------------------------

    const request = response.request();

    const requestHeaders = request.headers();

    const requestURL = new URL(request.url());

    const requestDetails = {
      url: request.url(),

      method: request.method(),

      headers: requestHeaders,

      payload: parsePayload(request.postData()),

      http2PseudoHeaders: {
        ":authority": requestURL.host,
        ":method": request.method(),
        ":path": requestURL.pathname + requestURL.search,
        ":scheme": requestURL.protocol.replace(":", ""),
      },
    };

    // ----------------------------------------------
    // 8. EXTRACT RESPONSE DETAILS
    // ----------------------------------------------

    const responseHeaders = response.headers();

    const responseHeadersArray =
      typeof response.headersArray === "function"
        ? await response.headersArray()
        : Object.entries(responseHeaders).map(
          ([name, value]) => ({
            name,
            value,
          })
        );

    const responseDetails = {
      status: response.status(),

      statusText: response.statusText(),

      headers: responseHeaders,

      headersArray: responseHeadersArray,
    };

    // ----------------------------------------------
    // 9. EXTRACT SESSION COOKIES
    // ----------------------------------------------

    log("Extracting authenticated session");

    const cookies = await page
      .browserContext()
      .cookies(ERP_URL);

    const sidCookie = cookies.find(
      (cookie) => cookie.name === "sid"
    );

    const csrfCookie = cookies.find(
      (cookie) => cookie.name === "csrf_token"
    );

    const csrfToken =
      getHeader(
        requestHeaders,
        "x-frappe-csrf-token"
      ) ||
      (await page.evaluate(
        () => window.csrf_token || null
      )) ||
      csrfCookie?.value ||
      null;

    const cookieHeader =
      getHeader(requestHeaders, "cookie") ||
      cookies
        .map((cookie) => `${cookie.name}=${cookie.value}`)
        .join("; ");

    const authenticated = Boolean(
      sidCookie?.value &&
      sidCookie.value !== "Guest"
    );

    if (!authenticated) {
      throw new Error(
        "ERP authentication failed: valid SID cookie not found"
      );
    }

    if (!csrfToken) {
      throw new Error(
        "ERP authentication failed: CSRF token not found"
      );
    }

    // ----------------------------------------------
    // 10. BUILD RESULT
    // ----------------------------------------------

    const result = {
      success: true,

      authenticated: true,

      COOKIE: cookieHeader,

      CSRF_TOKEN: csrfToken,

      generatedAt: new Date().toISOString(),

      erp: {
        url: ERP_URL,
      },

      session: {
        sidAvailable: Boolean(sidCookie?.value),

        csrfAvailable: Boolean(csrfToken),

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
      },

      request: requestDetails,

      response: responseDetails,
    };

    // ----------------------------------------------
    // 11. SAVE RESULT TO JSON
    // ----------------------------------------------

    log("Saving ERP session to JSON");

    saveJSON(result);

    log("ERP authentication completed successfully");

    log(`Authenticated: ${authenticated}`);

    log(`SID available: ${Boolean(sidCookie?.value)}`);

    log(`CSRF available: ${Boolean(csrfToken)}`);

    log(`Saved: ${OUTPUT_FILE}`);

    return result;

  } catch (error) {
    log(`ERP ERROR: ${error.message}`);

    throw error;

  } finally {
    // ----------------------------------------------
    // 12. CLOSE BROWSER
    // ----------------------------------------------

    if (browser) {
      log("Closing Chrome");

      await browser.close().catch(() => { });
    }
  }
}

// ==================================================
// SCRAPING LOCK
// ==================================================

async function getFreshERPData() {
  if (scrapingPromise) {
    log("Another scraping operation is running. Waiting...");

    return scrapingPromise;
  }

  scrapingPromise = scrapeERP();

  try {
    return await scrapingPromise;

  } finally {
    scrapingPromise = null;
  }
}

// ==================================================
// CACHE MANAGEMENT
// ==================================================

async function getERPData(forceNew = false) {
  // ----------------------------------------------
  // FORCE FRESH SCRAPING
  // ----------------------------------------------

  if (forceNew) {
    log("Fresh data requested");

    return await getFreshERPData();
  }

  // ----------------------------------------------
  // CHECK EXISTING JSON
  // ----------------------------------------------

  const cachedData = readJSON();

  if (cachedData) {
    log("Returning cached ERP session");

    return {
      ...cachedData,

      cached: true,
    };
  }

  // ----------------------------------------------
  // NO VALID CACHE: SCRAPE
  // ----------------------------------------------

  log("No valid cache found. Starting fresh scraping");

  const freshData = await getFreshERPData();

  return {
    ...freshData,

    cached: false,
  };
}

// ==================================================
// API ROUTES
// ==================================================

// ----------------------------------------------
// ROOT
// ----------------------------------------------

app.get("/", (req, res) => {
  res.json({
    success: true,

    message: "ERP Integration API is running",

    endpoints: {
      session: "/api/erp/session",

      forceNew: "/api/erp/session?new=true",

      health: "/api/health",
    },
  });
});

// ----------------------------------------------
// HEALTH CHECK
// ----------------------------------------------

app.get("/api/health", (req, res) => {
  res.json({
    success: true,

    status: "running",

    scraping: Boolean(scrapingPromise),

    cacheExists: fs.existsSync(OUTPUT_FILE),

    timestamp: new Date().toISOString(),
  });
});

// ----------------------------------------------
// ERP SESSION ENDPOINT
// ----------------------------------------------

app.get("/api/erp/session", async (req, res) => {
  try {
    // new=true forces a fresh login.
    const forceNew =
      String(req.query.new || "").toLowerCase() === "true";

    const result = await getERPData(forceNew);

    return res.status(200).json({
      success: true,

      cached: result.cached ?? false,

      message: result.cached
        ? "ERP session returned from JSON cache"
        : "ERP session retrieved successfully",

      data: result,
    });

  } catch (error) {
    log(`API ERROR: ${error.message}`);

    return res.status(500).json({
      success: false,

      message: "Failed to retrieve ERP session",

      error: error.message,
    });
  }
});

// ==================================================
// 404 HANDLER
// ==================================================

app.use((req, res) => {
  res.status(404).json({
    success: false,

    message: "Endpoint not found",
  });
});

// ==================================================
// GLOBAL ERROR HANDLER
// ==================================================

app.use((error, req, res, next) => {
  log(`Unhandled error: ${error.message}`);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    success: false,

    message: "Internal server error",
  });
});

// ==================================================
// START SERVER
// ==================================================

app.listen(PORT, () => {
  log("========================================");

  log("ERP EXPRESS API STARTED");

  log("========================================");

  log(`Server: http://localhost:${PORT}`);

  log(`Session: http://localhost:${PORT}/api/erp/session`);

  log(`Fresh: http://localhost:${PORT}/api/erp/session?new=true`);

  log("========================================");
});
