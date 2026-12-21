// Preview data only: a few everyday foods with calories and sugar per portion, from USDA FoodData Central (FNDDS,
// public domain); the 330 ml cola is its label. `natural`: sugar from whole fruit, vegetables or milk, which the
// WHO's limit doesn't count. Juice and honey do count.
export interface Food {
  id: string
  name: string
  portion: string
  kcal: number
  sugar: number
  natural?: boolean
}

export const FOODS: Food[] = [
  { id: 'cappuccino', name: 'Cappuccino', portion: '360 ml', kcal: 97, sugar: 9, natural: true },
  { id: 'eggs', name: 'Boiled Eggs', portion: '2 eggs', kcal: 143, sugar: 0 },
  { id: 'banana', name: 'Banana', portion: '1 banana', kcal: 122, sugar: 20, natural: true },
  { id: 'chicken', name: 'Chicken Breast', portion: '130 g, baked', kcal: 209, sugar: 0 },
  { id: 'rice', name: 'White Rice', portion: '1 cup, cooked', kcal: 204, sugar: 0 },
  { id: 'yogurt', name: 'Greek Yogurt', portion: '150 g, plain', kcal: 101, sugar: 5, natural: true },
  { id: 'cola', name: 'Cola', portion: '330 ml can', kcal: 139, sugar: 35 },
  { id: 'juice', name: 'Orange Juice', portion: '250 ml', kcal: 117, sugar: 20 },
  { id: 'honey', name: 'Honey', portion: '1 teaspoon', kcal: 21, sugar: 6 },
  { id: 'croissant', name: 'Croissant', portion: '1 medium', kcal: 231, sugar: 6 },
  { id: 'apple', name: 'Apple', portion: '1 medium', kcal: 122, sugar: 24, natural: true },
  { id: 'oats', name: 'Oatmeal', portion: '1 cup, with water', kcal: 154, sugar: 0 },
  { id: 'bread', name: 'Whole Wheat Bread', portion: '1 slice', kcal: 91, sugar: 2 },
  { id: 'avocado', name: 'Avocado', portion: 'half', kcal: 120, sugar: 0 },
  { id: 'almonds', name: 'Almonds', portion: 'a handful, 28 g', kcal: 167, sugar: 1, natural: true },
  { id: 'pizza', name: 'Cheese Pizza', portion: '1 large slice', kcal: 317, sugar: 4 },
  { id: 'redbull', name: 'Energy Drink', portion: '250 ml can', kcal: 112, sugar: 27 },
  { id: 'muffin', name: 'Chocolate Chip Muffin', portion: '1 medium', kcal: 523, sugar: 43 },
  { id: 'icecream', name: 'Vanilla Ice Cream', portion: '1 scoop, 120 g', kcal: 248, sugar: 25 },
  { id: 'baklava', name: 'Baklava', portion: '1 piece, 80 g', kcal: 352, sugar: 10 },
  { id: 'gyro', name: 'Gyro', portion: '1 wrap, 200 g', kcal: 368, sugar: 3 },
  { id: 'hummus', name: 'Hummus', portion: '60 g', kcal: 146, sugar: 0 },
  { id: 'ketchup', name: 'Ketchup', portion: '1 tablespoon', kcal: 19, sugar: 4 },
  { id: 'whey', name: 'Whey Protein', portion: '1 scoop', kcal: 92, sugar: 0 },
  { id: 'apricots', name: 'Dried Apricots', portion: '40 g', kcal: 96, sugar: 21, natural: true },
  { id: 'pomegranate', name: 'Pomegranate', portion: 'half', kcal: 104, sugar: 17, natural: true },
  { id: 'lentils', name: 'Lentils', portion: '1 cup, cooked', kcal: 207, sugar: 3, natural: true },
]

export const foodById = (id: string): Food => FOODS.find((f) => f.id === id)!
