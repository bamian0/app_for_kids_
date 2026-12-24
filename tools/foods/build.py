"""Writes src/data/foods.json, the foods Add Food knows (SPEC §13.6), from picks.txt and two USDA files.

    python3 -I tools/foods/build.py <FNDDS survey foods .zip> <FPED per 100 g .xls> [folder that holds xlrd]

  FNDDS 2021-2023, calories and total sugar per 100 g:  https://fdc.nal.usda.gov/download-datasets ("Survey Foods", JSON)
  FPED 2021-2023, added sugar and juice per 100 g:      https://www.ars.usda.gov (Food Patterns Equivalents Database)

Both are in the public domain. The app never runs this: it only reads the result, and src/domain/foods.test.ts checks it.

Counted sugar is what the WHO calls free sugar: what is added, plus all of it in juice. The sugar in whole fruit, vegetables and
plain milk is not counted.
"""
import json, os, sys, zipfile

TEASPOON = 4.2   # grams of added sugar in the USDA's "teaspoon equivalent"
JUICE_CUP = 22   # grams of sugar in one of its cups of fruit juice

here = os.path.dirname(os.path.abspath(__file__))
survey_zip, fped_xls = sys.argv[1:3]
if len(sys.argv) > 3:
    sys.path.insert(0, sys.argv[3])
import xlrd  # noqa: E402  (pip install --target <folder> xlrd)


def nutrient(food, number):
    for n in food['foodNutrients']:
        if n['nutrient']['number'] == number:
            return n.get('amount')
    return None


with zipfile.ZipFile(survey_zip) as z:
    survey = json.loads(z.read(z.namelist()[0]))
survey = {str(f['foodCode']): (f['description'], nutrient(f, '208'), nutrient(f, '269')) for f in survey['SurveyFoods']}

sheet = xlrd.open_workbook(fped_xls).sheet_by_index(0)
head = [str(c) for c in sheet.row_values(0)]
added_col = next(i for i, h in enumerate(head) if 'ADD_SUGARS' in h)
juice_col = next(i for i, h in enumerate(head) if 'F_JUICE' in h)
fped = {}
for r in range(1, sheet.nrows):
    row = sheet.row_values(r)
    fped[str(int(float(row[0])))] = (float(row[added_col] or 0), float(row[juice_col] or 0))

foods, group, problems = [], None, []
for number, line in enumerate(open(os.path.join(here, 'picks.txt'), encoding='utf-8'), 1):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    if line.startswith('@'):
        group = line[1:].strip()
        continue
    cells = [c.strip() for c in line.split('|')]
    if len(cells) not in (6, 7):
        problems.append(f'line {number}: {len(cells)} cells')
        continue
    ident, name, portion, grams, source, words = cells[:6]
    if source.startswith('='):
        kcal, total, counted = map(float, source[1:].split())
        origin = 'by hand'
    else:
        code, *flag = source.split()
        if code not in survey:
            problems.append(f'line {number}: no food {code}')
            continue
        origin, kcal100, total100 = survey[code]
        added, juice = fped[code]
        counted100 = total100 if flag == ['!'] else min(total100, added * TEASPOON + juice * JUICE_CUP)
        kcal, total, counted = (v * float(grams) / 100 for v in (kcal100, total100, counted100))
    food = {'id': ident, 'name': name, 'portion': portion, 'group': group,
            'kcal': round(kcal), 'sugar': round(counted, 1), 'total': round(total, 1)}
    if words:
        food['words'] = words
    if len(cells) == 7:
        food['swaps'] = cells[6].split()
    foods.append(food)
    if '-v' in sys.argv:
        print(f"{ident:18}{name[:30]:31}{portion:24}{kcal:5.0f} {counted:5.1f} {total:5.1f}  {origin[:70]}")

if problems:
    sys.exit('\n'.join(problems))

out = os.path.join(here, '..', '..', 'src', 'data', 'foods.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in foods) + '\n]\n')
print(len(foods), 'foods,', os.path.getsize(out), 'bytes')
