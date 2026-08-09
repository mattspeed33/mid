import {
  getEntityPrefs,
  getEntityStripeStatus,
  getSettings,
} from "@/actions/settings";
import { emailStatus } from "@/actions/email";
import { gmailStatus } from "@/actions/gmail";
import { getLeaseTemplate } from "@/actions/leases";
import { slackStatus } from "@/actions/slack";
import { appOrigin } from "@/lib/lead-context";
import { SettingsView } from "@/components/settings-view";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [
    settings,
    entityPrefs,
    email,
    gmail,
    stripeStatus,
    leaseTemplate,
    origin,
    slack,
  ] = await Promise.all([
    getSettings(),
    getEntityPrefs(),
    emailStatus(),
    gmailStatus(),
    getEntityStripeStatus(),
    getLeaseTemplate(),
    // Resolved server-side from the request host so the webhook URL shown to
    // the operator is the real one for wherever this is running, not a guess.
    appOrigin(),
    slackStatus(),
  ]);
  return (
    <SettingsView
      settings={settings}
      entityPrefs={entityPrefs}
      emailKeyConfigured={email.configured}
      platformSender={process.env.PLATFORM_FROM_EMAIL ?? null}
      gmail={gmail}
      leaseBody={leaseTemplate.body}
      entityStripeStatus={stripeStatus}
      webhookUrl={`${origin}/api/webhooks/stripe`}
      slack={slack}
      slackUrls={{
        redirect: `${origin}/api/oauth/slack/callback`,
        interactivity: `${origin}/api/webhooks/slack`,
      }}
    />
  );
}
