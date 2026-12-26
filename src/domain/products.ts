// A supermarket product as Open Food Facts describes it, read as a food of this app (SPEC §15). Pure: the list builder
// (tools/foods/products.ts), the online search and the scanner all go through here, so one product counts the same
// however it was found. A label gives its sugar in total. What the food has by itself (milk's own, a fruit's) doesn't
// count toward the limit; the kinds below say how much that is, and the rest counts.
import { PRODUCT_PREFIX, plain } from './foods.ts'
import type { Food, FoodGroup } from './foods.ts'

export interface Product {
  /** The barcode's digits. */
  code: string
  name: string
  brand?: string
  /** The food for one usual portion, or null while the calories or the sugar are missing or can't be right. */
  food: Food | null
  /** What there is per 100 g or ml, to start "Add Your Own Food" with. */
  kcal: number | null
  total: number | null
  /** Of that sugar, what counts toward the limit: none when all of it is the food's own. */
  sugar: number | null
  size: { amount: number; unit: 'g' | 'ml' }
  /** Sold in Moldova or next door. */
  near: boolean
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
/** Tags and brands: lists from the search, sometimes a comma-separated text from the product's own page. */
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : typeof v === 'string' ? v.split(',').map((x) => x.trim()) : []).filter(Boolean)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
function number(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * The digits of a barcode as Open Food Facts writes them, or null for anything that isn't one a shop uses. The 12 digits
 * of an American one are 13 with a zero in front.
 */
export function barcode(raw: unknown): string | null {
  const digits = text(raw).replace(/[\s-]/g, '').replace(/^0(?=\d{13}$)/, '')
  return /^\d{12}$/.test(digits) ? `0${digits}` : /^\d{8}$|^\d{13,14}$/.test(digits) ? digits : null
}

/** The last digit of a barcode checks the others, so a slip while typing it is caught. */
export function validBarcode(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false
  const digits = [...code].map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((n, d, i) => n + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

// ---------- What kind of food it is ----------

interface Kind {
  /** Any of its categories. */
  is: RegExp
  group: FoodGroup
  /** A usual portion in g or ml, and what one is called. */
  portion: number
  word?: string
  /** A pack up to this size is eaten whole, and called this. */
  pack?: [max: number, word: string]
  /** Sold in cans too: a bottle of a can's size is one. */
  can?: true
  ml?: true
  /** Sugar per 100 that is its own; only what's above counts. */
  own: number
  /** Whole food: up to this much per 100 is all its own, unless the ingredients name sugar. */
  whole?: number
  /** Juice, honey, drinks made of oats: all of it counts, whatever the ingredients say. */
  all?: true
}

/** The first that fits, so the narrow ones come first. */
const KINDS: Kind[] = [
  { is: /^(waters|spring-waters|mineral-waters)$/, group: 'drink', portion: 250, word: '1 glass', pack: [500, '1 bottle'], ml: true, own: 0, whole: 0.5 },
  { is: /^(honeys|syrups|sugars|agave-syrups|sweeteners)$/, group: 'sauce', portion: 21, word: '1 tablespoon', own: 0, all: true },
  { is: /^(instant-coffees|coffees|ground-coffees|coffee-beans|teas|tea-bags|herbal-teas|green-teas|black-teas)$/, group: 'drink', portion: 2, own: 5, whole: 12 },
  { is: /^(cocoa-powders|cocoa-and-chocolate-powders|chocolate-powders|instant-chocolate-powders)$/, group: 'drink', portion: 14, own: 2 },
  { is: /^(alcohol-free-beers|non-alcoholic-beers|kombuchas)$/, group: 'drink', portion: 330, word: '1 bottle', pack: [600, '1 bottle'], can: true, ml: true, own: 0, all: true },
  { is: /^(beers|wines|spirits|alcoholic-beverages|ciders|liqueurs)$/, group: 'drink', portion: 150, word: '1 glass', pack: [600, '1 bottle'], can: true, ml: true, own: 1.5 },
  { is: /^(energy-drinks)$/, group: 'drink', portion: 250, word: '1 can', pack: [600, '1 can'], ml: true, own: 0 },
  { is: /^(plant-based-milk-alternatives|milk-substitutes|nut-based-drinks|cereal-based-drinks|legume-based-drinks|coconut-based-drinks)$/, group: 'drink', portion: 250, word: '1 glass', pack: [330, '1 bottle'], ml: true, own: 0, all: true },
  { is: /^(tomato-juices|vegetable-juices)$/, group: 'drink', portion: 250, word: '1 glass', pack: [500, '1 bottle'], ml: true, own: 4, whole: 8 },
  { is: /^(juices-and-nectars|fruit-juices|fruit-nectars|smoothies|fruit-based-beverages)$/, group: 'drink', portion: 250, word: '1 glass', pack: [500, '1 bottle'], ml: true, own: 0, all: true },
  { is: /^(sodas|carbonated-drinks|colas|iced-teas|tea-based-beverages|lemonades|kvass|flavoured-waters|soft-drinks|sweetened-beverages|flavoured-soft-drinks|sports-drinks|functional-drinks)$/, group: 'drink', portion: 250, word: '1 glass', pack: [600, '1 bottle'], can: true, ml: true, own: 0 },
  { is: /^(ice-creams-and-sorbets|ice-creams|ice-cream-bars|sorbets|frozen-desserts)$/, group: 'sweet', portion: 75, word: '1 scoop', pack: [180, '1 ice cream'], own: 4.5 },
  { is: /^(glazed-curd-cheese|glazed-curd-cheese-bars|glazed-curds)$/, group: 'sweet', portion: 45, word: '1 bar', pack: [80, '1 bar'], own: 3 },
  { is: /^(baby-foods|baby-milks|dietary-supplements-for-babies)$/, group: 'meal', portion: 100, pack: [200, '1 jar'], own: 8 },
  { is: /^(yogurt-drinks|drinkable-yogurts|dairy-drinks|flavoured-milks|chocolate-milks|fermented-milk-drinks|kefir|kefirs|ayran|buttermilks|ryazhenka)$/, group: 'dairy', portion: 250, word: '1 glass', pack: [500, '1 bottle'], ml: true, own: 5, whole: 6 },
  { is: /^(milks|milks-liquid-and-powder|cow-milks|goat-milks)$/, group: 'dairy', portion: 250, word: '1 glass', pack: [330, '1 pack'], ml: true, own: 5, whole: 6 },
  { is: /^(yogurts|skyrs|fermented-dairy-desserts|greek-style-yogurts|plain-fermented-dairy-desserts|non-dairy-yogurts|petit-suisse)$/, group: 'dairy', portion: 150, pack: [220, '1 cup'], own: 5, whole: 6 },
  { is: /^(cottage-cheeses|fresh-cheeses|quarks|tvorog|curd-cheeses|faisselles)$/, group: 'dairy', portion: 100, pack: [150, '1 cup'], own: 4, whole: 5 },
  { is: /^(cream-cheeses|cheese-spreads|processed-cheeses)$/, group: 'dairy', portion: 30, own: 5, whole: 8 },
  { is: /^(cheeses|grated-cheese|cheese-substitutes|vegan-cheeses)$/, group: 'dairy', portion: 30, word: '1 slice', own: 5, whole: 6 },
  { is: /^(dairy-desserts|puddings|custards|rice-puddings|panna-cottas|desserts-from-milk|non-dairy-desserts|refrigerated-desserts)$/, group: 'sweet', portion: 125, pack: [220, '1 cup'], own: 4.5 },
  { is: /^(butters|margarines|spreadable-fats|dairy-spreads|milkfat|animal-fats|lards)$/, group: 'sauce', portion: 10, own: 1, whole: 2 },
  { is: /^(creams|sour-creams|fermented-creams|whipped-creams|crèmes-fraîches|coffee-creamers)$/, group: 'dairy', portion: 30, word: '2 tablespoons', own: 4.5, whole: 6 },
  { is: /^(vegetable-oils|olive-oils|sunflower-oils|vegetable-fats|oils)$/, group: 'sauce', portion: 14, word: '1 tablespoon', own: 0, whole: 0.5 },
  { is: /^(chocolate-spreads|hazelnut-spreads|cocoa-and-hazelnuts-spreads|pates-a-tartiner|caramel-spreads|milk-jams)$/, group: 'sauce', portion: 20, word: '1 tablespoon', own: 7 },
  { is: /^(jams|marmalades|fruit-and-vegetable-preserves|fruits-preserves|berry-jams|fruit-spreads|sweet-spreads)$/, group: 'sauce', portion: 20, word: '1 tablespoon', own: 0, all: true },
  { is: /^(peanut-butters|nut-butters|legume-butters|oilseed-purees|tahini|sesame-butters)$/, group: 'nut', portion: 16, word: '1 tablespoon', own: 6, whole: 9 },
  { is: /^(dark-chocolates|dark-chocolate-bars)$/, group: 'sweet', portion: 25, pack: [65, '1 bar'], own: 0 },
  { is: /^(candy-chocolate-bars|chocolate-bars|chocolate-candies|chocolates|filled-chocolates|bonbons|milk-chocolates|white-chocolates|chocolate-stuffed-wafers)$/, group: 'sweet', portion: 25, pack: [65, '1 bar'], own: 7 },
  { is: /^(protein-bars|cereal-bars|energy-bars|fruit-bars|nut-bars|bars|snack-bars)$/, group: 'snack', portion: 40, word: '1 bar', pack: [100, '1 bar'], own: 2 },
  { is: /^(dietary-supplements|bodybuilding-supplements|protein-powders|proteins-in-powder)$/, group: 'snack', portion: 30, own: 5 },
  { is: /^(mueslis|granolas|crunchy-mueslis|mueslis-with-fruits)$/, group: 'breakfast', portion: 50, word: '1 small bowl', own: 5 },
  { is: /^(rolled-oats|oat-flakes|rolled-flakes|porridge|oatmeals|cereal-brans)$/, group: 'breakfast', portion: 40, word: '1 small bowl', pack: [80, '1 pack'], own: 1.5, whole: 3 },
  { is: /^(breakfast-cereals|extruded-cereals|chocolate-cereals|corn-flakes|cereal-flakes)$/, group: 'breakfast', portion: 30, word: '1 bowl', own: 1 },
  { is: /^(crisps|potato-crisps|chips-and-fries|corn-chips|tortilla-chips|popcorn|puffed-salty-snacks|salty-snacks-made-from-potato|puffs|cheese-puffs|extruded-snacks|corn-puffs)$/, group: 'snack', portion: 30, word: '1 handful', pack: [60, '1 bag'], own: 3 },
  { is: /^(crackers-appetizers|crackers|pretzels|salty-biscuits|breadsticks|savoury-biscuits|sushki|bagel-chips|bread-chips|croutons)$/, group: 'snack', portion: 30, word: '1 handful', pack: [60, '1 bag'], own: 2.5 },
  { is: /^(rice-cakes|puffed-rice-cakes|puffed-cereal-cakes|crispbreads|rusks|toasts|extruded-crispbreads|crispbreads-extruded)$/, group: 'bread', portion: 20, word: '2 slices', own: 2 },
  { is: /^(biscuits-and-cakes|biscuits|biscuits-and-crackers|cookies|filled-biscuits|wafers|stuffed-wafers|chocolate-biscuits|sandwich-biscuits|gingerbreads|pryaniki)$/, group: 'sweet', portion: 30, pack: [65, '1 pack'], own: 1 },
  { is: /^(cakes|sponge-cakes|muffins|sweet-pastries-and-pies|pastries|viennoiseries|croissants|chocolate-croissants|brioches|pies|doughnuts|laminated-dough-pastries|panettone|swiss-rolls)$/, group: 'sweet', portion: 60, pack: [120, '1 piece'], own: 1.5 },
  { is: /^(candies|confectioneries|gummi-candies|gummies|marshmallows|halva|turkish-delights|caramels|toffees|chewing-gum|jelly-candies|marmelade-candies|nougats|zefir|lollipops|dragees)$/, group: 'sweet', portion: 30, pack: [50, '1 pack'], own: 0 },
  { is: /^(dried-fruits|dates|raisins|prunes|dried-apricots|dried-cranberries)$/, group: 'fruit', portion: 30, word: '1 handful', own: 15, whole: 80 },
  { is: /^(nuts|nuts-and-their-products|seeds|peanuts|sunflower-seeds-and-their-products|roasted-nuts|salted-nuts|mixed-nuts|almonds|cashew-nuts|pistachios|walnuts|hazelnuts|pumpkin-seeds|sunflower-seeds|oilseeds|chia-seeds)$/, group: 'nut', portion: 30, word: '1 handful', pack: [50, '1 bag'], own: 5, whole: 10 },
  { is: /^(ketchup|tomato-ketchup)$/, group: 'sauce', portion: 17, word: '1 tablespoon', own: 3 },
  { is: /^(mayonnaises|light-mayonnaises)$/, group: 'sauce', portion: 14, word: '1 tablespoon', own: 1, whole: 3 },
  { is: /^(mustards|horseradishes)$/, group: 'sauce', portion: 10, word: '2 teaspoons', own: 2, whole: 4 },
  { is: /^(tomato-sauces|pasta-sauces|tomato-purees|tomato-pastes|tomato-pulps|passata|pestos|salsa)$/, group: 'sauce', portion: 60, own: 5, whole: 16 },
  { is: /^(soy-sauces|vinegars|spices|salts|culinary-plants|bouillon-cubes|broths|stock-cubes|food-additives|seasonings)$/, group: 'sauce', portion: 10, own: 2, whole: 6 },
  { is: /^(hummus|dips|zakuska|zacusca|eggplant-spreads|salted-spreads|vegetable-spreads|plant-based-spreads|ajvar)$/, group: 'sauce', portion: 30, word: '2 tablespoons', own: 4, whole: 6 },
  { is: /^(sauces|condiments|dressings|salad-dressings|barbecue-sauces|garlic-sauces)$/, group: 'sauce', portion: 20, word: '1 tablespoon', own: 1 },
  { is: /^(soups|instant-soups|canned-soups|vegetable-soups|dehydrated-soups)$/, group: 'soup', portion: 250, word: '1 bowl', pack: [450, '1 bowl'], own: 2 },
  { is: /^(instant-noodles|instant-pasta)$/, group: 'meal', portion: 70, word: '1 pack', pack: [130, '1 pack'], own: 2 },
  { is: /^(pates|pate|meat-spreads|liver-pates|poultry-pates|foies-gras|pates-de-foie)$/, group: 'meat', portion: 30, word: '2 tablespoons', own: 1, whole: 3 },
  { is: /^(sausages|frankfurters|wiener-sausages|frankfurter-sausages|vienna-sausages|cooked-sausages|fresh-sausages)$/, group: 'meat', portion: 100, own: 1, whole: 2 },
  { is: /^(hams|white-hams|prepared-meats|charcuteries-diverses|cured-sausages|salami|bacon|cured-hams|sliced-meats|chicken-breast-slices|prosciutto|dried-meats|cold-cuts)$/, group: 'meat', portion: 40, own: 1, whole: 2.5 },
  { is: /^(meats-and-their-products|meats|chickens|chicken-breasts|poultries|beef|pork|meat-preparations|minced-meats)$/, group: 'meat', portion: 125, own: 1, whole: 2 },
  { is: /^(caviars|roes|taramosalata|fish-spreads|fish-roes)$/, group: 'fish', portion: 30, word: '2 tablespoons', own: 1, whole: 2 },
  { is: /^(seafood|fishes|fishes-and-their-products|canned-fishes|surimi|crab-sticks|smoked-fishes|tunas|shrimps)$/, group: 'fish', portion: 80, own: 2, whole: 3 },
  { is: /^(eggs|chicken-eggs|hen-eggs)$/, group: 'dairy', portion: 100, word: '2 eggs', own: 1, whole: 2 },
  { is: /^(canned-legumes|canned-common-beans|baked-beans|canned-chickpeas|canned-peas|canned-beans)$/, group: 'bean', portion: 130, word: '1 bowl', own: 2, whole: 4 },
  { is: /^(dumplings|filled-pastas|fresh-pasta|pelmeni|gnocchi|ravioli|tortellini|vareniki|stuffed-pastas)$/, group: 'meal', portion: 200, word: '1 plate', own: 2, whole: 4 },
  { is: /^(pastas|dry-pastas|pastas-and-dumplings|noodles|rices|cereal-grains|flours|semolinas|buckwheat|legume-seeds|pulses|legumes|couscous|bulgur|lentils|cereal-pastas|cereals-and-their-products-dry|groats|millets|corn-flours|cornmeals|barleys|quinoa)$/, group: 'grain', portion: 70, own: 4, whole: 6 },
  { is: /^(breads|white-breads|wheat-breads|rye-breads|sliced-breads|flatbreads|wheat-flatbreads|tortillas|buns|hamburger-buns|pita-breads|baguettes|lavash|special-breads)$/, group: 'bread', portion: 60, word: '2 slices', own: 1.5 },
  { is: /^(pizzas|frozen-pizzas|pizzas-pies-and-quiches|sandwiches|meals|prepared-meals|prepared-salads|frozen-ready-made-meals|microwave-meals|breaded-products|meat-alternatives|quiches|burgers|wraps|stuffed-vine-leaves)$/, group: 'meal', portion: 250, pack: [450, '1 pack'], own: 3 },
  { is: /^(compotes|canned-fruits|fruits-in-syrup|fruit-purees|apple-compotes)$/, group: 'fruit', portion: 100, pack: [150, '1 cup'], own: 10, whole: 14 },
  { is: /^(fruits|fresh-fruits|fruits-based-foods|frozen-fruits|berries|apples|bananas|citrus|tropical-fruits)$/, group: 'fruit', portion: 150, own: 10, whole: 22 },
  { is: /^(vegetables-based-foods|vegetables|canned-vegetables|pickles|olives|olive-tree-products|tomatoes|tomatoes-and-their-products|fresh-vegetables|frozen-vegetables|pickled-vegetables|pickled-cucumbers|mushrooms|sweet-corn|canned-sweet-corn|potatoes|salads|sauerkrauts|vegetables-rods|processed-vegetables)$/, group: 'vegetable', portion: 100, own: 4, whole: 12 },
  { is: /^(beverages|beverages-and-beverages-preparations|non-alcoholic-beverages)$/, group: 'drink', portion: 250, word: '1 glass', pack: [600, '1 bottle'], can: true, ml: true, own: 0 },
  { is: /^(desserts|sweet-snacks)$/, group: 'sweet', portion: 30, pack: [120, '1 pack'], own: 1 },
  { is: /^(dairies)$/, group: 'dairy', portion: 100, pack: [200, '1 cup'], own: 5, whole: 6 },
]
/** Nothing says what it is: what the ingredients don't clear counts. */
const OTHER: Kind = { is: /^$/, group: 'snack', portion: 100, own: 1 }

/** Coffee with milk and sugar in it, cappuccino, hot chocolate: a sachet for one cup, and all of its sugar was put in. */
const SACHET: Kind = { is: /^$/, group: 'drink', portion: 18, word: '1 sachet', pack: [40, '1 sachet'], own: 0, all: true }
const SACHETS = / (3 ?in ?1|2 ?in ?1|cappuccino|capucino|капучино|hot chocolate|ciocolata calda|горячий шоколад|frappe)( |$)/

/** Categories that say too little: the name knows better. */
const VAGUE = /^(beverages|beverages-and-beverages-preparations|non-alcoholic-beverages|desserts|sweet-snacks|dairies|dairy-desserts|fermented-dairy-desserts|snacks|meals|sauces|condiments)$/

/**
 * What a name says it is, for the many products nobody has sorted yet: words in Romanian, Russian and English, without
 * accents, each the start of a word. The first that fits.
 */
const NAMED: [RegExp, string][] = [
  [/ (inghetat|ice ?cream|морожен|plombir|пломбир)/, 'ice-creams'],
  [/ (branzic|brinzic|сырок|сырки|curd bar)/, 'glazed-curds'],
  [/ (unt de arahide|peanut butter|арахисовая паста|tahini)/, 'peanut-butters'],
  [/ (crema? (tartinabil|de ciocolat|de alune)|chocolate spread|hazelnut spread|nutella|шоколадная паста)/, 'chocolate-spreads'],
  [/ (granola|musl|muesli|мюсли|гранола)/, 'mueslis'],
  [/ (fulgi de ovaz|oat ?flakes|rolled oats|овсян|terci|porridge)/, 'rolled-oats'],
  [/ (fulgi de porumb|corn ?flakes|cereale|cini minis|chocapic|nesquik cereal|хлопья)/, 'breakfast-cereals'],
  [/ (croissant|круассан)/, 'croissants'],
  [/ (gogosi|gogoasa|donut|doughnut|пончик)/, 'doughnuts'],
  [/ (baton proteic|protein bar|proteic|батончик)/, 'protein-bars'],
  [/ (biscui|cookie|печень|fursec|turt[ae] dulc|пряник|pryanik|gingerbread|vafe|vafa|waffle|wafer|napolitan|вафл|cornete din)/, 'biscuits'],
  [/ (prajitur|cake|tort |torturi|rulad|swiss roll|chec |cozonac|кекс|торт |рулет|pasca |panettone|urechiuse|foitaj|placint|strudel)/, 'cakes'],
  [/ (ciocolat|chocol|choco|шокол|bomboan|bombon|конфет)/, 'chocolates'],
  [/ (marshmallow|zefir|зефир|marmelad|мармелад|jeleu|jelly|halva|халва|halvita|rahat|caramel|карамел|drajeu|dropsuri|felii de lam|acadea|mochi)/, 'candies'],
  [/ (kombucha)/, 'kombuchas'],
  [/ (ice tea|iced tea|ceai rece|limonad|lemonade|cola|cvas|kvas|квас|energizant|tonic|sprite|fanta|pepsi|mirinda|лимонад|напиток|racoritoare|soft drink|напій)/, 'sodas'],
  [/ (energy)/, 'energy-drinks'],
  [/ (suc de (tomat|rosii)|tomato juice|томатный сок)/, 'tomato-juices'],
  [/ (suc|juice|nectar|сок|нектар|compot|компот|smoothie|fresh)/, 'fruit-juices'],
  [/ (apa|water|вода)( |$)/, 'waters'],
  [/ (bere|beer|пиво|radler|безалко|sidr|cidru)/, 'beers'],
  [/ (bautura (de|din) (ovaz|soia|migdale|orez|cocos)|oat drink|almond drink|soy drink|lapte de (ovaz|soia|migdale|cocos))/, 'plant-based-milk-alternatives'],
  [/ (iaurt de baut|drinkable yog|питьевой йогурт)/, 'yogurt-drinks'],
  [/ (chefir|kefir|кефир|airan|ayran|айран|ryazhenka|ряженка|lapte batut|sana )/, 'kefir'],
  [/ (iaurt|yog|jogurt|йогурт|bifidoc|skyr)/, 'yogurts'],
  [/ (smantana|smintina|sour cream|сметан|frisca|cream |сливки)/, 'sour-creams'],
  [/ (branza topita|crema de branza|cream cheese|branza crema|плавленый)/, 'cream-cheeses'],
  [/ (branza (de vaci|granulat|proaspat|degresat|dulce)|cottage|творог|tvorog|curd)/, 'cottage-cheeses'],
  [/ (cascaval|branza|telemea|cheese|сыр|mozzarella|gouda|parmezan|feta|brynza)/, 'cheeses'],
  [/ (unt |butter|масло сливочное|margarin)/, 'butters'],
  [/ (lapte|milk|молоко)/, 'milks'],
  [/ (ulei|oil |масло)/, 'vegetable-oils'],
  [/ (maionez|mayo|майонез)/, 'mayonnaises'],
  [/ (ketchup|кетчуп)/, 'ketchup'],
  [/ (mustar|mustard|горчиц|hrean|хрен)/, 'mustards'],
  [/ (pasta de tomat|tomato paste|tomato sauce|rosii pasate|sos de rosii|томатная паста|bulion)/, 'tomato-sauces'],
  [/ (gem |jam|dulceata|dulceat|варень|джем|povidl|magiun|marmalade|confitur)/, 'jams'],
  [/ (miere|honey|мед )/, 'honeys'],
  [/^ (zahar|sugar|сахар)/, 'sugars'],
  [/ (zacusc|hummus|humus|pate vegetal|salata de vinete|icra de|кабачков)/, 'vegetable-spreads'],
  [/ (pateu|pate |pate$|паштет)/, 'pates'],
  [/ (icre|caviar|икра)/, 'caviars'],
  [/ (crenvurst|carnat|cirnat|carnaciori|sausage|сосиск|сардельк|cabanos|polonez)/, 'sausages'],
  [/ (salam|parizer|sunca|jambon|ham |ham$|bacon|muschi|lunchmeat|pastrama|prosciutto|jerky|колбас|ветчин|kaizer|piept (de|afumat)|rulada de carne)/, 'hams'],
  [/ (ton |ton$|tuna|тунец|somon|salmon|sprot|шпрот|macrou|hering|scrumbie|сельд|скумбри|sardin|surimi|crab|peste|fish|рыб|pastrav|creveti|shrimp|cod )/, 'fishes'],
  [/ (oua|eggs|яйц)/, 'eggs'],
  [/ (coltunas|pelmen|пельмен|варен|vareniki|ravioli|tortellini|gnocchi)/, 'dumplings'],
  [/ (pizza|pizzet|sendwis|sandwich|sandvis|sandvici|send wish|shaorma|lasagn|meniu|burger)/, 'meals'],
  [/ (supa|soup|суп|bors|ciorba)/, 'soups'],
  [/ (pain[ea]|piine|paini|bread|хлеб|батон|franzela|lipie|lavash|лаваш|chifl|toast|tortilla|lipii|bagheta|wrap)/, 'breads'],
  [/ (covrig|сушк|sushki|pretzel|grisin|breadstick|crackers|sticks|toortitzi|bake rolls|rusk|crutoane|suhar|сухар)/, 'pretzels'],
  [/ (chips|crisps|чипс|puf|popcorn|floricele|попкорн|кукурузные палочки|cheetos|doritos|lays|snack)/, 'crisps'],
  [/ (arahid|peanut|nuci|migdal|caju|cashew|alune|fistic|pistach|nuts|almond|walnut|орех|арахис|seminte|seeds|семеч|miez|susan|chia)/, 'nuts'],
  [/ (stafide|curmale|caise uscate|prune uscate|raisins|dates|dried|uscat|курага|изюм)/, 'dried-fruits'],
  [/ (fasole|beans|naut|chickpea|linte)/, 'canned-legumes'],
  [/ (castravet|gogosar|ardei|porumb|corn|mazare|горош|кукуруз|огурц|legume|vinete|eggplant|masline|olive|ciuperci|mushroom|varza|rosii|tomat|sfecl|morcov|spanac|murat|marinat|vegetable|salata|carrot|peas|cucumber)/, 'canned-vegetables'],
  [/ (orez|rice|рис|hrisc|buckwheat|гречк|couscous|bulgur|malai|faina|flour|мука|paste|spag|macaroan|pasta|макарон|fidea|taitei|crupe|gris |penne|fusilli|noodle|quinoa|mamalig|пшен|arpacas)/, 'pastas'],
  [/ (capsun|zmeur|afine|visin|cires|prune|mere|pere|berr|fruit|fructe|apple|ананас|banan|mango)/, 'fruits'],
  [/ (sos|sauce|соус|dressing)/, 'sauces'],
  [/ (ceai|tea|чай|cafea|coffee|кофе)/, 'teas'],
]

function kindOf(tags: string[], names: string[]): Kind {
  const sorted = tags.map((t) => t.replace(/^\w+:/, ''))
  const byTags = (of: string[]) => KINDS.find((k) => of.some((t) => k.is.test(t)))
  const exact = byTags(sorted.filter((t) => !VAGUE.test(t)))
  if (exact) return exact
  const said = ` ${names.map(plain).join(' ')} `
  const named = NAMED.find(([is]) => is.test(said))
  return (named && byTags([named[1]])) ?? byTags(sorted) ?? OTHER
}

/**
 * Whether sugar, syrup or honey was put in: true, false, or null when nobody says. Ingredients without any prove
 * nothing: people often type in only the first few.
 */
function sweetened(p: Obj): boolean | null {
  const tags = list(p.ingredients_tags)
  if (tags.includes('en:added-sugar') || tags.includes('en:sugar')) return true
  const labels = [...list(p.labels_tags), ...list(p.labels)]
  return labels.some((l) => /^en:(no-added-sugar|no-added-sugars|no-sugar|sugar-free|without-added-sugar)$/.test(l)) ? false : null
}

function counted(total: number, kind: Kind, added: boolean | null): number {
  if (kind.all) return total
  if (added === false || (added === null && kind.whole !== undefined && total <= kind.whole)) return 0
  return Math.max(0, total - kind.own)
}

// ---------- Its numbers ----------

const KJ = 4.184
/** Pure fat, with a little room. */
const MAX_KCAL_100 = 950

function numbersOf(p: Obj): { kcal: number | null; total: number | null; right: boolean } {
  const n = obj(p.nutriments)
  const kj = number(n['energy-kj_100g']) ?? number(n.energy_100g)
  let kcal = number(n['energy-kcal_100g']) ?? (kj === null ? null : kj / KJ)
  // Labels here give kJ first, and it's often typed in as kcal.
  if (kcal !== null && kcal > MAX_KCAL_100) kcal /= KJ
  const total = number(n.sugars_100g)
  if (kcal === null || total === null) return { kcal: kcal !== null && kcal <= MAX_KCAL_100 ? kcal : null, total: total !== null && total <= 100 ? total : null, right: false }
  const carbs = number(n.carbohydrates_100g)
  const protein = number(n.proteins_100g)
  const fat = number(n.fat_100g)
  let right = kcal <= MAX_KCAL_100 && total <= 100 && total * 3.6 <= kcal + 10 && (carbs === null || total <= carbs + 1)
  if (carbs !== null && protein !== null && fat !== null) {
    // Sweeteners in sugar-free sweets are carbohydrates with half the energy, so those may come out lower.
    const made = 4 * carbs + 4 * protein + 9 * fat + 7 * (number(n.alcohol_100g) ?? 0) * 0.8
    const off = kcal - made
    if (off > Math.max(35, kcal * 0.25) || off < -Math.max(35, kcal * (total < 5 && carbs > 20 ? 0.8 : 0.25))) right = false
  }
  return { kcal, total, right }
}

/** One pack's size, from "330 ml", "0,5 L", "6 x 45 g" (one of them) or the numbers Open Food Facts keeps. */
function packOf(p: Obj): { amount: number; unit: 'g' | 'ml' } | null {
  const m = /(?:\d+\s*[x×*]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|cl|l|кг|гр|г|мл|л)(?![\p{L}])/iu.exec(text(p.quantity))
  if (m) {
    const amount = Number(m[1].replace(',', '.'))
    const unit = m[2].toLowerCase()
    const times = unit === 'kg' || unit === 'кг' || unit === 'l' || unit === 'л' ? 1000 : unit === 'cl' ? 10 : 1
    if (amount > 0) return { amount: amount * times, unit: /^(ml|cl|l|мл|л)$/.test(unit) ? 'ml' : 'g' }
  }
  const amount = number(p.product_quantity)
  return amount ? { amount, unit: text(p.product_quantity_unit) === 'ml' ? 'ml' : 'g' } : null
}

// ---------- Its name ----------

const ENTITIES: Record<string, string> = { amp: '&', quot: '”', apos: '’', nbsp: ' ', lt: '', gt: '' }
function clean(raw: unknown): string {
  return text(raw)
    .replace(/&#(\d+);/g, (_, n: string) => (Number(n) < 0x10ffff ? String.fromCodePoint(Number(n)) : ''))
    .replace(/&(\w+);/g, (_, n: string) => ENTITIES[n] ?? '')
    .replace(/[\p{C}\p{So}®™©]+/gu, ' ')
    .replace(/['´`‘]/g, '’')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Words that stay small inside a name, in the languages of these shelves. */
const SMALL = new Set('cu de din la și si şi fără fara în in pe pentru sau and with of for the or on et au aux du des le à con di с со и из на для без в по от'.split(' '))

function titleCase(name: string): string {
  const loud = name === name.toUpperCase()
  return name
    .split(' ')
    .map((word, i) => {
      const low = word.toLowerCase()
      if (i > 0 && SMALL.has(low)) return low
      // "3in1", "7up"
      if (/^\d/.test(word)) return loud ? low : word
      const letters = word.replace(/[^\p{L}]/gu, '')
      const shout = letters.length > (loud ? 1 : 3) && letters === letters.toUpperCase()
      const rest = shout ? low : word
      return rest.replace(/^([^\p{L}]*)(\p{L})/u, (_, before: string, letter: string) => before + letter.toUpperCase())
    })
    .join(' ')
}

/** Owners of brands: "Ferrero, Kinder" is Kinder to everyone. */
const OWNERS = /^(ferrero|nestle|mondelez|mondelez international|kraft|kraft foods|mars|mars wrigley|danone|pepsico|star foods|unilever|lactalis|orkla|kelloggs|kellogg s|the coca cola company|coca cola company|coca cola hbc|procter|bimbo|tiger brands|mccain|dr oetker international|moldova|romania|ukraine|republica moldova)$/
const LEGAL = /[\s,]+(sa\/?|sas|s\.a\.?|sa\/nv|nv|srl|s\.r\.l\.?|gmbh|ag|se|inc\.?|ltd\.?|llc|spa|s\.p\.a\.?|sp\.? z\s?o\.?\s?o\.?|kg|co\.?|e\.?p\.?s\.?|technical|bakeries belgie|norge as|france|romania|тов|ооо|services?)$/i
const BRANDS: Record<string, string> = {
  'coca cola': 'Coca-Cola', 'coca cola zero': 'Coca-Cola', cocacola: 'Coca-Cola', pepsi: 'Pepsi', 'pepsi cola': 'Pepsi', lays: 'Lay’s', 'lay s': 'Lay’s', 'm ms': 'M&M’s', 'm&ms': 'M&M’s', 'm&m': 'M&M’s', 'red bull': 'Red Bull', '7days': '7Days', '7 days': '7Days', nestle: 'Nestlé',
  'danone belux': 'Alpro', 'galletas gullon': 'Gullón', gullon: 'Gullón', 'lindt sprungli': 'Lindt', 'lindt & sprungli': 'Lindt', kelloggs: 'Kellogg’s', 'kellogg s': 'Kellogg’s', 'kinder bueno': 'Kinder', 'nutella biscuits': 'Nutella',
  'casuta mea': 'Căsuța Mea', franzeluta: 'Franzeluța', 'vis active': 'Vis', vis: 'Vis', 'natural is': 'Naturalis', 'милина': 'Milina', '7spice': '7 Spice', milkmark: 'Milk Mark', 'alfa nistru': 'Alfa-Nistru', 'bun strabun': 'Bun Străbun', 'o pret mic': 'O! Preț Mic', magura: 'Măgura',
  jlc: 'JLC', avk: 'AVK', 'dr oetker': 'Dr. Oetker', 'k classic': 'K-Classic', 'kit kat': 'KitKat', kitkat: 'KitKat', 'la dorna': 'LaDorna', ladorna: 'LaDorna', eti: 'ETI', lu: 'LU',
}

function brandOf(p: Obj): string | undefined {
  // Its tags are written small and with dashes: "kinder-bueno".
  const all = list(p.brands).map((b) => clean(b.replace(/^\w\w:/, ''))).map((b) => (b === b.toLowerCase() ? b.replace(/-/g, ' ') : b))
  const names: string[] = []
  for (let b of all) {
    while (LEGAL.test(b)) b = b.replace(LEGAL, '')
    b = b.replace(/\(.*$/, '').replace(/[\s,;/|”-]+$/, '').trim()
    if (b && !/^(xx|n\/?a|none|unknown|bio|no brand|fara marca|sans marque|(made|fabricat|produs) (in|în) .*)$/i.test(b)) names.push(b)
  }
  const chosen = names.find((b) => !OWNERS.test(plain(b))) ?? names[0]
  if (!chosen) return undefined
  const known = BRANDS[plain(chosen)]
  if (known) return known
  return (/^\p{Lu}{2,3}$/u.test(chosen) ? chosen : titleCase(chosen === chosen.toLowerCase() || chosen === chosen.toUpperCase() ? chosen.toLowerCase() : chosen)).slice(0, 24).trim()
}

const SIZE = /(^|[^\p{L}\p{N}])(?:\d+\s*[x×*]\s*)?\d+(?:[.,]\d+)?\s*(?:kg|gr?|grame?|ml|cl|l|litri|litru|кг|гр?|мл|л)(?![\p{L}\p{N}])\.?(?:\s?e(?![\p{L}]))?/giu
const EDGES = /^[\s\-–—,.;:/|*”“"«»+&]+|[\s\-–—,.;:/|*“"«»+&(]+$/g

/** The name without its brand and its size, which stand beside it: "Iaurt Grecesc olympus 10% 150 grame" is Iaurt Grecesc 10%. */
function nameOf(raw: string, brand: string | undefined, max: number): string {
  let name = raw.replace(SIZE, '$1').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').replace(EDGES, '')
  if (brand) {
    const own = plain(brand).split(' ').join('')
    const words = name.split(' ')
    // The brand may be written as one word or two, and anywhere in the name.
    for (let from = 0; from < words.length; from++) {
      let joined = ''
      for (let to = from; to < words.length && joined.length < own.length; to++) {
        joined += plain(words[to]).split(' ').join('')
        if (joined !== own) continue
        const rest = [...words.slice(0, from), ...words.slice(to + 1)].join(' ').replace(EDGES, '')
        // "Coca-Cola" on its own stays; so does one that would leave a number or a joining word.
        if (/\p{L}{2}/u.test(rest) && !SMALL.has(rest.split(' ')[0].toLowerCase())) name = rest
        from = words.length
        break
      }
    }
  }
  if (name.split('(').length !== name.split(')').length) name = name.replace(/[()]/g, ' ').replace(/\s+/g, ' ').replace(EDGES, '')
  name = titleCase(name)
  if (name.length > max) name = name.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max).replace(EDGES, '')
  return name
}

const LATIN = /^[^\p{L}]*(?:\p{Script=Latin}|[^\p{L}])+$/u
/** Romanian first, then any name in Latin letters, then the others. */
function rawNames(p: Obj): string[] {
  const names = [p.product_name_ro, p.product_name_mo, p.product_name, p.product_name_en, p.product_name_ru, p.generic_name].map(clean).filter((n) => /\p{L}{2}/u.test(n))
  return [...new Set([...names.filter((n) => LATIN.test(n)), ...names])]
}

const NEAR = /^(en:)?(moldova|romania|ukraine)$/i
/** Sizes only cans have. */
const CANS = new Set([250, 320, 330, 355])

export const NAME_MAX_PRODUCT = 40

/** One product, or null when there's nothing to call it by its barcode. */
export function readProduct(raw: unknown, nameMax = NAME_MAX_PRODUCT): Product | null {
  const p = obj(raw)
  const code = barcode(p.code)
  if (!code) return null
  const tags = [...list(p.categories_tags), ...list(p.categories)]
  const brand = brandOf(p)
  const names = rawNames(p)
  const pack = packOf(p)
  const kind = pack?.unit === 'g' && pack.amount <= 40 && SACHETS.test(` ${names.map(plain).join(' ')} `) ? SACHET : kindOf(tags, names)
  const name = names.length > 0 ? nameOf(names[0], brand, nameMax) : ''
  const { kcal, total, right } = numbersOf(p)
  const added = sweetened(p)
  const single = kind.pack && pack && pack.amount >= 5 && pack.amount <= kind.pack[0] ? { ...pack, word: kind.pack[1] } : null
  const served = kind === OTHER ? number(p.serving_quantity) : null
  const size = single
    ? { amount: Math.round(single.amount), unit: kind.ml ? ('ml' as const) : single.unit }
    : { amount: served && served >= 5 && served <= 400 ? Math.round(served) : kind.portion, unit: kind.ml ? ('ml' as const) : ('g' as const) }
  const word = single ? (kind.can && CANS.has(size.amount) ? '1 can' : single.word) : kind.word
  const portion = `${word ? `${word}, ` : ''}${size.amount} ${size.unit}`
  const near = [...list(p.countries_tags), ...list(p.countries)].some((c) => NEAR.test(c))
  const label = name || brand || ''
  const counts = total === null ? null : counted(total, kind, added)
  const base = { code, name: label, ...(brand && brand !== label ? { brand } : {}), kcal: kcal === null ? null : round1(kcal), total: total === null ? null : round1(total), sugar: counts === null ? null : round1(counts), size, near }
  if (!right || kcal === null || total === null || counts === null || !label) return { ...base, food: null }
  const times = size.amount / 100
  const all = round1(total * times)
  const sugar = Math.min(all, round1(counts * times))
  const words = names.slice(1).filter((n) => plain(n) !== plain(name)).join(' ').slice(0, 80)
  return {
    ...base,
    food: { id: PRODUCT_PREFIX + code, name: label, ...(base.brand ? { brand } : {}), portion, group: kind.group, kcal: Math.round(kcal * times), sugar, total: all, ...(words ? { words } : {}) },
  }
}

// ---------- Looking for one by its name ----------

/** How words of these names are really written, by how people type them: "capsuni" is căpșuni. */
export function accentsOf(foods: Food[]): Map<string, string[]> {
  const written = new Map<string, string[]>()
  for (const food of foods) {
    for (const word of food.name.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      const typed = plain(word)
      if (typed.length < 3 || typed === word) continue
      const known = written.get(typed)
      if (!known) written.set(typed, [word])
      else if (!known.includes(word)) known.push(word)
    }
  }
  return written
}

const WORDS_MAX = 6
/**
 * What to ask Open Food Facts for these words: every one of them in a product's name or its brand, in any order. Null
 * when nothing is left to look for. The words are letters and digits only, so they can't change the question.
 */
export function productQuery(typed: string, accents: ReadonlyMap<string, string[]>, near: boolean): string | null {
  const words = typed.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 || /\d/.test(w)).slice(0, WORDS_MAX)
  if (words.length === 0 || words.join('').length < 2) return null
  const each = words.map((word) => {
    const bare = plain(word)
    const forms = [...new Set([word, bare, ...(accents.get(bare) ?? [])])]
    const brands = [...new Set([bare, bare.slice(0, 1).toUpperCase() + bare.slice(1), bare.toUpperCase()])]
    return `(${forms.join(' OR ')} OR brands:(${brands.map((b) => `*${b}*`).join(' OR ')}))`
  })
  return each.join(' AND ') + (near ? ' AND countries:("en:moldova" OR "en:romania")' : '')
}
