#!/usr/bin/env node
/**
 * Google Search Console MCP Server for SEO Analysis.
 *
 * Provides comprehensive access to Google Search Console data through MCP tools.
 * All tools are read-only and prefixed with 'gsc_' to avoid conflicts.
 *
 * Authentication:
 *     Option 1 (Recommended): OAuth credentials file
 *         1. Create OAuth client ID at https://console.cloud.google.com/apis/credentials
 *         2. Download JSON as 'client_secret.json' in this directory
 *         3. Run: npm run auth
 *         4. Complete browser auth flow
 *
 *     Option 2: Google Application Default Credentials (ADC)
 *         gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { zodToJsonSchema } from "zod-to-json-schema";
import { tools, handleToolCall } from "./tools.js";

// Create MCP server
const server = new Server(
  {
    name: "gsc-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Handle tool listing
server.setRequestHandler(ListToolsRequestSchema, async () => {
  const mcpTools: Tool[] = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: zodToJsonSchema(tool.inputSchema) as Tool["inputSchema"],
  }));

  return { tools: mcpTools };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  const result = await handleToolCall(name, args || {});

  return {
    content: [
      {
        type: "text",
        text: result,
      },
    ],
  };
});

// Main entry point
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
