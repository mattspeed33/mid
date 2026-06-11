import { getEntityPrefs, getSettings } from "@/actions/settings";
import { SettingsView } from "@/components/settings-view";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, entityPrefs] = await Promise.all([
    getSettings(),
    getEntityPrefs(),
  ]);
  return <SettingsView settings={settings} entityPrefs={entityPrefs} />;
}
