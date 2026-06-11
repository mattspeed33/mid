import { getEntityPrefs, getSettings } from "@/actions/settings";
import { emailStatus } from "@/actions/email";
import { SettingsView } from "@/components/settings-view";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, entityPrefs, email] = await Promise.all([
    getSettings(),
    getEntityPrefs(),
    emailStatus(),
  ]);
  return (
    <SettingsView
      settings={settings}
      entityPrefs={entityPrefs}
      emailKeyConfigured={email.configured}
    />
  );
}
