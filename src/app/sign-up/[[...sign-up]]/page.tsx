import { SignUp } from "@clerk/nextjs";

export default function SignUpPage() {
  // New signups go straight into the setup wizard instead of the empty
  // dashboard. fallbackRedirectUrl still respects an explicit redirect_url
  // param if one was already in flight.
  return <SignUp fallbackRedirectUrl="/onboarding" />;
}
