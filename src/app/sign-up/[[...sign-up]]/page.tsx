import { SignUp } from "@clerk/nextjs";

export default function SignUpPage() {
  // New signups land on the dashboard with the setup wizard floating over it
  // (home renders the wizard whenever onboarded_at is unset). fallbackRedirectUrl
  // still respects an explicit redirect_url param if one was already in flight.
  return <SignUp fallbackRedirectUrl="/" />;
}
