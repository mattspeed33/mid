import Papa from "papaparse";
import type { ParsedTxn, TxnType } from "./types";

// Parses a Relay Financial CSV export into ParsedTxn rows. Runs in the browser
// (imported by the upload Client Component).
//
// Observed Relay column order (verify against a real export):
//   Date, Payee, Account #, Transaction Type, Description, Reference,
//   Status, Amount, Currency, Balance
//
// We parse with headers and match columns by name (case-insensitive,
// substring), with a positional fallback when a header is missing or renamed.

const POSITIONAL = {
  date: 0,
  payee: 1,
  type: 3,
  reference: 5,
  amount: 7,
  balance: 9,
} as const;

export interface ParseResult {
  rows: ParsedTxn[];
  errors: string[];
}

function findHeaderIndex(headers: string[], needle: string): number {
  const i = headers.findIndex((h) =>
    h.trim().toLowerCase().includes(needle),
  );
  return i;
}

// "6/9/2026" or "06/09/2026" -> "2026-06-09". Also passes through values that
// already look like ISO dates.
function toIsoDate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, mm, dd, yyyy] = m;
  return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

function toNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  const cleaned = raw.replace(/[$,+\s]/g, "");
  if (cleaned === "" || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeType(raw: string | undefined, amount: number): TxnType {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "spend") return "Spend";
  if (v === "receive") return "Receive";
  // Fall back to the sign of the amount.
  return amount < 0 ? "Spend" : "Receive";
}

export function parseRelayCsv(text: string): ParseResult {
  const errors: string[] = [];
  const parsed = Papa.parse<string[]>(text.trim(), {
    skipEmptyLines: "greedy",
  });

  if (parsed.errors.length) {
    for (const e of parsed.errors.slice(0, 3)) {
      errors.push(`CSV parse: ${e.message} (row ${e.row ?? "?"})`);
    }
  }

  const table = parsed.data as string[][];
  if (table.length === 0) {
    errors.push("The file is empty.");
    return { rows: [], errors };
  }

  // Treat the first row as a header if it contains a recognizable label.
  const first = table[0].map((c) => (c ?? "").toString());
  const looksLikeHeader =
    findHeaderIndex(first, "amount") !== -1 ||
    findHeaderIndex(first, "date") !== -1;

  const headers = looksLikeHeader ? first : [];
  const dataRows = looksLikeHeader ? table.slice(1) : table;

  const idx = {
    date: looksLikeHeader ? findHeaderIndex(headers, "date") : -1,
    payee: looksLikeHeader ? findHeaderIndex(headers, "payee") : -1,
    type: looksLikeHeader ? findHeaderIndex(headers, "transaction type") : -1,
    reference: looksLikeHeader ? findHeaderIndex(headers, "reference") : -1,
    amount: looksLikeHeader ? findHeaderIndex(headers, "amount") : -1,
    balance: looksLikeHeader ? findHeaderIndex(headers, "balance") : -1,
  };

  const col = (row: string[], key: keyof typeof POSITIONAL): string => {
    const headerIdx = idx[key];
    const i = headerIdx >= 0 ? headerIdx : POSITIONAL[key];
    return (row[i] ?? "").toString();
  };

  const rows: ParsedTxn[] = [];
  dataRows.forEach((row, n) => {
    if (row.every((c) => (c ?? "").toString().trim() === "")) return;

    const isoDate = toIsoDate(col(row, "date"));
    const amount = toNumber(col(row, "amount"));
    const payee = col(row, "payee").trim();

    if (!isoDate || amount == null || !payee) {
      errors.push(
        `Row ${n + 1}: skipped (need a valid date, payee, and amount).`,
      );
      return;
    }

    rows.push({
      date: isoDate,
      payee,
      transaction_type: normalizeType(col(row, "type"), amount),
      reference: col(row, "reference").trim() || null,
      amount,
      balance: toNumber(col(row, "balance")),
    });
  });

  if (rows.length === 0 && errors.length === 0) {
    errors.push("No transaction rows found.");
  }

  return { rows, errors };
}
