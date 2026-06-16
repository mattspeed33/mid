"use client";

import { useState, useTransition, type ReactNode } from "react";
import { deleteProperty, updateProperty } from "@/actions/properties";
import {
  ENTITIES,
  PROPERTY_STATUSES,
  STRATEGIES,
  type Entity,
  type Property,
  type PropertyInput,
} from "@/lib/types";
import { formatDate, formatMoney } from "@/lib/format";
import { fieldLabel } from "@/lib/field-labels";
import {
  DangerRow,
  FieldRow,
  Highlights,
  MainSection,
  MoneyField,
  NumberField,
  RailHeader,
  RailSection,
  RecordBody,
  RecordToast,
  RecordTopBar,
  SelectField,
  Tabs,
  TextField,
  siblingNav,
  useRouter,
} from "@/components/record-view";

export function PropertyDetail({
  property,
  siblingIds,
  liveStatus,
  highlights,
  reservationCount,
  feedCount,
  reservationsSlot,
  feedsSlot,
  activitySlot,
  homeSlot,
  entityPrefs,
}: {
  property: Property;
  siblingIds: string[];
  liveStatus: { occupied: boolean; until: string | null; nextFrom: string | null };
  highlights: { label: string; value: ReactNode; tone?: "income" | "expense" }[];
  reservationCount: number;
  feedCount: number;
  reservationsSlot: ReactNode;
  feedsSlot: ReactNode;
  activitySlot: ReactNode;
  homeSlot: ReactNode;
  entityPrefs: Record<Entity, { label: string; color: string }>;
}) {
  const entityColor = (e: Entity) => entityPrefs[e]?.color ?? "var(--color-entity-a)";
  const entityName = (e: Entity) => entityPrefs[e]?.label ?? e;
  const router = useRouter();
  const [p, setP] = useState(property);
  const [notesDraft, setNotesDraft] = useState(property.notes ?? "");
  const [toast, setToast] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [saving, setSaving] = useState<keyof PropertyInput | null>(null);

  async function save<K extends keyof PropertyInput>(
    key: K,
    value: PropertyInput[K],
  ) {
    if (p[key] === value) return;
    setSaving(key);
    const prev = p;
    setP({ ...p, [key]: value }); // optimistic
    try {
      await updateProperty(p.id, { [key]: value } as Partial<PropertyInput>);
    } catch (e) {
      setP(prev); // revert on failure
      if (key === "notes") setNotesDraft(prev.notes ?? "");
      setToast(`Couldn't save ${fieldLabel(key)} — check your connection.`);
      console.error(e);
    } finally {
      setSaving(null);
    }
  }

  function remove() {
    startTransition(async () => {
      await deleteProperty(p.id);
      router.push("/properties");
    });
  }

  const nav = siblingNav(siblingIds, p.id, (id) => `/properties/${id}`);

  const rail = (
    <>
      <RailHeader
        initial={(p.name[0] || "?").toUpperCase()}
        tint={entityColor(p.entity)}
        title={p.name}
        onRename={(v) => save("name", v || "Untitled property")}
        meta={`${p.strategy} · ${p.status}`}
      />

      {/* Live status / forecast pill */}
      <div className="mb-1 mt-1">
        <span className="inline-flex items-center gap-2.5 rounded-full border border-line-strong bg-surface py-[7px] pl-3.5 pr-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: liveStatus.occupied ? "#5C7355" : "#C2872B" }}
          />
          <span className="text-[13px] font-semibold text-ink">
            {liveStatus.occupied ? "Occupied now" : "Vacant now"}
          </span>
          {(liveStatus.until || liveStatus.nextFrom) && (
            <>
              <span className="h-3.5 w-px bg-line-strong" />
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[12.5px] font-semibold"
                style={{ background: "#E7ECE2", color: "#5C7355" }}
              >
                {liveStatus.occupied
                  ? `until ${formatDate(liveStatus.until!)}`
                  : `↗ Booked from ${formatDate(liveStatus.nextFrom!)}`}
              </span>
            </>
          )}
        </span>
      </div>

      <RailSection label="Record details">
        <FieldRow icon="building" label="Entity">
          <SelectField
            value={p.entity}
            options={ENTITIES}
            busy={saving === "entity"}
            onSave={(v) => save("entity", v)}
            renderValue={(v) => (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entityColor(v) }}
                />
                {entityName(v)}
              </span>
            )}
          />
        </FieldRow>
        <FieldRow icon="tag" label="Strategy">
          <SelectField
            value={p.strategy}
            options={STRATEGIES}
            busy={saving === "strategy"}
            onSave={(v) => save("strategy", v)}
            renderValue={(v) => v}
          />
        </FieldRow>
        <FieldRow icon="status" label="Status">
          <SelectField
            value={p.status}
            options={PROPERTY_STATUSES}
            busy={saving === "status"}
            onSave={(v) => save("status", v)}
            renderValue={(v) => v}
          />
        </FieldRow>
        <FieldRow icon="pin" label="Address">
          <TextField
            value={p.address}
            busy={saving === "address"}
            onSave={(v) => save("address", v)}
          />
        </FieldRow>
      </RailSection>

      <RailSection label="Access">
        <FieldRow icon="wifi" label="WiFi">
          <TextField
            value={p.wifi_network}
            busy={saving === "wifi_network"}
            onSave={(v) => save("wifi_network", v)}
          />
        </FieldRow>
        <FieldRow icon="lock" label="WiFi pass">
          <TextField
            value={p.wifi_password}
            busy={saving === "wifi_password"}
            mono
            onSave={(v) => save("wifi_password", v)}
          />
        </FieldRow>
        <FieldRow icon="lock" label="Lockbox">
          <TextField
            value={p.lockbox_code}
            busy={saving === "lockbox_code"}
            mono
            onSave={(v) => save("lockbox_code", v)}
          />
        </FieldRow>
        <FieldRow icon="filter" label="Air filter">
          <TextField
            value={p.air_filter_size}
            busy={saving === "air_filter_size"}
            onSave={(v) => save("air_filter_size", v)}
          />
        </FieldRow>
      </RailSection>

      <RailSection label="Financials">
        <FieldRow icon="money" label="Rent">
          <MoneyField
            value={p.monthly_rent}
            format={formatMoney}
            busy={saving === "monthly_rent"}
            onSave={(v) => save("monthly_rent", v)}
          />
        </FieldRow>
        <FieldRow icon="money" label="Price floor">
          <MoneyField
            value={p.floor_price}
            format={formatMoney}
            busy={saving === "floor_price"}
            onSave={(v) => save("floor_price", v)}
          />
        </FieldRow>
        <FieldRow icon="money" label="Mortgage">
          <MoneyField
            value={p.mortgage_payment}
            format={formatMoney}
            busy={saving === "mortgage_payment"}
            onSave={(v) => save("mortgage_payment", v)}
          />
        </FieldRow>
      </RailSection>

      <RailSection label="Stay">
        <FieldRow icon="clock" label="Check-in">
          <TextField
            value={p.check_in_time}
            busy={saving === "check_in_time"}
            onSave={(v) => save("check_in_time", v)}
          />
        </FieldRow>
        <FieldRow icon="clock" label="Check-out">
          <TextField
            value={p.check_out_time}
            busy={saving === "check_out_time"}
            onSave={(v) => save("check_out_time", v)}
          />
        </FieldRow>
        <FieldRow icon="user" label="Guests">
          <NumberField
            value={p.max_guests}
            suffix="guests"
            busy={saving === "max_guests"}
            onSave={(v) => save("max_guests", v)}
          />
        </FieldRow>
        <FieldRow icon="bed" label="Bedrooms">
          <NumberField
            value={p.bedrooms}
            busy={saving === "bedrooms"}
            onSave={(v) => save("bedrooms", v)}
          />
        </FieldRow>
        <FieldRow icon="bath" label="Bathrooms">
          <NumberField
            value={p.bathrooms}
            busy={saving === "bathrooms"}
            onSave={(v) => save("bathrooms", v)}
          />
        </FieldRow>
      </RailSection>

      <RailSection label="Turnover">
        <FieldRow icon="money" label="Cleaning fee">
          <MoneyField
            value={p.cleaning_fee}
            format={formatMoney}
            busy={saving === "cleaning_fee"}
            onSave={(v) => save("cleaning_fee", v)}
          />
        </FieldRow>
        <FieldRow icon="money" label="Pet fee">
          <MoneyField
            value={p.pet_fee}
            format={formatMoney}
            busy={saving === "pet_fee"}
            onSave={(v) => save("pet_fee", v)}
          />
        </FieldRow>
        <FieldRow icon="user" label="Cleaner">
          <TextField
            value={p.cleaner_name}
            busy={saving === "cleaner_name"}
            onSave={(v) => save("cleaner_name", v)}
          />
        </FieldRow>
        <FieldRow icon="phone" label="Cleaner ph.">
          <TextField
            value={p.cleaner_phone}
            busy={saving === "cleaner_phone"}
            onSave={(v) => save("cleaner_phone", v)}
          />
        </FieldRow>
        <FieldRow icon="trash" label="Trash day">
          <TextField
            value={p.trash_day}
            busy={saving === "trash_day"}
            onSave={(v) => save("trash_day", v)}
          />
        </FieldRow>
        <FieldRow icon="car" label="Parking">
          <TextField
            value={p.parking_notes}
            busy={saving === "parking_notes"}
            onSave={(v) => save("parking_notes", v)}
          />
        </FieldRow>
      </RailSection>

      <DangerRow label="Delete property" onConfirm={remove} />
    </>
  );

  return (
    <div className="flex min-h-full flex-col">
      <RecordTopBar
        eyebrow="Property record"
        parent={{ label: "Properties", href: "/properties" }}
        title={p.name}
        nav={nav}
        favoriteKey={`property:${p.id}`}
      />
      <RecordBody rail={rail}>
        <Tabs
          tabs={[
            {
              id: "overview",
              label: "Overview",
              content: (
                <>
                  <Highlights items={highlights} />
                  <MainSection title="Recent reservations">
                    {reservationsSlot}
                  </MainSection>
                </>
              ),
            },
            {
              id: "activity",
              label: "Activity",
              content: <MainSection title="Activity">{activitySlot}</MainSection>,
            },
            {
              id: "home",
              label: "Home",
              content: homeSlot,
            },
            {
              id: "reservations",
              label: "Reservations",
              count: reservationCount,
              content: reservationsSlot,
            },
            {
              id: "feeds",
              label: "Feeds",
              count: feedCount,
              content: feedsSlot,
            },
            {
              id: "notes",
              label: "Notes",
              content: (
                <textarea
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => save("notes", notesDraft.trim() || null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setNotesDraft(p.notes ?? "");
                      (e.target as HTMLTextAreaElement).blur();
                    }
                  }}
                  rows={8}
                  placeholder="Add notes…"
                  className="w-full resize-y rounded-md border border-line bg-app px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors focus:border-accent"
                />
              ),
            },
          ]}
        />
      </RecordBody>
      <RecordToast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
