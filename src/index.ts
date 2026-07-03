#!/usr/bin/env node
import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TronbytClient } from "./client.js";
import { loadConfig } from "./config.js";
import { registerTools } from "./tools.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(`tronbyt-mcp: ${(error as Error).message}`);
    process.exit(1);
  }

  const server = new McpServer({ name: "tronbyt", version });
  registerTools(server, new TronbytClient(config));
  await server.connect(new StdioServerTransport());
}

main().catch((error) => {
  console.error(`tronbyt-mcp: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
