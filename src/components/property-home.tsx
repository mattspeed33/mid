"use client";

// The property record's "Home" tab — operational house-manual data imported from
// Notion, modeled as Attio related lists: Utilities, Appliances, Paint colors,
// Flooring. Each is a self-contained Collection (state + inline edit + activity
// logging via the home.ts actions).

import { useState } from "react";
import {
  APPLIANCE_CATEGORIES,
  FLOORING_TYPES,
  PAINT_FINISHES,
  UTILITY_TYPES,
  type Appliance,
  type Flooring,
  type PaintColor,
  type Utility,
} from "@/lib/types";
import { updateProperty } from "@/actions/properties";
import { RecordToast } from "@/components/record-view";
import {
  createAppliance,
  createFlooring,
  createPaintColor,
  createUtility,
  deleteAppliance,
  deleteFlooring,
  deletePaintColor,
  deleteUtility,
  updateAppliance,
  updateFlooring,
  updatePaintColor,
  updateUtility,
} from "@/actions/home";
import { Collection, type Col } from "@/components/related-table";

const UTILITY_COLS: Col<Utility>[] = [
  { key: "type", label: "Type", type: "pill", options: UTILITY_TYPES, width: "130px" },
  { key: "provider", label: "Provider", type: "text", pill: true },
  { key: "account_number", label: "Account #", type: "text", mono: true },
  { key: "phone", label: "Phone", type: "text" },
  { key: "login_url", label: "Login", type: "url" },
  { key: "autopay", label: "Autopay", type: "bool" },
  { key: "monthly_cost", label: "Monthly", type: "money", align: "right" },
];

const APPLIANCE_COLS: Col<Appliance>[] = [
  { key: "category", label: "Category", type: "pill", options: APPLIANCE_CATEGORIES, width: "140px" },
  { key: "name", label: "Name", type: "text" },
  { key: "brand", label: "Brand", type: "text", pill: true },
  { key: "model", label: "Model", type: "text", mono: true },
  { key: "serial", label: "Serial", type: "text", mono: true },
  { key: "warranty_until", label: "Warranty", type: "date" },
  { key: "filter_size", label: "Filter", type: "text" },
  { key: "manual_url", label: "Manual", type: "url" },
];

const PAINT_COLS: Col<PaintColor>[] = [
  { key: "area", label: "Area", type: "text", width: "150px" },
  { key: "brand", label: "Brand", type: "text", pill: true },
  { key: "color_name", label: "Color", type: "text" },
  { key: "color_code", label: "Code", type: "text", mono: true },
  { key: "finish", label: "Finish", type: "select", options: PAINT_FINISHES },
  { key: "notes", label: "Notes", type: "text" },
];

const FLOORING_COLS: Col<Flooring>[] = [
  { key: "area", label: "Area", type: "text", width: "150px" },
  { key: "type", label: "Type", type: "pill", options: FLOORING_TYPES, width: "120px" },
  { key: "brand", label: "Brand", type: "text" },
  { key: "color_style", label: "Color / style", type: "text" },
  { key: "vendor", label: "Vendor", type: "text", pill: true },
  { key: "notes", label: "Notes", type: "text" },
];

export function PropertyHome({
  propertyId,
  utilities,
  appliances,
  paintColors,
  flooring,
  houseRules,
}: {
  propertyId: string;
  utilities: Utility[];
  appliances: Appliance[];
  paintColors: PaintColor[];
  flooring: Flooring[];
  houseRules: string | null;
}) {
  const [toast, setToast] = useState<string | null>(null);
  return (
    <div className="-mt-2">
      <HouseRules
        propertyId={propertyId}
        initial={houseRules ?? ""}
        onError={setToast}
      />
      <Collection<Utility>
        icon={<BoltIcon />}
        title="Utilities"
        defaultOpen
        initial={utilities}
        columns={UTILITY_COLS}
        labelKey="provider"
        empty="No utilities yet."
        create={() => createUtility(propertyId)}
        update={(id, patch) => updateUtility(propertyId, id, patch)}
        remove={(id, label) => deleteUtility(propertyId, id, label)}
        onError={setToast}
      />
      <Collection<Appliance>
        icon={<PlugIcon />}
        title="Appliances"
        initial={appliances}
        columns={APPLIANCE_COLS}
        labelKey="name"
        empty="No appliances yet."
        create={() => createAppliance(propertyId)}
        update={(id, patch) => updateAppliance(propertyId, id, patch)}
        remove={(id, label) => deleteAppliance(propertyId, id, label)}
        onError={setToast}
      />
      <Collection<PaintColor>
        icon={<DropletIcon />}
        title="Paint colors"
        initial={paintColors}
        columns={PAINT_COLS}
        labelKey="color_name"
        empty="No paint colors yet."
        create={() => createPaintColor(propertyId)}
        update={(id, patch) => updatePaintColor(propertyId, id, patch)}
        remove={(id, label) => deletePaintColor(propertyId, id, label)}
        onError={setToast}
      />
      <Collection<Flooring>
        icon={<GridIcon />}
        title="Flooring"
        initial={flooring}
        columns={FLOORING_COLS}
        labelKey="area"
        empty="No flooring yet."
        create={() => createFlooring(propertyId)}
        update={(id, patch) => updateFlooring(propertyId, id, patch)}
        remove={(id, label) => deleteFlooring(propertyId, id, label)}
        onError={setToast}
      />
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

/* ---------- house rules (single guest-facing text block) ---------- */

function HouseRules({
  propertyId,
  initial,
  onError,
}: {
  propertyId: string;
  initial: string;
  onError: (message: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);

  async function save() {
    const next = value.trim();
    if (next === saved.trim()) return;
    setSaved(next);
    try {
      await updateProperty(propertyId, { house_rules: next || null });
    } catch (e) {
      onError("Couldn't save house rules. Check your connection.");
      console.error(e);
    }
  }

  return (
    <section className="border-b border-line py-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-4 w-4 items-center justify-center text-muted">
          <RulesIcon />
        </span>
        <span className="text-[13px] font-medium text-ink">House rules</span>
      </div>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setValue(saved);
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
        rows={3}
        placeholder="Quiet hours, pets, smoking, max occupancy, parking…"
        className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
      />
    </section>
  );
}

/* ---------- section icons (monochrome line, Attio-style) ---------- */

const ip = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.3,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function BoltIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <path d="M8.5 2 4 9h3.5l-.5 5 4.5-7H8l.5-5Z" {...ip} />
    </svg>
  );
}
function PlugIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <path d="M5.5 2v3M10.5 2v3M3.5 5h9v2a4.5 4.5 0 0 1-9 0V5ZM8 11.5V14" {...ip} />
    </svg>
  );
}
function DropletIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <path d="M8 2.5c2.5 3 4 5 4 7a4 4 0 0 1-8 0c0-2 1.5-4 4-7Z" {...ip} />
    </svg>
  );
}
function GridIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" {...ip} />
      <path d="M2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11" {...ip} />
    </svg>
  );
}
function RulesIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
      <path d="M4 2.5h8v11H4zM6 6h4M6 8.5h4M6 11h2.5" {...ip} />
    </svg>
  );
}
