#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const { isAbsolute } = require("node:path");
const readline = require("node:readline");
const { openAccounting } = require("../services/networkAccounting");

async function main() {
  const file = process.env.NETWORK_OPS_ACCOUNTING_DB;
  if (!file || !isAbsolute(file)) throw new Error("NETWORK_OPS_ACCOUNTING_DB must be an absolute private path");
  process.umask(0o077);
  const fd = fs.openSync(file, fs.constants.O_CREAT | fs.constants.O_RDWR | fs.constants.O_NOFOLLOW, 0o600);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o077)) throw new Error("Accounting database must be a private regular file");
  } finally {
    fs.closeSync(fd);
  }
  const storage = openAccounting(file, { readOnly: false });
  let accepted = 0, ignored = 0, lineNumber = 0;
  try {
    for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      lineNumber++;
      if (!line.trim()) continue;
      try {
        if (line.length > 4096) throw new Error("Too long");
        if (storage.record(JSON.parse(line))) accepted++;
        else ignored++;
      } catch {
        throw new Error("Invalid accounting record at line " + lineNumber + "; earlier valid records remain stored");
      }
    }
    console.log(JSON.stringify({ accepted, ignored }));
  } finally {
    storage.close();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
