import type { Food, MealTemplate, Unit } from '../types';

type F = [key: string, name: string, store: Food['store'], section: Food['section'], qty: number, unit: Unit, label: string, kcal: number, p: number, c: number, f: number, tags: string[], pkg?: [number, string], grams?: number];

// Approximate macros per serving. Values are typical label numbers, rounded.
const RAW: F[] = [
  // dairy / eggs
  ['egg', 'Eggs, large', 'Costco', 'dairy', 1, 'piece', '1 egg', 70, 6, 0, 5, ['egg'], [18, '18-ct eggs'], 50],
  ['egg-whites', 'Egg whites (carton)', 'Costco', 'dairy', 3, 'tbsp', '3 tbsp (46 g)', 25, 5, 0, 0, ['egg'], [10, '16 oz carton'], 46],
  ['greek-yogurt', 'Greek yogurt, plain nonfat (Kirkland)', 'Costco', 'dairy', 1, 'cup', '1 cup (227 g)', 140, 24, 9, 0, ['yogurt', 'dairy'], [12, '2 x 48 oz tubs'], 227],
  ['oikos-pro', 'Oikos Pro yogurt cup', 'Publix', 'dairy', 1, 'piece', '1 cup (150 g)', 140, 20, 9, 3, ['yogurt', 'dairy'], [4, '4-pack'], 150],
  ['cottage', 'Cottage cheese 2%', 'Publix', 'dairy', 0.5, 'cup', '1/2 cup (113 g)', 90, 12, 5, 2.5, ['dairy'], [4, '16 oz tub'], 113],
  ['fairlife-milk', 'Fairlife 2% milk', 'Costco', 'drinks', 1, 'cup', '1 cup (240 ml)', 120, 13, 6, 4.5, ['dairy'], [14, '2 x 52 oz'], 240],
  ['fairlife-choc', 'Fairlife chocolate milk 2%', 'Publix', 'drinks', 1, 'cup', '1 cup (240 ml)', 140, 13, 13, 4.5, ['dairy'], [6, '52 oz bottle'], 240],
  ['fairlife-shake', 'Fairlife Nutrition Plan shake', 'Costco', 'drinks', 1, 'piece', '11.5 oz bottle', 150, 30, 4, 2.5, ['dairy'], [18, '18-pack'], 340],
  ['choc-milk', 'Chocolate milk 1% (TruMoo)', 'Publix', 'drinks', 1, 'cup', '1 cup', 150, 8, 24, 2.5, ['dairy'], [8, 'half gallon'], 240],
  ['string-cheese', 'String cheese stick', 'Costco', 'dairy', 1, 'piece', '1 stick (28 g)', 80, 7, 0, 6, ['dairy', 'cheese'], [48, '48-ct bag'], 28],
  ['cheese-slice', 'Cheddar cheese slice', 'Publix', 'dairy', 1, 'slice', '1 slice (21 g)', 80, 5, 0, 6, ['dairy', 'cheese'], [12, '12 slices'], 21],
  ['shred-cheese', 'Shredded Mexican cheese', 'Costco', 'dairy', 0.25, 'cup', '1/4 cup (28 g)', 110, 7, 1, 9, ['dairy', 'cheese'], [40, '2.5 lb bag'], 28],
  ['cream-cheese', 'Cream cheese', 'Publix', 'dairy', 1, 'tbsp', '1 tbsp', 50, 1, 1, 5, ['dairy'], [16, '8 oz brick'], 15],
  ['butter', 'Butter', 'Costco', 'dairy', 1, 'tbsp', '1 tbsp', 100, 0, 0, 11, ['dairy'], [32, '1 lb'], 14],
  ['mozz', 'Mozzarella, shredded', 'Publix', 'dairy', 0.25, 'cup', '1/4 cup', 80, 6, 1, 6, ['dairy', 'cheese'], [8, '8 oz bag'], 28],
  // meat
  ['rotisserie', 'Kirkland rotisserie chicken (meat only)', 'Costco', 'meat', 4, 'oz', '4 oz (112 g)', 170, 28, 0, 6, ['chicken'], [6, '1 chicken'], 112],
  ['chicken-breast', 'Chicken breast, cooked', 'Costco', 'meat', 4, 'oz', '4 oz cooked', 165, 31, 0, 4, ['chicken'], [24, '6 lb pack (raw)'], 112],
  ['just-bare', 'Just Bare chicken chunks (frozen)', 'Costco', 'frozen', 3, 'oz', '3 oz (84 g)', 160, 15, 9, 7, ['chicken'], [16, '4 lb bag'], 84],
  ['salmon', 'Salmon fillet, cooked (Costco)', 'Costco', 'meat', 1, 'piece', '1 fillet (~5 oz cooked)', 290, 31, 0, 18, ['salmon', 'fish-salmon'], [3, 'Costco 3-pack'], 140],
  ['ground-beef', 'Lean ground beef 93/7', 'Costco', 'meat', 4, 'oz', '4 oz raw', 170, 23, 0, 8, ['beef'], [8, '2 lb pack'], 112],
  ['ground-turkey', 'Ground turkey 93/7', 'Publix', 'meat', 4, 'oz', '4 oz raw', 170, 21, 0, 9.5, ['turkey-ground'], [4, '1 lb pack'], 112],
  ['sirloin', 'Sirloin steak, cooked', 'Publix', 'meat', 4, 'oz', '4 oz cooked', 210, 30, 0, 9, ['beef'], [4, '1 lb'], 112],
  ['jd-sausage', 'Jimmy Dean Original pork sausage', 'Publix', 'meat', 2, 'oz', '1 patty (2 oz raw)', 200, 10, 0, 18, ['pork-sausage-jd'], [8, '16 oz roll'], 56],
  ['beef-jerky', 'Beef jerky (Kirkland)', 'Costco', 'snacks', 1, 'oz', '1 oz', 80, 13, 4, 1, ['beef'], [12, '12 oz bag'], 28],
  // bread / grains
  ['dkb', "Dave's Killer Bread 21 Whole Grains", 'Costco', 'bread', 1, 'slice', '1 slice', 120, 5, 22, 1.5, ['bread'], [32, '2-loaf pack'], 45],
  ['tortilla', 'Flour tortilla, large', 'Costco', 'bread', 1, 'piece', '1 tortilla', 210, 6, 35, 5, ['bread'], [20, '20-ct'], 70],
  ['tortilla-cb', 'Carb Balance tortilla', 'Publix', 'bread', 1, 'piece', '1 tortilla', 120, 6, 19, 4.5, ['bread'], [8, '8-ct'], 45],
  ['bagel', 'Bagel, plain (Kirkland)', 'Costco', 'bread', 1, 'piece', '1 bagel', 290, 11, 57, 1.5, ['bread'], [12, '2 x 6-ct'], 113],
  ['english-muffin', 'English muffin', 'Publix', 'bread', 1, 'piece', '1 muffin', 130, 5, 26, 1, ['bread'], [6, '6-ct'], 57],
  ['hawaiian-roll', "King's Hawaiian roll", 'Publix', 'bread', 1, 'piece', '1 roll', 90, 2, 16, 2, ['bread'], [12, '12-ct'], 28],
  ['rice-cup', 'Rice cup, ready-to-serve', 'Costco', 'pantry', 1, 'piece', '1 cup (125 g)', 230, 4, 48, 1.5, ['rice'], [12, '12-pack'], 125],
  ['rice', 'Jasmine rice, cooked', 'Publix', 'pantry', 1, 'cup', '1 cup cooked', 205, 4, 45, 0.5, ['rice'], [15, '2 lb bag (dry)'], 158],
  ['pasta', 'Pasta, cooked', 'Publix', 'pantry', 1, 'cup', '1 cup cooked', 200, 7, 40, 1, ['pasta'], [8, '1 lb box'], 140],
  ['granola', 'Granola (Kirkland)', 'Costco', 'pantry', 0.33, 'cup', '1/3 cup', 140, 3, 22, 5, ['granola'], [30, '35 oz bag'], 35],
  ['kodiak-waffle', 'Kodiak Power Waffles', 'Costco', 'frozen', 2, 'piece', '2 waffles', 230, 12, 28, 8, ['waffle'], [8, '16-ct box'], 76],
  ['eggo', 'Eggo frozen waffles', 'Publix', 'frozen', 2, 'piece', '2 waffles', 180, 4, 30, 6, ['waffle'], [5, '10-ct box'], 70],
  ['kodiak-mix', 'Kodiak protein pancake mix', 'Costco', 'pantry', 0.5, 'cup', '1/2 cup dry', 190, 14, 30, 2, ['pancake'], [20, '4.5 lb box'], 53],
  ['jd-burrito', 'Jimmy Dean breakfast burrito (sausage, egg, cheese)', 'Publix', 'frozen', 1, 'piece', '1 burrito', 310, 12, 31, 15, ['egg', 'pork-sausage-jd'], [4, '4-ct box'], 142],
  ['hash-brown', 'Hash brown patty (frozen)', 'Publix', 'frozen', 1, 'piece', '1 patty', 140, 1, 14, 9, ['potato'], [10, '10-ct box'], 64],
  ['pretzels', 'Pretzels', 'Costco', 'snacks', 1, 'oz', '1 oz (~17 twists)', 110, 3, 23, 1, ['snack'], [16, '16 oz bag'], 28],
  ['rice-cakes', 'Rice cakes', 'Publix', 'snacks', 2, 'piece', '2 cakes', 70, 1, 15, 0.5, ['snack'], [7, '14-ct sleeve'], 18],
  ['protein-bar', 'Protein bar (Kirkland)', 'Costco', 'snacks', 1, 'piece', '1 bar', 190, 21, 22, 7, ['bar'], [20, '20-ct box'], 60],
  ['protein-powder', 'Whey protein powder', 'Costco', 'pantry', 1, 'serving', '1 scoop (31 g)', 120, 24, 3, 1.5, ['protein-powder'], [74, '5 lb tub'], 31],
  ['pb', 'Peanut butter', 'Costco', 'pantry', 2, 'tbsp', '2 tbsp', 190, 7, 7, 16, ['peanut'], [25, '28 oz jar'], 32],
  ['jelly', 'Strawberry jelly', 'Publix', 'pantry', 1, 'tbsp', '1 tbsp', 50, 0, 13, 0, ['jelly'], [30, '18 oz jar'], 20],
  ['honey', 'Honey', 'Costco', 'pantry', 1, 'tbsp', '1 tbsp', 60, 0, 17, 0, [], [48, '3 lb jar'], 21],
  ['marinara', 'Marinara sauce', 'Costco', 'pantry', 0.5, 'cup', '1/2 cup', 70, 2, 10, 2.5, ['tomato'], [6, '24 oz jar'], 125],
  ['teriyaki', 'Teriyaki sauce', 'Publix', 'pantry', 1, 'tbsp', '1 tbsp', 15, 1, 3, 0, [], [20, '10 oz bottle'], 18],
  ['bbq', 'BBQ sauce', 'Publix', 'pantry', 2, 'tbsp', '2 tbsp', 70, 0, 17, 0, [], [9, '18 oz bottle'], 36],
  ['salsa', 'Salsa', 'Costco', 'pantry', 2, 'tbsp', '2 tbsp', 10, 0, 2, 0, ['tomato'], [16, '16 oz jar'], 32],
  ['mayo', 'Mayo (light)', 'Publix', 'pantry', 1, 'tbsp', '1 tbsp', 35, 0, 1, 3.5, [], [30, '15 oz jar'], 15],
  ['caesar', 'Caesar dressing', 'Publix', 'pantry', 2, 'tbsp', '2 tbsp', 150, 1, 1, 16, ['dressing'], [8, '16 oz bottle'], 30],
  ['ranch', 'Ranch dressing', 'Publix', 'pantry', 2, 'tbsp', '2 tbsp', 130, 0, 2, 13, ['dressing'], [8, '16 oz bottle'], 30],
  ['olive-oil', 'Olive oil', 'Costco', 'pantry', 1, 'tbsp', '1 tbsp', 120, 0, 0, 14, [], [60, '2 L bottle'], 14],
  ['black-beans', 'Black beans (canned)', 'Publix', 'pantry', 0.5, 'cup', '1/2 cup', 110, 7, 20, 0.5, ['beans'], [3.5, '15 oz can'], 130],
  ['gatorade', 'Gatorade', 'Costco', 'drinks', 20, 'fl oz', '20 oz bottle', 140, 0, 36, 0, ['sports-drink'], [24, '24-pack'], 591],
  ['oj', 'Orange juice', 'Publix', 'drinks', 1, 'cup', '8 oz', 110, 2, 26, 0, [], [7, '52 oz'], 240],
  // produce
  ['banana', 'Banana', 'Costco', 'produce', 1, 'piece', '1 medium', 105, 1.3, 27, 0.4, ['fruit'], [7, '3 lb bunch'], 118],
  ['blueberries', 'Blueberries', 'Costco', 'produce', 1, 'cup', '1 cup', 85, 1, 21, 0.5, ['fruit', 'berries'], [3.5, '18 oz pack'], 148],
  ['strawberries', 'Strawberries', 'Costco', 'produce', 1, 'cup', '1 cup sliced', 50, 1, 12, 0.5, ['fruit', 'berries'], [8, '2 lb pack'], 166],
  ['apple', 'Apple', 'Costco', 'produce', 1, 'piece', '1 medium', 95, 0.5, 25, 0.3, ['fruit'], [10, '5 lb bag'], 182],
  ['avocado', 'Avocado', 'Costco', 'produce', 0.5, 'piece', '1/2 avocado', 120, 1.5, 6, 11, ['avocado'], [12, '6-ct bag'], 68],
  ['broccoli', 'Broccoli florets (steam bag)', 'Costco', 'frozen', 1, 'cup', '1 cup', 30, 2.5, 6, 0, ['vegetable'], [16, '4 lb bag'], 91],
  ['lettuce', 'Romaine lettuce', 'Publix', 'produce', 1, 'cup', '1 cup shredded', 8, 0.6, 1.5, 0, ['vegetable'], [6, '3-ct hearts'], 47],
  ['sweet-potato', 'Sweet potato', 'Costco', 'produce', 1, 'piece', '1 medium', 115, 2, 27, 0, ['potato'], [8, '6 lb bag'], 130],
  ['tomato', 'Tomato', 'Publix', 'produce', 1, 'piece', '1 medium', 22, 1, 5, 0, ['tomato', 'vegetable'], [1, 'each'], 123],
];

export const SEED_FOODS: Food[] = RAW.map(([key, name, store, section, qty, unit, label, kcal, p, c, f, tags, pkg, grams]) => ({
  key, name, store, section, serving: { qty, unit, label, grams }, macros: { kcal, p, c, f }, tags,
  pkg: pkg ? { qty: pkg[0], label: pkg[1] } : undefined,
}));

const T = (id: string, meal: MealTemplate['meal'], name: string, items: [string, number][], tags: string[] = [], extra: Partial<MealTemplate> = {}): MealTemplate =>
  ({ id, meal, name, items: items.map(([food, servings]) => ({ food, servings })), tags, ...extra });

export const MEAL_TEMPLATES: MealTemplate[] = [
  // ---------- breakfasts ----------
  T('b-scramble-toast', 'breakfast', 'Scrambled eggs + toast', [['egg', 3], ['egg-whites', 3], ['dkb', 2], ['butter', 0.5]], ['eggs'], { prep: '8 min' }),
  T('b-sausage-scramble', 'breakfast', 'Egg + egg white scramble with sausage', [['egg', 2], ['egg-whites', 4], ['jd-sausage', 1], ['dkb', 1]], ['eggs'], { prep: '10 min' }),
  T('b-parfait', 'breakfast', 'Greek yogurt parfait', [['greek-yogurt', 1.25], ['granola', 1], ['blueberries', 0.75], ['honey', 0.5]], ['yogurt'], { prep: '2 min' }),
  T('b-bagel-egg', 'breakfast', 'Bagel egg and cheese sandwich', [['bagel', 1], ['egg', 2], ['egg-whites', 2], ['cheese-slice', 1]], ['eggs', 'bagel'], { prep: '7 min' }),
  T('b-bagel-shake', 'breakfast', 'Bagel + cream cheese + protein shake', [['bagel', 1], ['cream-cheese', 1.5], ['fairlife-shake', 1]], ['bagel', 'fast'], { prep: '3 min' }),
  T('b-kodiak-eggs', 'breakfast', 'Kodiak waffles + eggs + berries', [['kodiak-waffle', 1], ['egg', 2], ['egg-whites', 2], ['strawberries', 1]], ['waffles', 'eggs'], { prep: '6 min' }),
  T('b-eggo-pb', 'breakfast', 'Eggo waffles with PB + Fairlife milk', [['eggo', 1], ['pb', 0.5], ['fairlife-milk', 2]], ['waffles', 'fast'], { prep: '4 min' }),
  T('b-jd-burritos', 'breakfast', 'Jimmy Dean burrito + Oikos Pro', [['jd-burrito', 1], ['oikos-pro', 1]], ['fast'], { prep: '3 min' }),
  T('b-tacos', 'breakfast', 'Breakfast tacos (eggs, cheese, salsa)', [['tortilla-cb', 2], ['egg', 3], ['egg-whites', 2], ['shred-cheese', 0.5], ['salsa', 1]], ['eggs'], { prep: '8 min' }),
  T('b-muffin-sandwich', 'breakfast', 'Sausage egg & cheese English muffins', [['english-muffin', 2], ['egg', 2], ['jd-sausage', 1], ['cheese-slice', 1]], ['eggs'], { prep: '10 min' }),
  T('b-cottage-toast', 'breakfast', 'Cottage cheese + berries + PB toast', [['cottage', 2], ['blueberries', 0.5], ['dkb', 1], ['pb', 0.5]], ['fast'], { prep: '3 min' }),
  T('b-kodiak-pancakes', 'breakfast', 'Protein pancakes + eggs', [['kodiak-mix', 1], ['egg', 2], ['strawberries', 1], ['honey', 0.5]], ['pancakes', 'eggs'], { prep: '12 min' }),
  T('b-omelet-bagel', 'breakfast', 'Egg white omelet with cheese + bagel', [['egg-whites', 6], ['egg', 1], ['shred-cheese', 0.5], ['bagel', 1]], ['eggs', 'bagel'], { prep: '10 min' }),
  T('b-oikos-toast', 'breakfast', 'Oikos Pro + banana + PB toast', [['oikos-pro', 1], ['banana', 1], ['dkb', 1], ['pb', 0.5]], ['yogurt', 'fast'], { prep: '3 min' }),
  T('b-french-toast', 'breakfast', 'French toast + egg whites', [['dkb', 2], ['egg', 2], ['egg-whites', 4], ['honey', 0.5]], ['toast', 'eggs'], { prep: '12 min' }),
  T('b-grab-go', 'breakfast', 'Grab-and-go: hard-boiled eggs + Oikos + banana', [['egg', 3], ['oikos-pro', 1], ['banana', 1]], ['eggs', 'fast'], { prep: '1 min (eggs prepped Sunday)' }),
  T('b-steak-eggs', 'breakfast', 'Steak and eggs + toast', [['sirloin', 1], ['egg', 2], ['dkb', 1]], ['eggs', 'weekend'], { prep: '15 min' }),
  T('b-quesadilla', 'breakfast', 'Breakfast quesadilla (egg, sausage, cheese)', [['tortilla', 1], ['egg', 2], ['egg-whites', 2], ['jd-sausage', 0.5], ['shred-cheese', 0.5]], ['eggs'], { prep: '10 min' }),
  T('b-shake-bagel-pb', 'breakfast', 'Protein shake + bagel with PB', [['fairlife-shake', 1], ['bagel', 1], ['pb', 0.5]], ['bagel', 'fast'], { prep: '2 min' }),
  T('b-yogurt-bowl', 'breakfast', 'Protein yogurt bowl (yogurt + whey + granola + banana)', [['greek-yogurt', 1], ['protein-powder', 0.5], ['granola', 1], ['banana', 0.5]], ['yogurt'], { prep: '3 min' }),
  T('b-eggs-hashbrown', 'breakfast', 'Eggs, hash brown and sausage', [['egg', 3], ['egg-whites', 2], ['hash-brown', 1], ['jd-sausage', 1]], ['eggs', 'weekend'], { prep: '12 min' }),
  T('b-waffle-sandwich', 'breakfast', 'Kodiak waffle sausage sandwich', [['kodiak-waffle', 1], ['egg', 1], ['egg-whites', 2], ['jd-sausage', 1]], ['waffles', 'eggs'], { prep: '8 min' }),
  // ---------- lunches (packable) ----------
  T('l-chicken-rice', 'lunch', 'Teriyaki chicken rice bowl', [['chicken-breast', 1.5], ['rice', 1.25], ['broccoli', 1], ['teriyaki', 2]], ['chicken', 'bowl'], { packable: true }),
  T('l-beef-burrito-bowl', 'lunch', 'Beef burrito bowl', [['ground-beef', 1.5], ['rice', 1], ['black-beans', 1], ['salsa', 2], ['shred-cheese', 1]], ['beef', 'bowl'], { packable: true }),
  T('l-turkey-taco-bowl', 'lunch', 'Ground turkey taco bowl', [['ground-turkey', 1.5], ['rice', 1], ['shred-cheese', 1], ['salsa', 2], ['lettuce', 1]], ['turkey', 'bowl'], { packable: true }),
  T('l-chicken-wrap', 'lunch', 'Chicken and cheese wrap', [['tortilla', 1], ['rotisserie', 1.25], ['shred-cheese', 1], ['lettuce', 1], ['ranch', 0.5]], ['chicken', 'wrap'], { packable: true }),
  T('l-rotisserie-sandwich', 'lunch', 'Rotisserie chicken sandwich', [['dkb', 2], ['rotisserie', 1.25], ['cheese-slice', 1], ['lettuce', 0.5], ['mayo', 1]], ['chicken', 'sandwich'], { packable: true }),
  T('l-chicken-pasta', 'lunch', 'Chicken marinara pasta', [['pasta', 1.5], ['chicken-breast', 1.25], ['marinara', 1], ['mozz', 1]], ['chicken', 'pasta'], { packable: true }),
  T('l-meat-sauce', 'lunch', 'Pasta with beef meat sauce', [['pasta', 1.5], ['ground-beef', 1.25], ['marinara', 1]], ['beef', 'pasta'], { packable: true }),
  T('l-salmon-bowl', 'lunch', 'Salmon avocado rice bowl', [['salmon', 1], ['rice', 1], ['avocado', 1], ['teriyaki', 1]], ['salmon', 'bowl'], { packable: true }),
  T('l-egg-salad', 'lunch', 'Egg salad sandwich + yogurt', [['dkb', 2], ['egg', 3], ['mayo', 1], ['oikos-pro', 1]], ['eggs', 'sandwich'], { packable: true }),
  T('l-pbj-shake', 'lunch', 'Double PB&J + protein shake', [['dkb', 2], ['pb', 1], ['jelly', 1], ['fairlife-shake', 1]], ['sandwich', 'fast'], { packable: true }),
  T('l-bbq-wrap', 'lunch', 'BBQ chicken wrap', [['tortilla', 1], ['chicken-breast', 1.25], ['bbq', 1], ['shred-cheese', 1]], ['chicken', 'wrap'], { packable: true }),
  T('l-steak-bowl', 'lunch', 'Steak burrito bowl', [['sirloin', 1.25], ['rice', 1], ['black-beans', 1], ['salsa', 2], ['shred-cheese', 0.5]], ['beef', 'bowl'], { packable: true }),
  T('l-chicken-quesadilla', 'lunch', 'Chicken quesadillas', [['tortilla', 1.5], ['rotisserie', 1.25], ['shred-cheese', 1], ['salsa', 2]], ['chicken'], { packable: true }),
  T('l-beef-wrap', 'lunch', 'Beef and cheese wraps', [['tortilla', 1], ['ground-beef', 1.25], ['shred-cheese', 1], ['salsa', 1], ['lettuce', 1]], ['beef', 'wrap'], { packable: true }),
  T('l-just-bare', 'lunch', 'Crispy chicken bites + rice + broccoli', [['just-bare', 2], ['rice-cup', 1], ['broccoli', 1]], ['chicken', 'bowl'], { packable: true }),
  T('l-turkey-pasta', 'lunch', 'Turkey meat sauce pasta', [['pasta', 1.5], ['ground-turkey', 1.25], ['marinara', 1], ['mozz', 0.5]], ['turkey', 'pasta'], { packable: true }),
  T('l-caesar-wrap', 'lunch', 'Chicken Caesar wrap', [['tortilla', 1], ['chicken-breast', 1.25], ['lettuce', 1.5], ['caesar', 0.5], ['mozz', 0.5]], ['chicken', 'wrap'], { packable: true }),
  T('l-teriyaki-beef', 'lunch', 'Teriyaki beef and broccoli rice', [['ground-beef', 1.5], ['rice', 1.25], ['broccoli', 1], ['teriyaki', 2]], ['beef', 'bowl'], { packable: true }),
  T('l-chicken-sweet-potato', 'lunch', 'Chicken, sweet potato and broccoli box', [['chicken-breast', 1.5], ['sweet-potato', 1.5], ['broccoli', 1], ['bbq', 0.5]], ['chicken'], { packable: true }),
  T('l-sliders', 'lunch', 'Hawaiian roll chicken sliders', [['hawaiian-roll', 3], ['rotisserie', 1.25], ['cheese-slice', 1], ['bbq', 0.5]], ['chicken', 'sandwich'], { packable: true }),
  T('l-chicken-bagel', 'lunch', 'Chicken bagel sandwich', [['bagel', 1], ['rotisserie', 1], ['cheese-slice', 1], ['lettuce', 0.5]], ['chicken', 'sandwich'], { packable: true }),
  T('l-turkey-burger-bowl', 'lunch', 'Turkey burger rice bowl', [['ground-turkey', 1.5], ['rice-cup', 1], ['cheese-slice', 1], ['bbq', 0.5]], ['turkey', 'bowl'], { packable: true }),
  T('l-egg-wrap', 'lunch', 'Egg and cheese wrap + yogurt', [['tortilla', 1], ['egg', 3], ['shred-cheese', 0.5], ['salsa', 1], ['oikos-pro', 1]], ['eggs', 'wrap'], { packable: true }),
  // ---------- snacks ----------
  T('s-oikos-banana', 'snack', 'Oikos Pro + banana', [['oikos-pro', 1], ['banana', 1]], ['yogurt']),
  T('s-cheese-apple', 'snack', 'String cheese x2 + apple', [['string-cheese', 2], ['apple', 1]], []),
  T('s-shake', 'snack', 'Fairlife protein shake', [['fairlife-shake', 1]], ['fast']),
  T('s-bar', 'snack', 'Protein bar', [['protein-bar', 1]], ['fast']),
  T('s-pbj', 'snack', 'PB&J sandwich', [['dkb', 2], ['pb', 0.5], ['jelly', 1]], ['carbs'], { preWorkout: true }),
  T('s-chocmilk-banana', 'snack', 'Chocolate milk + banana', [['fairlife-choc', 1.5], ['banana', 1]], ['carbs'], { preWorkout: true }),
  T('s-pretzel-cheese', 'snack', 'Pretzels + string cheese', [['pretzels', 1.5], ['string-cheese', 1]], ['carbs'], { preWorkout: true }),
  T('s-yogurt-granola', 'snack', 'Greek yogurt + granola', [['greek-yogurt', 1], ['granola', 1]], ['yogurt']),
  T('s-bagel-honey', 'snack', 'Bagel with honey', [['bagel', 1], ['honey', 1]], ['carbs'], { preWorkout: true }),
  T('s-cottage-berries', 'snack', 'Cottage cheese + berries', [['cottage', 2], ['strawberries', 1]], []),
  T('s-jerky-apple', 'snack', 'Beef jerky + apple', [['beef-jerky', 2], ['apple', 1]], []),
  T('s-eggs-pretzels', 'snack', 'Hard-boiled eggs + pretzels', [['egg', 2], ['pretzels', 1]], ['eggs']),
  T('s-whey-milk', 'snack', 'Whey shake with Fairlife milk', [['protein-powder', 1], ['fairlife-milk', 1.5]], ['fast']),
  T('s-ricecake-pb', 'snack', 'Rice cakes + PB + banana', [['rice-cakes', 1], ['pb', 0.5], ['banana', 1]], ['carbs'], { preWorkout: true }),
  T('s-gatorade-pretzels', 'snack', 'Gatorade + pretzels', [['gatorade', 1], ['pretzels', 1]], ['carbs'], { preWorkout: true }),
];

export const DEFAULT_DISLIKES = ['deli meat', 'sliced turkey', 'turkey breast slices', 'ham', 'salami', 'bologna', 'pepperoni', 'prosciutto', 'spinach', 'shrimp', 'tuna', 'tilapia', 'cod', 'crab', 'lobster', 'scallop', 'clam', 'oyster', 'mussel', 'chicken sausage', 'turkey sausage', 'oatmeal', 'oats', 'sardine', 'anchovy', 'mahi', 'swordfish', 'catfish', 'trout', 'halibut', 'squid', 'calamari', 'eel'];
export const DEFAULT_LIKES = ['eggs', 'egg whites', 'greek yogurt', 'parfait', 'bagel', 'toast', 'waffles', 'chicken', 'beef', 'ground turkey', 'salmon', 'jimmy dean original sausage', 'sandwiches', 'wraps', 'rice bowls', 'pasta bowls'];

/** True if a food name or its tags contain a disliked item. Salmon is always allowed. */
export function isDisliked(text: string, tags: string[] = [], dislikes: string[] = DEFAULT_DISLIKES): string | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ')} `;
  for (const d of dislikes) {
    const k = d.toLowerCase().trim();
    if (!k) continue;
    if (t.includes(` ${k} `) || t.includes(` ${k}s `) || tags.some((g) => g.toLowerCase() === k)) return d;
  }
  // non-salmon seafood catch-all
  if (/\b(fish|seafood|sushi grade tuna)\b/.test(t) && !/salmon/.test(t)) return 'seafood (only salmon)';
  if (/\bsausage\b/.test(t) && !/jimmy dean/.test(t)) return 'sausage that is not Jimmy Dean Original';
  return null;
}
