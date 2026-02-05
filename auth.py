#!/usr/bin/env python3
"""OAuth authentication setup for Google Search Console MCP Server.

This script performs the OAuth 2.0 flow to obtain credentials for accessing
Google Search Console API. Run this once to authorize access.

Setup:
1. Go to https://console.cloud.google.com/apis/credentials
2. Create a new OAuth 2.0 Client ID (Desktop app type)
3. Download the JSON and save as 'client_secret.json' in this directory
4. Run: uv run python auth.py
5. Complete the browser auth flow
6. Credentials will be saved to 'credentials.json'
"""

import os
import json
from pathlib import Path

from google_auth_oauthlib.flow import InstalledAppFlow
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request

# Scopes required for Search Console read-only access
SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly']

# File paths
SCRIPT_DIR = Path(__file__).parent
CLIENT_SECRET_FILE = SCRIPT_DIR / 'client_secret.json'
CREDENTIALS_FILE = SCRIPT_DIR / 'credentials.json'


def main():
    """Run the OAuth flow and save credentials."""
    creds = None

    # Check for existing credentials
    if CREDENTIALS_FILE.exists():
        creds = Credentials.from_authorized_user_file(str(CREDENTIALS_FILE), SCOPES)

    # If no valid credentials, run the OAuth flow
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            print("Refreshing expired credentials...")
            creds.refresh(Request())
        else:
            if not CLIENT_SECRET_FILE.exists():
                print(f"""
ERROR: {CLIENT_SECRET_FILE} not found!

To set up authentication:

1. Go to https://console.cloud.google.com/apis/credentials
2. Click "Create Credentials" > "OAuth client ID"
3. Select "Desktop app" as the application type
4. Name it (e.g., "Search Console MCP")
5. Click "Create"
6. Click "Download JSON" on the created credential
7. Save the file as: {CLIENT_SECRET_FILE}
8. Run this script again: uv run python auth.py

Note: You may also need to enable the Search Console API:
https://console.cloud.google.com/apis/library/searchconsole.googleapis.com
""")
                return

            print("Starting OAuth flow...")
            print("A browser window will open for authorization.")

            flow = InstalledAppFlow.from_client_secrets_file(
                str(CLIENT_SECRET_FILE), SCOPES
            )
            creds = flow.run_local_server(port=8080)

        # Save credentials
        with open(CREDENTIALS_FILE, 'w') as f:
            f.write(creds.to_json())
        print(f"\nCredentials saved to: {CREDENTIALS_FILE}")

    # Test the credentials
    print("\nTesting credentials...")
    from googleapiclient.discovery import build

    try:
        service = build('searchconsole', 'v1', credentials=creds)
        result = service.sites().list().execute()
        sites = result.get('siteEntry', [])

        print(f"\nSuccess! Found {len(sites)} Search Console properties:")
        for site in sites:
            print(f"  - {site.get('siteUrl')} ({site.get('permissionLevel')})")

        print("\nAuthentication complete! You can now use the MCP server.")
    except Exception as e:
        print(f"\nError testing credentials: {e}")
        print("You may need to enable the Search Console API in your GCP project.")


if __name__ == '__main__':
    main()
