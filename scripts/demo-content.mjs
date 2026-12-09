// Word pools for scripts/seed-demo.mjs. Plain data; the generator picks from these with its seeded random numbers.

export const CITIES = [
  ['Minneapolis', 44.9778, -93.265, '55406', 8], ['St Paul', 44.9537, -93.09, '55105', 6],
  ['Bloomington', 44.8408, -93.2983, '55431', 3], ['Brooklyn Park', 45.0941, -93.3563, '55443', 2],
  ['Plymouth', 45.0105, -93.4555, '55447', 2], ['Maple Grove', 45.0725, -93.4558, '55369', 2],
  ['Woodbury', 44.9239, -92.9594, '55125', 2], ['Eagan', 44.8041, -93.1669, '55123', 2],
  ['Eden Prairie', 44.8547, -93.4708, '55347', 2], ['Coon Rapids', 45.1732, -93.303, '55433', 2],
  ['Burnsville', 44.7677, -93.2777, '55337', 2], ['Blaine', 45.1608, -93.2349, '55434', 2],
  ['Lakeville', 44.6497, -93.2427, '55044', 2], ['Minnetonka', 44.9133, -93.5033, '55345', 1],
  ['Apple Valley', 44.7319, -93.2177, '55124', 1], ['Edina', 44.8897, -93.3499, '55424', 1],
  ['St Louis Park', 44.9483, -93.348, '55416', 1], ['Shakopee', 44.7974, -93.5273, '55379', 1],
  ['Maplewood', 44.953, -92.9952, '55109', 1], ['Cottage Grove', 44.8277, -92.9438, '55016', 1],
  ['Roseville', 45.0061, -93.1566, '55113', 1], ['Richfield', 44.8833, -93.283, '55423', 1],
  ['Fridley', 45.0861, -93.2633, '55432', 1], ['Ramsey', 45.2611, -93.45, '55303', 1],
  ['Andover', 45.2333, -93.2913, '55304', 1], ['Inver Grove Heights', 44.848, -93.0427, '55076', 1],
  ['Brooklyn Center', 45.0761, -93.3327, '55430', 1], ['Savage', 44.7791, -93.3363, '55378', 1],
  ['Shoreview', 45.0791, -93.1472, '55126', 1], ['Chaska', 44.7894, -93.6022, '55318', 1],
  ['Prior Lake', 44.7133, -93.4227, '55372', 1], ['Champlin', 45.1889, -93.3975, '55316', 1],
  ['Elk River', 45.3039, -93.5672, '55330', 1], ['Hastings', 44.7433, -92.8524, '55033', 1],
  ['Stillwater', 45.0564, -92.806, '55082', 1], ['White Bear Lake', 45.0847, -93.0099, '55110', 1],
  ['New Brighton', 45.0655, -93.2019, '55112', 1], ['Golden Valley', 45.0097, -93.3491, '55427', 1],
  ['Crystal', 45.0327, -93.3602, '55428', 1], ['Columbia Heights', 45.0408, -93.263, '55421', 1],
].map(([name, lat, lng, zip, weight]) => ({ name, lat, lng, zip, weight }));

export const EW_NAMES = [
  'Maple', 'Oak', 'Elm', 'Birch', 'Cedar', 'Pine', 'Spruce', 'Willow', 'Aspen', 'Linden', 'Juniper',
  'Hawthorne', 'Chestnut', 'Walnut', 'Hickory', 'Sumac', 'Tamarack', 'Basswood', 'Cherry', 'Holly',
];
export const NS_NAMES = [
  'Aldrich', 'Bryant', 'Colfax', 'Dupont', 'Emerson', 'Fremont', 'Girard', 'Humboldt', 'Irving',
  'James', 'Knox', 'Logan', 'Morgan', 'Newton', 'Oliver', 'Penn', 'Queen', 'Russell', 'Sheridan',
  'Thomas', 'Upton', 'Vincent', 'Washburn', 'Xerxes', 'York', 'Zenith',
];
export const EW_SUFFIX = ['St', 'Ave', 'Ln', 'Way', 'Rd'];
export const NS_SUFFIX = ['Ave', 'Ave', 'Ct', 'Dr', 'St'];

export const FIRST_NAMES = [
  'Jen', 'Mike', 'Sarah', 'Tom', 'Amy', 'Dave', 'Kari', 'Paul', 'Megan', 'Chris', 'Laura', 'Nate',
  'Becky', 'Josh', 'Heidi', 'Ben', 'Molly', 'Erik', 'Anna', 'Luis', 'Maria', 'Kong', 'Mai', 'Abdi',
  'Hodan', 'Tyler', 'Katie', 'Sam', 'Jess', 'Greg', 'Linh', 'Omar', 'Rachel', 'Dan', 'Kelsey', 'Ole',
];
export const LAST_INITIALS = 'ABCDEFGHJKLMNOPRSTVWY';
export const HANDLE_A = [
  'cozy', 'frosty', 'snowy', 'merry', 'jolly', 'twinkle', 'sparkle', 'glowy', 'tinsel', 'cocoa',
  'north', 'lakes', 'cardinal', 'loon', 'pine', 'cider', 'mitten', 'sled', 'icy', 'bright',
];
export const HANDLE_B = [
  'lights', 'walker', 'driver', 'family', 'fan', 'scout', 'hunter', 'crew', 'nights', 'roamer',
  'spotter', 'kid', 'mom', 'dad', 'neighbor', 'elf', 'reindeer', 'owl', 'fox', 'bear',
];

export const SURNAMES = [
  'Anderson', 'Johnson', 'Olson', 'Peterson', 'Larson', 'Nelson', 'Swanson', 'Lindgren', 'Nguyen',
  'Vang', 'Hernandez', 'Schmidt', 'Hansen', 'Berg', 'Kowalski', 'Mohamed', 'Lee', 'Miller', 'Thao',
  'Erickson', 'Carlson', 'Halvorson', 'Novak', 'Garcia', 'Murphy', 'Klein', 'Moua', 'Ali',
];
export const HOUSE_TITLES = [
  'The {surname} Family Lights', '{surname} Christmas Corner', 'Lights on {street}', '{number} {street} Glow',
  'Candy Cane Corner', 'Winter Wonderland on {street}', 'North Pole on {street}', 'The Twinkle House',
  'Santa Stop at {number}', '{street} Light Show', 'Reindeer Yard', 'The Big Inflatable House',
  'Grandpa\'s Light Garden', 'The Blue and White House', 'Peppermint Place', 'Snowflake Lane',
  'Gingerbread House on {street}', 'The Light Tunnel House', 'Jolly Yard', 'Icicle House',
];
export const SHOW_TITLES = [
  '{city} Holiday Light Show', 'Lights in the Park, {city}', '{city} Winter Lights Walk',
  'Festival of Lights {city}', 'Glow Trail at {street}', '{city} Drive-Thru Lights',
];
export const OTHER_SEASON_TITLES = {
  halloween: ['Spooky {street}', 'The {surname} Haunted Yard', 'Pumpkin Patch House'],
  easter: ['Easter Egg Yard on {street}', 'Spring Lights at {number}'],
  july4: ['Red White and Blue on {street}', 'Fourth of July Lights House'],
};

export const OWNER_LINES = [
  'We have been doing this for {years} years and add a little more every season.',
  'This year we went up to about {count} lights.',
  'The kids pick a new inflatable every year, so look for the new one.',
  'Everything runs on timers, so it is on every night.',
  'Feel free to park on the street and walk up the driveway.',
  'Please stay on the sidewalk so the cords stay safe.',
  'My husband starts planning this in August, no joke.',
  'It started with one string on the porch and got out of hand.',
  'We keep a candy cane bucket by the mailbox for kids.',
  'Tune in to {fm} for the music show that plays every half hour.',
  'Wave if you see us in the window!',
  'Our neighbors join in too, so drive the whole block.',
];
export const VISITOR_LINES = [
  'Drove by last night and the kids loved it.',
  'One of the best houses in {city}, worth the detour.',
  'Huge display, you can see it from the end of the block.',
  'The whole street goes all out, drive slow.',
  'Found this on our way home from grandma\'s and had to share.',
  'Lights sync to music on {fm}.',
  'Best seen after dark, it is quieter after 8.',
  'Very easy to drive past without leaving the car.',
  'There is a walk-through path in the side yard.',
  'The light tunnel is a must for little ones.',
  'Not sure who lives here but thank you!',
  'Bring cocoa, this one is worth a few minutes.',
];
export const SHOW_LINES = [
  'A big community light show with a drive-through loop.',
  'Walk the path through the park, it takes about 30 minutes.',
  'Lots of families on weekends, weeknights are calmer.',
  'Parking is in the lot by the main entrance.',
];

export const COMMENTS = [
  'So pretty! Thank you for doing this.', 'My kids talk about this house all year.',
  'Still lit tonight, came by around 7.', 'Worth the drive from across town.',
  'The music sync is amazing.', 'Best one on our route this year.', 'We come every year, never disappoints.',
  'Love the new inflatables!', 'Gorgeous, the photos do not do it justice.', 'Quick drive-by, so cheerful.',
  'The whole block is great, keep going down the street.', 'Thank you for sharing your lights with us.',
  'Went on a Tuesday, no traffic at all.', 'My grandma loved it.', 'The tunnel is magical.',
  'Bring hats, we stayed longer than planned.', 'Our favorite stop!', 'Beautiful colors this year.',
  'Came back twice already.', 'This made our night.', 'So many lights, how long does this take?',
  'Wish I could give it more stars.', 'Lovely, and the street was easy to park on.',
  'Plays music on the radio, very fun.', 'Saw it lit at 9 pm, still going strong.',
];

export const HOURS = [
  '5-10 pm nightly', 'Dusk to 11 pm', '4:30-10 pm, later on weekends', '6-11 pm Fri-Sun',
  'Dusk to midnight', '5-11 pm every night', 'Dusk to 10 pm',
];
export const FM = ['88.1 FM', '88.5 FM', '89.3 FM', '90.7 FM', '99.9 FM', '101.5 FM', '104.1 FM'];

export const TOUR_NAMES = [
  '{city} lights loop', 'Best of {city}', 'Our {city} family drive', 'Lights around {street}',
  '{street} and nearby', 'Cocoa and lights in {city}', 'Quick {city} glow tour', 'Grandma\'s favorite {city} lights',
];
