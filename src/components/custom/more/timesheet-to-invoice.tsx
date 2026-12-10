// Business documents batch: time entries become invoice lines, then the invoice editor (src/engines/more/lib/business-docs-time.tsx).
import { TimesheetTool } from '@/engines/more/lib/business-docs-time';

export default function TimesheetToInvoice({ slug }: { slug: string; name: string }) {
  return <TimesheetTool slug={slug} />;
}
