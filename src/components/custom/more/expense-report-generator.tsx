// Business documents batch: the expense report editor (src/engines/more/lib/business-docs-expense.tsx).
import { ExpenseTool } from '@/engines/more/lib/business-docs-expense';

export default function ExpenseReportGenerator({ slug }: { slug: string; name: string }) {
  return <ExpenseTool slug={slug} />;
}
