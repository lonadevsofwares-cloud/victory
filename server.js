
require("dotenv").config();

const express = require("express");
const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// ============================================================
// 1. APPLICATION CONFIGURATION
// ============================================================

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT) || 3000;

const ERP_URL = (process.env.ERP_URL || "").replace(/\/+$/, "");

const ERP_EMAIL = process.env.ERP_EMAIL || "";

const ERP_PASSWORD = process.env.ERP_PASSWORD || "";

const API_KEY = process.env.API_KEY || "";

const HEADLESS = process.env.HEADLESS !== "false";

const CHROME_PATH = process.env.CHROME_PATH || "";

// ============================================================
// 2. ERP ENDPOINTS
// ============================================================

const LOGIN_URL =
  "/login?redirect-to=%2Fapp%2Fpoint-of-sale";

const LOGIN_ENDPOINT =
  "/api/method/erpnext.selling.page.point_of_sale.point_of_sale.get_items";

// ============================================================
// 3. FILE STORAGE CONFIGURATION
// ============================================================

const DATA_DIRECTORY = path.join(__dirname, "data");

const OUTPUT_FILE = path.join(
  DATA_DIRECTORY,
  "validate-link-response.json"
);

// ============================================================
// 4. GLOBAL STATE
// ============================================================

let scrapingPromise = null;

// ============================================================
// 5. LOGGING
// ============================================================

function log(message) {
  console.log(
    `[${new Date().toISOString()}] ${message}`
  );
}

// ============================================================
// 6. FILE SYSTEM HELPERS
// ============================================================

function ensureDataDirectory() {
  if (!fs.existsSync(DATA_DIRECTORY)) {
    fs.mkdirSync(DATA_DIRECTORY, {
      recursive: true,
    });
  }
}

function saveJSON(data) {
  ensureDataDirectory();

  const temporaryFile = `${OUTPUT_FILE}.tmp`;

  fs.writeFileSync(
    temporaryFile,
    JSON.stringify(data, null, 2),
    {
      encoding: "utf8",
      mode: 0o600,
    }
  );

  fs.renameSync(temporaryFile, OUTPUT_FILE);

  log("ERP session successfully saved to JSON");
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
      data.authenticated !== true ||
      typeof data.COOKIE !== "string" ||
      !data.COOKIE ||
      typeof data.CSRF_TOKEN !== "string" ||
      !data.CSRF_TOKEN
    ) {
      return null;
    }

    return data;

  } catch (error) {
    log(`Cache read error: ${error.message}`);

    return null;
  }
}

// ============================================================
// 7. CONFIGURATION VALIDATION
// ============================================================

function validateConfiguration() {
  if (!ERP_URL) {
    throw new Error("ERP_URL is missing");
  }

  if (!ERP_EMAIL) {
    throw new Error("ERP_EMAIL is missing");
  }

  if (!ERP_PASSWORD) {
    throw new Error("ERP_PASSWORD is missing");
  }

  try {
    new URL(ERP_URL);
  } catch {
    throw new Error("ERP_URL is not a valid URL");
  }
}

// ============================================================
// 8. CHROME RESOLUTION
// ============================================================

async function resolveChromePath() {
  log("Resolving Puppeteer Chrome executable");

  // An explicitly configured path takes precedence.
  if (CHROME_PATH) {
    if (!fs.existsSync(CHROME_PATH)) {
      throw new Error(
        `Configured CHROME_PATH does not exist: ${CHROME_PATH}`
      );
    }

    return CHROME_PATH;
  }

  // Supports both synchronous and asynchronous
  // executablePath implementations.
  const executablePath = await Promise.resolve(
    puppeteer.executablePath()
  );

  if (
    typeof executablePath !== "string" ||
    !executablePath
  ) {
    throw new Error(
      "Puppeteer did not return a valid Chrome executable path"
    );
  }

  if (!fs.existsSync(executablePath)) {
    throw new Error(
      `Puppeteer Chrome was not installed. Expected executable: ${executablePath}. Check the Render deployment logs and browser installation.`
    );
  }

  log(`Chrome executable found: ${executablePath}`);

  return executablePath;
}

// ============================================================
// 9. REQUEST HELPERS
// ============================================================

function getHeader(headers, name) {
  if (!headers) {
    return null;
  }

  const key = Object.keys(headers).find(
    (header) =>
      header.toLowerCase() === name.toLowerCase()
  );

  return key ? headers[key] : null;
}

// ============================================================
// 10. API AUTHENTICATION
// ============================================================

function authenticateAPI(req, res, next) {
  if (!API_KEY) {
    return res.status(503).json({
      success: false,
      message: "API_KEY is not configured on the server",
    });
  }

  const suppliedKey =
    req.get("x-api-key") ||
    (req.get("authorization") || "")
      .replace(/^Bearer\s+/i, "");

  if (!suppliedKey) {
    return res.status(401).json({
      success: false,
      message: "API key required",
    });
  }

  const expected = Buffer.from(API_KEY);
  const supplied = Buffer.from(suppliedKey);

  if (
    expected.length !== supplied.length ||
    !crypto.timingSafeEqual(expected, supplied)
  ) {
    return res.status(403).json({
      success: false,
      message: "Invalid API key",
    });
  }

  next();
}

// ============================================================
// 11. ERP SCRAPING FUNCTION
// ============================================================

async function scrapeERP() {
  let browser;

  try {
    // --------------------------------------------------------
    // STEP 1: VALIDATE CONFIGURATION
    // --------------------------------------------------------

    validateConfiguration();

    log("========================================");
    log("STARTING ERP AUTHENTICATION");
    log("========================================");

    // --------------------------------------------------------
    // STEP 2: RESOLVE CHROME
    // --------------------------------------------------------

    const chromePath = await resolveChromePath();

    // --------------------------------------------------------
    // STEP 3: LAUNCH BROWSER
    // --------------------------------------------------------

    log("Launching headless Chrome");

    browser = await puppeteer.launch({
      executablePath: chromePath,

      headless: HEADLESS,

      defaultViewport: {
        width: 1440,
        height: 900,
      },

      timeout: 60000,

      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--no-default-browser-check",
      ],
    });

    const page = await browser.newPage();

    page.setDefaultTimeout(60000);

    page.setDefaultNavigationTimeout(90000);

    // --------------------------------------------------------
    // STEP 4: OPEN ERP LOGIN PAGE
    // --------------------------------------------------------

    log("Opening ERP login page");

    await page.goto(
      `${ERP_URL}${LOGIN_URL}`,
      {
        waitUntil: "domcontentloaded",
        timeout: 90000,
      }
    );

    await page.waitForSelector("#login_email", {
      visible: true,
    });

    // --------------------------------------------------------
    // STEP 5: ENTER LOGIN CREDENTIALS
    // --------------------------------------------------------

    log("Entering ERP credentials");

    await page.locator("#login_email").fill(ERP_EMAIL);

    await page.locator("#login_password").fill(ERP_PASSWORD);

    // --------------------------------------------------------
    // STEP 6: WAIT FOR AUTHENTICATED ERP REQUEST
    // --------------------------------------------------------

    log("Waiting for ERP POS request");

    const responsePromise = page.waitForResponse(
      (response) => {
        return (
          response.url().includes(LOGIN_ENDPOINT) &&
          response.request().method() === "POST"
        );
      },
      {
        timeout: 90000,
      }
    );

    await page.click(".btn-login");

    const response = await responsePromise;

    // --------------------------------------------------------
    // STEP 7: VALIDATE RESPONSE
    // --------------------------------------------------------

    log(`ERP HTTP status: ${response.status()}`);

    if (!response.ok()) {
      throw new Error(
        `ERP login request failed with HTTP ${response.status()}`
      );
    }

    let loginData;

    try {
      loginData = await response.json();
    } catch {
      throw new Error(
        "ERP returned an invalid JSON response"
      );
    }

    // --------------------------------------------------------
    // STEP 8: EXTRACT REQUEST HEADERS
    // --------------------------------------------------------

    const request = response.request();

    const requestHeaders = request.headers();

    // --------------------------------------------------------
    // STEP 9: EXTRACT ERP COOKIES
    // --------------------------------------------------------

    log("Extracting ERP session cookies");

    const cookies = await page
      .browserContext()
      .cookies(ERP_URL);

    const sidCookie = cookies.find(
      (cookie) => cookie.name === "sid"
    );

    const csrfCookie = cookies.find(
      (cookie) => cookie.name === "csrf_token"
    );

    // --------------------------------------------------------
    // STEP 10: VALIDATE SESSION
    // --------------------------------------------------------

    const authenticated = Boolean(
      sidCookie?.value &&
      sidCookie.value !== "Guest"
    );

    if (!authenticated) {
      throw new Error(
        "ERP authentication failed: valid SID cookie not found"
      );
    }

    // --------------------------------------------------------
    // STEP 11: EXTRACT CSRF TOKEN
    // --------------------------------------------------------

    const csrfToken =
      getHeader(
        requestHeaders,
        "x-frappe-csrf-token"
      ) ||
      (await page.evaluate(() => {
        return window.csrf_token || null;
      })) ||
      csrfCookie?.value ||
      null;

    if (!csrfToken) {
      throw new Error(
        "ERP authentication failed: CSRF token not found"
      );
    }

    // --------------------------------------------------------
    // STEP 12: BUILD COOKIE HEADER
    // --------------------------------------------------------

    const cookieHeader = cookies
      .map((cookie) => {
        return `${cookie.name}=${cookie.value}`;
      })
      .join("; ");

    if (!cookieHeader) {
      throw new Error(
        "No ERP cookies were extracted"
      );
    }

    // --------------------------------------------------------
    // STEP 13: BUILD RESULT
    // --------------------------------------------------------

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

        cookieCount: cookies.length,
      },

      loginData,
    };

    // --------------------------------------------------------
    // STEP 14: SAVE JSON BEFORE RETURNING
    // --------------------------------------------------------

    log("Saving authenticated session");

    saveJSON(result);

    log("========================================");
    log("ERP AUTHENTICATION SUCCESSFUL");
    log("========================================");

    return result;

  } catch (error) {
    log(`SCRAPING ERROR: ${error.message}`);

    throw error;

  } finally {
    // --------------------------------------------------------
    // STEP 15: CLOSE CHROME
    // --------------------------------------------------------

    if (browser) {
      log("Closing Chrome");

      await browser.close().catch((error) => {
        log(`Browser close warning: ${error.message}`);
      });
    }
  }
}

// ============================================================
// 12. SCRAPING LOCK
// ============================================================

async function getFreshERPData() {
  if (scrapingPromise) {
    log("Scraping already running. Waiting for existing operation.");

    return scrapingPromise;
  }

  scrapingPromise = scrapeERP();

  try {
    return await scrapingPromise;

  } finally {
    scrapingPromise = null;
  }
}

// ============================================================
// 13. CACHE MANAGEMENT
// ============================================================

async function getERPData(forceNew = false) {

  // ----------------------------------------------------------
  // FORCE NEW REQUEST
  // ----------------------------------------------------------

  if (forceNew) {
    log("Fresh ERP session requested");

    const freshData = await getFreshERPData();

    return {
      ...freshData,
      cached: false,
    };
  }

  // ----------------------------------------------------------
  // CHECK JSON CACHE
  // ----------------------------------------------------------

  const cachedData = readJSON();

  if (cachedData) {
    log("Returning saved ERP session");

    return {
      ...cachedData,
      cached: true,
    };
  }

  // ----------------------------------------------------------
  // CACHE DOES NOT EXIST OR IS INVALID
  // ----------------------------------------------------------

  log("No valid cache found. Starting ERP authentication");

  const freshData = await getFreshERPData();

  return {
    ...freshData,
    cached: false,
  };
}

// ============================================================
// 14. ROOT ENDPOINT
// ============================================================

app.get("/", (req, res) => {
  res.json({
    success: true,

    message: "LONADEV ERP Integration API is running",

    endpoints: {
      health: "/api/health",
      session: "/api/erp/session",
      freshSession: "/api/erp/session?new=true",
    },
  });
});

// ============================================================
// 15. HEALTH CHECK
// ============================================================

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,

    status: "running",

    scraping: Boolean(scrapingPromise),

    cacheExists: fs.existsSync(OUTPUT_FILE),

    timestamp: new Date().toISOString(),
  });
});

// ============================================================
// 16. ERP SESSION ENDPOINT
// ============================================================

app.get(
  "/api/erp/session",
  authenticateAPI,
  async (req, res) => {

    try {
      // ------------------------------------------------------
      // CHECK NEW QUERY PARAMETER
      // ------------------------------------------------------

      const forceNew =
        String(req.query.new || "").toLowerCase() === "true";

      // ------------------------------------------------------
      // GET ERP DATA
      // ------------------------------------------------------

      const result = await getERPData(forceNew);

      // ------------------------------------------------------
      // RETURN RESPONSE
      // ------------------------------------------------------

      return res.status(200).json({
        success: true,

        cached: result.cached,

        message: result.cached
          ? "ERP session returned from JSON cache"
          : "Fresh ERP session retrieved and saved successfully",

        data: result,
      });

    } catch (error) {
      log(`API ERROR: ${error.message}`);

      return res.status(502).json({
        success: false,

        message: "Failed to retrieve ERP session",

        error: error.message,
      });
    }
  }
);

// ============================================================
// 17. 404 HANDLER
// ============================================================

app.use((req, res) => {
  res.status(404).json({
    success: false,

    message: "Endpoint not found",
  });
});

// ============================================================
// 18. GLOBAL ERROR HANDLER
// ============================================================

app.use((error, req, res, next) => {
  log(`Unhandled application error: ${error.message}`);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    success: false,

    message: "Internal server error",
  });
});

// ============================================================
// 19. START EXPRESS SERVER
// ============================================================

app.listen(PORT, "0.0.0.0", () => {

  log("============================================");

  log("LONADEV ERP EXPRESS API STARTED");

  log("============================================");

  log(`Port: ${PORT}`);

  log(`ERP URL: ${ERP_URL || "Not configured"}`);

  log("Headless mode: " + HEADLESS);

  log("Session endpoint: /api/erp/session");

  log("Fresh endpoint: /api/erp/session?new=true");

  log("Health endpoint: /api/health");

  log("============================================");
});
