import { redirect } from "next/navigation";
import { getSettings } from "@/actions/settings";
import { gmailStatus } from "@/actions/gmail";
import { OnboardingWizard } from "@/components/onboarding-wizard";

export const dynamic = "force-dynamic";

const LAST_STEP = 3;

// First-run setup wizard. New signups land here (see the SignUp redirect prop
// and the home page's onboarded_at gate); a returning, already-onboarded owner
// who navigates here directly is bounced back to the dashboard.
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const [settings, gmail] = await Promise.all([getSettings(), gmailStatus()]);

  if (settings.onboarded_at) redirect("/");

  const stepParam = Number(sp.step);
  const initialStep = Number.isFinite(stepParam)
    ? Math.max(0, Math.min(LAST_STEP, stepParam))
    : 0;
  const gmailFlag =
    sp.gmail === "connected" || sp.gmail === "error" ? sp.gmail : null;

  return (
    <OnboardingWizard
      settings={settings}
      gmail={gmail}
      initialStep={initialStep}
      gmailFlag={gmailFlag}
    />
  );
}
