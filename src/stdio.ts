#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadOptions } from './config.js';
import { createServer } from './server.js';

const options = loadOptions(process.env);

serveStdio(() => createServer(options));
