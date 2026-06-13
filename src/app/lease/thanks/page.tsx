import { ExitButton } from "@/components/exit-button";

export const dynamic = "force-dynamic";

// Shown after a guest signs their lease. Public (covered by /lease/(.*) in proxy).
export default async function LeaseThanksPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="card w-full p-8">
        <div className="mb-3 text-[28px]">✓</div>
        <h1 className="text-[16px] font-semibold text-ink">
          Your lease is signed
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          Thank you. A PDF copy has been emailed to you for your records.
        </p>
        {token && (
          <a
            href={`/lease/${token}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-block text-[13px] text-accent hover:opacity-80"
          >
            Download your signed lease (PDF)
          </a>
        )}
        <div className="mt-6">
          <ExitButton />
        </div>
      </div>
    </div>
  );
}
