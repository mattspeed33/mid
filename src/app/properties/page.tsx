import { redirect } from "next/navigation";
import { createProperty, listProperties } from "@/actions/properties";
import { PageHeader } from "@/components/page-header";
import { PropertyTable } from "@/components/property-table";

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
      <PageHeader
        title="Properties"
        meta={`${properties.length} ${properties.length === 1 ? "unit" : "units"}`}
        action={
          <form action={addProperty}>
            <button type="submit" className="btn btn-primary">
              Add property
            </button>
          </form>
        }
      />

      <div className="mt-6">
        <PropertyTable properties={properties} />
      </div>
    </div>
  );
}
