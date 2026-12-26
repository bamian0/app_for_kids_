"""Writes src/data/foods.json, the foods Add Food knows (SPEC §13.6, §15), from the lists beside this file:

    picks.txt         everyday foods
    moldova.txt       dishes of Moldova and around it, worked out from recipes
    restaurants.txt   what chains serve, by their own tables
    products.txt      supermarket products by barcode, written by products.ts from Open Food Facts
    words.txt         more words for everyday foods, mostly Russian

    python3 -I tools/foods/build.py <FNDDS survey foods .zip> <SR Legacy .zip> <FPED per 100 g .xls> [folder that holds xlrd] [-v]

  FNDDS 2021-2023, calories and total sugar per 100 g:  https://fdc.nal.usda.gov/download-datasets ("Survey Foods", JSON)
  SR Legacy 2018, the same for foods measured in a lab: same page ("SR Legacy", JSON)
  FPED 2021-2023, added sugar and juice per 100 g:      https://www.ars.usda.gov (Food Patterns Equivalents Database)

All three are in the public domain. The app never runs this: it only reads the result, and src/domain/foods.test.ts checks it.

Counted sugar is what the WHO calls free sugar: what is added, plus all of it in juice. The sugar in whole fruit, vegetables and
plain milk is not counted.

A line is  id | Name | portion | grams | source | words | swaps  where source is one of
    58106205              an FNDDS code; its counted sugar comes from the FPED. "58106205 !" counts all of its sugar.
    n21237 2.1            an SR Legacy NDB number and its counted sugar per 100 g. "n21237 !" counts all of it, "n21237" none.
    = kcal total counted  for the portion,     from the source named in the comment above it
    * kcal total counted  for 100 g (or ml),   same
    mix a:500 + b:100 / 3200   a recipe: grams of each ingredient over the weight it has when it's done
An ingredient is an FNDDS code or a line  $ name kcal total counted  (per 100 g).
A line  @ group  starts a group, and  @ group | Brand | nicknames  one of a chain's.
"""
import json, os, re, sys, zipfile

TEASPOON = 4.2   # grams of added sugar in the USDA's "teaspoon equivalent"
JUICE_CUP = 22   # grams of sugar in one of its cups of fruit juice

here = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if a != '-v']
survey_zip, legacy_zip, fped_xls = args[:3]
if len(args) > 3:
    sys.path.insert(0, args[3])
import xlrd  # noqa: E402  (pip install --target <folder> xlrd)


def nutrient(food, number):
    for n in food['foodNutrients']:
        if n.get('nutrient', {}).get('number') == number:
            return n.get('amount')
    return None


def read(path, key):
    with zipfile.ZipFile(path) as z:
        return json.loads(z.read(z.namelist()[0]))[key]


survey = {str(f['foodCode']): (f['description'], nutrient(f, '208'), nutrient(f, '269')) for f in read(survey_zip, 'SurveyFoods')}
legacy = {str(f['ndbNumber']): (f['description'], nutrient(f, '208'), nutrient(f, '269') or 0) for f in read(legacy_zip, 'SRLegacyFoods')}

sheet = xlrd.open_workbook(fped_xls).sheet_by_index(0)
head = [str(c) for c in sheet.row_values(0)]
added_col = next(i for i, h in enumerate(head) if 'ADD_SUGARS' in h)
juice_col = next(i for i, h in enumerate(head) if 'F_JUICE' in h)
fped = {}
for r in range(1, sheet.nrows):
    row = sheet.row_values(r)
    fped[str(int(float(row[0])))] = (float(row[added_col] or 0), float(row[juice_col] or 0))

ingredients, foods, problems = {}, [], []


def per100(source):
    """(kcal, total, counted) for 100 g, and what it is called where it comes from."""
    kind, rest = source[0], source[1:].split()
    if kind == '*':
        return tuple(map(float, rest)), 'by hand'
    if kind == 'n':
        name, kcal, total = legacy[rest[0]]
        counted = 0 if len(rest) == 1 else total if rest[1] == '!' else float(rest[1])
        return (kcal, total, counted), name
    if source.startswith('mix '):
        parts, weight = source[4:].split('/')
        sums = [0.0, 0.0, 0.0]
        for part in parts.split('+'):
            name, grams = part.strip().split(':')
            values = ingredients[name] if name in ingredients else per100(name)[0]
            sums = [s + v * float(grams) / 100 for s, v in zip(sums, values)]
        return tuple(100 * s / float(weight) for s in sums), 'recipe'
    code, *flag = source.split()
    name, kcal, total = survey[code]
    added, juice = fped[code]
    return (kcal, total, total if flag == ['!'] else min(total, added * TEASPOON + juice * JUICE_CUP)), name


def lines(name):
    group = brand = nicknames = None
    for number, line in enumerate(open(os.path.join(here, name), encoding='utf-8'), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('@'):
            group, brand, nicknames = ([s.strip() for s in line[1:].split('|')] + [None, None])[:3]
        elif line.startswith('$'):
            ident, *values = line[1:].split()
            ingredients[ident] = tuple(map(float, values))
        else:
            yield f'{name}:{number}', group, brand, nicknames, [c.strip() for c in line.split('|')]


for file in ('picks.txt', 'moldova.txt', 'restaurants.txt', 'products.txt'):
    if not os.path.exists(os.path.join(here, file)):
        print('no', file)
        continue
    for where, group, brand, nicknames, cells in lines(file):
        if len(cells) not in (6, 7):
            problems.append(f'{where}: {len(cells)} cells')
            continue
        ident, name, portion, grams, source, words = cells[:6]
        try:
            if source[0] == '=':
                (kcal, total, counted), origin = tuple(map(float, source[1:].split())), 'by hand'
            else:
                values, origin = per100(source)
                kcal, total, counted = (v * float(grams) / 100 for v in values)
        except (KeyError, ValueError, IndexError) as e:
            problems.append(f'{where}: {source}: {e!r}')
            continue
        # A portion says its weight, except the few that have none ("1 medium").
        said = grams != '-' and re.search(r'(\d+) (?:g|ml)\b', portion)
        if said and abs(float(said[1]) - float(grams)) > max(8, 0.09 * float(grams)):
            problems.append(f'{where}: {portion} but {grams} g')
        food = {'id': ident, 'name': name, 'portion': portion, 'group': group}
        if brand:
            food['brand'] = brand
        if file == 'moldova.txt':
            food['local'] = True
        food.update(kcal=round(kcal), sugar=round(counted, 1), total=round(max(total, counted), 1))
        if words or nicknames:
            food['words'] = f"{words} {nicknames or ''}".strip()
        if len(cells) == 7:
            food['swaps'] = cells[6].split()
        foods.append(food)
        if '-v' in sys.argv:
            print(f"{ident:18}{(brand + ' ' if brand else '')[:12]}{name[:30]:31}{portion:20}{kcal:5.0f} {counted:5.1f} {total:5.1f}  {origin[:60]}")

seen = {}
for f in foods:
    if f['id'] in seen:
        problems.append(f"{f['id']} twice")
    seen[f['id']] = f
for f in foods:
    problems += [f"{f['id']}: no swap {s}" for s in f.get('swaps', []) if s not in seen]
for line in open(os.path.join(here, 'words.txt'), encoding='utf-8'):
    if line.startswith('#') or not line.strip():
        continue
    ident, *more = line.split()
    if ident not in seen:
        problems.append(f'words.txt: no food {ident}')
        continue
    known = seen[ident].get('words', '').split()
    seen[ident]['words'] = ' '.join(known + [w for w in dict.fromkeys(more) if w not in known])
if problems:
    sys.exit('\n'.join(problems))

out = os.path.join(here, '..', '..', 'src', 'data', 'foods.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in foods) + '\n]\n')
print(len(foods), 'foods,', os.path.getsize(out), 'bytes')
