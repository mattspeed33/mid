"use client";

import { useState } from "react";
import { categorize } from "@/actions/categorize";
import { parseRelayCsv } from "@/lib/csv-parser";
import type { ParsedTxn, Property, ReviewRow } from "@/lib/types";
import { ReviewTable } from "./review-table";

type Phase = "select" | "categorizing" | "review";

export function CsvUpload({ properties }: { properties: Property[] }) {
  const [phase, setPhase] = useState<Phase>("select");
  const [fileName, setFileName] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [parsed, setParsed] = useState<ParsedTxn[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError(null);
    const text = await file.text();
    const { rows, errors } = parseRelayCsv(text);
    setParsed(rows);
    setParseErrors(errors);
  }

  async function runCategorize() {
    if (parsed.length === 0 || !source.trim()) return;
    setPhase("categorizing");
    setError(null);
    try {
      const result = await categorize(parsed);
      setReviewRows(result);
      setPhase("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Categorization failed.");
      setPhase("select");
    }
  }

  if (phase === "review") {
    return (
      <ReviewTable
        initialRows={reviewRows}
        properties={properties}
        source={source.trim()}
      />
    );
  }

  return (
    <div className="max-w-xl">
      <div className="space-y-5">
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-ink">
            Bank account
          </label>
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Relay - 0063"
            className="w-full rounded-md border border-line bg-app px-3 py-2 text-[14px] text-ink outline-none transition-colors focus:border-accent"
          />
          <p className="mt-1 text-[12px] text-faint">
            Which account this statement is from. Stored with each transaction.
          </p>
        </div>

        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-ink">
            Relay CSV
          </label>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={onFile}
            className="block w-full text-[13px] text-muted file:mr-3 file:rounded-md file:border-0 file:bg-surface file:px-3 file:py-1.5 file:text-[13px] file:text-ink hover:file:bg-hover"
          />
          {fileName && (
            <p className="mt-2 text-[13px] text-muted">
              <span className="text-ink">{fileName}</span> ·{" "}
              {parsed.length} transactions parsed
            </p>
          )}
        </div>

        {parseErrors.length > 0 && (
          <div className="rounded-md border border-line bg-surface px-3 py-2 text-[12px] text-muted">
            <p className="mb-1 font-medium text-ink">
              {parseErrors.length} parse{" "}
              {parseErrors.length === 1 ? "note" : "notes"}:
            </p>
            <ul className="space-y-0.5">
              {parseErrors.slice(0, 6).map((er, i) => (
                <li key={i}>{er}</li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <div className="rounded-md bg-expense/10 px-3 py-2 text-[13px] text-expense">
            {error}
          </div>
        )}

        <button
          onClick={runCategorize}
          disabled={parsed.length === 0 || !source.trim() || phase === "categorizing"}
          className="rounded-md bg-accent px-3.5 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {phase === "categorizing"
            ? "Categorizing with Claude…"
            : "Categorize transactions"}
        </button>
      </div>
    </div>
  );
}
