const BODY = [
  "Contact: mailto:orderlyeg.app@gmail.com",
  "Expires: 2027-06-01T00:00:00.000Z",
  "Preferred-Languages: ar, en",
  "Canonical: https://orderly-eg.vercel.app/.well-known/security.txt",
  "Policy: https://orderly-eg.vercel.app/contact",
  "",
].join("\n");

export const dynamic = "force-static";

export function GET() {
  return new Response(BODY, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
