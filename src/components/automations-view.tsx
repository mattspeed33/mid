"use client";

import { useState } from "react";
import {
  createAutomation,
  deleteAutomation,
  updateAutomation,
} from "@/actions/automations";
import {
  AUTOMATION_TRIGGERS,
  PLATFORMS,
  type Automation,
  type AutomationTrigger,
  type EmailTemplate,
  type Platform,
  type Property,
} from "@/lib/types";
import { RecordToast, Tabs } from "@/components/record-view";
import { TemplatesManager } from "@/components/templates-manager";

const SELECT =
  "h-8 rounded-sm border border-line-strong bg-surface px-2 text-[13px] text-ink shadow-card outline-none transition-colors hover:border-faint focus:border-accent";

const TRIGGER_LABEL: Record<AutomationTrigger, string> = {
  before_check_in: "Before check-in",
  on_check_in: "On check-in day",
  before_check_out: "Before check-out",
};

export function AutomationsView({
  templates,
  automations,
  properties,
}: {
  templates: EmailTemplate[];
  automations: Automation[];
  properties: Property[];
}) {
  return (
    <Tabs
      idBase="automations"
      tabs={[
        {
          id: "templates",
          label: "Templates",
          content: <TemplatesManager initial={templates} />,
        },
        {
          id: "rules",
          label: "Rules",
          content: (
            <RulesManager
              initial={automations}
              templates={templates}
              properties={properties}
            />
          ),
        },
      ]}
    />
  );
}

function RulesManager({
  initial,
  templates,
  properties,
}: {
  initial: Automation[];
  templates: EmailTemplate[];
  properties: Property[];
}) {
  const [items, setItems] = useState<Automation[]>(initial);
  const [toast, setToast] = useState<string | null>(null);
  const tplName = new Map(templates.map((t) => [t.id, t.name]));

  function setField<K extends keyof Automation>(
    id: string,
    key: K,
    value: Automation[K],
  ) {
    setItems((xs) => xs.map((a) => (a.id === id ? { ...a, [key]: value } : a)));
  }

  async function persist(id: string, patch: Partial<Automation>) {
    try {
      await updateAutomation(id, patch);
    } catch (e) {
      setToast("Couldn't save the rule.");
      console.error(e);
    }
  }

  async function add() {
    try {
      const a = await createAutomation();
      setItems((xs) => [...xs, a]);
    } catch (e) {
      setToast("Couldn't create a rule.");
      console.error(e);
    }
  }

  async function remove(id: string) {
    const prev = items;
    setItems((xs) => xs.filter((a) => a.id !== id));
    try {
      await deleteAutomation(id);
    } catch (e) {
      setItems(prev);
      setToast("Couldn't delete the rule.");
      console.error(e);
    }
  }

  function summary(a: Automation): string {
    const tpl = a.template_id ? tplName.get(a.template_id) ?? "a template" : "(no template)";
    if (a.trigger === "on_check_in") return `Sends “${tpl}” on the check-in day.`;
    const when = a.trigger === "before_check_in" ? "before check-in" : "before check-out";
    return `Sends “${tpl}” ${a.offset_days} day${a.offset_days === 1 ? "" : "s"} ${when}.`;
  }

  return (
    <div className="space-y-3">
      <button onClick={add} className="btn btn-secondary">
        + New rule
      </button>

      {items.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-muted">
          No rules yet. Add one to auto-send a template on a schedule.
        </p>
      ) : (
        items.map((a) => (
          <div key={a.id} className="card space-y-3 p-4">
            <div className="flex items-center gap-3">
              <input
                value={a.name}
                onChange={(e) => setField(a.id, "name", e.target.value)}
                onBlur={() => persist(a.id, { name: a.name })}
                placeholder="Rule name"
                className="min-w-0 flex-1 bg-transparent text-[14px] font-medium text-ink outline-none"
              />
              <label className="flex items-center gap-1.5 text-[12px] text-muted">
                <input
                  type="checkbox"
                  checked={a.enabled}
                  onChange={(e) => {
                    setField(a.id, "enabled", e.target.checked);
                    persist(a.id, { enabled: e.target.checked });
                  }}
                  className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                />
                {a.enabled ? "On" : "Off"}
              </label>
              <button
                onClick={() => remove(a.id)}
                className="text-[12px] text-muted transition-colors hover:text-expense"
              >
                Delete
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={a.trigger}
                onChange={(e) => {
                  const trigger = e.target.value as AutomationTrigger;
                  setField(a.id, "trigger", trigger);
                  persist(a.id, { trigger });
                }}
                className={SELECT}
              >
                {AUTOMATION_TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {TRIGGER_LABEL[t]}
                  </option>
                ))}
              </select>
              {a.trigger !== "on_check_in" && (
                <label className="flex items-center gap-1.5 text-[13px] text-muted">
                  <input
                    type="number"
                    min={0}
                    value={a.offset_days}
                    onChange={(e) =>
                      setField(a.id, "offset_days", Number(e.target.value))
                    }
                    onBlur={() => persist(a.id, { offset_days: a.offset_days })}
                    className={`${SELECT} w-16`}
                  />
                  days
                </label>
              )}
              <select
                value={a.template_id ?? ""}
                onChange={(e) => {
                  const template_id = e.target.value || null;
                  setField(a.id, "template_id", template_id);
                  persist(a.id, { template_id });
                }}
                className={SELECT}
              >
                <option value="">No template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select
                value={a.filter_property_id ?? ""}
                onChange={(e) => {
                  const filter_property_id = e.target.value || null;
                  setField(a.id, "filter_property_id", filter_property_id);
                  persist(a.id, { filter_property_id });
                }}
                className={SELECT}
              >
                <option value="">Any property</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={a.filter_platform ?? ""}
                onChange={(e) => {
                  const filter_platform = (e.target.value || null) as Platform | null;
                  setField(a.id, "filter_platform", filter_platform);
                  persist(a.id, { filter_platform });
                }}
                className={SELECT}
              >
                <option value="">Any channel</option>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[12px] text-muted">{summary(a)}</p>
          </div>
        ))
      )}

      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
