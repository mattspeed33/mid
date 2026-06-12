import {
  getEntityPrefs,
  getEntityStripeStatus,
  getSettings,
} from "@/actions/settings";
import { emailStatus } from "@/actions/email";
import { SettingsView } from "@/components/settings-view";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, entityPrefs, email, stripeStatus] = await Promise.all([
    getSettings(),
    getEntityPrefs(),
    emailStatus(),
    getEntityStripeStatus(),
  ]);
  return (
    <SettingsView
      settings={settings}
      entityPrefs={entityPrefs}
      emailKeyConfigured={email.configured}
      platformSender={process.env.PLATFORM_FROM_EMAIL ?? null}
      entityStripeStatus={stripeStatus}
    />
  );
}
