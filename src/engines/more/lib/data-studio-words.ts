// Batch data-studio: word lists for the Mock Data Generator, written for Locraft. Every name, company and street
// is made up or common; emails, phones, web addresses and IP numbers use ranges set aside for examples, so the
// data never points at a real inbox, phone or site.

export const FIRST_NAMES = [
  'Aaliyah', 'Aarav', 'Abigail', 'Adam', 'Aditi', 'Ahmed', 'Aiko', 'Alejandro', 'Alice', 'Amara', 'Amelia', 'Ana', 'Anders', 'Ania', 'Arjun', 'Ava',
  'Ayesha', 'Ben', 'Bianca', 'Bruno', 'Camila', 'Carlos', 'Chen', 'Chloe', 'Daniel', 'Dara', 'David', 'Diego', 'Elena', 'Eli', 'Emeka', 'Emma',
  'Erik', 'Fatima', 'Felix', 'Freya', 'Gabriel', 'Grace', 'Hana', 'Hannah', 'Harper', 'Hiro', 'Ibrahim', 'Ines', 'Isaac', 'Isla', 'Ivan', 'Jack',
  'Jamal', 'James', 'Jana', 'Javier', 'Jia', 'Jonas', 'Julia', 'Kai', 'Kavya', 'Kenji', 'Kofi', 'Lars', 'Laura', 'Leila', 'Leo', 'Liam', 'Lina',
  'Lucas', 'Lucia', 'Maya', 'Mateo', 'Mei', 'Mia', 'Mohammed', 'Nadia', 'Naomi', 'Nia', 'Noah', 'Nora', 'Oliver', 'Olivia', 'Omar', 'Oscar',
  'Priya', 'Rafael', 'Rania', 'Rohan', 'Rosa', 'Ruby', 'Sam', 'Samir', 'Sara', 'Sebastian', 'Sofia', 'Sven', 'Tariq', 'Thomas', 'Tomas', 'Valentina',
  'Wei', 'Yara', 'Yusuf', 'Zara', 'Zoe',
];

export const LAST_NAMES = [
  'Abara', 'Adeyemi', 'Alvarez', 'Andersen', 'Baker', 'Banerjee', 'Becker', 'Bennett', 'Bianchi', 'Brooks', 'Campbell', 'Carter', 'Castro', 'Chen',
  'Clarke', 'Costa', 'Cruz', 'Das', 'Diaz', 'Dubois', 'Edwards', 'Evans', 'Fernandes', 'Fischer', 'Fitzgerald', 'Flores', 'Garcia', 'Gonzalez',
  'Gupta', 'Haddad', 'Hansen', 'Harris', 'Hayes', 'Hughes', 'Ibrahim', 'Ito', 'Jensen', 'Johnson', 'Kaur', 'Khan', 'Kim', 'Kowalski', 'Kumar',
  'Larsen', 'Laurent', 'Lee', 'Lopez', 'Martin', 'Mendes', 'Meyer', 'Miller', 'Moreau', 'Morris', 'Murphy', 'Nakamura', 'Nguyen', 'Novak', 'Nowak',
  'Okafor', 'Oliveira', 'Osei', 'Park', 'Patel', 'Perez', 'Petrov', 'Quinn', 'Ramirez', 'Reyes', 'Ricci', 'Rossi', 'Russo', 'Sato', 'Schmidt',
  'Silva', 'Singh', 'Smith', 'Suzuki', 'Tanaka', 'Taylor', 'Torres', 'Turner', 'Vargas', 'Wagner', 'Walker', 'Wang', 'Watson', 'Weber', 'Williams',
  'Wilson', 'Wong', 'Wright', 'Yamamoto', 'Yilmaz', 'Young', 'Zhang', 'Zielinski',
];

/** [city, region, country, postcode pattern (9 = digit, A = letter), latitude, longitude]. */
export const PLACES: [string, string, string, string, number, number][] = [
  ['Austin', 'Texas', 'United States', '787', 30.27, -97.74],
  ['Portland', 'Oregon', 'United States', '972', 45.52, -122.68],
  ['Denver', 'Colorado', 'United States', '802', 39.74, -104.99],
  ['Chicago', 'Illinois', 'United States', '606', 41.88, -87.63],
  ['Boston', 'Massachusetts', 'United States', '021', 42.36, -71.06],
  ['Seattle', 'Washington', 'United States', '981', 47.61, -122.33],
  ['Atlanta', 'Georgia', 'United States', '303', 33.75, -84.39],
  ['Toronto', 'Ontario', 'Canada', 'M9A 9A9', 43.65, -79.38],
  ['Vancouver', 'British Columbia', 'Canada', 'V9A 9A9', 49.28, -123.12],
  ['Montreal', 'Quebec', 'Canada', 'H9A 9A9', 45.5, -73.57],
  ['Manchester', 'England', 'United Kingdom', 'M9 9AA', 53.48, -2.24],
  ['Bristol', 'England', 'United Kingdom', 'BS9 9AA', 51.45, -2.59],
  ['Leeds', 'England', 'United Kingdom', 'LS9 9AA', 53.8, -1.55],
  ['Edinburgh', 'Scotland', 'United Kingdom', 'EH9 9AA', 55.95, -3.19],
  ['Cardiff', 'Wales', 'United Kingdom', 'CF9 9AA', 51.48, -3.18],
  ['Dublin', 'Leinster', 'Ireland', 'D99 A9A9', 53.35, -6.26],
  ['Cork', 'Munster', 'Ireland', 'T99 A9A9', 51.9, -8.47],
  ['Berlin', 'Berlin', 'Germany', '1', 52.52, 13.4],
  ['Hamburg', 'Hamburg', 'Germany', '2', 53.55, 9.99],
  ['Munich', 'Bavaria', 'Germany', '8', 48.14, 11.58],
  ['Lyon', 'Auvergne-Rhône-Alpes', 'France', '690', 45.76, 4.84],
  ['Nantes', 'Pays de la Loire', 'France', '440', 47.22, -1.55],
  ['Bordeaux', 'Nouvelle-Aquitaine', 'France', '330', 44.84, -0.58],
  ['Valencia', 'Valencia', 'Spain', '460', 39.47, -0.38],
  ['Seville', 'Andalusia', 'Spain', '410', 37.39, -5.98],
  ['Porto', 'Porto', 'Portugal', '4999-999', 41.15, -8.61],
  ['Turin', 'Piedmont', 'Italy', '101', 45.07, 7.69],
  ['Bologna', 'Emilia-Romagna', 'Italy', '401', 44.49, 11.34],
  ['Utrecht', 'Utrecht', 'Netherlands', '35 AA', 52.09, 5.12],
  ['Ghent', 'East Flanders', 'Belgium', '90', 51.05, 3.72],
  ['Gothenburg', 'Västra Götaland', 'Sweden', '41 99', 57.71, 11.97],
  ['Aarhus', 'Central Jutland', 'Denmark', '80', 56.16, 10.2],
  ['Bergen', 'Vestland', 'Norway', '50', 60.39, 5.32],
  ['Tampere', 'Pirkanmaa', 'Finland', '33', 61.5, 23.79],
  ['Krakow', 'Lesser Poland', 'Poland', '3-999', 50.06, 19.94],
  ['Brno', 'South Moravia', 'Czechia', '6', 49.2, 16.61],
  ['Graz', 'Styria', 'Austria', '80', 47.07, 15.44],
  ['Zurich', 'Zurich', 'Switzerland', '80', 47.37, 8.54],
  ['Pune', 'Maharashtra', 'India', '4110', 18.52, 73.86],
  ['Bengaluru', 'Karnataka', 'India', '5600', 12.97, 77.59],
  ['Jaipur', 'Rajasthan', 'India', '3020', 26.91, 75.79],
  ['Osaka', 'Osaka', 'Japan', '53-9999', 34.69, 135.5],
  ['Sapporo', 'Hokkaido', 'Japan', '06-9999', 43.06, 141.35],
  ['Busan', 'Busan', 'South Korea', '48', 35.18, 129.08],
  ['Melbourne', 'Victoria', 'Australia', '30', -37.81, 144.96],
  ['Brisbane', 'Queensland', 'Australia', '40', -27.47, 153.03],
  ['Auckland', 'Auckland', 'New Zealand', '10', -36.85, 174.76],
  ['Cape Town', 'Western Cape', 'South Africa', '80', -33.92, 18.42],
  ['Nairobi', 'Nairobi', 'Kenya', '00', -1.29, 36.82],
  ['Accra', 'Greater Accra', 'Ghana', 'GA-999-9999', 5.6, -0.19],
  ['Lagos', 'Lagos', 'Nigeria', '10', 6.52, 3.38],
  ['Curitiba', 'Paraná', 'Brazil', '80999-999', -25.43, -49.27],
  ['Monterrey', 'Nuevo León', 'Mexico', '64', 25.69, -100.32],
  ['Valparaíso', 'Valparaíso', 'Chile', '23', -33.05, -71.62],
  ['Medellín', 'Antioquia', 'Colombia', '050', 6.24, -75.58],
];

export const STREET_NAMES = [
  'Acacia', 'Alder', 'Ash', 'Bay', 'Beacon', 'Birch', 'Bridge', 'Brook', 'Castle', 'Cedar', 'Chapel', 'Cherry', 'Church', 'Cliff', 'Clover',
  'College', 'Elm', 'Fern', 'Field', 'Forest', 'Garden', 'Glen', 'Grove', 'Harbor', 'Hazel', 'Heather', 'High', 'Hill', 'Holly', 'Juniper',
  'Lake', 'Laurel', 'Linden', 'Maple', 'Market', 'Meadow', 'Mill', 'Oak', 'Orchard', 'Park', 'Pine', 'Poplar', 'Quarry', 'River', 'Rose',
  'Spring', 'Station', 'Sycamore', 'Valley', 'Victoria', 'Willow',
];
export const STREET_TYPES = ['Street', 'Road', 'Avenue', 'Lane', 'Way', 'Drive', 'Close', 'Court', 'Place', 'Terrace'];

export const EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net', 'mail.example', 'inbox.test'];
/** Area codes for phone numbers. The 555-0100 to 555-0199 range after them is set aside for made-up numbers. */
export const AREA_CODES = ['201', '212', '303', '312', '404', '415', '503', '512', '617', '702', '808', '919'];

export const COMPANY_FIRST = [
  'Amber', 'Apex', 'Arbor', 'Atlas', 'Beacon', 'Blue', 'Bright', 'Cedar', 'Clear', 'Coastal', 'Copper', 'Crescent', 'Delta', 'Evergreen', 'Golden',
  'Granite', 'Harbor', 'Iron', 'Juniper', 'Keystone', 'Lantern', 'Lumen', 'Maple', 'Meridian', 'North', 'Oak', 'Orbit', 'Pine', 'Prairie', 'Quill',
  'River', 'Silver', 'Stone', 'Summit', 'Willow',
];
export const COMPANY_SECOND = [
  'Analytics', 'Bakery', 'Books', 'Builders', 'Consulting', 'Design', 'Dynamics', 'Foods', 'Goods', 'Health', 'Labs', 'Logistics', 'Media',
  'Motors', 'Outdoor', 'Partners', 'Print', 'Robotics', 'Software', 'Studio', 'Supply', 'Systems', 'Textiles', 'Travel', 'Works',
];
export const COMPANY_ENDS = ['Ltd', 'Inc', 'Co', 'Group', 'LLC', ''];

export const JOB_TITLES = [
  'Account Manager', 'Accountant', 'Architect', 'Barista', 'Brand Designer', 'Chef', 'Civil Engineer', 'Content Writer', 'Customer Support Lead',
  'Data Analyst', 'Data Engineer', 'Dentist', 'Electrician', 'Financial Analyst', 'Graphic Designer', 'HR Manager', 'Illustrator', 'Lab Technician',
  'Librarian', 'Marketing Manager', 'Mechanical Engineer', 'Nurse', 'Office Manager', 'Operations Manager', 'Pharmacist', 'Photographer',
  'Product Manager', 'Project Manager', 'Recruiter', 'Sales Representative', 'Software Developer', 'Teacher', 'UX Researcher', 'Veterinarian',
];

export const PRODUCT_ADJECTIVES = [
  'Classic', 'Compact', 'Cosy', 'Deluxe', 'Durable', 'Elegant', 'Ergonomic', 'Everyday', 'Foldable', 'Handmade', 'Lightweight', 'Modern', 'Natural',
  'Portable', 'Premium', 'Recycled', 'Rustic', 'Sleek', 'Small', 'Smart', 'Soft', 'Sturdy', 'Travel', 'Vintage', 'Waterproof',
];
export const PRODUCT_MATERIALS = [
  'Bamboo', 'Canvas', 'Ceramic', 'Copper', 'Cotton', 'Glass', 'Granite', 'Leather', 'Linen', 'Marble', 'Oak', 'Paper', 'Rubber', 'Silk', 'Steel',
  'Stoneware', 'Walnut', 'Wool',
];
export const PRODUCT_NOUNS = [
  'Backpack', 'Bottle', 'Bowl', 'Candle', 'Chair', 'Clock', 'Cushion', 'Desk', 'Headphones', 'Jacket', 'Journal', 'Kettle', 'Keyboard', 'Lamp',
  'Mug', 'Notebook', 'Pan', 'Pen', 'Planter', 'Rug', 'Scarf', 'Shelf', 'Speaker', 'Stool', 'Teapot', 'Throw', 'Tote', 'Towel', 'Tray', 'Vase',
  'Wallet', 'Watch',
];
export const CATEGORIES = ['Books', 'Beauty', 'Clothing', 'Electronics', 'Garden', 'Home', 'Kitchen', 'Office', 'Outdoor', 'Sports', 'Toys'];
export const COLORS = [
  'Black', 'Blue', 'Brown', 'Charcoal', 'Coral', 'Cream', 'Forest green', 'Gold', 'Grey', 'Indigo', 'Ivory', 'Lavender', 'Mint', 'Mustard', 'Navy',
  'Olive', 'Orange', 'Pink', 'Plum', 'Red', 'Rust', 'Sage', 'Sand', 'Silver', 'Teal', 'White', 'Yellow',
];
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD'];
/** Order states with how often each comes up. */
export const ORDER_STATUSES: [string, number][] = [['delivered', 46], ['shipped', 20], ['paid', 14], ['pending', 10], ['cancelled', 6], ['refunded', 4]];

export const TAGS = [
  'baking', 'budget', 'career', 'climate', 'cooking', 'design', 'diy', 'education', 'family', 'fitness', 'gardening', 'health', 'history',
  'home', 'music', 'news', 'outdoors', 'parenting', 'photography', 'productivity', 'reading', 'science', 'sport', 'style', 'tech', 'travel', 'work',
];

/** Plain English words for titles and sentences (instead of Latin filler, so the text reads naturally). */
export const WORDS = [
  'a', 'about', 'after', 'again', 'along', 'always', 'answer', 'around', 'autumn', 'away', 'back', 'better', 'between', 'big', 'book', 'bright',
  'build', 'busy', 'calm', 'care', 'carry', 'change', 'city', 'clear', 'close', 'cloud', 'coffee', 'cold', 'come', 'common', 'corner', 'could',
  'country', 'course', 'cover', 'daily', 'day', 'deep', 'design', 'different', 'easy', 'every', 'family', 'far', 'fast', 'field', 'find', 'first',
  'follow', 'food', 'friend', 'fresh', 'from', 'full', 'garden', 'gentle', 'give', 'good', 'great', 'green', 'group', 'grow', 'guide', 'hand',
  'happy', 'hard', 'help', 'here', 'high', 'hold', 'home', 'house', 'idea', 'into', 'journey', 'just', 'keep', 'kind', 'kitchen', 'know', 'land',
  'large', 'later', 'learn', 'light', 'line', 'little', 'live', 'local', 'long', 'look', 'make', 'many', 'market', 'might', 'more', 'morning',
  'most', 'move', 'much', 'near', 'need', 'never', 'new', 'next', 'night', 'notes', 'often', 'old', 'only', 'open', 'other', 'over', 'own',
  'part', 'path', 'people', 'place', 'plan', 'plant', 'quiet', 'quick', 'rain', 'read', 'ready', 'real', 'right', 'river', 'road', 'room',
  'same', 'school', 'season', 'see', 'simple', 'slow', 'small', 'some', 'sound', 'spring', 'start', 'still', 'story', 'street', 'study',
  'summer', 'sun', 'table', 'take', 'thing', 'think', 'through', 'time', 'today', 'together', 'town', 'travel', 'tree', 'try', 'under', 'use',
  'useful', 'village', 'walk', 'warm', 'watch', 'water', 'way', 'week', 'well', 'when', 'where', 'while', 'winter', 'with', 'work', 'world',
  'write', 'year', 'young',
];
