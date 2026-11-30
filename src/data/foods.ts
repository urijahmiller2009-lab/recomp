import type { Food, Unit } from '../types';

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
      ['kodiak-mix', 'Kodiak protein pancake mix', 'Costco', 'pantry', 0.5, 'cup', '1/2 cup dry', 190, 14, 30, 2, ['pancake'], [20, '4.5 lb box'], 53],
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
  // ---- whole-food ingredients for the Recipe Book ----
  ['potato', 'Potato (Yukon Gold)', 'Costco', 'produce', 1, 'piece', '1 medium (170 g)', 150, 4, 34, 0.2, ['potato'], [10, '5 lb bag'], 170],
  ['bell-pepper', 'Bell pepper', 'Costco', 'produce', 1, 'piece', '1 medium', 30, 1, 7, 0.3, ['vegetable'], [6, '6-pack'], 120],
  ['onion', 'Yellow onion', 'Publix', 'produce', 1, 'piece', '1 medium', 44, 1.2, 10, 0.1, ['vegetable'], [5, '3 lb bag'], 110],
  ['garlic', 'Garlic', 'Publix', 'produce', 1, 'piece', '1 clove', 4, 0.2, 1, 0, ['vegetable'], [10, '1 head'], 3],
  ['mushrooms', 'Mushrooms, sliced', 'Publix', 'produce', 1, 'cup', '1 cup', 15, 2.2, 2.3, 0.2, ['vegetable'], [3, '8 oz pack'], 70],
  ['zucchini', 'Zucchini', 'Publix', 'produce', 1, 'piece', '1 medium', 33, 2.4, 6, 0.6, ['vegetable'], [1, 'each'], 196],
  ['cucumber', 'Cucumber', 'Publix', 'produce', 1, 'cup', '1 cup sliced', 16, 0.7, 3.8, 0.1, ['vegetable'], [2, '1 cucumber'], 119],
  ['lime', 'Lime', 'Publix', 'produce', 1, 'piece', '1 lime', 20, 0.5, 7, 0.1, ['fruit'], [1, 'each'], 67],
  ['lemon', 'Lemon', 'Publix', 'produce', 1, 'piece', '1 lemon', 17, 0.6, 5, 0.2, ['fruit'], [1, 'each'], 58],
  ['pineapple', 'Pineapple chunks', 'Costco', 'produce', 1, 'cup', '1 cup', 82, 0.9, 22, 0.2, ['fruit'], [4, '1 pineapple'], 165],
  ['frozen-berries', 'Frozen mixed berries', 'Costco', 'frozen', 1, 'cup', '1 cup', 70, 1, 17, 0.5, ['fruit', 'berries'], [12, '4 lb bag'], 140],
  ['chicken-thigh', 'Chicken thighs, boneless, cooked', 'Costco', 'meat', 4, 'oz', '4 oz cooked', 200, 28, 0, 9, ['chicken'], [16, '5 lb pack (raw)'], 112],
  ['oat-flour', 'Oat flour', 'Publix', 'pantry', 0.25, 'cup', '1/4 cup (30 g)', 120, 4, 20, 2.5, ['flour'], [18, '18 oz bag'], 30],
  ['flour', 'All-purpose flour', 'Publix', 'pantry', 0.25, 'cup', '1/4 cup (31 g)', 114, 3.2, 24, 0.3, ['flour'], [60, '5 lb bag'], 31],
  ['baking-powder', 'Baking powder', 'Publix', 'pantry', 1, 'tbsp', '1 tsp', 2, 0, 1, 0, [], [100, '8 oz can'], 4],
  ['cinnamon', 'Cinnamon', 'Publix', 'pantry', 1, 'tbsp', '1 tsp', 6, 0, 2, 0, [], [50, 'jar'], 3],
  ['vanilla', 'Vanilla extract', 'Publix', 'pantry', 1, 'tbsp', '1 tsp', 12, 0, 0.5, 0, [], [24, '2 oz bottle'], 4],
  ['maple', 'Maple syrup (pure)', 'Costco', 'pantry', 1, 'tbsp', '1 tbsp', 52, 0, 13, 0, [], [64, '32 oz jug'], 20],
  ['pesto', 'Basil pesto', 'Costco', 'pantry', 2, 'tbsp', '2 tbsp', 160, 2, 2, 16, ['nuts'], [12, '22 oz jar'], 30],
  ['parmesan', 'Parmesan, grated', 'Costco', 'dairy', 2, 'tbsp', '2 tbsp (10 g)', 42, 3.5, 0.5, 2.8, ['dairy', 'cheese'], [30, '10 oz tub'], 10],
  ['feta', 'Feta, crumbled', 'Publix', 'dairy', 1, 'oz', '1/4 cup (28 g)', 75, 4, 1, 6, ['dairy', 'cheese'], [6, '6 oz tub'], 28],
  ['almonds', 'Almonds', 'Costco', 'snacks', 1, 'oz', '1 oz (23 almonds)', 165, 6, 6, 14, ['nuts'], [48, '3 lb bag'], 28],
  ['corn-tortilla', 'Corn tortilla', 'Publix', 'bread', 1, 'piece', '1 small (6 in)', 57, 1.5, 12, 0.7, ['bread'], [30, '30-ct'], 26],
  ['soy-sauce', 'Soy sauce (low sodium)', 'Publix', 'pantry', 1, 'tbsp', '1 tbsp', 10, 1, 1, 0, [], [32, '15 oz bottle'], 16],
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

const NOVA4 = new Set(['protein-bar', 'gatorade', 'jd-sausage', 'pretzels', 'rice-cakes', 'choc-milk', 'beef-jerky']);
export const SEED_FOODS: Food[] = RAW.map(([key, name, store, section, qty, unit, label, kcal, p, c, f, tags, pkg, grams]) => ({
  key, name, store, section, serving: { qty, unit, label, grams }, macros: { kcal, p, c, f }, tags, source: 'seed' as const, nova: NOVA4.has(key) ? 4 : undefined,
  pkg: pkg ? { qty: pkg[0], label: pkg[1] } : undefined,
}));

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

/** Ultra-processed convenience foods the app should never SUGGEST (logging them is always fine). */
const UPF = ['eggo', 'toaster waffle', 'frozen waffle', 'pop-tart', 'pop tart', 'toaster pastr', 'sugary cereal', 'frosted', 'froot loops', 'lucky charms', 'cap\'n crunch', 'frozen breakfast sandwich', 'breakfast burrito (frozen)', 'candy', 'chips', 'doritos', 'cheetos', 'soda', 'coke', 'pepsi', 'sprite', 'mountain dew', 'energy drink', 'red bull', 'monster', 'pre-workout', 'preworkout', 'donut', 'doughnut', 'hot pocket', 'lunchable', 'ramen noodles'];
export function isUltraProcessed(text: string, nova?: number): string | null {
  if (nova === 4) return 'ultra-processed (NOVA 4)';
  const t = text.toLowerCase();
  return UPF.find((k) => t.includes(k)) ?? null;
}
