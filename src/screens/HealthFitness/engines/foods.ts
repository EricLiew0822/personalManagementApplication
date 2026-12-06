// Small starter food list with per-serving values. These are rough estimates
// for common Malaysian and everyday foods. The user always checks and can edit
// the values and portion before a meal is saved (the confirm step), so the coach
// only works from confirmed numbers. Replace or extend this list for the final app.

/** One photo per food in the list; 'bowl' is the default for foods the user types in. */
export type FoodPhoto =
  | 'nasilemak'
  | 'chickenrice'
  | 'meegoreng'
  | 'roti'
  | 'charkueyteow'
  | 'whiterice'
  | 'brownrice'
  | 'vegetables'
  | 'fish'
  | 'chicken'
  | 'egg'
  | 'tofu'
  | 'tempeh'
  | 'oats'
  | 'bread'
  | 'banana'
  | 'apple'
  | 'tehtarik'
  | 'kopi'
  | 'milo'
  | 'shake'
  | 'yoghurt'
  | 'bowl';

export interface FoodItem {
  name: string;
  serving: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Which bundled photo represents this food. */
  photo: FoodPhoto;
}

export const FOODS: FoodItem[] = [
  { name: 'Nasi lemak (with egg, sambal, anchovies)', serving: '1 plate', kcal: 640, proteinG: 18, carbsG: 80, fatG: 27, photo: 'nasilemak' },
  { name: 'Chicken rice (roasted)', serving: '1 plate', kcal: 600, proteinG: 30, carbsG: 75, fatG: 20, photo: 'chickenrice' },
  { name: 'Mee goreng mamak', serving: '1 plate', kcal: 660, proteinG: 18, carbsG: 90, fatG: 25, photo: 'meegoreng' },
  { name: 'Roti canai', serving: '1 piece', kcal: 300, proteinG: 6, carbsG: 38, fatG: 13, photo: 'roti' },
  { name: 'Char kuey teow', serving: '1 plate', kcal: 740, proteinG: 22, carbsG: 76, fatG: 38, photo: 'charkueyteow' },
  { name: 'White rice (cooked)', serving: '1 cup (200 g)', kcal: 260, proteinG: 5, carbsG: 57, fatG: 0.5, photo: 'whiterice' },
  { name: 'Brown rice (cooked)', serving: '1 cup (200 g)', kcal: 240, proteinG: 5, carbsG: 50, fatG: 2, photo: 'brownrice' },
  { name: 'Home-cooked stir-fried vegetables', serving: '1 cup', kcal: 110, proteinG: 3, carbsG: 9, fatG: 7, photo: 'vegetables' },
  { name: 'Steamed fish', serving: '150 g', kcal: 180, proteinG: 33, carbsG: 0, fatG: 5, photo: 'fish' },
  { name: 'Chicken breast (grilled)', serving: '150 g', kcal: 250, proteinG: 46, carbsG: 0, fatG: 5, photo: 'chicken' },
  { name: 'Egg (boiled)', serving: '1 egg', kcal: 78, proteinG: 6, carbsG: 0.6, fatG: 5, photo: 'egg' },
  { name: 'Tofu (pan-fried)', serving: '100 g', kcal: 190, proteinG: 12, carbsG: 4, fatG: 14, photo: 'tofu' },
  { name: 'Tempeh', serving: '100 g', kcal: 195, proteinG: 20, carbsG: 8, fatG: 11, photo: 'tempeh' },
  { name: 'Oats with milk', serving: '1 bowl', kcal: 300, proteinG: 12, carbsG: 45, fatG: 8, photo: 'oats' },
  { name: 'Wholemeal bread', serving: '2 slices', kcal: 160, proteinG: 8, carbsG: 28, fatG: 2, photo: 'bread' },
  { name: 'Banana', serving: '1 medium', kcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, photo: 'banana' },
  { name: 'Apple', serving: '1 medium', kcal: 95, proteinG: 0.5, carbsG: 25, fatG: 0.3, photo: 'apple' },
  { name: 'Teh tarik', serving: '1 cup', kcal: 180, proteinG: 4, carbsG: 28, fatG: 6, photo: 'tehtarik' },
  { name: 'Kopi O kosong', serving: '1 cup', kcal: 5, proteinG: 0, carbsG: 1, fatG: 0, photo: 'kopi' },
  { name: 'Milo (with condensed milk)', serving: '1 cup', kcal: 200, proteinG: 5, carbsG: 33, fatG: 5, photo: 'milo' },
  { name: 'Whey protein shake (water)', serving: '1 scoop', kcal: 120, proteinG: 24, carbsG: 3, fatG: 1.5, photo: 'shake' },
  { name: 'Greek yoghurt (plain)', serving: '150 g', kcal: 145, proteinG: 15, carbsG: 6, fatG: 7, photo: 'yoghurt' },
];

/** Photo category for a saved meal name; unknown or custom foods use the bowl photo. */
export function photoForFood(name: string): FoodPhoto {
  const n = name.toLowerCase();
  return FOODS.find((f) => n.startsWith(f.name.toLowerCase().split(' (')[0]))?.photo ?? 'bowl';
}

export function searchFoods(query: string): FoodItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return FOODS.slice(0, 8);
  return FOODS.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 8);
}
