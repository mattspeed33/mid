import { notFound } from "next/navigation";
import { getProperty } from "@/actions/properties";
import { PropertyDetail } from "@/components/property-detail";

export const dynamic = "force-dynamic";

export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const property = await getProperty(id);
  if (!property) notFound();
  return <PropertyDetail property={property} />;
}
