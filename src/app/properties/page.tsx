import { redirect } from "next/navigation";
import { createProperty, listProperties } from "@/actions/properties";
import { PropertyCard } from "@/components/property-card";

export const dynamic = "force-dynamic";

async function addProperty() {
  "use server";
  const p = await createProperty();
  redirect(`/properties/${p.id}`);
}

export default async function PropertiesPage() {
  const properties = await listProperties();

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">
            Properties
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            {properties.length} {properties.length === 1 ? "unit" : "units"}
          </p>
        </div>
        <form action={addProperty}>
          <button
            type="submit"
            className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity duration-150 hover:opacity-90"
          >
            Add property
          </button>
        </form>
      </header>

      {properties.length === 0 ? (
        <div className="mt-12 rounded-lg border border-dashed border-line py-16 text-center">
          <p className="text-[14px] text-muted">No properties yet.</p>
          <p className="mt-1 text-[13px] text-faint">
            Add your first unit to start tracking it.
          </p>
        </div>
      ) : (
        <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((p) => (
            <PropertyCard key={p.id} property={p} />
          ))}
        </div>
      )}
    </div>
  );
}
