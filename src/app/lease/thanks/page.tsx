import { ExitButton } from "@/components/exit-button";

export const dynamic = "force-dynamic";

// Shown after a guest signs their lease. Public (covered by /lease/(.*) in proxy).
export default function LeaseThanksPage() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="card w-full p-8">
        <div className="mb-3 text-[28px]">✓</div>
        <h1 className="text-[16px] font-semibold text-ink">
          Your lease is signed
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          Thank you. A printable copy has been emailed to you for your records.
        </p>
        <div className="mt-6">
          <ExitButton />
        </div>
      </div>
    </div>
  );
}
