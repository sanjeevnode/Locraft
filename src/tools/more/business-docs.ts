// Batch: business documents. Invoices, quotes, receipts, orders, packing slips, bills and expense reports, each
// filled in on one page with a live preview and saved as a PDF. One shared editor (src/engines/more/lib/business-docs-*).
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

const steps = (who: string, check: string): [string, string][] => [
  ['Fill in the details', `Add your business, the ${who} and the items. The preview updates as you type.`],
  ['Check the totals', check],
  ['Download or print', 'Save a PDF with selectable text, or print it. Nothing leaves this device.'],
];

export const sections: MoreSection[] = [
  { category: 'document', group: 'Business documents', rows: [
    ['Invoice Generator', 'Make a clear invoice with tax, discounts and totals, then save it as a PDF.', 'PDF', 'cat', 'custom',
      steps('client', 'Tax, discounts, shipping and the amount in words are worked out for you, including GST for India.')],
    ['Quote and Estimate Generator', 'Write a price quote or estimate with a valid-until date and a line to accept it.', 'PDF', 'cat', 'custom',
      steps('client', 'Set how long the prices hold. The PDF ends with lines for the client to sign.')],
    ['Proforma Invoice Generator', 'Make a proforma invoice to send before the goods ship or the work starts.', 'PDF', 'cat', 'custom',
      steps('buyer', 'Add any advance paid. The document says it is not a tax invoice.')],
    ['Receipt Generator', 'Make a short receipt for a payment, with the method and reference.', 'PDF', 'cat', 'custom', [
      ['Fill in the payment', 'Who paid, how much, the method and the reference.'],
      ['Check the receipt', 'It uses a smaller A5 page by default. You can switch to A4 or US Letter.'],
      ['Download or print', 'Save a PDF with selectable text, or print it. Nothing leaves this device.'],
    ]],
    ['Credit Note Generator', 'Make a credit note that refers to the original invoice and its number.', 'PDF', 'cat', 'custom',
      steps('client', 'Enter the original invoice number and the reason. The total is the credit given.')],
    ['Purchase Order Generator', 'Make a purchase order for a supplier, with a ship-to address and delivery date.', 'PDF', 'cat', 'custom',
      steps('supplier, the ship-to address', 'Set the delivery date and your terms. Tax and totals are worked out for you.')],
    ['Packing Slip Generator', 'List the items and quantities in a parcel, without any prices.', 'PDF', 'cat', 'custom', [
      ['Fill in the order', 'Add the customer, the ship-to address and the order number.'],
      ['List the items', 'Only items and quantities appear. The total quantity is counted for you.'],
      ['Download or print', 'Save a PDF with selectable text, or print it. Nothing leaves this device.'],
    ]],
    ['Simple Bill Generator', 'Make a short bill with just the items, quantities, rates and total.', 'PDF', 'cat', 'custom', [
      ['Add the items', 'Type what was sold, how many and the price. The total updates as you type.'],
      ['Add names if you like', 'Your business and the customer are optional.'],
      ['Download or print', 'Save a PDF with selectable text, or print it. Nothing leaves this device.'],
    ]],
    ['Expense Report Generator', 'List expenses with dates, categories and who paid, with totals by category.', 'PDF,CSV,XLSX', 'cat', 'custom', [
      ['Add the expenses', 'Each one has a date, a category, a description, an amount and who paid.'],
      ['Check the totals', 'Totals by category, and what is owed back after any advance.'],
      ['Download', 'Save it as a PDF, a CSV or an Excel workbook. Nothing leaves this device.'],
    ]],
    ['Timesheet to Invoice', 'Turn hours worked into invoice lines by task or by day, then make the invoice.', 'CSV,PDF', 'cat', 'custom', [
      ['Add your time', 'Type the entries or paste a CSV with dates, tasks, hours and rates.'],
      ['Group the lines', 'Group the hours by task, by day or one line per entry.'],
      ['Make the invoice', 'The lines go into the invoice editor, ready to save as a PDF.'],
    ]],
  ] },
];
