#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadOptions } from './config.js';
import { createServer } from './server.js';

try {
  const options = loadOptions(process.env);
  serveStdio(() => createServer(options));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
