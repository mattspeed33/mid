import { supabase } from "@/lib/supabase";
import { renderLeasePdf } from "@/lib/lease-pdf";

export const dynamic = "force-dynamic";

// Public, token-scoped PDF of the lease (with the signature block once signed).
// Covered by the /lease/(.*) public matcher in proxy.ts.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const { data } = await supabase
    .from("leases")
    .select("body, status, signer_name, signed_at")
    .eq("token", token)
    .maybeSingle();
  if (!data || data.status === "void") {
    return new Response("Not found", { status: 404 });
  }
  const pdf = await renderLeasePdf({
    body: data.body as string,
    signerName: (data.signer_name as string) ?? null,
    signedAt: (data.signed_at as string) ?? null,
  });
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="lease.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
