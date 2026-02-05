#!/usr/bin/env python3
"""Google Search Console MCP Server for SEO Analysis.

Provides comprehensive access to Google Search Console data through MCP tools.
All tools are read-only and prefixed with 'gsc_' to avoid conflicts.

Authentication:
    Option 1 (Recommended): OAuth credentials file
        1. Create OAuth client ID at https://console.cloud.google.com/apis/credentials
        2. Download JSON as 'client_secret.json' in this directory
        3. Run: uv run python auth.py
        4. Complete browser auth flow

    Option 2: Google Application Default Credentials (ADC)
        gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform
"""

import os
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional

from mcp.server.fastmcp import FastMCP
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

# Initialize MCP server
mcp = FastMCP("search_console_mcp")

# Paths for OAuth credentials
SCRIPT_DIR = Path(__file__).parent
CREDENTIALS_FILE = SCRIPT_DIR / "credentials.json"
SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"]


def get_credentials():
    """Get valid credentials, preferring OAuth file over ADC."""
    creds = None

    # Try OAuth credentials file first
    if CREDENTIALS_FILE.exists():
        creds = Credentials.from_authorized_user_file(str(CREDENTIALS_FILE), SCOPES)

        # Refresh if expired
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
            # Save refreshed credentials
            with open(CREDENTIALS_FILE, "w") as f:
                f.write(creds.to_json())

        if creds and creds.valid:
            return creds

    # Fall back to ADC
    from google.auth import default
    creds, project = default(scopes=SCOPES)
    quota_project = os.environ.get("GOOGLE_PROJECT_ID", project)
    if quota_project and hasattr(creds, "with_quota_project"):
        creds = creds.with_quota_project(quota_project)
    return creds


def get_service(api_name: str = "searchconsole", version: str = "v1"):
    """Get authenticated Google API service.

    Args:
        api_name: The API to use ('searchconsole' or 'webmasters')
        version: API version ('v1' for searchconsole, 'v3' for webmasters)

    Returns:
        Authenticated Google API service resource
    """
    creds = get_credentials()
    return build(api_name, version, credentials=creds)


def get_default_dates(days_back: int = 28) -> tuple[str, str]:
    """Get default date range (yesterday as end, days_back as start).

    Args:
        days_back: Number of days to go back for start date

    Returns:
        Tuple of (start_date, end_date) in YYYY-MM-DD format
    """
    end_date = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
    start_date = (datetime.now() - timedelta(days=days_back)).strftime("%Y-%m-%d")
    return start_date, end_date


def format_error(e: Exception) -> str:
    """Format error message for API errors."""
    if isinstance(e, HttpError):
        error_details = json.loads(e.content.decode("utf-8"))
        return json.dumps({
            "error": True,
            "status_code": e.resp.status,
            "message": error_details.get("error", {}).get("message", str(e)),
            "details": error_details
        }, indent=2)
    return json.dumps({"error": True, "message": str(e)}, indent=2)


# =============================================================================
# Core Tools (Site Management)
# =============================================================================

@mcp.tool()
def gsc_list_sites() -> str:
    """List all sites you have access to in Google Search Console.

    Returns a list of all Search Console properties (sites) the authenticated
    user has access to, including URL prefix and domain properties.
    """
    try:
        service = get_service()
        result = service.sites().list().execute()
        sites = result.get("siteEntry", [])
        return json.dumps({
            "site_count": len(sites),
            "sites": sites
        }, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_get_site(site_url: str) -> str:
    """Get details about a specific Search Console site.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
    """
    try:
        service = get_service()
        result = service.sites().get(siteUrl=site_url).execute()
        return json.dumps(result, indent=2)
    except Exception as e:
        return format_error(e)


# =============================================================================
# Search Analytics Tools
# =============================================================================

@mcp.tool()
def gsc_query_search_analytics(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    dimensions: str = "query",
    row_limit: int = 25,
    search_type: str = "web",
    data_state: str = "final"
) -> str:
    """Query search analytics data with flexible dimensions and filters.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
        dimensions: Comma-separated dimensions: query, page, country, device, date, searchAppearance
        row_limit: Max rows to return (1-25000, default 25)
        search_type: Type of search: web, image, video, news, discover, googleNews
        data_state: Data freshness: 'final' (default) or 'all' (includes fresh/partial data)

    Returns:
        JSON with rows containing keys, clicks, impressions, ctr, position
    """
    try:
        service = get_service()

        if not start_date or not end_date:
            default_start, default_end = get_default_dates(28)
            start_date = start_date or default_start
            end_date = end_date or default_end

        dim_list = [d.strip() for d in dimensions.split(",")]

        request_body = {
            "startDate": start_date,
            "endDate": end_date,
            "dimensions": dim_list,
            "rowLimit": min(row_limit, 25000),
            "type": search_type,
            "dataState": data_state
        }

        result = service.searchanalytics().query(siteUrl=site_url, body=request_body).execute()
        rows = result.get("rows", [])

        return json.dumps({
            "site_url": site_url,
            "start_date": start_date,
            "end_date": end_date,
            "dimensions": dim_list,
            "search_type": search_type,
            "row_count": len(rows),
            "rows": rows
        }, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_get_top_queries(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    row_limit: int = 25
) -> str:
    """Get top search queries for a site, sorted by clicks.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
        row_limit: Max rows to return (default 25)
    """
    if not start_date or not end_date:
        default_start, default_end = get_default_dates(28)
        start_date = start_date or default_start
        end_date = end_date or default_end

    return gsc_query_search_analytics(
        site_url=site_url,
        start_date=start_date,
        end_date=end_date,
        dimensions="query",
        row_limit=row_limit
    )


@mcp.tool()
def gsc_get_top_pages(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    row_limit: int = 25
) -> str:
    """Get top pages for a site by clicks.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
        row_limit: Max rows to return (default 25)
    """
    if not start_date or not end_date:
        default_start, default_end = get_default_dates(28)
        start_date = start_date or default_start
        end_date = end_date or default_end

    return gsc_query_search_analytics(
        site_url=site_url,
        start_date=start_date,
        end_date=end_date,
        dimensions="page",
        row_limit=row_limit
    )


@mcp.tool()
def gsc_get_performance_by_country(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    row_limit: int = 25
) -> str:
    """Get search performance broken down by country.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
        row_limit: Max rows to return (default 25)
    """
    if not start_date or not end_date:
        default_start, default_end = get_default_dates(28)
        start_date = start_date or default_start
        end_date = end_date or default_end

    return gsc_query_search_analytics(
        site_url=site_url,
        start_date=start_date,
        end_date=end_date,
        dimensions="country",
        row_limit=row_limit
    )


@mcp.tool()
def gsc_get_performance_by_device(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None
) -> str:
    """Get search performance broken down by device type (desktop, mobile, tablet).

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
    """
    if not start_date or not end_date:
        default_start, default_end = get_default_dates(28)
        start_date = start_date or default_start
        end_date = end_date or default_end

    return gsc_query_search_analytics(
        site_url=site_url,
        start_date=start_date,
        end_date=end_date,
        dimensions="device",
        row_limit=10  # Only 3 device types, but allow some buffer
    )


# =============================================================================
# Enhanced Tools (URL Inspection, Sitemaps, Comparisons)
# =============================================================================

@mcp.tool()
def gsc_inspect_url(site_url: str, inspection_url: str) -> str:
    """Inspect a URL's index status, crawl info, and mobile usability.

    Uses the URL Inspection API to check if a URL is indexed, when it was
    last crawled, and any issues Google found.

    Args:
        site_url: The Search Console property (e.g., 'https://example.com/' or 'sc-domain:example.com')
        inspection_url: The full URL to inspect (must be within the site_url property)

    Returns:
        JSON with index status, coverage state, crawl info, mobile usability, and rich results
    """
    try:
        service = get_service()

        result = service.urlInspection().index().inspect(body={
            "inspectionUrl": inspection_url,
            "siteUrl": site_url
        }).execute()

        return json.dumps(result, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_list_sitemaps(site_url: str) -> str:
    """List all sitemaps submitted for a site.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')

    Returns:
        JSON with list of sitemaps, their paths, last submitted/downloaded times,
        and counts of URLs submitted vs indexed.
    """
    try:
        # Sitemaps API uses webmasters v3
        service = get_service(api_name="webmasters", version="v3")
        result = service.sitemaps().list(siteUrl=site_url).execute()
        sitemaps = result.get("sitemap", [])

        return json.dumps({
            "site_url": site_url,
            "sitemap_count": len(sitemaps),
            "sitemaps": sitemaps
        }, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_get_sitemap(site_url: str, sitemap_url: str) -> str:
    """Get details about a specific sitemap.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        sitemap_url: The full URL of the sitemap (e.g., 'https://example.com/sitemap.xml')

    Returns:
        JSON with sitemap details including type, last submitted/downloaded,
        warnings, errors, and URL counts by type.
    """
    try:
        # Sitemaps API uses webmasters v3
        service = get_service(api_name="webmasters", version="v3")
        result = service.sitemaps().get(siteUrl=site_url, feedpath=sitemap_url).execute()

        return json.dumps(result, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_compare_periods(
    site_url: str,
    period1_start: str,
    period1_end: str,
    period2_start: str,
    period2_end: str,
    dimensions: str = "query",
    row_limit: int = 25
) -> str:
    """Compare search performance between two date ranges.

    Useful for SEO reports comparing week-over-week, month-over-month,
    or year-over-year performance.

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        period1_start: First period start date (YYYY-MM-DD), the earlier/baseline period
        period1_end: First period end date (YYYY-MM-DD)
        period2_start: Second period start date (YYYY-MM-DD), the later/comparison period
        period2_end: Second period end date (YYYY-MM-DD)
        dimensions: Comma-separated dimensions to analyze (default: query)
        row_limit: Max rows per period (default 25)

    Returns:
        JSON with both periods' data and calculated changes (clicks, impressions, CTR, position)
    """
    try:
        service = get_service()
        dim_list = [d.strip() for d in dimensions.split(",")]

        # Query both periods
        def query_period(start: str, end: str):
            request_body = {
                "startDate": start,
                "endDate": end,
                "dimensions": dim_list,
                "rowLimit": min(row_limit, 25000),
                "type": "web"
            }
            return service.searchanalytics().query(siteUrl=site_url, body=request_body).execute()

        period1_result = query_period(period1_start, period1_end)
        period2_result = query_period(period2_start, period2_end)

        period1_rows = {tuple(r["keys"]): r for r in period1_result.get("rows", [])}
        period2_rows = {tuple(r["keys"]): r for r in period2_result.get("rows", [])}

        # Calculate changes
        all_keys = set(period1_rows.keys()) | set(period2_rows.keys())
        comparison = []

        for keys in all_keys:
            p1 = period1_rows.get(keys, {"clicks": 0, "impressions": 0, "ctr": 0, "position": 0})
            p2 = period2_rows.get(keys, {"clicks": 0, "impressions": 0, "ctr": 0, "position": 0})

            clicks_change = p2.get("clicks", 0) - p1.get("clicks", 0)
            impressions_change = p2.get("impressions", 0) - p1.get("impressions", 0)
            ctr_change = p2.get("ctr", 0) - p1.get("ctr", 0)
            position_change = p2.get("position", 0) - p1.get("position", 0)

            comparison.append({
                "keys": list(keys),
                "period1": {
                    "clicks": p1.get("clicks", 0),
                    "impressions": p1.get("impressions", 0),
                    "ctr": p1.get("ctr", 0),
                    "position": p1.get("position", 0)
                },
                "period2": {
                    "clicks": p2.get("clicks", 0),
                    "impressions": p2.get("impressions", 0),
                    "ctr": p2.get("ctr", 0),
                    "position": p2.get("position", 0)
                },
                "change": {
                    "clicks": clicks_change,
                    "impressions": impressions_change,
                    "ctr": round(ctr_change, 4),
                    "position": round(position_change, 2)  # Negative is improvement
                }
            })

        # Sort by clicks change (biggest gains first)
        comparison.sort(key=lambda x: x["change"]["clicks"], reverse=True)

        return json.dumps({
            "site_url": site_url,
            "dimensions": dim_list,
            "period1": {"start": period1_start, "end": period1_end},
            "period2": {"start": period2_start, "end": period2_end},
            "comparison_count": len(comparison),
            "comparison": comparison[:row_limit]
        }, indent=2)
    except Exception as e:
        return format_error(e)


@mcp.tool()
def gsc_get_query_page_combinations(
    site_url: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    row_limit: int = 25
) -> str:
    """Get query and page combinations for content gap analysis.

    Shows which pages rank for which queries, useful for identifying:
    - Pages cannibalizing each other for the same query
    - Queries where you have multiple pages ranking
    - Content optimization opportunities

    Args:
        site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')
        start_date: Start date in YYYY-MM-DD format (default: 28 days ago)
        end_date: End date in YYYY-MM-DD format (default: yesterday)
        row_limit: Max rows to return (default 25)

    Returns:
        JSON with query+page combinations including clicks, impressions, CTR, position
    """
    if not start_date or not end_date:
        default_start, default_end = get_default_dates(28)
        start_date = start_date or default_start
        end_date = end_date or default_end

    return gsc_query_search_analytics(
        site_url=site_url,
        start_date=start_date,
        end_date=end_date,
        dimensions="query,page",
        row_limit=row_limit
    )


if __name__ == "__main__":
    mcp.run()
