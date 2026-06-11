"use client";

import { useState } from "react";
import {
  CATEGORIES,
  ENTITIES,
  DEFAULT_SETTINGS,
  type Category,
  type Entity,
  type EntityPref,
  type Settings,
} from "@/lib/types";
import { formatMoney } from "@/lib/format";
import { updateEntityPref, updateSettings } from "@/actions/settings";
import {
  FieldRow,
  MoneyField,
  NumberField,
  RecordToast,
  Tabs,
  TextField,
} from "@/components/record-view";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SWATCHES = [
  "oklch(0.55 0.13 285)",
  "oklch(0.56 0.11 215)",
  "oklch(0.6 0.12 200)",
  "oklch(0.58 0.13 158)",
  "oklch(0.64 0.13 70)",
  "oklch(0.64 0.16 40)",
  "oklch(0.58 0.18 25)",
  "oklch(0.6 0.15 340)",
];

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2.5 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";

export function SettingsView({
  settings,
  entityPrefs,
}: {
  settings: Settings;
  entityPrefs: EntityPref[];
}) {
  const [s, setS] = useState(settings);
  const [prefs, setPrefs] = useState<Record<Entity, EntityPref | undefined>>(
    () => {
      const m = {} as Record<Entity, EntityPref | undefined>;
      for (const p of entityPrefs) m[p.entity] = p;
      return m;
    },
  );
  const [toast, setToast] = useState<string | null>(null);

  async function save<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (s[key] === value) return;
    const prev = s;
    setS({ ...s, [key]: value });
    try {
      await updateSettings({ [key]: value } as Partial<Settings>);
    } catch (e) {
      setS(prev);
      setToast("Couldn't save setting. Check your connection.");
      console.error(e);
    }
  }

  async function saveEntity(
    entity: Entity,
    patch: Partial<Pick<EntityPref, "display_name" | "color">>,
  ) {
    const prev = prefs;
    setPrefs({
      ...prefs,
      [entity]: {
        entity,
        display_name: prefs[entity]?.display_name ?? null,
        color: prefs[entity]?.color ?? null,
        updated_at: "",
        ...patch,
      },
    });
    try {
      await updateEntityPref(entity, patch);
    } catch (e) {
      setPrefs(prev);
      setToast("Couldn't save entity. Check your connection.");
      console.error(e);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-8 py-8">
      <h1 className="mb-1 text-[15px] font-semibold text-ink">Settings</h1>
      <p className="mb-5 text-[13px] text-muted">
        Business defaults that the rest of the app reads from.
      </p>

      <Tabs
        idBase="settings"
        tabs={[
          {
            id: "general",
            label: "General",
            content: (
              <Card>
                <FieldRow icon="building" label="Company">
                  <TextField
                    value={s.company_name}
                    onSave={(v) => save("company_name", v || "Modernova")}
                  />
                </FieldRow>
                <FieldRow icon="note" label="Subtitle">
                  <TextField
                    value={s.company_subtitle}
                    onSave={(v) =>
                      save("company_subtitle", v || "Property management")
                    }
                  />
                </FieldRow>
              </Card>
            ),
          },
          {
            id: "pricing",
            label: "Pricing",
            content: (
              <>
                <Card>
                  <FieldRow icon="hash" label="Rent basis">
                    <NumberField
                      value={s.rent_days_basis}
                      suffix="days / month"
                      onSave={(v) =>
                        save("rent_days_basis", v ?? DEFAULT_SETTINGS.rent_days_basis)
                      }
                    />
                  </FieldRow>
                  <FieldRow icon="money" label="Cleaning fee">
                    <MoneyField
                      value={s.default_cleaning_fee}
                      format={formatMoney}
                      onSave={(v) => save("default_cleaning_fee", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="money" label="Pet fee">
                    <MoneyField
                      value={s.default_pet_fee}
                      format={formatMoney}
                      onSave={(v) => save("default_pet_fee", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="clock" label="Check-in">
                    <TextField
                      value={s.default_check_in_time}
                      onSave={(v) => save("default_check_in_time", v)}
                    />
                  </FieldRow>
                  <FieldRow icon="clock" label="Check-out">
                    <TextField
                      value={s.default_check_out_time}
                      onSave={(v) => save("default_check_out_time", v)}
                    />
                  </FieldRow>
                </Card>
                <p className="mt-3 text-[12px] text-muted">
                  Reservation rent is prorated as{" "}
                  <span className="text-ink">
                    nights × (monthly rent ÷ {s.rent_days_basis})
                  </span>{" "}
                  + cleaning + pet. New properties inherit these fee and time
                  defaults.
                </p>
              </>
            ),
          },
          {
            id: "entities",
            label: "Entities",
            content: (
              <div className="space-y-4">
                {ENTITIES.map((e) => {
                  const pref = prefs[e];
                  const color = pref?.color ?? SWATCHES[0];
                  return (
                    <Card key={e}>
                      <div className="mb-3 flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[13px] font-medium text-ink">
                          {pref?.display_name || e}
                        </span>
                        <span className="text-[12px] text-faint">({e})</span>
                      </div>
                      <FieldRow icon="building" label="Name">
                        <TextField
                          value={pref?.display_name ?? null}
                          onSave={(v) =>
                            saveEntity(e, { display_name: v || e })
                          }
                        />
                      </FieldRow>
                      <FieldRow icon="tag" label="Color">
                        <div className="flex flex-wrap gap-1.5 py-1">
                          {SWATCHES.map((sw) => (
                            <button
                              key={sw}
                              aria-label={`Set color ${sw}`}
                              onClick={() => saveEntity(e, { color: sw })}
                              className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                                color === sw
                                  ? "ring-2 ring-accent ring-offset-1"
                                  : ""
                              }`}
                              style={{ backgroundColor: sw }}
                            />
                          ))}
                        </div>
                      </FieldRow>
                    </Card>
                  );
                })}
              </div>
            ),
          },
          {
            id: "accounting",
            label: "Accounting & AI",
            content: (
              <Card>
                <FieldRow icon="status" label="Auto-categorize">
                  <Toggle
                    checked={s.auto_categorize}
                    onChange={(v) => save("auto_categorize", v)}
                  />
                </FieldRow>
                <FieldRow icon="tag" label="Default category">
                  <select
                    value={s.default_category}
                    onChange={(e) =>
                      save("default_category", e.target.value as Category)
                    }
                    className={SELECT}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                <FieldRow icon="building" label="Default entity">
                  <select
                    value={s.default_entity ?? ""}
                    onChange={(e) =>
                      save(
                        "default_entity",
                        (e.target.value || null) as Entity | null,
                      )
                    }
                    className={SELECT}
                  >
                    <option value="">None</option>
                    {ENTITIES.map((en) => (
                      <option key={en} value={en}>
                        {en}
                      </option>
                    ))}
                  </select>
                </FieldRow>
                <FieldRow icon="calendar" label="Fiscal year">
                  <select
                    value={s.fiscal_year_start_month}
                    onChange={(e) =>
                      save("fiscal_year_start_month", Number(e.target.value))
                    }
                    className={SELECT}
                  >
                    {MONTHS.map((mo, i) => (
                      <option key={mo} value={i + 1}>
                        Starts {mo}
                      </option>
                    ))}
                  </select>
                </FieldRow>
              </Card>
            ),
          },
        ]}
      />
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="card p-4">{children}</div>;
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
        checked ? "bg-accent" : "bg-line-strong"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-surface shadow-card transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
