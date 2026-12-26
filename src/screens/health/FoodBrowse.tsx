// The built-in foods to look through instead of typing (SPEC §15): everyday foods, dishes of Moldova, what restaurants
// serve, and what's on the shelves.
import { FOODS } from '../../data/foods.ts'
import { byBrand, codeOf, fullName, isProduct, ownProductId } from '../../domain/foods.ts'
import type { Food, FoodGroup } from '../../domain/foods.ts'
import { Icon, Row, Screen, Section, useNav } from '../../ui/index.ts'
import type { IconName } from '../../ui/index.ts'
import { num } from './copy.ts'
import { Done, FromOff, useAdder, useFoods } from './food.tsx'
import type { AddTo } from './food.tsx'

const GROUPS: Record<FoodGroup, string> = {
  fruit: 'Fruit',
  vegetable: 'Vegetables',
  meat: 'Meat',
  fish: 'Fish and Seafood',
  dairy: 'Dairy and Eggs',
  bean: 'Beans',
  nut: 'Nuts and Seeds',
  grain: 'Rice, Pasta, Grains',
  bread: 'Bread',
  breakfast: 'Breakfast',
  soup: 'Soups',
  meal: 'Meals',
  snack: 'Snacks',
  sauce: 'Sauces and Spreads',
  drink: 'Drinks',
  sweet: 'Sweets',
}
const ORDER = Object.keys(GROUPS) as FoodGroup[]

const served = (f: Food) => !!f.brand && !isProduct(f)
const EVERYDAY = FOODS.filter((f) => !f.brand && !f.local && !isProduct(f))
const LOCAL = FOODS.filter((f) => f.local)
const SERVED = byBrand(FOODS.filter(served)).sort((a, b) => a.brand.localeCompare(b.brand))
const SHELF = FOODS.filter(isProduct)

const count = (foods: Food[]) => <span className="t-tabular">{num(foods.length)}</span>

/** The rows of Browse, on Add Food before you type. */
export function BrowseRows(to: AddTo) {
  const nav = useNav()
  const row = (icon: IconName, title: string, foods: Food[] | null, open: () => void) => (
    <Row title={title} leading={<Icon name={icon} size={22} weight={1.8} />} detail={foods ? count(foods) : `${SERVED.length} places`} chevron onPress={open} />
  )
  return (
    <>
      {row('leaf', 'Everyday Foods', EVERYDAY, () => nav.push(<Groups {...to} title="Everyday Foods" foods={EVERYDAY} />, { title: 'Everyday Foods' }))}
      {row('bowl', 'Moldovan Dishes', LOCAL, () => nav.push(<FoodList {...to} title="Moldovan Dishes" foods={LOCAL} grouped note="Typical home portions. Nobody publishes numbers for these, so take them as good estimates." />, { title: 'Moldovan Dishes' }))}
      {row('forkKnife', 'Restaurants', null, () => nav.push(<Places {...to} />, { title: 'Restaurants' }))}
      {row('bag', 'Supermarket', SHELF, () => nav.push(<Groups {...to} title="Supermarket" foods={SHELF} />, { title: 'Supermarket' }))}
    </>
  )
}

function Places(to: AddTo) {
  const nav = useNav()
  return (
    <Screen title="Restaurants">
      <Section footer="From each chain’s own nutrition guide, some of them American. Portions can differ a little from country to country.">
        {SERVED.map(({ brand, foods }) => (
          <Row key={brand} title={brand} detail={count(foods)} chevron onPress={() => nav.push(<FoodList {...to} home={2} title={brand} foods={foods} grouped named={false} />, { title: brand })} />
        ))}
      </Section>
    </Screen>
  )
}

function Groups({ title, foods, ...to }: { title: string; foods: Food[] } & AddTo) {
  const nav = useNav()
  const groups = ORDER.map((group) => ({ group, foods: foods.filter((f) => f.group === group) })).filter((g) => g.foods.length > 0)
  const shelf = foods === SHELF
  return (
    <Screen title={title}>
      <Section footer={shelf ? <FromOff>Not here? Scan its barcode or search online.</FromOff> : undefined}>
        {groups.map((g) => (
          <Row key={g.group} title={GROUPS[g.group]} detail={count(g.foods)} chevron onPress={() => nav.push(<FoodList {...to} home={2} title={GROUPS[g.group]} foods={g.foods} note="Least counted sugar first." sorted />, { title: GROUPS[g.group] })} />
        ))}
      </Section>
    </Screen>
  )
}

interface FoodListProps extends AddTo {
  title: string
  foods: Food[]
  /** In sections by kind, in the order of the list: a menu. */
  grouped?: boolean
  /** The least sugar first. */
  sorted?: boolean
  /** Rows say the brand too; not under its own title. */
  named?: boolean
  note?: string
}

function FoodList({ title, foods, grouped, sorted, named = true, note, ...props }: FoodListProps) {
  const { byId } = useFoods()
  const { row, count: went } = useAdder(props)
  // A product whose numbers you corrected is there with yours.
  const mine = foods.map((f) => byId.get(ownProductId(codeOf(f) ?? '')) ?? f)
  const list = sorted ? mine.sort((a, b) => a.sugar - b.sugar || fullName(a).localeCompare(fullName(b))) : mine
  const kinds = grouped ? [...new Set(list.map((f) => f.group))] : [undefined]
  return (
    <Screen title={title} trailing={<Done count={went} close={props.close} />}>
      {kinds.map((kind, i) => (
        <Section key={kind ?? 'all'} header={kind && GROUPS[kind]} headerStyle="prominent" footer={i === kinds.length - 1 ? note : undefined}>
          {list.filter((f) => !kind || f.group === kind).map((f) => row(f, 1, named ? undefined : f.name))}
        </Section>
      ))}
    </Screen>
  )
}
