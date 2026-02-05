#!/usr/bin/env node
/**
 * OAuth authentication setup for Google Search Console MCP Server.
 *
 * This module handles OAuth 2.0 authentication for Google Search Console API.
 * Run `npm run auth` to perform initial authentication.
 *
 * Setup:
 * 1. Go to https://console.cloud.google.com/apis/credentials
 * 2. Create a new OAuth 2.0 Client ID (Desktop app type)
 * 3. Download the JSON and save as 'client_secret.json' in this directory
 * 4. Run: npm run auth
 * 5. Complete the browser auth flow
 * 6. Credentials will be saved to 'credentials.json'
 */

import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import { fileURLToPath } from "url";
import { google, searchconsole_v1, webmasters_v3 } from "googleapis";
import { OAuth2Client } from "google-auth-library";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Scopes required for Search Console read-only access
const SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"];

// File paths (relative to project root)
const PROJECT_ROOT = path.resolve(__dirname, "..");
const CLIENT_SECRET_PATH = path.join(PROJECT_ROOT, "client_secret.json");
const CREDENTIALS_PATH = path.join(PROJECT_ROOT, "credentials.json");

interface ClientSecretFile {
  installed?: {
    client_id: string;
    client_secret: string;
    redirect_uris?: string[];
  };
  web?: {
    client_id: string;
    client_secret: string;
    redirect_uris?: string[];
  };
}

interface CredentialsFile {
  access_token?: string;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  expiry_date?: number;
}

/**
 * Load client secret from file
 */
function loadClientSecret(): { clientId: string; clientSecret: string } {
  if (!fs.existsSync(CLIENT_SECRET_PATH)) {
    throw new Error(`Client secret file not found: ${CLIENT_SECRET_PATH}

To set up authentication:
1. Go to https://console.cloud.google.com/apis/credentials
2. Click "Create Credentials" > "OAuth client ID"
3. Select "Desktop app" as the application type
4. Name it (e.g., "Search Console MCP")
5. Click "Create"
6. Click "Download JSON" on the created credential
7. Save the file as: ${CLIENT_SECRET_PATH}
8. Run this script again: npm run auth

Note: You may also need to enable the Search Console API:
https://console.cloud.google.com/apis/library/searchconsole.googleapis.com`);
  }

  const content = fs.readFileSync(CLIENT_SECRET_PATH, "utf8");
  const clientSecret: ClientSecretFile = JSON.parse(content);

  const credentials = clientSecret.installed || clientSecret.web;
  if (!credentials) {
    throw new Error("Invalid client_secret.json format");
  }

  return {
    clientId: credentials.client_id,
    clientSecret: credentials.client_secret,
  };
}

/**
 * Create an OAuth2 client
 */
function createOAuth2Client(): OAuth2Client {
  const { clientId, clientSecret } = loadClientSecret();
  return new google.auth.OAuth2(clientId, clientSecret, "http://localhost:8080");
}

/**
 * Load saved credentials if they exist
 */
function loadSavedCredentials(oauth2Client: OAuth2Client): boolean {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    return false;
  }

  const content = fs.readFileSync(CREDENTIALS_PATH, "utf8");
  const credentials: CredentialsFile = JSON.parse(content);

  oauth2Client.setCredentials({
    access_token: credentials.access_token,
    refresh_token: credentials.refresh_token,
    scope: credentials.scope,
    token_type: credentials.token_type,
    expiry_date: credentials.expiry_date,
  });

  return true;
}

/**
 * Save credentials to file
 */
function saveCredentials(oauth2Client: OAuth2Client): void {
  const credentials = oauth2Client.credentials;
  const content = JSON.stringify(
    {
      access_token: credentials.access_token,
      refresh_token: credentials.refresh_token,
      scope: credentials.scope,
      token_type: credentials.token_type,
      expiry_date: credentials.expiry_date,
    },
    null,
    2
  );
  fs.writeFileSync(CREDENTIALS_PATH, content);
}

/**
 * Refresh credentials if expired
 */
async function refreshCredentialsIfNeeded(oauth2Client: OAuth2Client): Promise<void> {
  const credentials = oauth2Client.credentials;

  if (credentials.expiry_date && credentials.expiry_date < Date.now()) {
    if (credentials.refresh_token) {
      await oauth2Client.refreshAccessToken();
      saveCredentials(oauth2Client);
    } else {
      throw new Error("Credentials expired and no refresh token available");
    }
  }
}

/**
 * Get an authenticated OAuth2 client.
 * Prefers saved OAuth credentials, falls back to Application Default Credentials.
 */
export async function getAuthenticatedClient(): Promise<OAuth2Client> {
  const oauth2Client = createOAuth2Client();

  if (loadSavedCredentials(oauth2Client)) {
    await refreshCredentialsIfNeeded(oauth2Client);
    return oauth2Client;
  }

  // If no saved credentials, try Application Default Credentials
  // This will only work in GCP environments or with gcloud auth
  throw new Error(
    "No credentials found. Run 'npm run auth' to authenticate first."
  );
}

/**
 * Get the Search Console service (v1 API)
 */
export function getSearchConsoleService(
  auth: OAuth2Client
): searchconsole_v1.Searchconsole {
  return google.searchconsole({ version: "v1", auth });
}

/**
 * Get the Webmasters service (v3 API) - used for sitemaps
 */
export function getWebmastersService(
  auth: OAuth2Client
): webmasters_v3.Webmasters {
  return google.webmasters({ version: "v3", auth });
}

/**
 * Run the OAuth flow interactively
 */
async function runOAuthFlow(): Promise<void> {
  const oauth2Client = createOAuth2Client();

  // Generate auth URL
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent", // Force consent to get refresh token
  });

  console.log("Starting OAuth flow...");
  console.log("A browser window will open for authorization.\n");

  // Create a simple HTTP server to receive the OAuth callback
  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url!, `http://localhost:8080`);
        const code = url.searchParams.get("code");

        if (code) {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(`
            <html>
              <body style="font-family: system-ui; padding: 40px; text-align: center;">
                <h1>Authentication successful!</h1>
                <p>You can close this window and return to the terminal.</p>
              </body>
            </html>
          `);
          server.close();
          resolve(code);
        } else {
          const error = url.searchParams.get("error");
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end(`
            <html>
              <body style="font-family: system-ui; padding: 40px; text-align: center;">
                <h1>Authentication failed</h1>
                <p>Error: ${error || "Unknown error"}</p>
              </body>
            </html>
          `);
          server.close();
          reject(new Error(error || "OAuth flow failed"));
        }
      } catch (err) {
        reject(err);
      }
    });

    server.listen(8080, () => {
      console.log(`Opening browser to:\n${authUrl}\n`);
      // Open browser (cross-platform)
      const { exec } = require("child_process");
      const command =
        process.platform === "darwin"
          ? `open "${authUrl}"`
          : process.platform === "win32"
            ? `start "${authUrl}"`
            : `xdg-open "${authUrl}"`;
      exec(command);
    });

    server.on("error", reject);
  });

  // Exchange code for tokens
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);
  saveCredentials(oauth2Client);
  console.log(`Credentials saved to: ${CREDENTIALS_PATH}\n`);

  // Test the credentials
  console.log("Testing credentials...");
  const service = getSearchConsoleService(oauth2Client);
  const result = await service.sites.list();
  const sites = result.data.siteEntry || [];

  console.log(`\nSuccess! Found ${sites.length} Search Console properties:`);
  for (const site of sites) {
    console.log(`  - ${site.siteUrl} (${site.permissionLevel})`);
  }

  console.log("\nAuthentication complete! You can now use the MCP server.");
}

// Run OAuth flow if this file is executed directly
if (process.argv[1] === __filename) {
  runOAuthFlow().catch((err) => {
    console.error("Error:", err.message);
    process.exit(1);
  });
}
