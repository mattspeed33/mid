import { getPublicIntake } from "@/actions/guest-intake";
import { GuestIntakeForm } from "@/components/guest-intake-form";
import { IntakeShell } from "@/components/guest-intake-form";

export const dynamic = "force-dynamic";

// Public, token-scoped (covered by /intake/(.*) in proxy.ts). The token is the
// authorization — getPublicIntake resolves the owner from the row and never
// returns owner_id or anything the guest shouldn't hold.
export default async function IntakePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const intake = await getPublicIntake(token);

  if (!intake) {
    return (
      <IntakeShell companyName={null}>
        <div className="card p-8 text-center">
          <h1 className="text-[20px] font-bold text-ink">This link isn&apos;t valid</h1>
          <p className="mx-auto mt-2 max-w-[38ch] text-[14px] leading-relaxed text-muted">
            It may have expired or been replaced. Reply to your host&apos;s email
            and they&apos;ll send you a fresh one.
          </p>
        </div>
      </IntakeShell>
    );
  }

  return <GuestIntakeForm token={token} intake={intake} />;
}
