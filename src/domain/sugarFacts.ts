// One short fact about sugar a day (SPEC §13.7). Every number in a sentence is in its `claims`, and foods.test.ts checks
// those against the food list, so a fact can't drift from what the app itself says about that food.
import type { DateId } from './health.ts'

export interface Claim {
  food: string
  /** Counted sugar of one portion: in grams, in cubes of 4 g, or as its share of the portion's weight. */
  grams?: number
  cubes?: number
  share?: number
  /** The share is of all its sugar, not only the counted. */
  all?: boolean
}

export interface SugarFact {
  text: string
  claims?: Claim[]
}

export const SUGAR_FACTS: readonly SugarFact[] = [
  { text: 'A can of cola is almost nine sugar cubes. Sparkling water is none.', claims: [{ food: 'cola', cubes: 9 }, { food: 'sparkling', grams: 0 }] },
  { text: 'Eat the orange, skip the juice. A glass holds 21 g of sugar, and the fiber stays in the press.', claims: [{ food: 'orangejuice', grams: 21 }, { food: 'orange', grams: 0 }] },
  { text: 'Honey is sugar with a better story: about 80% of the jar.', claims: [{ food: 'honey', share: 0.8 }] },
  { text: 'Ingredients are listed by weight. Sugar among the first three means there’s a lot of it.' },
  { text: 'Sorbet sounds lighter than ice cream. Two scoops hold 33 g of sugar, vanilla ice cream 23.', claims: [{ food: 'sorbet', grams: 33 }, { food: 'icecream', grams: 23 }] },
  { text: 'Ketchup is about a fifth sugar, barbecue sauce about a third. Mustard has none.', claims: [{ food: 'ketchup', share: 0.2 }, { food: 'bbqsauce', share: 0.33 }, { food: 'mustard', grams: 0 }] },
  { text: 'Tonic water isn’t water: 22 g of sugar in a glass, about as much as orange juice.', claims: [{ food: 'tonic', grams: 22 }, { food: 'orangejuice', grams: 22 }] },
  { text: 'Taste catches up. In a small study, people who ate less sugar for two months found the same pudding sweeter.' },
  { text: 'A chocolate chip muffin can hold more sugar than a can of cola: 41 g against 34.', claims: [{ food: 'muffin', grams: 41 }, { food: 'cola', grams: 34 }] },
  { text: 'Frosted flakes are about a third sugar. Shredded wheat has none added.', claims: [{ food: 'frostedflakes', share: 0.33 }, { food: 'shreddedwheat', grams: 0 }] },
  { text: 'Most words that end in “-ose” on a label are sugar: glucose, dextrose, maltose.' },
  { text: 'A blended iced coffee can hold 54 g of sugar. A cappuccino has none added.', claims: [{ food: 'frappe', grams: 54 }, { food: 'cappuccino', grams: 0 }] },
  { text: 'Canned tomato soup can hold two cubes of sugar a bowl. Homemade needs none.', claims: [{ food: 'tomatosoupcan', cubes: 2 }, { food: 'tomatosoup', grams: 0 }] },
  { text: '70% chocolate has about half the sugar of milk chocolate.', claims: [{ food: 'darkestchocolate', share: 0.24 }, { food: 'milkchocolate', share: 0.44 }] },
  { text: 'A fruit yogurt has about 10 g of added sugar. Plain yogurt with real fruit has none.', claims: [{ food: 'fruityogurt', grams: 10 }, { food: 'yogurtberries', grams: 0 }] },
  { text: 'A vanilla latte carries three cubes of syrup. Order it plain and they’re gone.', claims: [{ food: 'vanillalatte', cubes: 3 }, { food: 'latte', grams: 0 }] },
  { text: '“No added sugar” on apple juice is true, and it’s still 27 g a glass. The WHO counts it.', claims: [{ food: 'applejuice', grams: 27 }] },
  { text: 'Chocolate hazelnut spread is over half sugar. Almond butter has none added.', claims: [{ food: 'chocolatespread', share: 0.54, all: true }, { food: 'almondbutter', grams: 0 }] },
  { text: 'A 500 ml sports drink is 26 g of sugar. For a workout under an hour, water does the job.', claims: [{ food: 'sports', grams: 26 }] },
  { text: 'Syrup, molasses, agave, juice concentrate: four names on a label for the same thing.' },
  { text: 'Bubble tea holds about 38 g of sugar a cup. Most shops let you pick how sweet.', claims: [{ food: 'bubbletea', grams: 38 }] },
  { text: 'Granola looks healthy and is often sweet: about 11 g of sugar in a small bowl. Oatmeal has none added.', claims: [{ food: 'granola', grams: 11 }, { food: 'oatmeal', grams: 0 }] },
  { text: 'Bottled iced tea: 26 g of sugar. Brewed at home and chilled: none.', claims: [{ food: 'icedtea', grams: 26 }, { food: 'icedteaplain', grams: 0 }] },
  { text: 'Dried cranberries come sweetened: about half the bag is added sugar. Raisins are just grapes.', claims: [{ food: 'driedcranberries', share: 0.5 }, { food: 'raisins', grams: 0 }] },
  { text: 'An energy bar can hold 20 g of sugar, not far from a chocolate bar’s 25.', claims: [{ food: 'energybar', grams: 20 }, { food: 'chocolatebar', grams: 25 }] },
  { text: 'The WHO says under 50 g of sugar a day, and better under 25. One glass of lemonade is 30.', claims: [{ food: 'lemonade', grams: 30 }] },
  { text: 'Caramel popcorn is about half sugar. Salted popcorn has none.', claims: [{ food: 'caramelpopcorn', share: 0.52 }, { food: 'popcorn', grams: 0 }] },
  { text: 'Sweet and sour chicken brings about four cubes of sugar. A plain stir-fry brings none.', claims: [{ food: 'sweetsour', cubes: 4 }, { food: 'stirfry', grams: 0 }] },
  { text: 'Flavored instant oatmeal can hold 22 g of sugar. Plain oats with a banana have none added.', claims: [{ food: 'flavoredoatmeal', grams: 22 }, { food: 'oatmeal', grams: 0 }, { food: 'banana', grams: 0 }] },
  { text: 'Baked beans in sauce can hold three cubes of sugar. The beans alone have none.', claims: [{ food: 'bakedbeans', cubes: 3 }, { food: 'blackbeans', grams: 0 }] },
  { text: 'Jam is about half sugar. Berries on the same toast don’t count at all.', claims: [{ food: 'jam', share: 0.5 }, { food: 'berries', grams: 0 }] },
  { text: 'Three cream sandwich cookies: 14 g of sugar, over three cubes.', claims: [{ food: 'sandwichcookie', grams: 14 }] },
]

/** The day's fact: they take turns, so none repeats within a month. */
export function factFor(date: DateId): string {
  const day = Math.round(Date.parse(date) / 86_400_000)
  return SUGAR_FACTS[((day % SUGAR_FACTS.length) + SUGAR_FACTS.length) % SUGAR_FACTS.length].text
}
