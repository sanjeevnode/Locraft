// Business documents batch: opens the shared editor (src/engines/more/lib/business-docs-editor.tsx) for this document.
import { DocTool } from '@/engines/more/lib/business-docs-editor';

export default function InvoiceGenerator({ slug }: { slug: string; name: string }) {
  return <DocTool kind="invoice" slug={slug} />;
}
