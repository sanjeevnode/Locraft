// Batch: everyday money calculators, plus Number to Words for the Math group.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Money', rows: [
    ['Compound Interest Calculator', 'See how savings grow with compound interest and monthly deposits, year by year.', '', 'cat', 'text'],
    ['Simple Interest Calculator', 'Work out simple interest and the total to repay or receive.', '', 'cat', 'text'],
    ['EMI Calculator', 'Find your monthly loan EMI, the total interest and a month-by-month schedule.', '', 'cat', 'text'],
    ['Loan Calculator', 'Work out loan payments and interest, paid monthly, fortnightly or weekly.', '', 'cat', 'text'],
    ['Mortgage Calculator', 'Estimate a monthly mortgage payment with property tax, insurance and a yearly schedule.', '', 'cat', 'text'],
    ['SIP Calculator', 'Estimate what a monthly SIP could grow to, with an optional yearly step-up.', '', 'cat', 'text'],
    ['Savings Goal Calculator', 'Find how long a savings goal takes, or what to save each month.', '', 'cat', 'text'],
    ['Inflation Calculator', 'See what things may cost in future and how inflation shrinks your money.', '', 'cat', 'text'],
    ['CAGR Calculator', 'Work out the compound annual growth rate between a start and end value.', '', 'cat', 'text'],
    ['Rule of 72 Calculator', 'Estimate how many years money takes to double, or the rate you need.', '', 'cat', 'text'],
    ['Discount Calculator', 'Find the sale price and your savings, even with two discounts stacked.', '', 'cat', 'text'],
    ['Tip Calculator', 'Work out the tip and the total, and split it between people.', '', 'cat', 'text'],
    ['Split Bill Calculator', 'Split a bill with tax and tip so everyone pays a fair share.', '', 'cat', 'text'],
    ['Unit Price Calculator', 'Compare up to four packs by price per unit to find the best value.', '', 'cat', 'text'],
    ['VAT Calculator', 'Add or remove VAT, GST or sales tax and see net, tax and gross.', '', 'cat', 'text'],
    ['Salary Calculator', 'Convert pay between hourly, daily, weekly, monthly and yearly amounts.', '', 'cat', 'text'],
    ['Electricity Cost Calculator', 'Work out what a device costs to run per day, month and year.', '', 'cat', 'text'],
    ['Fuel Cost Calculator', 'Work out the fuel a trip needs and what it costs, split between people.', '', 'cat', 'text'],
    ['Amount in Words', 'Write a money amount in words for cheques and invoices.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Math', rows: [
    ['Number to Words', 'Write any number in English words, with ordinals and Indian lakh and crore.', '', 'cat', 'text'],
  ] },
];
