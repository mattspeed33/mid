import Link from "next/link";
import { listProperties } from "@/actions/properties";
import { CsvUpload } from "@/components/csv-upload";

export const dynamic = "force-dynamic";
// Headroom for the Claude categorization call on large statements (Vercel
// default is short; Hobby allows up to 60s, Pro up to 300s).
export const maxDuration = 60;

export default async function UploadPage() {
  const properties = await listProperties();

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <Link
        href="/transactions"
        className="mb-5 inline-block text-[13px] text-muted transition-colors hover:text-ink"
      >
        ← Transactions
      </Link>
      <h1 className="text-[22px] font-semibold tracking-tight text-ink">
        Upload statement
      </h1>
      <p className="mt-1 text-[13px] text-muted">
        Claude reads each transaction and suggests a Schedule E category and
        property. You review before anything is saved.
      </p>

      <div className="mt-8">
        <CsvUpload properties={properties} />
      </div>
    </div>
  );
}
