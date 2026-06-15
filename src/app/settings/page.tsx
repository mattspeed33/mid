import {
  getEntityPrefs,
  getEntityStripeStatus,
  getSettings,
} from "@/actions/settings";
import { emailStatus } from "@/actions/email";
import { gmailStatus } from "@/actions/gmail";
import { getLeaseTemplate } from "@/actions/leases";
import { getLeadIngestAddress } from "@/actions/leads";
import { getFfStatus } from "@/actions/ff-connect";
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
    leadIngestAddress,
  ] = await Promise.all([
    getSettings(),
    getEntityPrefs(),
    emailStatus(),
    gmailStatus(),
    getEntityStripeStatus(),
    getLeaseTemplate(),
    getLeadIngestAddress(),
  ]);
  const ffStatus = await getFfStatus();
  return (
    <SettingsView
      settings={settings}
      entityPrefs={entityPrefs}
      emailKeyConfigured={email.configured}
      platformSender={process.env.PLATFORM_FROM_EMAIL ?? null}
      gmail={gmail}
      leaseBody={leaseTemplate.body}
      entityStripeStatus={stripeStatus}
      leadIngestAddress={leadIngestAddress}
      ffStatus={ffStatus}
    />
  );
}
