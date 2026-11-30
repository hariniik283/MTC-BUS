#!/usr/bin/env node
import { main } from "../src/cli.js"
main().then(code => process.exit(code), err => { console.error(err.stack || err); process.exit(1) })
