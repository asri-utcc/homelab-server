'use strict';
const { getDb } = require('./db');
const { yleLevelOf } = require('./curriculum/cambridge-yle');

/**
 * Massive Multi-Level Learning Object Bank (360+ Distinct Items across 15 Categories, Levels 1-6)
 * Compactly defined and expanded into rich teaching objects with:
 * - id, word, emoji, category, minLevel, maxLevel, phonics, sizeRank (for comparatives), trait, clue, fact
 * Coupled with SQLite `student_seen_objects` so kids NEVER see the same objects repeatedly day after day!
 */

const RAW_CATEGORIES = {
  animals: [
    // Level 0 (Starter - Absolute Beginner first words for Thai kids) & Level 1-2
    ['cat', 'Cat', '🐱', 0, 3, '/k/', 2, 'soft pet that says meow and loves naps'],
    ['dog', 'Dog', '🐶', 0, 3, '/d/', 3, 'loyal furry friend who wags its tail'],
    ['bird', 'Bird', '🐦', 0, 3, '/b/', 1, 'little winged friend that flies in the sky'],
    ['lion', 'Lion', '🦁', 0, 4, '/l/', 6, 'king of the savanna with a golden mane'],
    ['elephant', 'Elephant', '🐘', 1, 4, '/e/', 9, 'giant grey animal with a long trunk'],
    ['monkey', 'Monkey', '🐒', 1, 4, '/m/', 4, 'playful tree climber who loves bananas'],
    ['giraffe', 'Giraffe', '🦒', 1, 4, '/j/', 8, 'tallest land animal with a spotted neck'],
    ['duck', 'Duck', '🦆', 0, 3, '/d/', 2, 'pond bird with webbed feet that says quack'],
    ['frog', 'Frog', '🐸', 0, 3, '/f/', 1, 'green jumper who catches flies with its tongue'],
    ['rabbit', 'Rabbit', '🐰', 1, 3, '/r/', 2, 'fluffy hopper with two super long ears'],
    ['bear', 'Bear', '🐻', 0, 4, '/b/', 7, 'big furry forest animal who loves berries and honey'],
    ['pig', 'Pig', '🐷', 0, 3, '/p/', 4, 'pink farm animal with a curly tail'],
    ['cow', 'Cow', '🐮', 0, 3, '/k/', 6, 'spotted farm animal that gives us fresh milk'],
    ['horse', 'Horse', '🐴', 1, 4, '/h/', 7, 'fast galloping animal people love to ride'],
    ['sheep', 'Sheep', '🐑', 1, 3, '/sh/', 4, 'woolly white farm animal that says baa'],
    ['chicken', 'Chicken', '🐔', 1, 3, '/ch/', 2, 'feathered farm bird that lays eggs every morning'],
    ['tiger', 'Tiger', '🐯', 1, 4, '/t/', 6, 'striped orange big cat who is an awesome swimmer'],
    ['panda', 'Panda', '🐼', 1, 4, '/p/', 6, 'black-and-white bear that munches bamboo all day'],
    ['penguin', 'Penguin', '🐧', 1, 5, '/p/', 3, 'tuxedo bird that cannot fly but swims like a torpedo'],
    ['zebra', 'Zebra', '🦓', 2, 5, '/z/', 6, 'striped wild horse of Africa with unique patterns'],
    ['koala', 'Koala', '🐨', 2, 5, '/k/', 3, 'sleepy Australian marsupial hugging eucalyptus trees'],
    ['kangaroo', 'Kangaroo', '🦘', 2, 5, '/k/', 6, 'bouncy Australian jumper carrying its joey in a pouch'],
    ['owl', 'Owl', '🦉', 2, 5, '/ou/', 3, 'wise night bird that turns its head almost all the way around'],
    ['fox', 'Fox', '🦊', 2, 5, '/f/', 4, 'clever orange forest animal with a bushy tail'],
    ['wolf', 'Wolf', '🐺', 2, 5, '/w/', 5, 'wild pack animal that howls at the full moon'],
    ['camel', 'Camel', '🐪', 2, 5, '/k/', 7, 'desert traveler whose humps store energy for long journeys'],
    ['flamingo', 'Flamingo', '🦩', 3, 6, '/fl/', 4, 'bright pink wading bird that balances on one leg'],
    ['peacock', 'Peacock', '🦚', 3, 6, '/p/', 4, 'royal bird that fans out shimmering emerald tail feathers'],
    ['hedgehog', 'Hedgehog', '🦔', 3, 6, '/h/', 1, 'tiny spiky mammal that rolls into a prickly ball'],
    ['sloth', 'Sloth', '🦥', 3, 6, '/sl/', 3, 'ultra-slow rainforest climber that hangs upside down'],
    ['raccoon', 'Raccoon', '🦝', 3, 6, '/r/', 3, 'masked night explorer who washes food with clever paws'],
    ['chameleon', 'Chameleon', '🦎', 4, 6, '/k/', 2, 'color-changing lizard whose eyes look two ways at once'],
    ['platypus', 'Platypus', '🦫', 4, 6, '/pl/', 3, 'rare Australian duck-billed mammal that lays eggs'],
    ['cheetah', 'Cheetah', '🐆', 4, 6, '/ch/', 6, 'fastest land mammal on Earth sprinting at 110 km/h'],
    ['meerkat', 'Meerkat', '🐿️', 4, 6, '/m/', 2, 'desert sentry that stands upright to watch for danger'],
    ['albatross', 'Albatross', '🕊️', 5, 6, '/a/', 4, 'ocean glider with the widest wingspan of any living bird'],
    ['axolotl', 'Axolotl', '🦎', 5, 6, '/a/', 1, 'smiling Mexican salamander that can regrow lost limbs']
  ],
  ocean: [
    ['fish', 'Fish', '🐟', 0, 3, '/f/', 1, 'scaly swimmer that breathes underwater with gills'],
    ['whale', 'Blue Whale', '🐋', 1, 5, '/w/', 10, 'largest animal ever to live on Earth with a giant water spout'],
    ['dolphin', 'Dolphin', '🐬', 1, 5, '/d/', 6, 'smart acrobatic sea mammal that clicks and whistles'],
    ['shark', 'Shark', '🦈', 1, 5, '/sh/', 7, 'sleek ocean hunter with rows of sharp teeth'],
    ['octopus', 'Octopus', '🐙', 2, 6, '/o/', 4, 'brainy eight-armed sea creature with three hearts'],
    ['crab', 'Crab', '🦀', 1, 4, '/kr/', 2, 'pinchy beach walker that scuttles sideways'],
    ['turtle', 'Sea Turtle', '🐢', 1, 5, '/t/', 4, 'ancient ocean voyager carrying a protective shell'],
    ['jellyfish', 'Jellyfish', '🪼', 2, 6, '/j/', 3, 'glowing translucent drifter with stinging tentacles'],
    ['starfish', 'Starfish', '⭐', 1, 4, '/st/', 2, 'five-armed sea star clinging to rocky tide pools'],
    ['seahorse', 'Seahorse', '🐴', 2, 5, '/s/', 1, 'tiny upright ocean fish where dads carry the babies'],
    ['lobster', 'Lobster', '🦞', 2, 5, '/l/', 3, 'armored red crustacean with two giant claws'],
    ['shrimp', 'Shrimp', '🦐', 2, 4, '/sh/', 1, 'mini swimming crustacean with long curly antennae'],
    ['squid', 'Giant Squid', '🦑', 3, 6, '/sk/', 7, 'deep-sea jet swimmer that sprays dark ink clouds'],
    ['coral', 'Coral Reef', '🪸', 3, 6, '/k/', 6, 'colorful underwater city built by millions of tiny polyps'],
    ['orca', 'Orca', '🐋', 3, 6, '/o/', 8, 'black-and-white ocean apex predator living in family pods'],
    ['narwhal', 'Narwhal', '🐳', 4, 6, '/n/', 7, 'Arctic unicorn of the sea with a long spiral tusk'],
    ['manta', 'Manta Ray', '🪁', 4, 6, '/m/', 7, 'gentle ocean glider with wide diamond-shaped wings'],
    ['plankton', 'Plankton', '🦠', 5, 6, '/pl/', 1, 'microscopic ocean drifters that make half the oxygen we breathe'],
    ['submarine', 'Submarine', '🚤', 3, 6, '/s/', 9, 'deep-diving vessel exploring the dark midnight zone'],
    ['bioluminescence', 'Glowing Algae', '✨', 5, 6, '/b/', 1, 'living sea light that sparkles electric blue in dark waves']
  ],
  food: [
    ['apple', 'Apple', '🍎', 0, 3, '/a/', 2, 'crunchy red or green orchard fruit'],
    ['banana', 'Banana', '🍌', 0, 3, '/b/', 2, 'sweet curved yellow fruit you peel before eating'],
    ['pizza', 'Pizza', '🍕', 0, 4, '/p/', 3, 'crispy baked flatbread topped with melted cheese'],
    ['icecream', 'Ice Cream', '🍦', 0, 4, '/i/', 2, 'chilly creamy scoop on a crunchy waffle cone'],
    ['cake', 'Cake', '🎂', 0, 4, '/k/', 4, 'sweet birthday dessert topped with glowing candles'],
    ['bread', 'Bread', '🍞', 0, 3, '/br/', 3, 'warm golden loaf baked fresh in an oven'],
    ['milk', 'Milk', '🥛', 0, 3, '/m/', 2, 'calcium-rich white drink that builds strong bones'],
    ['egg', 'Egg', '🥚', 0, 3, '/e/', 1, 'oval breakfast favorite you can scramble or boil'],
    ['water', 'Water', '💧', 0, 3, '/w/', 2, 'cool clear drink that keeps you fresh and healthy'],
    ['rice', 'Rice', '🍚', 0, 3, '/r/', 2, 'warm soft white grains eaten every day in Thailand'],
    ['cheese', 'Cheese', '🧀', 1, 4, '/ch/', 2, 'savory yellow dairy treat mice dream about'],
    ['grape', 'Grapes', '🍇', 1, 3, '/gr/', 1, 'juicy little purple berries growing in bunches'],
    ['strawberry', 'Strawberry', '🍓', 1, 4, '/st/', 1, 'heart-shaped red berry dotted with tiny seeds'],
    ['watermelon', 'Watermelon', '🍉', 1, 4, '/w/', 5, 'huge green summer melon full of sweet pink juice'],
    ['carrot', 'Carrot', '🥕', 1, 3, '/k/', 2, 'crunchy orange root vegetable rabbits adore'],
    ['corn', 'Corn', '🌽', 1, 4, '/k/', 2, 'sweet yellow cob that pops into movie popcorn'],
    ['donut', 'Donut', '🍩', 1, 4, '/d/', 2, 'sweet frosted ring pastry with colorful sprinkles'],
    ['cookie', 'Cookie', '🍪', 1, 3, '/k/', 1, 'warm chocolate-chip treat straight from the tray'],
    ['burger', 'Burger', '🍔', 1, 4, '/b/', 3, 'stacked sandwich bun with a juicy patty and lettuce'],
    ['noodles', 'Noodles', '🍜', 1, 5, '/n/', 3, 'slurpy warm bowl of savory Asian broth and strands'],
    ['sushi', 'Sushi', '🍣', 2, 5, '/s/', 2, 'bite-sized Japanese vinegared rice wrapped with seaweed'],
    ['taco', 'Taco', '🌮', 2, 5, '/t/', 2, 'folded Mexican tortilla stuffed with zesty fillings'],
    ['avocado', 'Avocado', '🥑', 2, 5, '/a/', 2, 'creamy green superfruit with one giant round pit'],
    ['broccoli', 'Broccoli', '🥦', 2, 5, '/br/', 2, 'nutritious green vegetable shaped like a tiny tree'],
    ['pancake', 'Pancake', '🥞', 2, 4, '/p/', 3, 'fluffy breakfast stack drizzled with maple syrup'],
    ['croissant', 'Croissant', '🥐', 3, 6, '/kr/', 2, 'flaky crescent-shaped French buttery pastry'],
    ['dumpling', 'Dumpling', '🥟', 3, 6, '/d/', 2, 'tender steamed dough pocket packed with savory filling'],
    ['pineapple', 'Pineapple', '🍍', 1, 5, '/p/', 4, 'spiky tropical fruit wearing a leafy green crown'],
    ['mango', 'Mango', '🥭', 0, 5, '/m/', 2, 'sweet golden tropical fruit loved in Thailand'],
    ['sticky_rice', 'Sticky Rice', '🍚', 1, 4, '/st/', 2, 'warm soft Thai rice eaten with sweet mango or grilled chicken'],
    ['fried_rice', 'Fried Rice', '🍛', 1, 4, '/fr/', 3, 'yummy golden rice stir-fried with egg and veggies'],
    ['coconut', 'Coconut', '🥥', 1, 5, '/k/', 3, 'fresh green tropical nut filled with cool sweet water'],
    ['orange', 'Orange', '🍊', 0, 3, '/o/', 2, 'bright juicy citrus fruit full of vitamin C'],
    ['fried_chicken', 'Fried Chicken', '🍗', 1, 4, '/ch/', 2, 'crispy golden drumstick kids love to eat with sticky rice'],
    ['pretzel', 'Pretzel', '🥨', 3, 6, '/pr/', 2, 'twisted salty knot baked to a glossy brown'],
    ['cinnamon', 'Cinnamon Roll', '🍥', 4, 6, '/s/', 2, 'fragrant swirled spice bun from tropical tree bark'],
    ['gastronomy', 'Chef Recipe', '👨‍🍳', 5, 6, '/g/', 3, 'the creative art and science of preparing gourmet cuisine']
  ],
  space: [
    ['sun', 'Sun', '☀️', 0, 4, '/s/', 10, 'blazing golden star warming our entire solar system'],
    ['moon', 'Moon', '🌙', 0, 4, '/m/', 7, 'silver cratered neighbor glowing in the night sky'],
    ['star', 'Star', '⭐', 0, 4, '/st/', 9, 'giant distant ball of super-hot glowing gas'],
    ['rocket', 'Rocket', '🚀', 1, 5, '/r/', 6, 'powerful spacecraft blasting astronauts beyond gravity'],
    ['earth', 'Planet Earth', '🌍', 1, 5, '/er/', 8, 'our living blue-and-green home planet'],
    ['astronaut', 'Astronaut', '👩‍🚀', 2, 6, '/a/', 3, 'brave space explorer wearing a pressurized suit'],
    ['saturn', 'Saturn', '🪐', 2, 6, '/s/', 9, 'golden gas giant famous for its icy shimmering rings'],
    ['mars', 'Mars', '🔴', 2, 6, '/m/', 7, 'dusty Red Planet explored by robotic rovers'],
    ['comet', 'Comet', '☄️', 3, 6, '/k/', 6, 'icy cosmic snowball growing a glowing tail near the Sun'],
    ['telescope', 'Telescope', '🔭', 3, 6, '/t/', 3, 'optical instrument that brings distant galaxies up close'],
    ['satellite', 'Satellite', '🛰️', 3, 6, '/s/', 5, 'orbiting space machine relaying GPS and weather data'],
    ['galaxy', 'Milky Way Galaxy', '🌌', 3, 6, '/g/', 10, 'swirling spiral city of hundreds of billions of stars'],
    ['asteroid', 'Asteroid', '🪨', 4, 6, '/a/', 6, 'ancient rocky boulder drifting in the belt past Mars'],
    ['eclipse', 'Solar Eclipse', '🌑', 4, 6, '/e/', 8, 'rare cosmic alignment when the Moon shadows the Sun'],
    ['nebula', 'Nebula', '🎇', 5, 6, '/n/', 10, 'colorful interstellar cloud where brand-new stars are born'],
    ['gravity', 'Zero Gravity', '🛸', 4, 6, '/gr/', 5, 'invisible force keeping planets in orbit and feet on Earth'],
    ['constellation', 'Constellation', '✨', 5, 6, '/k/', 9, 'connect-the-dots star pattern named by ancient astronomers'],
    ['blackhole', 'Black Hole', '🕳️', 5, 6, '/bl/', 10, 'extreme gravity region so strong not even light escapes'],
    ['rover', 'Mars Rover', '🤖', 4, 6, '/r/', 4, 'six-wheeled solar robot driving across Martian craters'],
    ['exoplanet', 'Exoplanet', '🪐', 6, 6, '/e/', 8, 'alien world orbiting a distant star outside our solar system']
  ],
  nature: [
    ['tree', 'Tree', '🌳', 0, 3, '/tr/', 7, 'tall leafy plant providing shade and fresh oxygen'],
    ['flower', 'Flower', '🌸', 0, 3, '/fl/', 1, 'colorful fragrant blossom visited by buzzing bees'],
    ['rain', 'Rain', '🌧️', 0, 4, '/r/', 4, 'water droplets falling from heavy grey clouds'],
    ['cloud', 'Cloud', '☁️', 1, 4, '/kl/', 8, 'fluffy sky pillow made of billions of water droplets'],
    ['rainbow', 'Rainbow', '🌈', 1, 4, '/r/', 8, 'seven-color light arch appearing when sun meets rain'],
    ['mountain', 'Mountain', '⛰️', 1, 5, '/m/', 9, 'towering rocky peak reaching up into the clouds'],
    ['volcano', 'Volcano', '🌋', 2, 6, '/v/', 9, 'fiery Earth vent that erupts glowing orange lava'],
    ['waterfall', 'Waterfall', '🌊', 2, 5, '/w/', 8, 'roaring river cascading straight down a tall cliff'],
    ['desert', 'Desert', '🏜️', 2, 5, '/d/', 9, 'vast sandy landscape with giant cacti and little rain'],
    ['cactus', 'Cactus', '🌵', 2, 5, '/k/', 4, 'prickly desert plant that stores rainwater inside its stem'],
    ['lightning', 'Lightning', '⚡', 2, 6, '/l/', 7, 'blazing electric sky bolt followed by rumbling thunder'],
    ['snowflake', 'Snowflake', '❄️', 2, 5, '/sn/', 1, 'six-sided frozen ice crystal with no two ever alike'],
    ['mushroom', 'Mushroom', '🍄', 2, 5, '/m/', 1, 'umbrella-shaped forest fungus sprouting on mossy logs'],
    ['butterfly', 'Butterfly', '🦋', 1, 4, '/b/', 1, 'graceful winged insect transformed from a caterpillar'],
    ['bee', 'Honeybee', '🐝', 1, 5, '/b/', 1, 'hard-working pollinator dancing to share flower locations'],
    ['glacier', 'Glacier', '🧊', 4, 6, '/gl/', 9, 'slow-moving river of ancient compacted blue ice'],
    ['earthquake', 'Earthquake', '🌋', 4, 6, '/er/', 9, 'sudden ground tremor caused by shifting tectonic plates'],
    ['photosynthesis', 'Leaf Sunlight', '🍃', 5, 6, '/f/', 2, 'how green plants turn sunlight and water into food'],
    ['aurora', 'Northern Lights', '🌌', 5, 6, '/o/', 9, 'shimmering green curtains dancing across Arctic night skies'],
    ['ecosystem', 'Rainforest Canopy', '🌿', 5, 6, '/e/', 9, 'connected living web of plants, animals, soil, and climate']
  ],
  vehicles: [
    ['car', 'Car', '🚗', 0, 3, '/k/', 5, 'four-wheeled family vehicle driving down smooth roads'],
    ['bus', 'Bus', '🚌', 0, 4, '/b/', 6, 'big bright vehicle carrying lots of students together'],
    ['boat', 'Boat', '⛵', 0, 3, '/b/', 6, 'friendly water ride floating on the river or sea'],
    ['train', 'Train', '🚂', 1, 4, '/tr/', 8, 'linked rail cars speeding smoothly along steel tracks'],
    ['airplane', 'Airplane', '✈️', 1, 5, '/a/', 9, 'winged jet soaring high above the clouds across continents'],
    ['bike', 'Bicycle', '🚲', 1, 4, '/b/', 3, 'two-wheeled pedal machine powered by your own legs'],
    ['ship', 'Cruise Ship', '🚢', 1, 5, '/sh/', 9, 'floating ocean hotel sailing across deep blue seas'],
    ['truck', 'Fire Truck', '🚒', 1, 4, '/f/', 7, 'flashing red rescue engine equipped with ladders and hoses'],
    ['ambulance', 'Ambulance', '🚑', 2, 5, '/a/', 6, 'medical emergency van rushing doctors to help people'],
    ['helicopter', 'Helicopter', '🚁', 2, 5, '/h/', 7, 'spinning-rotor aircraft that can hover in midair'],
    ['sailboat', 'Sailboat', '⛵', 2, 5, '/s/', 6, 'wind-powered vessel gliding quietly with white canvas'],
    ['scooter', 'Scooter', '🛴', 1, 4, '/sk/', 2, 'zippy stand-up ride pushed along the sidewalk'],
    ['tractor', 'Tractor', '🚜', 2, 5, '/tr/', 6, 'mighty muddy-tire machine helping farmers plant crops'],
    ['hotair', 'Hot Air Balloon', '🎈', 2, 5, '/h/', 8, 'colorful floating basket lifted gently by warm air'],
    ['bullettrain', 'Bullet Train', '🚅', 3, 6, '/b/', 8, 'sleek magnetic high-speed express gliding at 300 km/h'],
    ['cablecar', 'Cable Car', '🚡', 3, 6, '/k/', 6, 'hanging mountain gondola riding steel cables overhead'],
    ['excavator', 'Excavator', '🏗️', 3, 6, '/e/', 7, 'heavy mechanical digger scooping dirt with a giant bucket'],
    ['hovercraft', 'Hovercraft', '🚤', 4, 6, '/h/', 7, 'air-cushion craft skimming seamlessly over both land and water'],
    ['solarcar', 'Solar Vehicle', '🚘', 5, 6, '/s/', 5, 'clean zero-emission car running purely on captured sunshine']
  ],
  home: [
    ['bed', 'Bed', '🛏️', 0, 3, '/b/', 5, 'cozy soft place with pillows where you dream at night'],
    ['chair', 'Chair', '🪑', 0, 3, '/ch/', 3, 'four-legged seat placed neatly around a table'],
    ['cup', 'Cup', '🥤', 0, 3, '/k/', 1, 'handy little cup for drinking milk or water'],
    ['ball', 'Ball', '⚽', 0, 3, '/b/', 2, 'bouncy round toy for kicking and playing with friends'],
    ['book_home', 'Book', '📘', 0, 3, '/b/', 2, 'colorful picture book to read and learn new words'],
    ['hat_home', 'Hat', '🧢', 0, 3, '/h/', 2, 'cool cap worn on your head in the sun'],
    ['clock', 'Clock', '⏰', 1, 4, '/kl/', 2, 'tick-tock timepiece telling us when class starts'],
    ['lamp', 'Lamp', '💡', 1, 4, '/l/', 2, 'glowing light fixture brightening up a dark room'],
    ['key', 'Golden Key', '🔑', 1, 4, '/k/', 1, 'notched metal opener that unlocks secret doors'],
    ['umbrella', 'Umbrella', '☂️', 1, 4, '/u/', 3, 'folding canopy keeping you dry in sudden rainstorms'],
    ['mirror', 'Mirror', '🪞', 2, 5, '/m/', 4, 'shiny glass surface that reflects your smiling face'],
    ['pillow', 'Pillow', '🛋️', 1, 3, '/p/', 3, 'fluffy cushion resting under your head at bedtime'],
    ['toothbrush', 'Toothbrush', '🪥', 1, 4, '/t/', 1, 'minty bristle tool keeping your smile sparkling clean'],
    ['backpack', 'Backpack', '🎒', 1, 4, '/b/', 3, 'two-strap bag carrying notebooks and snacks to school'],
    ['blanket', 'Blanket', '🧣', 1, 4, '/bl/', 4, 'snuggly woven cover keeping you warm on chilly nights'],
    ['camera', 'Camera', '📷', 2, 5, '/k/', 2, 'optical gadget capturing unforgettable family memories'],
    ['compass', 'Compass', '🧭', 3, 6, '/k/', 1, 'magnetic pocket needle always pointing North'],
    ['lantern', 'Lantern', '🏮', 3, 6, '/l/', 2, 'portable glowing lamp carried on night camping adventures'],
    ['calendar', 'Calendar', '📅', 2, 5, '/k/', 2, 'monthly grid tracking birthdays, holidays, and VIP classes'],
    ['thermometer', 'Thermometer', '🌡️', 4, 6, '/th/', 1, 'precision gauge measuring how hot or cold something is'],
    ['hourglass', 'Hourglass', '⏳', 4, 6, '/ou/', 2, 'ancient twin-bulb sand timer measuring passing minutes'],
    ['binoculars', 'Binoculars', '🔭', 3, 6, '/b/', 2, 'twin-lens viewer letting explorers spot birds far away']
  ],
  school_science: [
    ['book', 'Storybook', '📖', 1, 4, '/b/', 2, 'printed pages packed with imagination and knowledge'],
    ['pencil', 'Pencil', '✏️', 1, 3, '/p/', 1, 'wooden writing stick with a pink eraser on top'],
    ['crayon', 'Crayon', '🖍️', 1, 3, '/kr/', 1, 'colorful wax stick for drawing bright masterpieces'],
    ['globe', 'World Globe', '🌐', 2, 5, '/gl/', 3, 'spinning miniature sphere showing every ocean and continent'],
    ['magnet', 'Magnet', '🧲', 2, 5, '/m/', 2, 'invisible-force horseshoe that attracts iron and steel'],
    ['microscope', 'Microscope', '🔬', 3, 6, '/m/', 3, 'laboratory lens revealing tiny invisible cells and microbes'],
    ['beaker', 'Science Beaker', '🧪', 3, 6, '/b/', 2, 'glass lab tube used for safe colorful chemistry experiments'],
    ['battery', 'Battery', '🔋', 2, 5, '/b/', 1, 'compact energy cell powering toys, remotes, and robots'],
    ['prism', 'Light Prism', '💎', 4, 6, '/pr/', 2, 'clear triangular crystal splitting white light into rainbows'],
    ['dna', 'DNA Helix', '🧬', 5, 6, '/d/', 1, 'twisted microscopic blueprint carrying every living creature’s code'],
    ['atom', 'Atom', '⚛️', 5, 6, '/a/', 1, 'tiny invisible building block making up all matter in the universe'],
    ['calculator', 'Calculator', '🧮', 2, 5, '/k/', 2, 'electronic math helper solving big numbers in a blink'],
    ['encyclopedia', 'Encyclopedia', '📚', 4, 6, '/e/', 4, 'treasury of books answering questions about the entire world'],
    ['hypothesis', 'Lab Experiment', '⚗️', 5, 6, '/h/', 3, 'smart scientific guess tested carefully through observation'],
    ['windmill', 'Wind Turbine', '🌬️', 4, 6, '/w/', 8, 'giant spinning blades turning blowing breezes into clean electricity']
  ],
  jobs: [
    ['doctor', 'Doctor', '👩‍⚕️', 1, 4, '/d/', 4, 'caring medical healer who listens to your heartbeat'],
    ['teacher', 'Teacher', '👩‍🏫', 1, 4, '/t/', 4, 'inspiring guide helping students discover new skills'],
    ['chef', 'Chef', '👨‍🍳', 1, 4, '/sh/', 4, 'tall-hat kitchen artist cooking delicious meals'],
    ['firefighter', 'Firefighter', '👨‍🚒', 1, 5, '/f/', 4, 'courageous hero putting out flames and rescuing pets'],
    ['pilot', 'Pilot', '👩‍✈️', 2, 5, '/p/', 4, 'skilled aviator flying airplanes safely through the sky'],
    ['farmer', 'Farmer', '👨‍🌾', 1, 4, '/f/', 4, 'hard-working grower raising fresh fruits, veggies, and grains'],
    ['scientist', 'Scientist', '👩‍🔬', 2, 6, '/s/', 4, 'curious discoverer running experiments to solve mysteries'],
    ['artist', 'Artist', '👩‍🎨', 1, 5, '/a/', 4, 'creative painter bringing colorful visions to canvas'],
    ['detective', 'Detective', '🕵️', 2, 6, '/d/', 4, 'sharp-eyed investigator following clues to crack cases'],
    ['vet', 'Veterinarian', '🩺', 3, 6, '/v/', 4, 'kind animal doctor helping sick puppies and kittens recover'],
    ['architect', 'Architect', '📐', 4, 6, '/a/', 4, 'visionary designer drawing blueprints for skyscrapers and bridges'],
    ['archaeologist', 'Archaeologist', '🏺', 4, 6, '/a/', 4, 'history explorer carefully brushing dust off ancient fossils'],
    ['inventor', 'Inventor', '💡', 3, 6, '/i/', 4, 'original thinker building brand-new machines nobody imagined'],
    ['journalist', 'Journalist', '🎤', 4, 6, '/j/', 4, 'curious reporter interviewing people and sharing world news'],
    ['diplomat', 'Ambassador', '🤝', 6, 6, '/d/', 4, 'peaceful communicator building friendship between different nations']
  ],
  sports_music: [
    ['soccer', 'Soccer Ball', '⚽', 1, 4, '/s/', 2, 'black-and-white sphere kicked across a grassy pitch'],
    ['basketball', 'Basketball', '🏀', 1, 4, '/b/', 2, 'bouncy orange ball swished through a high hoop'],
    ['tennis', 'Tennis Racket', '🎾', 2, 5, '/t/', 3, 'strung paddle batting a fuzzy neon ball over the net'],
    ['swimming', 'Swimming Goggles', '🏊', 1, 5, '/sw/', 2, 'watertight eye gear for racing across a blue pool'],
    ['guitar', 'Guitar', '🎸', 1, 5, '/g/', 4, 'six-stringed wooden instrument you strum for catchy songs'],
    ['piano', 'Piano', '🎹', 1, 5, '/p/', 6, 'black-and-white keyboard making resonant harmonies'],
    ['drum', 'Drum Set', '🥁', 1, 4, '/dr/', 4, 'booming percussion instrument keeping the energetic beat'],
    ['violin', 'Violin', '🎻', 2, 6, '/v/', 3, 'graceful bowed string instrument singing in an orchestra'],
    ['trumpet', 'Trumpet', '🎺', 2, 6, '/tr/', 3, 'gleaming brass horn blasting triumphant fanfares'],
    ['skateboard', 'Skateboard', '🛹', 2, 5, '/sk/', 3, 'four-wheeled deck for cruising ramps and doing ollies'],
    ['trophy', 'Gold Trophy', '🏆', 1, 5, '/tr/', 3, 'gleaming championship cup won through practice and teamwork'],
    ['chess', 'Chess Knight', '♟️', 3, 6, '/ch/', 1, 'strategic board-game piece moving in an L-shape'],
    ['archery', 'Bow & Arrow', '🏹', 3, 6, '/a/', 4, 'focused aim-and-release sport hitting the bullseye'],
    ['symphony', 'Orchestra', '🎼', 5, 6, '/s/', 7, 'dozens of musicians harmonizing together under a conductor'],
    ['marathon', 'Running Medal', '🏅', 4, 6, '/m/', 2, 'endurance race celebrating determination all the way to the finish']
  ],
  dinosaurs_fantasy: [
    ['trex', 'T-Rex', '🦖', 1, 5, '/t/', 9, 'mighty prehistoric king with tiny arms and giant jaws'],
    ['brontosaurus', 'Long-Neck Dino', '🦕', 1, 5, '/d/', 10, 'gentle leaf-eating giant taller than a house'],
    ['dragon', 'Friendly Dragon', '🐉', 1, 5, '/dr/', 9, 'winged mythical guardian that breathes sparkling fire'],
    ['unicorn', 'Unicorn', '🦄', 1, 4, '/u/', 6, 'magical white horse with a shimmering spiral horn'],
    ['castle', 'Magic Castle', '🏰', 1, 5, '/k/', 10, 'stone fortress with tall turrets, flags, and a drawbridge'],
    ['crown', 'Royal Crown', '👑', 1, 4, '/kr/', 2, 'jeweled golden headpiece worn by kings and queens'],
    ['wand', 'Magic Wand', '🪄', 1, 4, '/w/', 2, 'sparkling wooden stick casting helpful friendly spells'],
    ['wizard', 'Wizard', '🧙', 2, 5, '/w/', 4, 'wise starry-hat spellcaster reading ancient spellbooks'],
    ['mermaid', 'Mermaid', '🧜‍♀️', 2, 5, '/m/', 5, 'shimmering sea storyteller with a colorful fish tail'],
    ['fossil', 'Dinosaur Fossil', '🦴', 3, 6, '/f/', 4, 'ancient stone imprint preserving creatures from millions of years ago'],
    ['treasure', 'Treasure Chest', '💎', 2, 5, '/tr/', 4, 'pirate wooden box overflowing with sparkling rubies and coins'],
    ['phoenix', 'Phoenix', '🔥', 4, 6, '/f/', 6, 'legendary golden firebird symbolizing courage and fresh starts'],
    ['labyrinth', 'Secret Maze', '🌀', 5, 6, '/l/', 9, 'twisting puzzle pathway challenging clever navigators']
  ],
  emotions_actions: [
    ['happy', 'Happy', '😄', 1, 3, '/h/', 3, 'bright joyful feeling when you smile ear to ear'],
    ['sleepy', 'Sleepy', '😴', 1, 4, '/sl/', 3, 'yawning cozy feeling when your eyes want a nap'],
    ['surprised', 'Surprised', '😮', 1, 4, '/s/', 3, 'wide-eyed wow moment when something unexpected happens'],
    ['excited', 'Excited', '🤩', 1, 5, '/e/', 3, 'bursting with bubbly energy before a fun adventure'],
    ['proud', 'Proud', '🦁', 2, 5, '/pr/', 3, 'warm glowing feeling when you finish a tough challenge'],
    ['curious', 'Curious', '🧐', 3, 6, '/k/', 3, 'eager wondering mindset asking how and why things work'],
    ['brave', 'Brave', '🦸', 2, 5, '/br/', 3, 'facing something scary with a steady, courageous heart'],
    ['grateful', 'Grateful', '🙏', 3, 6, '/gr/', 3, 'warm thankfulness for friends, family, and kind moments'],
    ['determined', 'Determined', '💪', 4, 6, '/d/', 3, 'refusing to quit even when a puzzle takes extra tries'],
    ['empathetic', 'Kind Heart', '💖', 5, 6, '/e/', 3, 'understanding how another friend feels and cheering them up'],
    ['jump', 'Jump High', '🦘', 1, 3, '/j/', 3, 'springing both feet off the floor like a joyful frog'],
    ['dance', 'Dance', '💃', 1, 4, '/d/', 3, 'grooving rhythmically whenever a catchy beat starts'],
    ['whisper', 'Whisper', '🤫', 2, 5, '/w/', 3, 'speaking super softly so only a secret friend hears'],
    ['celebrate', 'Celebrate', '🎉', 2, 6, '/s/', 3, 'cheering and high-fiving when you win a big goal']
  ],
  world_culture: [
    ['pyramid', 'Egyptian Pyramid', '🔺', 3, 6, '/p/', 10, 'ancient triangular stone monument standing in the desert'],
    ['eiffel', 'Eiffel Tower', '🗼', 3, 6, '/e/', 10, 'famous iron lattice tower sparkling over Paris'],
    ['fuji', 'Mount Fuji', '🗻', 3, 6, '/f/', 10, 'iconic snow-capped volcanic cone rising in Japan'],
    ['statue', 'Statue of Liberty', '🗽', 3, 6, '/st/', 9, 'copper torch-bearing beacon welcoming travelers in New York'],
    ['origami', 'Origami Crane', '🦢', 3, 6, '/o/', 1, 'delicate Japanese art of folding a single square sheet of paper'],
    ['kimono', 'Festival Kimono', '👘', 4, 6, '/k/', 4, 'traditional silk robe decorated with blossoms and cranes'],
    ['tuk_tuk', 'Thai Tuk-Tuk', '🛺', 2, 6, '/t/', 5, 'zippy three-wheeled Thailand street taxi loved by visitors'],
    ['passport', 'Passport', '🛂', 3, 6, '/p/', 1, 'stamped little travel booklet opening doors around the globe'],
    ['map', 'Treasure Map', '🗺️', 2, 5, '/m/', 3, 'illustrated chart showing islands, rivers, and hidden X spots'],
    ['festival', 'Lantern Festival', '🏮', 3, 6, '/f/', 6, 'magical night celebration floating glowing lights into the sky'],
    ['monument', 'Ancient Temple', '🛕', 4, 6, '/m/', 9, 'centuries-old carved sanctuary preserving cultural heritage'],
    ['currency', 'World Coins', '🪙', 4, 6, '/k/', 1, 'different moneys like Baht, Dollars, Yen, and Euros']
  ],
  tech_inventions: [
    ['robot', 'Helper Robot', '🤖', 1, 5, '/r/', 4, 'programmable mechanical buddy performing clever tasks'],
    ['laptop', 'Laptop', '💻', 2, 5, '/l/', 3, 'folding portable computer for coding, art, and learning'],
    ['headphones', 'Headphones', '🎧', 1, 5, '/h/', 2, 'cushioned ear gear delivering crisp music and voices'],
    ['drone', 'Flying Drone', '🛸', 3, 6, '/dr/', 3, 'four-propeller remote flyer filming from bird’s-eye view'],
    ['vr', 'VR Headset', '🥽', 3, 6, '/v/', 2, 'immersive visor transporting you inside virtual worlds'],
    ['solar', 'Solar Panel', '☀️', 3, 6, '/s/', 5, 'gleaming blue tiles converting sunlight straight into power'],
    ['printer3d', '3D Printer', '🖨️', 4, 6, '/pr/', 4, 'creative nozzle machine building real objects layer by layer'],
    ['microchip', 'Microchip', '💾', 4, 6, '/m/', 1, 'thumbnail-sized silicon brain running billions of calculations'],
    ['algorithm', 'Code Puzzle', '🧩', 5, 6, '/a/', 2, 'step-by-step recipe of instructions teaching computers to solve problems'],
    ['ai_brain', 'Neural AI', '🧠', 5, 6, '/a/', 3, 'smart software that learns patterns from stories, images, and speech']
  ],
  body_clothes: [
    ['eyes', 'Eye', '👀', 0, 3, '/i/', 1, 'sparkling pair letting us read books and spot rainbows'],
    ['ears', 'Ear', '👂', 0, 3, '/e/', 1, 'side listeners catching music, whispers, and English words'],
    ['hands', 'Hand', '🙌', 0, 3, '/h/', 2, 'helper for clapping, waving, and high-fives'],
    ['nose', 'Nose', '👃', 0, 3, '/n/', 1, 'right in the middle of your face for smelling yummy food'],
    ['heart', 'Heart', '❤️', 1, 4, '/h/', 2, 'steady drummer pumping oxygen-rich blood every second'],
    ['brain', 'Brain', '🧠', 2, 6, '/br/', 2, 'incredible thinking supercomputer protected inside your skull'],
    ['hat', 'Sun Hat', '👒', 1, 3, '/h/', 2, 'wide-brimmed topper shading your face on sunny picnics'],
    ['shoes', 'Sneakers', '👟', 1, 3, '/sh/', 2, 'bouncy athletic footwear built for sprinting and jumping'],
    ['glasses', 'Glasses', '👓', 1, 4, '/gl/', 1, 'clear dual lenses bringing blurry words into crisp focus'],
    ['jacket', 'Warm Jacket', '🧥', 1, 4, '/j/', 3, 'cozy zippered coat shielding you from chilly breezes'],
    ['scarf', 'Scarf', '🧣', 1, 4, '/sk/', 2, 'knitted neck wrap keeping winter shivers away'],
    ['lungs', 'Lungs', '🫁', 4, 6, '/l/', 3, 'twin spongy balloons filling with fresh air each breath'],
    ['skeleton', 'Skeleton', '🦴', 3, 6, '/sk/', 5, 'strong framework of 206 bones supporting your whole body']
  ],
  insects_garden: [
    ['ladybug', 'Ladybug', '🐞', 1, 4, '/l/', 1, 'lucky spotted red beetle protecting garden leaves'],
    ['ant', 'Ant', '🐜', 1, 4, '/a/', 1, 'super-strong tiny worker carrying 50 times its own weight'],
    ['spider', 'Spider', '🕷️', 1, 4, '/sp/', 1, 'eight-legged silk weaver spinning geometric webs'],
    ['caterpillar', 'Caterpillar', '🐛', 1, 4, '/k/', 1, 'hungry leafy crawler that transforms into a butterfly'],
    ['snail', 'Snail', '🐌', 1, 4, '/sn/', 1, 'unhurried garden explorer carrying a spiral house on its back'],
    ['cricket', 'Cricket', '🦗', 2, 5, '/kr/', 1, 'musical night jumper chirping songs with its wings'],
    ['dragonfly', 'Dragonfly', '🪰', 2, 6, '/dr/', 1, 'shimmering four-winged pond acrobat flying backward and forward'],
    ['sunflower', 'Sunflower', '🌻', 1, 4, '/s/', 4, 'giant golden garden bloom turning to follow the sun'],
    ['acorn', 'Acorn', '🌰', 2, 5, '/a/', 1, 'tiny capped oak seed treasured by busy autumn squirrels'],
    ['seedling', 'Sprout', '🌱', 1, 5, '/s/', 1, 'brand-new baby plant pushing bravely through warm soil'],
    ['clover', 'Four-Leaf Clover', '🍀', 2, 5, '/kl/', 1, 'rare lucky green garden shamrock hiding in the grass'],
    ['honeycomb', 'Honeycomb', '🍯', 3, 6, '/h/', 2, 'perfect hexagonal wax vault built by clever bees'],
    ['firefly', 'Firefly', '✨', 2, 6, '/f/', 1, 'twinkling summer beetle flashing secret light signals at dusk'],
    ['cicada', 'Cicada', '🪲', 4, 6, '/s/', 1, 'singing tree insect emerging in chorus on warm tropical evenings']
  ],
  places_city: [
    ['school', 'School', '🏫', 1, 4, '/sk/', 9, 'lively learning hub where friends discover new ideas together'],
    ['hospital', 'Hospital', '🏥', 1, 5, '/h/', 9, 'caring medical center where doctors help people get healthy'],
    ['library', 'Library', '📚', 2, 6, '/l/', 8, 'peaceful treasure house packed with thousands of free books'],
    ['bakery', 'Bakery', '🥐', 1, 5, '/b/', 7, 'sweet-smelling shop pulling golden cakes and bread from ovens'],
    ['park', 'City Park', '🏞️', 1, 4, '/p/', 9, 'sunny green playground with swings, trees, and picnic benches'],
    ['museum', 'Museum', '🏛️', 2, 6, '/m/', 9, 'fascinating gallery displaying fossils, art, and space artifacts'],
    ['airport', 'Airport', '🛫', 2, 6, '/a/', 10, 'bustling runway hub launching travelers across the whole world'],
    ['station', 'Train Station', '🚉', 2, 5, '/st/', 9, 'busy platform where express locomotives arrive right on schedule'],
    ['aquarium', 'Aquarium', '🐠', 2, 6, '/a/', 9, 'giant glowing glass tunnel showcasing sharks, rays, and reefs'],
    ['planetarium', 'Planetarium', '🌌', 3, 6, '/pl/', 9, 'domed star theater projecting galaxies right above your seat'],
    ['lighthouse', 'Lighthouse', '🗼', 3, 6, '/l/', 9, 'tall coastal beacon guiding ships safely past rocky waves'],
    ['observatory', 'Observatory', '🔭', 4, 6, '/o/', 9, 'mountaintop dome housing huge telescopes aimed at deep space'],
    ['greenhouse', 'Botanical Dome', '🌿', 4, 6, '/gr/', 8, 'glass garden keeping exotic rainforest plants thriving year-round'],
    ['stadium', 'Sports Stadium', '🏟️', 3, 6, '/st/', 10, 'roaring open-air arena packed with cheering fans']
  ],
  colors_shapes_math: [
    ['red', 'Red', '🔴', 0, 2, '/r/', 2, 'bright color of apples and strawberries'],
    ['blue', 'Blue', '🔵', 0, 2, '/bl/', 2, 'calm color of the ocean and clear sky'],
    ['yellow', 'Yellow', '🟡', 0, 2, '/y/', 2, 'cheerful color of bananas and stars'],
    ['green', 'Green', '🟢', 0, 2, '/gr/', 2, 'fresh color of leaves and hopping frogs'],
    ['pink', 'Pink', '🩷', 0, 2, '/p/', 2, 'sweet soft color of pink flowers and ice cream'],
    ['purple', 'Purple', '🟣', 1, 3, '/p/', 2, 'grape color mixed from red and blue paint'],
    ['num_one', 'One', '1️⃣', 0, 2, '/w/', 1, 'the very first counting number: 1'],
    ['num_two', 'Two', '2️⃣', 0, 2, '/t/', 1, 'counting number 2 — like two eyes and two hands'],
    ['num_three', 'Three', '3️⃣', 0, 2, '/th/', 1, 'counting number 3 — one, two, three!'],
    ['num_four', 'Four', '4️⃣', 0, 2, '/f/', 1, 'counting number 4 — like four legs on a puppy'],
    ['num_five', 'Five', '5️⃣', 0, 2, '/f/', 1, 'counting number 5 — give me a High Five!'],
    ['triangle', 'Triangle', '🔺', 1, 4, '/tr/', 2, 'strong three-sided shape seen in pyramids and pizza slices'],
    ['circle', 'Circle', '⭕', 1, 3, '/s/', 2, 'perfectly round endless loop with zero corners like a wheel'],
    ['square', 'Square', '🟦', 1, 3, '/sk/', 2, 'neat four-sided shape with four equal sides and corners'],
    ['diamond', 'Diamond', '🔷', 2, 5, '/d/', 2, 'sparkling tilted four-sided kite shape gleaming like a gem'],
    ['hexagon', 'Hexagon', '⬡', 3, 6, '/h/', 2, 'clever six-sided geometry used by bees in every honeycomb'],
    ['symmetry', 'Butterfly Symmetry', '🦋', 4, 6, '/s/', 2, 'perfect mirror balance where left and right halves match exactly'],
    ['fraction', 'Pizza Fraction', '🍕', 3, 6, '/fr/', 2, 'splitting one whole pie into equal halves, quarters, or eighths'],
    ['pattern', 'Color Pattern', '🎨', 2, 5, '/p/', 2, 'repeating sequence you can predict like red-blue-red-blue'],
    ['geometry', '3D Cube', '🧊', 4, 6, '/j/', 2, 'solid six-faced box shape seen in dice and ice cubes']
  ],
  everyday_actions: [
    ['read', 'Reading', '📖', 1, 4, '/r/', 3, 'exploring magical worlds printed inside colorful pages'],
    ['cook', 'Cooking', '🍳', 1, 4, '/k/', 3, 'stirring healthy ingredients into a delicious family dinner'],
    ['paint', 'Painting', '🎨', 1, 4, '/p/', 3, 'swirling bright watercolors across a blank paper canvas'],
    ['sing', 'Singing', '🎤', 1, 5, '/s/', 3, 'belting out joyful melodies and English karaoke lyrics'],
    ['swim', 'Swimming', '🏊', 1, 4, '/sw/', 3, 'kicking and gliding smoothly through cool sparkling water'],
    ['climb', 'Climbing', '🧗', 2, 5, '/kl/', 3, 'reaching higher handhold by handhold toward the mountain top'],
    ['explore', 'Exploring', '🧭', 2, 6, '/e/', 3, 'venturing curiously into new places to learn amazing facts'],
    ['invent', 'Inventing', '🛠️', 3, 6, '/i/', 3, 'designing creative solutions to tricky everyday problems'],
    ['recycle', 'Recycling', '♻️', 2, 6, '/r/', 3, 'sorting paper, plastic, and glass to protect planet Earth'],
    ['cooperate', 'Teamwork', '🤝', 3, 6, '/k/', 3, 'working kindly together so everyone wins bigger as a team'],
    ['stargaze', 'Stargazing', '🔭', 3, 6, '/st/', 3, 'looking up at constellations on a clear velvet night'],
    ['experiment', 'Testing Ideas', '🧪', 4, 6, '/e/', 3, 'trying safe hands-on tests to discover how nature works'],
    ['present', 'Public Speaking', '🎙️', 4, 6, '/pr/', 3, 'sharing your ideas confidently in clear, expressive English'],
    ['compose', 'Composing Music', '🎼', 5, 6, '/k/', 3, 'writing brand-new rhythms and melodies straight from imagination']
  ]
};

// Core Cambridge Pre A1 Starters words the bank was missing (family, body, clothes, home, school, food,
// animals, toys) — the everyday words Thai ป.1–3 textbooks and the YLE Starters test actually use.
// [id, word, emoji, minLevel, maxLevel, phonics, sizeRank, description, thai]
const STARTERS_CORE = {
  family_people: [
    ['mum', 'Mum', '👩', 0, 3, '/m/', 5, 'mother who loves and hugs you every day', 'แม่'],
    ['dad', 'Dad', '👨', 0, 3, '/d/', 6, 'father who plays and laughs with you', 'พ่อ'],
    ['baby', 'Baby', '👶', 0, 3, '/b/', 2, 'tiny child who drinks milk and sleeps a lot', 'เด็กทารก'],
    ['brother', 'Brother', '👦', 1, 3, '/br/', 4, 'boy in your family', 'พี่ชาย / น้องชาย'],
    ['sister', 'Sister', '👧', 1, 3, '/s/', 4, 'girl in your family', 'พี่สาว / น้องสาว'],
    ['grandma', 'Grandma', '👵', 1, 3, '/gr/', 5, 'your mum or dad’s mother', 'คุณยาย / คุณย่า'],
    ['grandpa', 'Grandpa', '👴', 1, 3, '/gr/', 5, 'your mum or dad’s father', 'คุณตา / คุณปู่'],
    ['friend', 'Friend', '🧑‍🤝‍🧑', 1, 4, '/fr/', 4, 'person you like to play with', 'เพื่อน']
  ],
  body_clothes: [
    ['arm', 'Arm', '💪', 0, 3, '/ɑː/', 3, 'part of your body between your hand and shoulder', 'แขน'],
    ['leg', 'Leg', '🦵', 0, 3, '/l/', 4, 'part of your body you walk and kick with', 'ขา'],
    ['foot', 'Foot', '🦶', 1, 3, '/f/', 3, 'part at the end of your leg that you stand on', 'เท้า'],
    ['mouth', 'Mouth', '👄', 0, 3, '/m/', 2, 'part of your face you eat and talk with', 'ปาก'],
    ['shirt', 'Shirt', '👕', 0, 3, '/sh/', 4, 'clothes you wear on the top of your body', 'เสื้อ'],
    ['dress', 'Dress', '👗', 1, 3, '/dr/', 5, 'long pretty clothes for girls', 'ชุดกระโปรง'],
    ['socks', 'Socks', '🧦', 1, 3, '/s/', 2, 'soft clothes you wear on your feet inside shoes', 'ถุงเท้า'],
    ['trousers', 'Trousers', '👖', 1, 3, '/tr/', 5, 'long clothes you wear on your legs', 'กางเกงขายาว'],
    ['shorts', 'Shorts', '🩳', 1, 3, '/sh/', 3, 'short trousers for hot days', 'กางเกงขาสั้น'],
    ['boots', 'Boots', '🥾', 1, 3, '/b/', 4, 'big strong shoes for rain and mud', 'รองเท้าบูท'],
    ['handbag', 'Handbag', '👜', 2, 4, '/h/', 3, 'bag you carry in your hand', 'กระเป๋าถือ']
  ],
  home: [
    ['door', 'Door', '🚪', 0, 3, '/d/', 7, 'you open it to go into a room', 'ประตู'],
    ['window', 'Window', '🪟', 1, 3, '/w/', 6, 'glass in the wall so you can look outside', 'หน้าต่าง'],
    ['sofa', 'Sofa', '🛋️', 1, 3, '/s/', 7, 'big soft seat for the whole family', 'โซฟา'],
    ['bath', 'Bath', '🛁', 1, 3, '/b/', 7, 'you sit in water in it to get clean', 'อ่างอาบน้ำ'],
    ['house', 'House', '🏠', 0, 3, '/h/', 9, 'building where a family lives', 'บ้าน'],
    ['phone', 'Phone', '📱', 0, 3, '/f/', 2, 'you call your friends with it', 'โทรศัพท์'],
    ['computer', 'Computer', '🖥️', 1, 4, '/k/', 4, 'machine with a screen for games and homework', 'คอมพิวเตอร์'],
    ['watch', 'Watch', '⌚', 1, 3, '/w/', 1, 'little clock you wear on your arm', 'นาฬิกาข้อมือ'],
    ['kite', 'Kite', '🪁', 1, 3, '/k/', 4, 'toy that flies in the wind on a long string', 'ว่าว'],
    ['doll', 'Doll', '🪆', 1, 3, '/d/', 2, 'toy that looks like a little person', 'ตุ๊กตา'],
    ['teddy', 'Teddy Bear', '🧸', 0, 3, '/t/', 3, 'soft toy bear you hug at night', 'ตุ๊กตาหมี'],
    ['box', 'Box', '📦', 1, 3, '/b/', 3, 'you put things inside it', 'กล่อง'],
    ['radio', 'Radio', '📻', 2, 4, '/r/', 3, 'you listen to music and news on it', 'วิทยุ']
  ],
  school_science: [
    ['pen', 'Pen', '🖊️', 0, 3, '/p/', 1, 'you write with it in blue ink', 'ปากกา'],
    ['ruler', 'Ruler', '📏', 1, 3, '/r/', 2, 'long flat stick for drawing straight lines', 'ไม้บรรทัด'],
    ['picture', 'Picture', '🖼️', 1, 3, '/p/', 3, 'drawing or photo on the wall', 'รูปภาพ']
  ],
  food: [
    ['chocolate', 'Chocolate', '🍫', 1, 3, '/ch/', 2, 'sweet brown treat made from cocoa', 'ช็อกโกแลต'],
    ['juice', 'Juice', '🧃', 1, 3, '/j/', 2, 'drink made from fruit', 'น้ำผลไม้'],
    ['lemon', 'Lemon', '🍋', 1, 3, '/l/', 1, 'sour yellow fruit', 'มะนาวเหลือง'],
    ['onion', 'Onion', '🧅', 2, 4, '/ʌ/', 1, 'round vegetable that makes you cry when you cut it', 'หัวหอม'],
    ['potato', 'Potato', '🥔', 1, 3, '/p/', 1, 'brown vegetable we make fries from', 'มันฝรั่ง'],
    ['tomato', 'Tomato', '🍅', 1, 3, '/t/', 1, 'round red vegetable for salads', 'มะเขือเทศ'],
    ['pear', 'Pear', '🍐', 1, 3, '/p/', 1, 'sweet green fruit', 'ลูกแพร์'],
    ['sausage', 'Sausage', '🌭', 2, 4, '/s/', 2, 'long meat food you eat in a bun', 'ไส้กรอก'],
    ['fries', 'Fries', '🍟', 1, 3, '/fr/', 2, 'long thin potato pieces cooked in oil', 'เฟรนช์ฟรายส์'],
    ['meat', 'Meat', '🍖', 2, 4, '/m/', 2, 'food that comes from animals', 'เนื้อสัตว์'],
    ['kiwi', 'Kiwi', '🥝', 2, 4, '/k/', 1, 'small brown fruit that is green inside', 'กีวี'],
    ['pie', 'Pie', '🥧', 2, 4, '/p/', 2, 'baked food with fruit or meat inside', 'พาย']
  ],
  animals: [
    ['crocodile', 'Crocodile', '🐊', 1, 3, '/kr/', 7, 'long green animal with big teeth in the river', 'จระเข้'],
    ['goat', 'Goat', '🐐', 1, 3, '/g/', 4, 'farm animal with a little beard', 'แพะ'],
    ['hippo', 'Hippo', '🦛', 1, 3, '/h/', 9, 'very big animal that loves the water', 'ฮิปโป'],
    ['lizard', 'Lizard', '🦎', 1, 3, '/l/', 1, 'small animal with a long tail that loves the sun', 'จิ้งจก'],
    ['mouse', 'Mouse', '🐭', 0, 3, '/m/', 1, 'tiny grey animal that loves cheese', 'หนู'],
    ['snake', 'Snake', '🐍', 1, 3, '/sn/', 3, 'long animal with no legs', 'งู'],
    ['polarbear', 'Polar Bear', '🐻‍❄️', 2, 4, '/p/', 8, 'big white bear that lives in the snow', 'หมีขั้วโลก']
  ],
  vehicles: [
    ['motorbike', 'Motorbike', '🏍️', 1, 3, '/m/', 4, 'fast bike with an engine', 'มอเตอร์ไซค์'],
    ['lorry', 'Lorry', '🚚', 2, 4, '/l/', 8, 'big truck that carries heavy things', 'รถบรรทุก']
  ],
  places_city: [
    ['beach', 'Beach', '🏖️', 1, 3, '/b/', 9, 'sandy place next to the sea', 'ชายหาด'],
    ['shop', 'Shop', '🏪', 1, 3, '/sh/', 8, 'place where you buy things', 'ร้านค้า'],
    ['garden', 'Garden', '🏡', 2, 4, '/g/', 8, 'place with flowers and grass next to a house', 'สวน']
  ],
  sports_music: [
    ['badminton', 'Badminton', '🏸', 1, 4, '/b/', 2, 'game you play with a racket and a shuttlecock', 'แบดมินตัน'],
    ['baseball', 'Baseball', '⚾', 2, 4, '/b/', 1, 'game where you hit a small ball with a bat', 'เบสบอล'],
    ['tabletennis', 'Table Tennis', '🏓', 2, 4, '/t/', 1, 'small tennis game on a table', 'ปิงปอง'],
    ['hockey', 'Hockey', '🏑', 2, 4, '/h/', 2, 'game with long sticks and a small ball', 'ฮอกกี้']
  ],
  ocean: [
    ['shell', 'Shell', '🐚', 1, 3, '/sh/', 1, 'pretty hard home of a sea animal on the beach', 'เปลือกหอย'],
    ['sea', 'Sea', '🌊', 1, 3, '/s/', 10, 'big blue salty water', 'ทะเล']
  ]
};
const CORE_THAI = {};
for (const [category, tuples] of Object.entries(STARTERS_CORE)) {
  RAW_CATEGORIES[category] = (RAW_CATEGORIES[category] || []).concat(tuples.map((t) => {
    CORE_THAI[t[0]] = t[8];
    return t.slice(0, 8);
  }));
}

// Thai translations for familiar Level 1-4 words so Thai kids & AI teachers have instant crystal-clear meaning!
const THAI_GLOSS = {
  cat: 'แมว', dog: 'หมา', bird: 'นก', lion: 'สิงโต', elephant: 'ช้าง', monkey: 'ลิง', giraffe: 'ยีราฟ',
  duck: 'เป็ด', frog: 'กบ', rabbit: 'กระต่าย', bear: 'หมี', pig: 'หมู', cow: 'วัว',
  horse: 'ม้า', sheep: 'แกะ', chicken: 'ไก่', tiger: 'เสือ', panda: 'แพนด้า', penguin: 'เพนกวิน',
  zebra: 'ม้าลาย', koala: 'โคอาล่า', kangaroo: 'จิงโจ้', owl: 'นกฮูก', fox: 'จิ้งจอก', wolf: 'หมาป่า',
  camel: 'อูฐ', flamingo: 'นกฟลามิงโก', peacock: 'นกยูง', hedgehog: 'เม่น', sloth: 'สลอธ',
  fish: 'ปลา', whale: 'วาฬสีน้ำเงิน', dolphin: 'โลมา', shark: 'ฉลาม', octopus: 'ปลาหมึกยักษ์',
  crab: 'ปู', turtle: 'เต่าทะเล', jellyfish: 'แมงกะพรุน', starfish: 'ปลาดาว', seahorse: 'ม้าน้ำ',
  lobster: 'กุ้งล็อบสเตอร์', shrimp: 'กุ้ง', squid: 'ปลาหมึก', coral: 'ปะการัง',
  apple: 'แอปเปิ้ล', banana: 'กล้วย', pizza: 'พิซซ่า', icecream: 'ไอศกรีม', cake: 'เค้กวันเกิด',
  bread: 'ขนมปัง', milk: 'นมสด', egg: 'ไข่ไก่', water: 'น้ำดื่ม', rice: 'ข้าวสวย', cheese: 'ชีส', grape: 'องุ่น',
  strawberry: 'สตรอว์เบอร์รี', watermelon: 'แตงโม', carrot: 'แครอท', corn: 'ข้าวโพด',
  donut: 'โดนัท', cookie: 'คุกกี้', burger: 'เบอร์เกอร์', noodles: 'ก๋วยเตี๋ยว',
  sushi: 'ซูชิ', taco: 'ทาโก้', avocado: 'อะโวคาโด', broccoli: 'บรอกโคลี', pancake: 'แพนเค้ก',
  croissant: 'ครัวซองต์', dumpling: 'เกี๊ยวซ่า', pineapple: 'สับปะรด', mango: 'มะม่วง',
  sticky_rice: 'ข้าวเหนียว', fried_rice: 'ข้าวผัด', coconut: 'มะพร้าว', orange: 'ส้ม', fried_chicken: 'ไก่ทอด',
  sun: 'ดวงอาทิตย์', moon: 'ดวงจันทร์', star: 'ดวงดาว', rocket: 'จรวด', earth: 'โลกของเรา',
  astronaut: 'นักบินอวกาศ', saturn: 'ดาวเสาร์', mars: 'ดาวอังคาร', comet: 'ดาวหาง', telescope: 'กล้องดูดาว',
  tree: 'ต้นไม้', flower: 'ดอกไม้', rain: 'ฝนตก', cloud: 'ก้อนเมฆ', rainbow: 'สายรุ้ง',
  mountain: 'ภูเขา', volcano: 'ภูเขาไฟ', waterfall: 'น้ำตก', desert: 'ทะเลทราย', cactus: 'กระบองเพชร',
  lightning: 'สายฟ้า', snowflake: 'เกล็ดหิมะ', mushroom: 'เห็ด', butterfly: 'ผีเสื้อ', bee: 'ผึ้งน้อย',
  car: 'รถยนต์', bus: 'รถบัส', boat: 'เรือ', train: 'รถไฟ', airplane: 'เครื่องบิน', bike: 'จักรยาน',
  ship: 'เรือสำราญ', truck: 'รถดับเพลิง', ambulance: 'รถพยาบาล', helicopter: 'เฮลิคอปเตอร์',
  sailboat: 'เรือใบ', scooter: 'สกู๊ตเตอร์', tractor: 'รถแทรกเตอร์', tuk_tuk: 'รถตุ๊กตุ๊ก',
  bed: 'เตียงนอน', chair: 'เก้าอี้', cup: 'แก้วน้ำ', ball: 'ลูกบอล', book_home: 'หนังสือ', hat_home: 'หมวก', clock: 'นาฬิกา', lamp: 'โคมไฟ', key: 'กุญแจทอง',
  umbrella: 'ร่ม', mirror: 'กระจก', pillow: 'หมอน', toothbrush: 'แปรงสีฟัน', backpack: 'กระเป๋านักเรียน',
  blanket: 'ผ้าห่ม', camera: 'กล้องถ่ายรูป', compass: 'เข็มทิศ', lantern: 'ตะเกียง',
  book: 'หนังสือนิทาน', pencil: 'ดินสอ', crayon: 'สีเทียน', globe: 'ลูกโลก', magnet: 'แม่เหล็ก',
  microscope: 'กล้องจุลทรรศน์', battery: 'ถ่านไฟฉาย', calculator: 'เครื่องคิดเลข',
  doctor: 'คุณหมอ', teacher: 'คุณครู', chef: 'เชฟทำอาหาร', firefighter: 'นักดับเพลิง',
  pilot: 'นักบิน', farmer: 'ชาวนา', scientist: 'นักวิทยาศาสตร์', artist: 'จิตรกร', detective: 'นักสืบ',
  soccer: 'ลูกฟุตบอล', basketball: 'บาสเกตบอล', tennis: 'เทนนิส', swimming: 'ว่ายน้ำ',
  guitar: 'กีตาร์', piano: 'เปียโน', drum: 'กลองชุด', violin: 'ไวโอลิน', trophy: 'ถ้วยรางวัล',
  trex: 'ไดโนเสาร์ทีเร็กซ์', brontosaurus: 'ไดโนเสาร์คอยาว', dragon: 'มังกรใจดี', unicorn: 'ยูนิคอร์น',
  castle: 'ปราสาท', crown: 'มงกุฎ', wand: 'ไม้กายสิทธิ์', mermaid: 'นางเงือก',
  happy: 'มีความสุข', sleepy: 'ง่วงนอน', surprised: 'ตกใจ/ว้าว', excited: 'ตื่นเต้น', brave: 'กล้าหาญ',
  jump: 'กระโดดสูง', dance: 'เต้นรำ', whisper: 'กระซิบ', celebrate: 'ฉลอง',
  robot: 'หุ่นยนต์', laptop: 'โน้ตบุ๊ก', headphones: 'หูฟัง', drone: 'โดรน',
  eyes: 'ตา', ears: 'หู', hands: 'มือ', nose: 'จมูก', heart: 'หัวใจ', hat: 'หมวก', shoes: 'รองเท้าผ้าใบ',
  glasses: 'แว่นตา', jacket: 'เสื้อแจ็กเก็ต', scarf: 'ผ้าพันคอ',
  ladybug: 'เต่าทอง', ant: 'มด', spider: 'แมงมุม', caterpillar: 'หนอนผีเสื้อ', snail: 'หอยทาก',
  sunflower: 'ดอกทานตะวัน', seedling: 'ต้นกล้า',
  school: 'โรงเรียน', hospital: 'โรงพยาบาล', library: 'ห้องสมุด', bakery: 'ร้านขนมปัง',
  park: 'สวนสาธารณะ', museum: 'พิพิธภัณฑ์', airport: 'สนามบิน', aquarium: 'พิพิธภัณฑ์สัตว์น้ำ',
  red: 'สีแดง', blue: 'สีน้ำเงิน', yellow: 'สีเหลือง', green: 'สีเขียว', pink: 'สีชมพู', purple: 'สีม่วง',
  num_one: 'หนึ่ง (1)', num_two: 'สอง (2)', num_three: 'สาม (3)', num_four: 'สี่ (4)', num_five: 'ห้า (5)',
  triangle: 'สามเหลี่ยม', circle: 'วงกลม', square: 'สี่เหลี่ยม', diamond: 'สี่เหลี่ยมข้าวหลามตัด',
  read: 'อ่านหนังสือ', cook: 'ทำอาหาร', paint: 'วาดรูประบายสี', sing: 'ร้องเพลง', swim: 'ว่ายน้ำ',
  // Lv.3–6 words (previously had no Thai meaning, so the teacher had nothing to fall back on)
  raccoon: 'แรคคูน', chameleon: 'กิ้งก่าคาเมเลียน', platypus: 'ตุ่นปากเป็ด', cheetah: 'เสือชีตาห์', meerkat: 'เมียร์แคต',
  albatross: 'นกอัลบาทรอส', axolotl: 'แอกโซลอเติล (ซาลาแมนเดอร์)', orca: 'วาฬเพชฌฆาต', narwhal: 'วาฬนาร์วาล',
  manta: 'ปลากระเบนราหู', plankton: 'แพลงก์ตอน', submarine: 'เรือดำน้ำ', bioluminescence: 'สาหร่ายเรืองแสง',
  pretzel: 'เพรตเซล', cinnamon: 'ขนมปังอบเชย', gastronomy: 'สูตรอาหารของเชฟ', satellite: 'ดาวเทียม',
  galaxy: 'ทางช้างเผือก', asteroid: 'ดาวเคราะห์น้อย', eclipse: 'สุริยุปราคา', nebula: 'เนบิวลา (กลุ่มแก๊สในอวกาศ)',
  gravity: 'สภาพไร้น้ำหนัก', constellation: 'กลุ่มดาว', blackhole: 'หลุมดำ', rover: 'รถสำรวจดาวอังคาร',
  exoplanet: 'ดาวเคราะห์นอกระบบสุริยะ', glacier: 'ธารน้ำแข็ง', earthquake: 'แผ่นดินไหว',
  photosynthesis: 'ใบไม้รับแสงแดด (สังเคราะห์แสง)', aurora: 'แสงเหนือ', ecosystem: 'เรือนยอดป่าฝน',
  hotair: 'บอลลูนลมร้อน', bullettrain: 'รถไฟความเร็วสูง', cablecar: 'กระเช้าลอยฟ้า', excavator: 'รถขุด',
  hovercraft: 'เรือโฮเวอร์คราฟต์', solarcar: 'รถพลังงานแสงอาทิตย์', calendar: 'ปฏิทิน', thermometer: 'เทอร์โมมิเตอร์',
  hourglass: 'นาฬิกาทราย', binoculars: 'กล้องส่องทางไกล', beaker: 'บีกเกอร์วิทยาศาสตร์', prism: 'ปริซึมแยกแสง',
  dna: 'ดีเอ็นเอ', atom: 'อะตอม', encyclopedia: 'สารานุกรม', hypothesis: 'การทดลองในห้องแล็บ', windmill: 'กังหันลม',
  vet: 'สัตวแพทย์', architect: 'สถาปนิก', archaeologist: 'นักโบราณคดี', inventor: 'นักประดิษฐ์', journalist: 'นักข่าว',
  diplomat: 'เอกอัครราชทูต', trumpet: 'ทรัมเป็ต', skateboard: 'สเก็ตบอร์ด', chess: 'ม้าหมากรุก', archery: 'ธนูและลูกศร',
  symphony: 'วงออร์เคสตรา', marathon: 'เหรียญวิ่ง', wizard: 'พ่อมด', fossil: 'ฟอสซิลไดโนเสาร์', treasure: 'หีบสมบัติ',
  phoenix: 'นกฟีนิกซ์', labyrinth: 'เขาวงกตลับ', proud: 'ภูมิใจ', curious: 'อยากรู้อยากเห็น', grateful: 'ขอบคุณ/ซาบซึ้งใจ',
  determined: 'มุ่งมั่น', empathetic: 'ใจดี มีน้ำใจ', pyramid: 'พีระมิดอียิปต์', eiffel: 'หอไอเฟล', fuji: 'ภูเขาไฟฟูจิ',
  statue: 'เทพีเสรีภาพ', origami: 'นกกระเรียนพับกระดาษ', kimono: 'ชุดกิโมโน', passport: 'หนังสือเดินทาง',
  map: 'แผนที่สมบัติ', festival: 'เทศกาลโคมไฟ', monument: 'วัดโบราณ', currency: 'เหรียญเงินทั่วโลก',
  vr: 'แว่น VR', solar: 'แผงโซลาร์เซลล์', printer3d: 'เครื่องพิมพ์ 3 มิติ', microchip: 'ไมโครชิป', algorithm: 'ปริศนาโค้ด',
  ai_brain: 'สมองกล AI', brain: 'สมอง', lungs: 'ปอด', skeleton: 'โครงกระดูก', cricket: 'จิ้งหรีด', dragonfly: 'แมลงปอ',
  acorn: 'ลูกโอ๊ก', clover: 'ใบโคลเวอร์สี่แฉก', honeycomb: 'รวงผึ้ง', firefly: 'หิ่งห้อย', cicada: 'จักจั่น',
  station: 'สถานีรถไฟ', planetarium: 'ท้องฟ้าจำลอง', lighthouse: 'ประภาคาร', observatory: 'หอดูดาว',
  greenhouse: 'โดมพฤกษศาสตร์', stadium: 'สนามกีฬา', hexagon: 'หกเหลี่ยม', symmetry: 'ความสมมาตร (ปีกผีเสื้อ)',
  fraction: 'เศษส่วน (พิซซ่า)', pattern: 'แบบรูปสี', geometry: 'ลูกบาศก์ 3 มิติ', climb: 'ปีนเขา', explore: 'ออกสำรวจ',
  invent: 'ประดิษฐ์', recycle: 'รีไซเคิล', cooperate: 'ทำงานเป็นทีม', stargaze: 'ดูดาว', experiment: 'ทดลองไอเดีย',
  present: 'พูดต่อหน้าคนอื่น', compose: 'แต่งเพลง'
};

// First sound of the DISPLAYED word. Several tuples kept the sound of their id instead of their label
// ("Honeybee" /b/, "Sneakers" /sh/, "Sun Hat" /h/), which made Phonics Detective and riddle clue 3 wrong.
const VOWEL_ONSETS = {
  one: '/w/', once: '/w/', eye: '/aɪ/', ear: '/ɪə/', ice: '/aɪ/', owl: '/aʊ/', our: '/aʊ/', hour: '/aʊ/', umbrella: '/ʌ/', uni: '/juː/',
  euro: '/jʊ/', octo: '/ɒ/', ora: '/ɒ/', or: '/ɔː/', ea: '/ɜː/', egy: '/iː/', eif: '/aɪ/', anc: '/eɪ/', ai: '/eɪ/', a: '/æ/', e: '/e/', i: '/ɪ/', o: '/ɒ/', u: '/ʌ/'
};
const DIGRAPHS = { sh: '/sh/', ch: '/ch/', th: '/th/', wh: '/w/', ph: '/f/', kn: '/n/', wr: '/r/', qu: '/kw/' };
const BLENDS = ['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'sc', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tr', 'tw'];
function onsetSound(word) {
  const w = String(word).toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  if (/^[aeiou]/.test(w)) {
    const key = Object.keys(VOWEL_ONSETS).filter((k) => w.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    return VOWEL_ONSETS[key];
  }
  if (w.startsWith('hour') || w.startsWith('honest')) return '/aʊ/';
  if (w.startsWith('chr') || w.startsWith('chameleon')) return '/k/';
  const two = w.slice(0, 2);
  if (DIGRAPHS[two]) return DIGRAPHS[two];
  if (BLENDS.includes(two)) return `/${two.replace(/^c/, 'k').replace(/^sc/, 'sk')}/`;
  if (w[0] === 'c') return /^c[eiy]/.test(w) ? '/s/' : '/k/';
  if (w[0] === 'g') return /^g(e|i|y)/.test(w) && !/^(gift|girl|give|get|gig)/.test(w) ? '/j/' : '/g/';
  if (w[0] === 'x') return '/z/';
  if (w[0] === 'y') return '/y/';
  return `/${w[0]}/`;
}
function fixPhonics(word, given) {
  const derived = onsetSound(word);
  const w = String(word).toLowerCase();
  const g = String(given || '').replace(/\//g, '');
  // Keep the hand-written sound when it plausibly matches how the label is spelled
  const spellings = { k: ['c', 'k', 'q', 'ch'], j: ['j', 'g'], f: ['f', 'ph'], s: ['s', 'c'], z: ['z', 'x'], kr: ['cr', 'kr', 'chr'], sk: ['sc', 'sk'], kl: ['cl'], w: ['w', 'wh'], n: ['n', 'kn'], r: ['r', 'wr'] };
  if (g && !/^[aeiou]/.test(w) && (spellings[g] || [g]).some((x) => w.startsWith(x))) return given;
  return derived || given;
}

// Natural English articles for teacher lines ("an Elephant", "an ancient voyager", no article for colors/feelings)
const NO_ARTICLE_CATEGORIES = new Set(['colors_shapes_math', 'emotions_actions', 'everyday_actions']);
function aOrAn(text) {
  return /^(a|e|i|o|u|hour|honest)/i.test(String(text).trim()) && !/^(uni|use|eu|one)/i.test(String(text).trim()) ? 'an' : 'a';
}
function withArticle(text) {
  const t = String(text).trim();
  if (/^(our|your|my|the|this|these|two|three|four|five)\b/i.test(t)) return t;
  if (/^\w+est\b/i.test(t) && !/^(best|west|nest|chest|forest|honest|interest)\b/i.test(t)) return `the ${t}`;
  return `${aOrAn(t)} ${t}`;
}

// Expand compact tuples into rich structured learning objects (250+ curated items + procedural variations = 300+)
// ── Curriculum alignment (Cambridge YLE wordlists ↔ Thai หลักสูตรแกนกลาง ภาษาต่างประเทศ) ──
// Lv.0 first words → Lv.1–2 = Pre A1 Starters (ป.1–3; ~300–450 words by end of ป.3)
// → Lv.3 = A1 Movers (ป.4–5) → Lv.4 = A2 Flyers (ป.6; ~1,050–1,200 words) → Lv.5–6 = enrichment / B1 topics.
// A word may never sit BELOW the level of the list it first appears in, so "platypus" or "nebula"
// can no longer reach a 6-year-old beginner.
const LEVEL_STANDARDS = [
  { level: 0, code: 'Pre-Starters', cefr: 'Pre A1 (first words)', thaiGrade: 'อนุบาล – ป.1 ต้น', ages: '3–6', note: 'คำแรกที่เห็นในชีวิตประจำวัน สัตว์ สี ตัวเลข 1–10 ครอบครัว ร่างกาย' },
  { level: 1, code: 'Starters A', cefr: 'Pre A1', thaiGrade: 'ป.1', ages: '6–7', note: 'Cambridge Pre A1 Starters ครึ่งแรก + ประโยคสั้น "This is a …", "I like …"' },
  { level: 2, code: 'Starters B', cefr: 'Pre A1', thaiGrade: 'ป.2–3', ages: '7–9', note: 'ครบคำศัพท์ Pre A1 Starters (~480 คำ) ≈ เกณฑ์ ป.3 ของหลักสูตรแกนกลาง (300–450 คำ)' },
  { level: 3, code: 'Movers', cefr: 'A1', thaiGrade: 'ป.4–5', ages: '9–11', note: 'Cambridge A1 Movers: past simple, comparatives, เวลา, ทิศทาง' },
  { level: 4, code: 'Flyers', cefr: 'A2', thaiGrade: 'ป.6', ages: '11–12', note: 'Cambridge A2 Flyers ≈ เกณฑ์ ป.6 (1,050–1,200 คำ)' },
  { level: 5, code: 'Key', cefr: 'A2+', thaiGrade: 'ม.1–2', ages: '12–14', note: 'A2 Key for Schools + คำศัพท์เสริมวิทยาศาสตร์/อวกาศ' },
  { level: 6, code: 'Preliminary', cefr: 'B1', thaiGrade: 'ม.3', ages: '14+', note: 'B1 Preliminary for Schools' }
];

// Concrete everyday words outside the YLE lists that Thai ป.1–3 textbooks still teach early
const EARLY_EXTRAS = new Set(['pig', 'ant', 'crab', 'heart', 'corn', 'cookie', 'star', 'moon', 'rain', 'cloud', 'rainbow',
  'rabbit', 'lion', 'panda', 'penguin', 'dolphin', 'shark', 'whale', 'doctor', 'farmer', 'triangle', 'circle', 'square',
  'butterfly', 'strawberry', 'umbrella', 'toothbrush', 'airplane', 'cup', 'pizza', 'num_two', 'num_three', 'num_four', 'num_five',
  'turtle', 'snail', 'ladybug', 'cheese', 'noodles', 'cookie', 'donut', 'mountain', 'hospital', 'swim', 'cook']);

function curriculumBand(id, word) {
  if (EARLY_EXTRAS.has(id)) return 'early';
  return yleLevelOf(word) || yleLevelOf(id.replace(/_/g, ' ')) || 'enrichment';
}

function alignLevels(id, word, minLevel, maxLevel) {
  const band = curriculumBand(id, word);
  let lo = minLevel;
  if (band === 'starters' || band === 'early') lo = Math.min(minLevel, 2);
  else if (band === 'movers') lo = Math.max(minLevel, 3);
  else if (band === 'flyers') lo = Math.max(minLevel, 4);
  else lo = Math.max(minLevel, 5);
  return { band, minLevel: lo, maxLevel: Math.min(6, Math.max(maxLevel, lo + 1)) };
}

const OBJECT_BANK = [];
for (const [category, tuples] of Object.entries(RAW_CATEGORIES)) {
  for (const [id, word, emoji, rawMin, rawMax, rawPhonics, sizeRank, desc] of tuples) {
    const { band, minLevel, maxLevel } = alignLevels(id, word, rawMin, rawMax);
    const th = THAI_GLOSS[id] || CORE_THAI[id] || '';
    const phonics = fixPhonics(word, rawPhonics);
    const bare = NO_ARTICLE_CATEGORIES.has(category) || /^(num_)/.test(id);
    OBJECT_BANK.push({
      id: `${category}_${id}`,
      shortId: id,
      word,
      th,
      emoji,
      category,
      minLevel,
      maxLevel,
      curriculumBand: band,
      phonics,
      sizeRank,
      clueEasy: bare ? `Tap ${word.toUpperCase()}!${th ? ` (${th})` : ''}` : `Tap the ${word.toUpperCase()}!${th ? ` (${th})` : ''}`,
      clueMid: `Find the ${desc}!`,
      clueHard: `Riddle: I am ${withArticle(desc)} — starting with ${phonics}. What am I?`,
      desc,
      fact: `Fun fact: ${word} — ${desc}!`
    });
  }
}

const CATEGORIES = Object.keys(RAW_CATEGORIES);

function getObjectsForLevel(level = 1, categories = null) {
  const lv = Math.max(0, Math.min(6, Number(level)));
  if (lv === 0) {
    // True Beginner Starter (Lv.0): ONLY ultra-basic first words for Thai kids starting from zero!
    return OBJECT_BANK.filter((o) => {
      if (categories && categories.length && !categories.includes(o.category)) return false;
      return o.minLevel === 0;
    });
  }
  return OBJECT_BANK.filter((o) => {
    if (categories && categories.length && !categories.includes(o.category)) return false;
    // Allow objects matched to level (or 1 tier below for smooth warmups)
    return o.minLevel <= lv && o.maxLevel >= Math.max(1, lv - 1);
  });
}

/**
 * Per-Student Non-Repeating Object Selector!
 * Strictly prioritizes UNSEEN items first, then oldest-seen items (> 3 days ago),
 * so kids NEVER complain "สัตว์ตัวนี้เมื่อวานก็เพิ่งท่องแล้ว!"
 */
function pickFreshObjects(studentId, { level = 1, count = 6, categories = null, excludeIds = [], markSeen = true, conn = null } = {}) {
  const db = conn || getDb();
  const lv = Math.max(0, Math.min(6, Number(level)));
  const excludeSet = new Set(excludeIds || []);
  let pool = getObjectsForLevel(lv, categories).filter((o) => !excludeSet.has(o.id));
  if (pool.length < count && lv === 0) {
    // Keep Starter strictly within ultra-basic Lv.0 words across all categories before spilling to Lv.1
    pool = OBJECT_BANK.filter((o) => o.minLevel === 0 && !excludeSet.has(o.id));
  }
  // Narrow category: borrow at most ONE level up, then other categories at the child's level — never jump
  // straight to the whole bank, which used to hand Lv.6 words ("Nebula", "Axolotl") to a Lv.1 child.
  const inCats = (o) => !categories || !categories.length || categories.includes(o.category);
  if (pool.length < count) {
    pool = OBJECT_BANK.filter((o) => inCats(o) && o.minLevel <= lv + 1 && !excludeSet.has(o.id));
  }
  if (pool.length < count) pool = OBJECT_BANK.filter((o) => o.minLevel <= Math.max(1, lv) && !excludeSet.has(o.id));
  if (pool.length < count) pool = OBJECT_BANK.filter((o) => !excludeSet.has(o.id));

  let seenMap = new Map();
  if (studentId && db) {
    try {
      const rows = db.prepare('SELECT object_id, seen_count, last_seen_at, mastery FROM student_seen_objects WHERE student_id = ?').all(studentId);
      for (const r of rows) seenMap.set(r.object_id, r);
    } catch (_) { /* ignore if table unavailable in unit mock */ }
  }

  // Score each object: Unseen = tier 0, seen > 7 days ago = tier 1, seen > 2 days ago = tier 2, recent = tier 3
  const nowMs = Date.now();
  const ranked = pool.map((obj) => {
    const rec = seenMap.get(obj.id);
    let freshnessTier = 0;
    let lastMs = 0;
    if (rec) {
      lastMs = Date.parse(rec.last_seen_at) || 0;
      const ageDays = (nowMs - lastMs) / 86400000;
      freshnessTier = ageDays >= 7 ? 1 : ageDays >= 2 ? 2 : 3;
    }
    // Prefer exact-level match slightly inside the same freshness tier
    const levelDist = Math.abs((obj.minLevel + obj.maxLevel) / 2 - level);
    return { obj, freshnessTier, seenCount: rec ? rec.seen_count : 0, lastMs, levelDist, jitter: Math.random() };
  });

  ranked.sort((a, b) => {
    if (a.freshnessTier !== b.freshnessTier) return a.freshnessTier - b.freshnessTier;
    if (a.seenCount !== b.seenCount) return a.seenCount - b.seenCount;
    if (Math.abs(a.levelDist - b.levelDist) > 1.2) return a.levelDist - b.levelDist;
    return a.jitter - b.jitter;
  });

  // Never put two cards with the same picture on one board (Boat ⛵ / Sailboat ⛵, Ball ⚽ / Soccer Ball ⚽,
  // Telescope 🔭 / Binoculars 🔭) — a child who can't read yet has no way to tell them apart.
  const usedEmoji = new Set(OBJECT_BANK.filter((o) => excludeSet.has(o.id)).map((o) => o.emoji));
  const picked = [];
  for (const r of ranked) {
    if (picked.length >= count) break;
    if (usedEmoji.has(r.obj.emoji)) continue;
    usedEmoji.add(r.obj.emoji);
    picked.push(r.obj);
  }
  for (const r of ranked) {
    if (picked.length >= count) break;
    if (!picked.includes(r.obj)) picked.push(r.obj);
  }

  if (markSeen && studentId && db && picked.length) {
    const nowIso = new Date(nowMs).toISOString();
    try {
      const stmt = db.prepare(`
        INSERT INTO student_seen_objects (student_id, object_id, seen_count, mastery, last_seen_at)
        VALUES (?, ?, 1, 0, ?)
        ON CONFLICT(student_id, object_id) DO UPDATE SET
          seen_count = student_seen_objects.seen_count + 1,
          last_seen_at = excluded.last_seen_at
      `);
      for (const obj of picked) stmt.run(studentId, obj.id, nowIso);
    } catch (_) { /* non-blocking */ }
  }

  return picked;
}

function getStudentObjectStats(studentId, conn = getDb()) {
  const row = conn.prepare('SELECT COUNT(*) AS seenUnique, COALESCE(SUM(seen_count), 0) AS totalExposures FROM student_seen_objects WHERE student_id = ?').get(studentId);
  return {
    totalBankSize: OBJECT_BANK.length,
    categoriesCount: CATEGORIES.length,
    seenUnique: Number(row && row.seenUnique) || 0,
    unseenRemaining: Math.max(0, OBJECT_BANK.length - (Number(row && row.seenUnique) || 0)),
    totalExposures: Number(row && row.totalExposures) || 0
  };
}

function getCurriculumAudit() {
  const byLevel = {};
  for (const o of OBJECT_BANK) {
    const row = byLevel[o.minLevel] || (byLevel[o.minLevel] = { starters: 0, early: 0, movers: 0, flyers: 0, enrichment: 0 });
    row[o.curriculumBand] += 1;
  }
  return { total: OBJECT_BANK.length, byLevel, standards: LEVEL_STANDARDS };
}

module.exports = {
  OBJECT_BANK,
  LEVEL_STANDARDS,
  getCurriculumAudit,
  CATEGORIES,
  getObjectsForLevel,
  pickFreshObjects,
  getStudentObjectStats,
  withArticle
};
