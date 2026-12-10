// Batch data-studio: the "Try an example" files. Small tables that show what each tool does.

const REGIONS = ['North', 'South', 'East', 'West'];
const PRODUCTS: [string, number][] = [['Desk lamp', 34.5], ['Notebook', 4.25], ['Water bottle', 18], ['Backpack', 59.99], ['Headphones', 89]];

/** 60 orders over 2025: dates, regions, products, units and money, a few blanks and a returned flag. */
export function salesSample(): string {
  const lines = ['Order ID,Date,Region,Product,Units,Unit price,Revenue,Returned,Rating'];
  let x = 7;
  const next = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < 60; i++) {
    const month = 1 + Math.floor((i / 60) * 12);
    const day = 1 + Math.floor(next() * 28);
    const [product, price] = PRODUCTS[Math.floor(next() * PRODUCTS.length)];
    const region = REGIONS[Math.floor(next() * REGIONS.length)];
    const units = 1 + Math.floor(next() * 12);
    const rating = next() < 0.15 ? '' : String(3 + Math.floor(next() * 3));
    const returned = next() < 0.1 ? 'yes' : 'no';
    lines.push([`A-${1001 + i}`, `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, region, product, units, price.toFixed(2), (units * price).toFixed(2), returned, rating].join(','));
  }
  return `${lines.join('\n')}\n`;
}

/** A messy contact list: spaces around values, repeats, a blank row, mixed case and empty cells. */
export function messySample(): string {
  return [
    'Full name,Email,City,Plan,Joined',
    '  ada lovelace ,ADA@EXAMPLE.COM,london,Pro,2024-01-15',
    'Grace Hopper,grace@example.com, New York ,Free,2024-02-03',
    'alan turing,alan@example.com,manchester,,2024-02-19',
    'Grace Hopper,grace@example.com, New York ,Free,2024-02-03',
    ',,,,',
    'Katherine Johnson,katherine@example.com,hampton,Pro,2024-03-08',
    'margaret hamilton , margaret@example.com,BOSTON,Team,',
    'Tim Berners-Lee,tim@example.com,london,,2024-04-22',
    'radia perlman,radia@example.com,  seattle,Free,2024-05-30',
  ].join('\n') + '\n';
}

/** 40 large cities with their country, continent, and rounded metro population and area (examples, not a source). */
export function citiesSample(): string {
  const rows: [string, string, string, number, number][] = [
    ['Tokyo', 'Japan', 'Asia', 37194000, 2194], ['Delhi', 'India', 'Asia', 32941000, 1484], ['Shanghai', 'China', 'Asia', 29210000, 6341],
    ['Dhaka', 'Bangladesh', 'Asia', 23210000, 306], ['São Paulo', 'Brazil', 'South America', 22620000, 1521], ['Cairo', 'Egypt', 'Africa', 22183000, 3085],
    ['Mexico City', 'Mexico', 'North America', 22281000, 1485], ['Beijing', 'China', 'Asia', 21766000, 16411], ['Mumbai', 'India', 'Asia', 21297000, 603],
    ['Osaka', 'Japan', 'Asia', 19013000, 225], ['Karachi', 'Pakistan', 'Asia', 17236000, 3780], ['Chongqing', 'China', 'Asia', 17341000, 82403],
    ['Istanbul', 'Turkey', 'Europe', 15847000, 5461], ['Buenos Aires', 'Argentina', 'South America', 15490000, 203], ['Kolkata', 'India', 'Asia', 15333000, 206],
    ['Lagos', 'Nigeria', 'Africa', 15946000, 1171], ['Kinshasa', 'DR Congo', 'Africa', 16316000, 9965], ['Manila', 'Philippines', 'Asia', 14667000, 43],
    ['Rio de Janeiro', 'Brazil', 'South America', 13728000, 1255], ['Guangzhou', 'China', 'Asia', 14284000, 7434], ['Lahore', 'Pakistan', 'Asia', 13979000, 1772],
    ['Moscow', 'Russia', 'Europe', 12680000, 2511], ['Bangalore', 'India', 'Asia', 13608000, 741], ['Paris', 'France', 'Europe', 11208000, 105],
    ['Bogotá', 'Colombia', 'South America', 11344000, 1587], ['Jakarta', 'Indonesia', 'Asia', 11249000, 664], ['Chennai', 'India', 'Asia', 11776000, 426],
    ['Lima', 'Peru', 'South America', 11204000, 2672], ['Bangkok', 'Thailand', 'Asia', 11070000, 1569], ['Seoul', 'South Korea', 'Asia', 9976000, 605],
    ['London', 'United Kingdom', 'Europe', 9648000, 1572], ['Tehran', 'Iran', 'Asia', 9500000, 730], ['Chicago', 'United States', 'North America', 8937000, 606],
    ['Luanda', 'Angola', 'Africa', 9292000, 2418], ['New York', 'United States', 'North America', 18937000, 784], ['Los Angeles', 'United States', 'North America', 12534000, 1302],
    ['Madrid', 'Spain', 'Europe', 6751000, 604], ['Toronto', 'Canada', 'North America', 6372000, 630], ['Sydney', 'Australia', 'Oceania', 5121000, 12368],
    ['Nairobi', 'Kenya', 'Africa', 5325000, 696],
  ];
  const csv = rows.map(([city, country, continent, pop, area]) => [city, country, continent, pop, area, (pop / area).toFixed(0)].join(','));
  return `City,Country,Continent,Population,Area (km²),People per km²\n${csv.join('\n')}\n`;
}
