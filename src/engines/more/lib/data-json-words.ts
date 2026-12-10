// Small word lists for the Mock JSON Generator, written for Locraft. Names come from many languages,
// places are real but generic, and nothing here describes a real person.
const split = (s: string) => s.trim().split(/\s+/);

export const FIRST = split(`
Aarav Abena Ada Aiko Alejandro Amara Amir Ana Anika Arjun Astrid Ayesha Beatriz Bilal Bruno Camila Carlos Chen Chloe Daniel
Dara Diego Elena Elif Emeka Emma Erik Farah Fatima Felix Freya Gabriel Grace Hana Hannah Hugo Ibrahim Ines Isaac Ivan
Jamal Javier Jin Jonas Julia Kai Kamala Kenji Khalid Kiran Lara Leila Leo Lina Luca Lucia Maya Mateo Mei Mia
Mohammed Nadia Naledi Nia Nikolai Noah Nora Olga Omar Oscar Priya Rafael Rania Ravi Rosa Sakura Samir Sara Sofia Tariq
Thabo Tomas Valentina Wei Yara Yusuf Zara Zoe
`);

export const LAST = split(`
Abara Adeyemi Ahmed Alvarez Andersen Bakker Banerjee Becker Bianchi Carvalho Chen Cohen Costa Dahl Das Dubois Eriksson Fernandes Fischer Garcia
Gomez Gupta Haddad Hansen Hayashi Hoffmann Huang Ibrahim Ito Ivanova Jansen Johansson Kaya Khan Kim Kowalski Kumar Lee Lindqvist Lopez
Mahlangu Martin Mehta Mensah Moreau Muller Murphy Nakamura Nguyen Novak Nowak Okafor Olsen Ortiz Park Patel Perez Petrov Popescu Quinn
Rahman Ramos Reyes Romano Rossi Russo Sato Schmidt Silva Singh Smith Sousa Suzuki Tanaka Torres Tran Van_Dijk De_Luca Varga Wagner Walker
Wang Weber Williams Wong Yamamoto Yilmaz Zhang
`).map((n) => n.replace(/_/g, ' '));

export const WORDS = split(`
amber anchor apple arrow aspen atlas autumn badge bamboo basil beacon berry birch blossom bold breeze brick bright brook cabin
canvas canyon cedar chalk cinder citrus clever cliff cloud clover cobalt comet copper coral cotton crane crisp crystal daisy dawn
delta desert dew drift dune eagle echo ember fable falcon fern field flint forest fox frost garden gentle glacier glow golden
granite grove harbor harvest hazel hollow honey horizon indigo island ivory jade jasmine jolly juniper kettle kind lagoon lantern
lark leaf lemon light lilac linen lively lotus lucky lunar maple marble meadow mellow mint misty moss night nimble north
oak ocean olive onyx orbit orchid otter pebble pepper pine planet plum polar prairie quartz quiet quill rain raven reef
ripple river robin rose ruby rustic saffron sage sand scarlet shadow shore silk silver sky slate smooth snow solar sparrow
spring spruce star stone storm summer sun swift thistle thunder tide timber topaz trail tulip twilight valley velvet violet
walnut willow wind winter wren zephyr
`);

export const CITIES = split(`
Accra Amsterdam Athens Auckland Austin Bangalore Barcelona Berlin Bogota Boston Brisbane Cairo Cape_Town Chicago Copenhagen Dakar Delhi Denver Dubai Dublin
Edinburgh Hanoi Helsinki Istanbul Jakarta Kyoto Lagos Lima Lisbon London Lyon Madrid Manila Melbourne Mexico_City Milan Montreal Mumbai Nairobi Osaka
Oslo Paris Porto Prague Quito Reykjavik Rome Santiago Seoul Singapore Stockholm Sydney Taipei Tokyo Toronto Vancouver Vienna Warsaw Wellington Zurich
`).map((c) => c.replace(/_/g, ' '));

export const COUNTRIES = split(`
Argentina Australia Austria Belgium Brazil Canada Chile China Colombia Denmark Egypt Finland France Germany Ghana Greece Iceland India Indonesia Ireland
Italy Japan Kenya Malaysia Mexico Morocco Nepal Netherlands New_Zealand Nigeria Norway Peru Philippines Poland Portugal Senegal Singapore South_Africa South_Korea Spain
Sweden Switzerland Thailand Turkey United_Kingdom United_States Uruguay Vietnam
`).map((c) => c.replace(/_/g, ' '));

export const STREETS = split(`
Acacia Beech Bridge Castle Chapel Church Elm Garden Glebe Green Highfield Hill Lake Main Manor Market Meadow Mill Oak Orchard
Park Queen Riverside School Station Victoria Water Willow
`);
export const STREET_TYPES = ['Street', 'Road', 'Avenue', 'Lane', 'Way', 'Close', 'Drive', 'Place'];
export const COMPANY_ENDS = ['Labs', 'Group', 'Works', 'Studio', 'Partners', 'Ltd', 'Inc', 'and Co', 'Systems', 'Collective'];
