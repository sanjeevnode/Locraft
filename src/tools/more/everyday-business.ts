// Batch: everyday business. Calculators for pricing, pay and ads, a UTM link builder, barcodes and a Wi-Fi QR code.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Business', rows: [
    ['Break-even Calculator', 'Find how many units you must sell to cover your fixed costs.', '', 'cat', 'text'],
    ['Profit Margin Calculator', 'Get profit, margin and markup from cost and price, or price from a margin.', '', 'cat', 'text'],
    ['Markup Calculator', 'Get a price from a cost and markup, or the markup from a price.', '', 'cat', 'text'],
    ['Commission Calculator', 'Work out sales commission, flat or in up to three tiers, plus base pay.', '', 'cat', 'text'],
    ['Freelance Rate Calculator', 'Find the hourly and day rate that covers your income goal, costs and tax.', '', 'cat', 'text'],
    ['Revenue Calculator', 'Work out monthly revenue and project it forward with steady growth.', '', 'cat', 'text'],
    ['ROI Calculator', 'Work out the return on an investment, in total and per year.', '', 'cat', 'text'],
    ['ROAS Calculator', 'Work out return on ad spend and the ROAS you need to break even.', '', 'cat', 'text'],
    ['CPC Calculator', 'Work out cost per click, or solve for the total cost or the clicks.', '', 'cat', 'text'],
    ['CPM Calculator', 'Work out cost per thousand impressions, or solve for the cost or impressions.', '', 'cat', 'text'],
    ['CTR Calculator', 'Work out the click-through rate from clicks and impressions.', '', 'cat', 'text'],
    ['Conversion Rate Calculator', 'Work out the conversion rate and the visitors you need for a goal.', '', 'cat', 'text'],
    ['UTM Link Builder', 'Add UTM tags to a link so analytics shows where visitors came from.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Codes', rows: [
    ['Barcode Generator', 'Make Code 128, Code 39, EAN-13, EAN-8 and UPC-A barcodes as PNG or SVG.', 'PNG,SVG', 'cat', 'text'],
    ['EAN-13 Barcode Generator', 'Make an EAN-13 product barcode, with the check digit added or checked.', 'PNG,SVG', 'cat', 'text'],
    ['UPC-A Barcode Generator', 'Make a UPC-A product barcode, with the check digit added or checked.', 'PNG,SVG', 'cat', 'text'],
    ['Wi-Fi QR Code Generator', 'Make a QR code that joins your Wi-Fi network when a phone scans it.', 'PNG,SVG', 'cat', 'text'],
  ] },
];
