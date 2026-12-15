#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, version } from "./mcp.js";
import { runCli } from "./cli.js";

const args = process.argv.slice(2);
if (args.length === 0 || (args.length === 1 && args[0] === "--stdio")) {
  await createServer().connect(new StdioServerTransport());
} else {
  runCli(args, version);
}
