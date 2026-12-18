"use strict";

const { count, mac } = require("./networkOperations");
const { isAbsolute } = require("node:path");
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value);
const totals = (rows) => rows.length ? {
  upload: rows.reduce((n, row) => n + BigInt(row.upload), 0n).toString(),
  download: rows.reduce((n, row) => n + BigInt(row.download), 0n).toString(),
} : { upload: null, download: null };

function openAccounting(file, { readOnly = true } = {}) {
  if (!isAbsolute(file) && file !== ":memory:") throw new Error("Use an absolute private database path");
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file, { readOnly });
  if (!readOnly) db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS accounting_session (
      collector TEXT NOT NULL, session TEXT NOT NULL, endpoint TEXT NOT NULL, payment TEXT,
      stamp INTEGER NOT NULL, upload TEXT NOT NULL, download TEXT NOT NULL, closed INTEGER NOT NULL,
      PRIMARY KEY(collector,session)
    );
    CREATE INDEX IF NOT EXISTS accounting_endpoint ON accounting_session(endpoint);
  `);

  function record(raw) {
    const endpoint = mac(raw.endpoint), upload = count(raw.upload), download = count(raw.download);
    if (!endpoint || upload === null || download === null || !id(raw.collector) ||
        !id(raw.session) || (raw.payment != null && !id(raw.payment)) ||
        !Number.isSafeInteger(raw.stamp) || raw.stamp <= 0 || typeof raw.closed !== "boolean") {
      throw new Error("Invalid normalized accounting record");
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const prev = db.prepare("SELECT * FROM accounting_session WHERE collector=? AND session=?")
        .get(raw.collector, raw.session);
      if (prev && (prev.endpoint !== endpoint || (raw.payment && prev.payment !== raw.payment))) {
        throw new Error("Accounting session identity or payment changed");
      }
      if (prev && (raw.stamp <= prev.stamp || prev.closed)) {
        db.exec("COMMIT");
        return false;
      }
      if (prev && (BigInt(upload) < BigInt(prev.upload) || BigInt(download) < BigInt(prev.download))) {
        throw new Error("Counter reset requires a new accounting session ID");
      }
      db.prepare(`INSERT INTO accounting_session VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(collector,session) DO UPDATE SET
        stamp=excluded.stamp,upload=excluded.upload,download=excluded.download,closed=excluded.closed`)
        .run(raw.collector, raw.session, endpoint, prev ? prev.payment : (raw.payment ?? null),
          raw.stamp, upload, download, Number(raw.closed));
      db.exec("COMMIT");
      return true;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  function networkTotals() {
    let upload = 0n, download = 0n, since = null;
    for (const row of db.prepare("SELECT upload,download,stamp FROM accounting_session").iterate()) {
      upload += BigInt(row.upload);
      download += BigInt(row.download);
      since = since === null ? row.stamp : Math.max(since, row.stamp);
    }
    return since === null ? null : { uploadBytes: upload.toString(), downloadBytes: download.toString(), latestRecordAt: new Date(since).toISOString() };
  }

  function metrics(endpoint, activePayment) {
    const rows = db.prepare("SELECT payment,upload,download FROM accounting_session WHERE endpoint=?")
      .all(mac(endpoint));
    const lifetime = totals(rows);
    const paid = totals(id(activePayment) ? rows.filter((r) => r.payment === activePayment) : []);
    return { lifetimeUploadBytes: lifetime.upload, lifetimeDownloadBytes: lifetime.download,
      paidTransactionUploadBytes: paid.upload, paidTransactionDownloadBytes: paid.download };
  }
  return { record, metrics, networkTotals, close: () => db.close() };
}

module.exports = { openAccounting };
