// Word lists for the Random Name Generator: common given names and family names from many cultures,
// written in Latin letters. Names are picked at random and combined, so any full name is made up.

export const FIRST_NAMES = [
  // English and Irish
  'Alice', 'Oliver', 'Grace', 'Henry', 'Ruby', 'Thomas', 'Eleanor', 'Jack', 'Isla', 'George', 'Siobhan', 'Cian', 'Niamh', 'Declan',
  // French, Italian, Spanish, Portuguese
  'Camille', 'Louis', 'Chloé', 'Mathis', 'Giulia', 'Matteo', 'Chiara', 'Lorenzo', 'Lucía', 'Mateo', 'Carmen', 'Diego', 'Inês', 'João', 'Beatriz', 'Thiago',
  // German, Dutch, Scandinavian
  'Lena', 'Felix', 'Hanna', 'Jonas', 'Sanne', 'Daan', 'Astrid', 'Lars', 'Freya', 'Erik', 'Ingrid', 'Magnus',
  // Polish, Czech, Russian, Ukrainian, Greek
  'Zofia', 'Kacper', 'Tereza', 'Jakub', 'Anastasia', 'Dmitri', 'Olena', 'Taras', 'Eleni', 'Nikos',
  // Turkish, Persian, Arabic, Hebrew
  'Elif', 'Emre', 'Zeynep', 'Kerem', 'Shirin', 'Dariush', 'Laleh', 'Kian', 'Layla', 'Omar', 'Yasmin', 'Karim', 'Amira', 'Tariq', 'Noa', 'Eitan', 'Talia', 'Ariel',
  // South Asian
  'Aarav', 'Ananya', 'Rohan', 'Priya', 'Arjun', 'Kavya', 'Vikram', 'Meera', 'Ishaan', 'Diya', 'Farhan', 'Nadia', 'Sanjay', 'Lakshmi', 'Imran', 'Tara',
  // East and South-East Asian
  'Wei', 'Mei', 'Jun', 'Lin', 'Hao', 'Xiu', 'Haruto', 'Yui', 'Sora', 'Aiko', 'Ren', 'Hana', 'Minjun', 'Jiwoo', 'Seojun', 'Yuna', 'Linh', 'Minh', 'Thao', 'Bao', 'Putri', 'Budi', 'Ayu', 'Rizal', 'Malaya', 'Paolo', 'Somchai', 'Mali',
  // African
  'Amara', 'Kwame', 'Ama', 'Kofi', 'Chiamaka', 'Emeka', 'Ngozi', 'Chidi', 'Folake', 'Tunde', 'Zuri', 'Baraka', 'Nia', 'Juma', 'Thandiwe', 'Sipho', 'Lerato', 'Tendai', 'Abebe', 'Selam', 'Fatou', 'Moussa', 'Aminata', 'Youssef',
  // The Americas and the Pacific
  'Ximena', 'Santiago', 'Valentina', 'Joaquín', 'Paloma', 'Emiliano', 'Renata', 'Nayeli', 'Tama', 'Aroha', 'Mana', 'Keoni', 'Leilani', 'Kai',
  // Widely used
  'Maya', 'Leo', 'Sofia', 'Noah', 'Zara', 'Adam', 'Nora', 'Elias', 'Mila', 'Samuel', 'Iris', 'Daniel', 'Ivy', 'Luca', 'Hazel', 'Ezra',
];

export const LAST_NAMES = [
  // English, Scottish, Welsh, Irish
  'Taylor', 'Bennett', 'Harper', 'Whitfield', 'Ashworth', 'Holloway', 'Fletcher', 'Morgan', 'Campbell', 'MacLeod', 'Ferguson', 'Davies', 'Pryce', 'Llewellyn', 'Byrne', 'Doyle', 'Gallagher', 'Kavanagh',
  // French, Italian, Spanish, Portuguese
  'Moreau', 'Lefèvre', 'Girard', 'Fontaine', 'Rossi', 'Bianchi', 'Esposito', 'Ricci', 'Ferrara', 'García', 'Fernández', 'Navarro', 'Ortega', 'Romero', 'Silva', 'Costa', 'Pereira', 'Almeida', 'Carvalho',
  // German, Dutch, Scandinavian
  'Becker', 'Hoffmann', 'Schäfer', 'Wagner', 'Krüger', 'de Vries', 'Jansen', 'Bakker', 'Visser', 'Lindqvist', 'Andersen', 'Halvorsen', 'Nyström', 'Berglund', 'Virtanen', 'Korhonen',
  // Polish, Czech, Russian, Ukrainian, Greek, Hungarian
  'Kowalski', 'Nowak', 'Wiśniewski', 'Dvořák', 'Novotná', 'Ivanova', 'Petrov', 'Sokolov', 'Kovalenko', 'Shevchenko', 'Papadopoulos', 'Georgiou', 'Nagy', 'Szabó',
  // Turkish, Persian, Arabic, Hebrew, Armenian
  'Yılmaz', 'Demir', 'Aydın', 'Kaya', 'Rahimi', 'Tehrani', 'Karimi', 'Haddad', 'Mansour', 'Khalil', 'Nasser', 'Saleh', 'Farouk', 'Cohen', 'Levi', 'Mizrahi', 'Friedman', 'Petrosyan', 'Hakobyan',
  // South Asian
  'Sharma', 'Patel', 'Iyer', 'Nair', 'Reddy', 'Banerjee', 'Chatterjee', 'Gupta', 'Kapoor', 'Mehta', 'Singh', 'Rao', 'Desai', 'Qureshi', 'Siddiqui', 'Rahman', 'Perera', 'Fernando',
  // East and South-East Asian
  'Chen', 'Wang', 'Zhang', 'Liu', 'Huang', 'Zhao', 'Tanaka', 'Sato', 'Suzuki', 'Takahashi', 'Nakamura', 'Kim', 'Park', 'Choi', 'Jung', 'Nguyen', 'Tran', 'Pham', 'Le', 'Santoso', 'Wijaya', 'Reyes', 'Santos', 'Bautista', 'Srisai',
  // African
  'Mensah', 'Owusu', 'Boateng', 'Okafor', 'Okonkwo', 'Adeyemi', 'Balogun', 'Eze', 'Mwangi', 'Otieno', 'Kamau', 'Achieng', 'Ndlovu', 'Dlamini', 'Mokoena', 'Moyo', 'Tesfaye', 'Bekele', 'Diallo', 'Traoré', 'Koné', 'Benali',
  // The Americas and the Pacific
  'Hernández', 'López', 'Ramírez', 'Castillo', 'Mendoza', 'Quispe', 'Mamani', 'Oliveira', 'Te Rangi', 'Ngata', 'Kahale', 'Makoa',
];
