"use client";

import { useState, useTransition } from "react";
import { signLease } from "@/actions/leases";

// Native click-to-sign: type your full name + agree, and we record the signature
// (name, time, IP) against the exact lease text. The token authorizes it.
export function SignLease({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [signed, setSigned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (signed) {
    return (
      <p className="text-[13px] text-income">
        ✓ Signed — thank you, {name.trim()}. You can close this page.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-muted">Full legal name</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Type your full name"
          className="w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none placeholder:text-faint focus:border-accent"
        />
      </label>
      <label className="flex items-start gap-2 text-[13px] text-ink">
        <input
          type="checkbox"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          className="mt-0.5"
        />
        <span>I have read and agree to the terms of this lease agreement.</span>
      </label>
      {error && <p className="text-[12px] text-expense">{error}</p>}
      <button
        disabled={!name.trim() || !agree || pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await signLease(token, name);
            if (r.ok) setSigned(true);
            else setError(r.error || "Couldn't sign the lease.");
          })
        }
        className="btn btn-primary self-start disabled:opacity-50"
      >
        {pending ? "Signing…" : "Sign lease"}
      </button>
    </div>
  );
}
