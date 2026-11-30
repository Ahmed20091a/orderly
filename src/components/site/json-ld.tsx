/**
 * Search engine data block. The input is a constant object built in the layout, never user content,
 * and "<" is escaped so the block cannot be closed early. It is a data block, so the script policy
 * does not execute it.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
