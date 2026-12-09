// Batch: everyday units (unit converters, a screen resolution calculator, and health calculators).
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Units', rows: [
    ['Unit Converter', 'Convert length, weight, volume, temperature, data size and more in one place.', '', 'cat', 'text'],
    ['Length Converter', 'Convert between metres, feet, inches, miles and other lengths.', '', 'cat', 'text'],
    ['Area Converter', 'Convert square metres, square feet, acres, hectares and other areas.', '', 'cat', 'text'],
    ['Volume Converter', 'Convert litres, millilitres, cups and US or imperial gallons.', '', 'cat', 'text'],
    ['Weight Converter', 'Convert kilograms, pounds, ounces, stones and other masses.', '', 'cat', 'text'],
    ['Temperature Converter', 'Convert between Celsius, Fahrenheit, Kelvin and Rankine.', '', 'cat', 'text'],
    ['Speed Converter', 'Convert km/h, mph, metres per second, knots and Mach.', '', 'cat', 'text'],
    ['Data Size Converter', 'Convert bits and bytes, with decimal MB and binary MiB kept apart.', '', 'cat', 'text'],
    ['Resolution Calculator', 'Work out megapixels, aspect ratio and pixel density from a screen or image size.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Health', rows: [
    ['BMI Calculator', 'Work out your body mass index and the healthy weight range for your height.', '', 'cat', 'text'],
    ['Calorie Calculator', 'Estimate the calories you burn each day and targets to lose or gain weight.', '', 'cat', 'text'],
    ['Running Pace Calculator', 'Find your pace, finish time or distance, with splits and race predictions.', '', 'cat', 'text'],
  ] },
];
