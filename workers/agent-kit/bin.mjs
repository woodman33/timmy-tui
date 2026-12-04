#!/usr/bin/env node
import { cli } from './kit.mjs';

process.exitCode = await cli(process.argv.slice(2));
