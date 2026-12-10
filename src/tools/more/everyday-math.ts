// Batch: everyday maths. Calculators, statistics, a hands-on scientific calculator and random generators.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Math', rows: [
    ['Scientific Calculator', 'A full scientific calculator with trigonometry, logarithms, memory and history.', '', 'cat', 'custom', [
      ['Type or tap', 'Use the keys on screen or your keyboard.'],
      ['See the answer as you go', 'The result shows before you press equals.'],
      ['Look back', 'Past sums stay in the history while this tab is open.'],
    ]],
    ['Fraction Calculator', 'Add, subtract, multiply or divide fractions and mixed numbers, with exact answers.', '', 'cat', 'text'],
    ['Percentage Change Calculator', 'See how much a value rose or fell, as a percentage.', '', 'cat', 'text'],
    ['Average Calculator', 'Find the mean, median and mode of a list of numbers.', '', 'cat', 'text'],
    ['Weighted Average Calculator', 'Average values that count for different amounts, such as graded coursework.', '', 'cat', 'text'],
    ['Ratio Calculator', 'Simplify a ratio, or split a total between parts in a given ratio.', '', 'cat', 'text'],
    ['Proportion Calculator', 'Solve a proportion for its one missing value.', '', 'cat', 'text'],
    ['Exponent and Root Calculator', 'Raise a number to any power, or take its square, cube or nth root.', '', 'cat', 'text'],
    ['Logarithm Calculator', 'Work out logarithms in any base, plus natural, base 10 and base 2.', '', 'cat', 'text'],
    ['Quadratic Equation Solver', 'Find the roots, vertex and factored form of any quadratic equation.', '', 'cat', 'text'],
    ['Modulo Calculator', 'Find the remainder and quotient of a division, including negative numbers.', '', 'cat', 'text'],
    ['GCD and LCM Calculator', 'Find the greatest common divisor and least common multiple of whole numbers.', '', 'cat', 'text'],
    ['Prime Number Checker', 'Check whether a number is prime and break it into prime factors.', '', 'cat', 'text'],
    ['Factorial Calculator', 'Get the exact factorial of any whole number up to 5,000.', '', 'cat', 'text'],
    ['Roman Numeral Converter', 'Turn numbers into Roman numerals, and Roman numerals back into numbers.', '', 'cat', 'text'],
    ['Statistics Calculator', 'Get the mean, median, quartiles, variance and standard deviation of your data.', '', 'cat', 'text'],
    ['Standard Deviation Calculator', 'Work out sample and population standard deviation, with every step shown.', '', 'cat', 'text'],
    ['Percentile Calculator', 'Find the value at any percentile, or the percentile rank of a value.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Random', rows: [
    ['Random Picker', 'Pick random winners from a list, or shuffle the whole list fairly.', '', 'cat', 'text'],
    ['Random Name Generator', 'Make up random first names, surnames and usernames for testing or games.', '', 'cat', 'text'],
    ['Random Color Generator', 'Make random colours with their HEX, RGB and HSL codes.', '', 'cat', 'text'],
  ] },
];
