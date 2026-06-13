import { notFound } from "next/navigation";
import { getPublicLease } from "@/actions/leases";
import { SignLease } from "@/components/sign-lease";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function LeasePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const lease = await getPublicLease(token);
  if (!lease) notFound();

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <div className="card p-6 sm:p-8">
        <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-ink">
          {lease.body}
        </pre>

        <div className="mt-6 border-t border-line pt-5">
          {lease.status === "signed" ? (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] text-income">
                ✓ Signed by {lease.signer_name}
                {lease.signed_at
                  ? ` on ${formatDate(lease.signed_at.slice(0, 10))}`
                  : ""}
                .
              </p>
              <a
                href={`/lease/${token}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] text-accent hover:opacity-80"
              >
                Download signed PDF
              </a>
            </div>
          ) : (
            <SignLease token={token} />
          )}
        </div>
      </div>
    </div>
  );
}
