/**
 * Google Search Console MCP Tools
 *
 * All tools for accessing Google Search Console data.
 * Tools are read-only and prefixed with 'gsc_' to avoid conflicts.
 */

import { z } from "zod";
import { searchconsole_v1, webmasters_v3 } from "googleapis";
import {
  getAuthenticatedClient,
  getSearchConsoleService,
  getWebmastersService,
} from "./auth.js";

// =============================================================================
// Types
// =============================================================================

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: z.ZodType<unknown>;
}

type ToolHandler = (args: Record<string, unknown>) => Promise<string>;

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get default date range (yesterday as end, days_back as start)
 */
function getDefaultDates(daysBack: number = 28): { startDate: string; endDate: string } {
  const now = new Date();
  const endDate = new Date(now);
  endDate.setDate(endDate.getDate() - 1);

  const startDate = new Date(now);
  startDate.setDate(startDate.getDate() - daysBack);

  return {
    startDate: startDate.toISOString().split("T")[0],
    endDate: endDate.toISOString().split("T")[0],
  };
}

/**
 * Format error message for API errors
 */
function formatError(e: unknown): string {
  if (e instanceof Error) {
    // Check for Google API errors
    const anyError = e as { response?: { status?: number; data?: unknown } };
    if (anyError.response) {
      return JSON.stringify(
        {
          error: true,
          status_code: anyError.response.status,
          message: e.message,
          details: anyError.response.data,
        },
        null,
        2
      );
    }
    return JSON.stringify({ error: true, message: e.message }, null, 2);
  }
  return JSON.stringify({ error: true, message: String(e) }, null, 2);
}

// =============================================================================
// Tool Definitions
// =============================================================================

export const tools: ToolDefinition[] = [
  {
    name: "gsc_list_sites",
    description:
      "List all sites you have access to in Google Search Console.\n\n" +
      "Returns a list of all Search Console properties (sites) the authenticated\n" +
      "user has access to, including URL prefix and domain properties.",
    inputSchema: z.object({}),
  },
  {
    name: "gsc_get_site",
    description:
      "Get details about a specific Search Console site.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
    }),
  },
  {
    name: "gsc_query_search_analytics",
    description:
      "Query search analytics data with flexible dimensions and filters.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)\n" +
      "    dimensions: Comma-separated dimensions: query, page, country, device, date, searchAppearance\n" +
      "    row_limit: Max rows to return (1-25000, default 25)\n" +
      "    search_type: Type of search: web, image, video, news, discover, googleNews\n" +
      "    data_state: Data freshness: 'final' (default) or 'all' (includes fresh/partial data)\n\n" +
      "Returns:\n" +
      "    JSON with rows containing keys, clicks, impressions, ctr, position",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
      dimensions: z.string().default("query").describe("Comma-separated dimensions: query, page, country, device, date, searchAppearance"),
      row_limit: z.number().default(25).describe("Max rows to return (1-25000, default 25)"),
      search_type: z.string().default("web").describe("Type of search: web, image, video, news, discover, googleNews"),
      data_state: z.string().default("final").describe("Data freshness: 'final' (default) or 'all' (includes fresh/partial data)"),
    }),
  },
  {
    name: "gsc_get_top_queries",
    description:
      "Get top search queries for a site, sorted by clicks.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)\n" +
      "    row_limit: Max rows to return (default 25)",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
      row_limit: z.number().default(25).describe("Max rows to return (default 25)"),
    }),
  },
  {
    name: "gsc_get_top_pages",
    description:
      "Get top pages for a site by clicks.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)\n" +
      "    row_limit: Max rows to return (default 25)",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
      row_limit: z.number().default(25).describe("Max rows to return (default 25)"),
    }),
  },
  {
    name: "gsc_get_performance_by_country",
    description:
      "Get search performance broken down by country.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)\n" +
      "    row_limit: Max rows to return (default 25)",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
      row_limit: z.number().default(25).describe("Max rows to return (default 25)"),
    }),
  },
  {
    name: "gsc_get_performance_by_device",
    description:
      "Get search performance broken down by device type (desktop, mobile, tablet).\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
    }),
  },
  {
    name: "gsc_inspect_url",
    description:
      "Inspect a URL's index status, crawl info, and mobile usability.\n\n" +
      "Uses the URL Inspection API to check if a URL is indexed, when it was\n" +
      "last crawled, and any issues Google found.\n\n" +
      "Args:\n" +
      "    site_url: The Search Console property (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    inspection_url: The full URL to inspect (must be within the site_url property)\n\n" +
      "Returns:\n" +
      "    JSON with index status, coverage state, crawl info, mobile usability, and rich results",
    inputSchema: z.object({
      site_url: z.string().describe("The Search Console property (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      inspection_url: z.string().describe("The full URL to inspect (must be within the site_url property)"),
    }),
  },
  {
    name: "gsc_list_sitemaps",
    description:
      "List all sitemaps submitted for a site.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n\n" +
      "Returns:\n" +
      "    JSON with list of sitemaps, their paths, last submitted/downloaded times,\n" +
      "    and counts of URLs submitted vs indexed.",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
    }),
  },
  {
    name: "gsc_get_sitemap",
    description:
      "Get details about a specific sitemap.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    sitemap_url: The full URL of the sitemap (e.g., 'https://example.com/sitemap.xml')\n\n" +
      "Returns:\n" +
      "    JSON with sitemap details including type, last submitted/downloaded,\n" +
      "    warnings, errors, and URL counts by type.",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      sitemap_url: z.string().describe("The full URL of the sitemap (e.g., 'https://example.com/sitemap.xml')"),
    }),
  },
  {
    name: "gsc_compare_periods",
    description:
      "Compare search performance between two date ranges.\n\n" +
      "Useful for SEO reports comparing week-over-week, month-over-month,\n" +
      "or year-over-year performance.\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    period1_start: First period start date (YYYY-MM-DD), the earlier/baseline period\n" +
      "    period1_end: First period end date (YYYY-MM-DD)\n" +
      "    period2_start: Second period start date (YYYY-MM-DD), the later/comparison period\n" +
      "    period2_end: Second period end date (YYYY-MM-DD)\n" +
      "    dimensions: Comma-separated dimensions to analyze (default: query)\n" +
      "    row_limit: Max rows per period (default 25)\n\n" +
      "Returns:\n" +
      "    JSON with both periods' data and calculated changes (clicks, impressions, CTR, position)",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      period1_start: z.string().describe("First period start date (YYYY-MM-DD), the earlier/baseline period"),
      period1_end: z.string().describe("First period end date (YYYY-MM-DD)"),
      period2_start: z.string().describe("Second period start date (YYYY-MM-DD), the later/comparison period"),
      period2_end: z.string().describe("Second period end date (YYYY-MM-DD)"),
      dimensions: z.string().default("query").describe("Comma-separated dimensions to analyze (default: query)"),
      row_limit: z.number().default(25).describe("Max rows per period (default 25)"),
    }),
  },
  {
    name: "gsc_get_query_page_combinations",
    description:
      "Get query and page combinations for content gap analysis.\n\n" +
      "Shows which pages rank for which queries, useful for identifying:\n" +
      "- Pages cannibalizing each other for the same query\n" +
      "- Queries where you have multiple pages ranking\n" +
      "- Content optimization opportunities\n\n" +
      "Args:\n" +
      "    site_url: The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')\n" +
      "    start_date: Start date in YYYY-MM-DD format (default: 28 days ago)\n" +
      "    end_date: End date in YYYY-MM-DD format (default: yesterday)\n" +
      "    row_limit: Max rows to return (default 25)\n\n" +
      "Returns:\n" +
      "    JSON with query+page combinations including clicks, impressions, CTR, position",
    inputSchema: z.object({
      site_url: z.string().describe("The site URL (e.g., 'https://example.com/' or 'sc-domain:example.com')"),
      start_date: z.string().nullable().optional().describe("Start date in YYYY-MM-DD format (default: 28 days ago)"),
      end_date: z.string().nullable().optional().describe("End date in YYYY-MM-DD format (default: yesterday)"),
      row_limit: z.number().default(25).describe("Max rows to return (default 25)"),
    }),
  },
];

// =============================================================================
// Tool Handlers
// =============================================================================

/**
 * gsc_list_sites - List all Search Console properties
 */
async function handleListSites(): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getSearchConsoleService(auth);
    const result = await service.sites.list();
    const sites = result.data.siteEntry || [];

    return JSON.stringify(
      {
        site_count: sites.length,
        sites: sites,
      },
      null,
      2
    );
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_get_site - Get details about a specific site
 */
async function handleGetSite(args: { site_url: string }): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getSearchConsoleService(auth);
    const result = await service.sites.get({ siteUrl: args.site_url });

    return JSON.stringify(result.data, null, 2);
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_query_search_analytics - Flexible search analytics query
 */
async function handleQuerySearchAnalytics(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
  dimensions?: string;
  row_limit?: number;
  search_type?: string;
  data_state?: string;
}): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getSearchConsoleService(auth);

    const defaults = getDefaultDates(28);
    const startDate = args.start_date || defaults.startDate;
    const endDate = args.end_date || defaults.endDate;
    const dimensions = (args.dimensions || "query").split(",").map((d) => d.trim());
    const rowLimit = Math.min(args.row_limit || 25, 25000);
    const searchType = args.search_type || "web";
    const dataState = args.data_state || "final";

    const result = await service.searchanalytics.query({
      siteUrl: args.site_url,
      requestBody: {
        startDate,
        endDate,
        dimensions,
        rowLimit,
        type: searchType,
        dataState,
      },
    });

    const rows = result.data.rows || [];

    return JSON.stringify(
      {
        site_url: args.site_url,
        start_date: startDate,
        end_date: endDate,
        dimensions,
        search_type: searchType,
        row_count: rows.length,
        rows,
      },
      null,
      2
    );
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_get_top_queries - Get top search queries by clicks
 */
async function handleGetTopQueries(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
  row_limit?: number;
}): Promise<string> {
  return handleQuerySearchAnalytics({
    site_url: args.site_url,
    start_date: args.start_date,
    end_date: args.end_date,
    dimensions: "query",
    row_limit: args.row_limit,
  });
}

/**
 * gsc_get_top_pages - Get top pages by clicks
 */
async function handleGetTopPages(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
  row_limit?: number;
}): Promise<string> {
  return handleQuerySearchAnalytics({
    site_url: args.site_url,
    start_date: args.start_date,
    end_date: args.end_date,
    dimensions: "page",
    row_limit: args.row_limit,
  });
}

/**
 * gsc_get_performance_by_country - Get performance by country
 */
async function handleGetPerformanceByCountry(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
  row_limit?: number;
}): Promise<string> {
  return handleQuerySearchAnalytics({
    site_url: args.site_url,
    start_date: args.start_date,
    end_date: args.end_date,
    dimensions: "country",
    row_limit: args.row_limit,
  });
}

/**
 * gsc_get_performance_by_device - Get performance by device type
 */
async function handleGetPerformanceByDevice(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
}): Promise<string> {
  return handleQuerySearchAnalytics({
    site_url: args.site_url,
    start_date: args.start_date,
    end_date: args.end_date,
    dimensions: "device",
    row_limit: 10, // Only 3 device types, but allow some buffer
  });
}

/**
 * gsc_inspect_url - Inspect a URL's index status
 */
async function handleInspectUrl(args: {
  site_url: string;
  inspection_url: string;
}): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getSearchConsoleService(auth);

    const result = await service.urlInspection.index.inspect({
      requestBody: {
        inspectionUrl: args.inspection_url,
        siteUrl: args.site_url,
      },
    });

    return JSON.stringify(result.data, null, 2);
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_list_sitemaps - List all sitemaps for a site
 */
async function handleListSitemaps(args: { site_url: string }): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getWebmastersService(auth);
    const result = await service.sitemaps.list({ siteUrl: args.site_url });
    const sitemaps = result.data.sitemap || [];

    return JSON.stringify(
      {
        site_url: args.site_url,
        sitemap_count: sitemaps.length,
        sitemaps,
      },
      null,
      2
    );
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_get_sitemap - Get details about a specific sitemap
 */
async function handleGetSitemap(args: {
  site_url: string;
  sitemap_url: string;
}): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getWebmastersService(auth);
    const result = await service.sitemaps.get({
      siteUrl: args.site_url,
      feedpath: args.sitemap_url,
    });

    return JSON.stringify(result.data, null, 2);
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_compare_periods - Compare performance between two date ranges
 */
async function handleComparePeriods(args: {
  site_url: string;
  period1_start: string;
  period1_end: string;
  period2_start: string;
  period2_end: string;
  dimensions?: string;
  row_limit?: number;
}): Promise<string> {
  try {
    const auth = await getAuthenticatedClient();
    const service = getSearchConsoleService(auth);

    const dimensions = (args.dimensions || "query").split(",").map((d) => d.trim());
    const rowLimit = Math.min(args.row_limit || 25, 25000);

    // Query both periods
    const queryPeriod = async (startDate: string, endDate: string) => {
      const result = await service.searchanalytics.query({
        siteUrl: args.site_url,
        requestBody: {
          startDate,
          endDate,
          dimensions,
          rowLimit,
          type: "web",
        },
      });
      return result.data;
    };

    const [period1Result, period2Result] = await Promise.all([
      queryPeriod(args.period1_start, args.period1_end),
      queryPeriod(args.period2_start, args.period2_end),
    ]);

    // Build lookup maps
    const period1Rows = new Map<string, searchconsole_v1.Schema$ApiDataRow>();
    const period2Rows = new Map<string, searchconsole_v1.Schema$ApiDataRow>();

    for (const row of period1Result.rows || []) {
      const key = (row.keys || []).join("|");
      period1Rows.set(key, row);
    }

    for (const row of period2Result.rows || []) {
      const key = (row.keys || []).join("|");
      period2Rows.set(key, row);
    }

    // Calculate changes
    const allKeys = new Set([...period1Rows.keys(), ...period2Rows.keys()]);
    const comparison: Array<{
      keys: string[];
      period1: { clicks: number; impressions: number; ctr: number; position: number };
      period2: { clicks: number; impressions: number; ctr: number; position: number };
      change: { clicks: number; impressions: number; ctr: number; position: number };
    }> = [];

    for (const key of allKeys) {
      const p1 = period1Rows.get(key) || { clicks: 0, impressions: 0, ctr: 0, position: 0 };
      const p2 = period2Rows.get(key) || { clicks: 0, impressions: 0, ctr: 0, position: 0 };

      const clicksChange = (p2.clicks || 0) - (p1.clicks || 0);
      const impressionsChange = (p2.impressions || 0) - (p1.impressions || 0);
      const ctrChange = (p2.ctr || 0) - (p1.ctr || 0);
      const positionChange = (p2.position || 0) - (p1.position || 0);

      comparison.push({
        keys: key.split("|"),
        period1: {
          clicks: p1.clicks || 0,
          impressions: p1.impressions || 0,
          ctr: p1.ctr || 0,
          position: p1.position || 0,
        },
        period2: {
          clicks: p2.clicks || 0,
          impressions: p2.impressions || 0,
          ctr: p2.ctr || 0,
          position: p2.position || 0,
        },
        change: {
          clicks: clicksChange,
          impressions: impressionsChange,
          ctr: Math.round(ctrChange * 10000) / 10000,
          position: Math.round(positionChange * 100) / 100,
        },
      });
    }

    // Sort by clicks change (biggest gains first)
    comparison.sort((a, b) => b.change.clicks - a.change.clicks);

    return JSON.stringify(
      {
        site_url: args.site_url,
        dimensions,
        period1: { start: args.period1_start, end: args.period1_end },
        period2: { start: args.period2_start, end: args.period2_end },
        comparison_count: comparison.length,
        comparison: comparison.slice(0, rowLimit),
      },
      null,
      2
    );
  } catch (e) {
    return formatError(e);
  }
}

/**
 * gsc_get_query_page_combinations - Get query+page combinations
 */
async function handleGetQueryPageCombinations(args: {
  site_url: string;
  start_date?: string | null;
  end_date?: string | null;
  row_limit?: number;
}): Promise<string> {
  return handleQuerySearchAnalytics({
    site_url: args.site_url,
    start_date: args.start_date,
    end_date: args.end_date,
    dimensions: "query,page",
    row_limit: args.row_limit,
  });
}

// =============================================================================
// Tool Router
// =============================================================================

const handlers: Record<string, ToolHandler> = {
  gsc_list_sites: () => handleListSites(),
  gsc_get_site: (args) => handleGetSite(args as { site_url: string }),
  gsc_query_search_analytics: (args) =>
    handleQuerySearchAnalytics(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
        dimensions?: string;
        row_limit?: number;
        search_type?: string;
        data_state?: string;
      }
    ),
  gsc_get_top_queries: (args) =>
    handleGetTopQueries(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
        row_limit?: number;
      }
    ),
  gsc_get_top_pages: (args) =>
    handleGetTopPages(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
        row_limit?: number;
      }
    ),
  gsc_get_performance_by_country: (args) =>
    handleGetPerformanceByCountry(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
        row_limit?: number;
      }
    ),
  gsc_get_performance_by_device: (args) =>
    handleGetPerformanceByDevice(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
      }
    ),
  gsc_inspect_url: (args) =>
    handleInspectUrl(args as { site_url: string; inspection_url: string }),
  gsc_list_sitemaps: (args) => handleListSitemaps(args as { site_url: string }),
  gsc_get_sitemap: (args) =>
    handleGetSitemap(args as { site_url: string; sitemap_url: string }),
  gsc_compare_periods: (args) =>
    handleComparePeriods(
      args as {
        site_url: string;
        period1_start: string;
        period1_end: string;
        period2_start: string;
        period2_end: string;
        dimensions?: string;
        row_limit?: number;
      }
    ),
  gsc_get_query_page_combinations: (args) =>
    handleGetQueryPageCombinations(
      args as {
        site_url: string;
        start_date?: string | null;
        end_date?: string | null;
        row_limit?: number;
      }
    ),
};

/**
 * Handle a tool call by name
 */
export async function handleToolCall(
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  const handler = handlers[name];
  if (!handler) {
    return JSON.stringify({ error: true, message: `Unknown tool: ${name}` }, null, 2);
  }
  return handler(args);
}
