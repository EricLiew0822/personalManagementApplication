// Meal logging with a confirm step (Assignment 1, Expected Innovation, problem 1):
// a food list entry is only a starting point. The user checks the food and the
// portion, can edit every value, and only confirmed meals feed the coach.

import { useMemo, useState } from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { useCloseScreen } from '../hooks/healthNavigation';
import type { HealthParamList } from '../types/healthNavigation';
import { Button, Card, CountUp, Field, Icon, Notice, Row, Screen, SearchField, Segmented, Stepper, num } from '../components/HealthUI';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { useToast } from '../components/HealthToast';
import { FadeIn, PressableScale } from '../components/HealthMotion';
import { newId } from '../engines/dates';
import { photoForFood, searchFoods, type FoodItem } from '../engines/foods';
import { foodPhotos } from '../hooks/healthPhotos';
import { cameraAvailable, pickFoodPhoto, type PhotoSource } from '../hooks/healthFoodPhoto';
import type { MealLog, MealSlot } from '../types/healthTypes';

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function defaultSlot(): MealSlot {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snack';
}

const round1 = (n: number) => String(Math.round(n * 10) / 10);
const fmtServings = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

export default function LogMeal() {
  const { ready, data } = useHealth();
  const { c } = useTheme();
  const route = useRoute<RouteProp<HealthParamList, 'HealthLogMeal'>>();
  const { id, slot } = route.params ?? {};

  // The form copies its starting values once, so wait until saved data has loaded.
  if (!ready) {
    return (
      <Screen scroll={false}>
        <ActivityIndicator color={c.primary} />
      </Screen>
    );
  }
  const existing = id ? data.meals.find((m) => m.id === id) : undefined;
  if (id && !existing) {
    return (
      <Screen scroll={false}>
        <Notice level="warning">This meal no longer exists. It may have been deleted.</Notice>
      </Screen>
    );
  }
  const initialSlot = SLOTS.includes(slot as MealSlot) ? (slot as MealSlot) : undefined;
  return <MealForm key={existing?.id ?? 'new'} existing={existing} initialSlot={initialSlot} />;
}

function MealForm({ existing, initialSlot }: { existing?: MealLog; initialSlot?: MealSlot }) {
  const { store, today } = useHealth();
  const closeScreen = useCloseScreen();
  const toast = useToast();
  const { c } = useTheme();
  const s = useStyles(styles);

  const [slot, setSlot] = useState<MealSlot>(existing?.slot ?? initialSlot ?? defaultSlot());
  const [queryText, setQueryText] = useState('');
  const [base, setBase] = useState<FoodItem | null>(null);
  const [custom, setCustom] = useState(false);
  const [name, setName] = useState(existing?.foodName ?? '');
  const [servings, setServings] = useState(existing?.servings ?? 1);
  const [kcal, setKcal] = useState(existing ? String(existing.kcal) : '');
  const [protein, setProtein] = useState(existing ? String(existing.proteinG) : '');
  const [carbs, setCarbs] = useState(existing ? String(existing.carbsG) : '');
  const [fat, setFat] = useState(existing ? String(existing.fatG) : '');
  const [editValues, setEditValues] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | undefined>(existing?.photoUri);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const addPhoto = async (source: PhotoSource) => {
    setError('');
    setPhotoBusy(true);
    try {
      const uri = await pickFoodPhoto(source);
      if (uri) setPhotoUri(uri);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  };

  const results = useMemo(() => searchFoods(queryText), [queryText]);
  const hasFood = Boolean(existing || base || custom);
  // A food the user typed in (not one from the list) can have its own photo.
  const isOwnFood = !base && (custom || Boolean(existing?.photoUri) || (existing ? photoForFood(existing.foodName) === 'bowl' : false));

  // For a saved meal, scale from its own per-serving values.
  const savedPerServing: FoodItem | null =
    existing && existing.servings > 0
      ? {
          name: existing.foodName,
          serving: 'serving',
          kcal: existing.kcal / existing.servings,
          proteinG: existing.proteinG / existing.servings,
          carbsG: existing.carbsG / existing.servings,
          fatG: existing.fatG / existing.servings,
          photo: photoForFood(existing.foodName),
        }
      : null;

  const applyPortion = (food: FoodItem | null, n: number) => {
    if (!food || !(n > 0)) return;
    setKcal(String(Math.round(food.kcal * n)));
    setProtein(round1(food.proteinG * n));
    setCarbs(round1(food.carbsG * n));
    setFat(round1(food.fatG * n));
  };

  const changeServings = (n: number) => {
    setServings(n);
    applyPortion(base ?? savedPerServing, n);
  };

  const choose = (f: FoodItem) => {
    setBase(f);
    setCustom(false);
    setName(f.name);
    setQueryText('');
    setServings(1);
    applyPortion(f, 1);
  };

  const startCustom = () => {
    setBase(null);
    setCustom(true);
    setPhotoUri(undefined);
    setEditValues(true);
    setName(queryText.trim());
    setQueryText('');
    setKcal('');
    setProtein('');
    setCarbs('');
    setFat('');
  };

  const save = async (confirmed: boolean) => {
    const values = { k: num(kcal), p: num(protein || '0'), c: num(carbs || '0'), f: num(fat || '0') };
    if (!name.trim()) return setError('Enter or choose a food.');
    if (!(servings > 0)) return setError('Portion must be more than 0.');
    if (!(values.k >= 0 && values.k < 5000)) return setError('Enter the calories for this portion (0–5000).');
    if (!(values.p >= 0) || !(values.c >= 0) || !(values.f >= 0)) return setError('Protein, carbs and fat must be 0 or more.');
    setSaving(true);
    const meal: MealLog = {
      id: existing?.id ?? newId(),
      date: existing?.date ?? today,
      slot,
      foodName: name.trim(),
      servings,
      kcal: Math.round(values.k),
      proteinG: values.p,
      carbsG: values.c,
      fatG: values.f,
      confirmed,
      createdAt: existing?.createdAt ?? Date.now(),
      // Only foods the user typed in carry their own photo; list foods use the built-in one.
      photoUri: base ? undefined : photoUri,
    };
    try {
      await (existing ? store.updateMeal(meal) : store.addMeal(meal));
      toast(confirmed ? `${meal.foodName.split(' (')[0]} added · ${meal.kcal} kcal` : 'Saved. Confirm it later in your Diary', confirmed ? 'checkmark-circle' : 'time-outline');
      closeScreen();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Segmented<MealSlot>
        options={[
          { value: 'breakfast', label: 'Breakfast' },
          { value: 'lunch', label: 'Lunch' },
          { value: 'dinner', label: 'Dinner' },
          { value: 'snack', label: 'Snack' },
        ]}
        value={slot}
        onChange={setSlot}
      />

      {!existing ? (
        <>
          <SearchField label="Search foods" placeholder="Search e.g. nasi lemak, rice, chicken" value={queryText} onChangeText={setQueryText} />
          {!hasFood || queryText ? (
            <Card style={{ paddingVertical: 4, gap: 0 }}>
              {results.map((f, i) => (
                <PressableScale
                  key={f.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${f.name}, ${f.serving}, ${f.kcal} kcal`}
                  onPress={() => choose(f)}
                  haptic
                  scaleTo={0.98}
                  style={[s.result, i > 0 && s.resultBorder]}
                >
                  <Image source={foodPhotos[f.photo]} style={s.thumb} accessibilityIgnoresInvertColors />
                  <View style={{ flex: 1 }}>
                    <Text style={s.resultName}>{f.name}</Text>
                    <Text style={s.resultMeta}>{f.serving}</Text>
                  </View>
                  <Text style={s.resultKcal}>{f.kcal}</Text>
                  <Text style={s.resultUnit}>kcal</Text>
                  <Icon name="add-circle" size={24} color={c.primary} />
                </PressableScale>
              ))}
              {results.length === 0 ? <Text style={[s.resultMeta, { paddingVertical: 12 }]}>No match in the food list.</Text> : null}
              <Pressable accessibilityRole="button" onPress={startCustom} style={[s.result, s.resultBorder]}>
                <Icon name="create-outline" size={20} color={c.primary} />
                <Text style={[s.resultName, { color: c.primary, flex: 1 }]}>
                  {queryText.trim() ? `Add “${queryText.trim()}” as your own food` : 'Enter your own food'}
                </Text>
              </Pressable>
            </Card>
          ) : null}
        </>
      ) : null}

      {hasFood ? (
        <FadeIn key={base?.name ?? (custom ? 'custom' : 'saved')}>
        <Card>
          <Row>
            <Image
              source={photoUri && !base ? { uri: photoUri } : foodPhotos[base?.photo ?? photoForFood(name)]}
              style={s.foodPhoto}
              accessibilityLabel={`Photo of ${name || 'your food'}`}
            />
            <View style={{ flex: 1 }}>
              <Text style={s.foodName}>{name || 'Your food'}</Text>
              <Text style={s.resultMeta}>{base ? `1 serving = ${base.serving}` : existing ? 'Check the portion and values' : 'Enter the values for your portion'}</Text>
            </View>
          </Row>

          {custom ? <Field label="Food name" value={name} onChangeText={setName} placeholder="e.g. Mum's chicken curry" /> : null}

          {isOwnFood ? (
            <View style={s.photoBox}>
              {photoUri ? (
                <Image source={{ uri: photoUri }} style={s.photoPreview} accessibilityLabel={`Your photo of ${name || 'this food'}`} />
              ) : (
                <View style={[s.photoPreview, s.photoEmpty]}>
                  <Icon name="camera-outline" size={28} color={c.textMuted} />
                </View>
              )}
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={s.photoTitle}>{photoUri ? 'Your food photo' : 'Add a photo of your food'}</Text>
                <Text style={s.resultMeta}>Helps you recognize home-cooked meals in your Diary.</Text>
                {photoBusy ? (
                  <ActivityIndicator color={c.primary} style={{ alignSelf: 'flex-start' }} />
                ) : (
                  <Row gap={6} style={{ flexWrap: 'wrap' }}>
                    <Button small variant="secondary" icon="images-outline" label="Gallery" onPress={() => addPhoto('library')} />
                    {cameraAvailable ? <Button small variant="secondary" icon="camera-outline" label="Camera" onPress={() => addPhoto('camera')} /> : null}
                    {photoUri ? <Button small variant="ghost" icon="trash-outline" label="Remove" onPress={() => setPhotoUri(undefined)} /> : null}
                  </Row>
                )}
              </View>
            </View>
          ) : null}

          <Stepper label="Portion (servings)" value={servings} onChange={changeServings} step={0.5} min={0.5} max={10} format={fmtServings} />

          {/* Live preview */}
          <View style={s.preview}>
            <View style={{ alignItems: 'center' }}>
              {kcal && num(kcal) >= 0 ? <CountUp value={num(kcal)} style={s.previewKcal} /> : <Text style={s.previewKcal}>—</Text>}
              <Text style={s.resultMeta}>kcal</Text>
            </View>
            <View style={s.previewMacros}>
              <Macro label="Protein" value={protein} color={c.protein} />
              <Macro label="Carbs" value={carbs} color={c.carbs} />
              <Macro label="Fat" value={fat} color={c.fat} />
            </View>
          </View>

          <Pressable accessibilityRole="button" onPress={() => setEditValues((v) => !v)} style={s.editToggle}>
            <Icon name="create-outline" size={16} color={c.primary} />
            <Text style={s.editText}>{editValues ? 'Hide values' : 'Adjust values'}</Text>
          </Pressable>
          {editValues ? (
            <View style={s.grid}>
              <View style={s.cell}><Field label="Calories" suffix="kcal" keyboardType="numeric" value={kcal} onChangeText={setKcal} /></View>
              <View style={s.cell}><Field label="Protein" suffix="g" keyboardType="decimal-pad" value={protein} onChangeText={setProtein} /></View>
              <View style={s.cell}><Field label="Carbs" suffix="g" keyboardType="decimal-pad" value={carbs} onChangeText={setCarbs} /></View>
              <View style={s.cell}><Field label="Fat" suffix="g" keyboardType="decimal-pad" value={fat} onChangeText={setFat} /></View>
            </View>
          ) : null}
          <Notice level="info">List values are estimates. Home-cooked dishes vary, so check the portion and adjust the numbers to match what you ate.</Notice>
        </Card>
        </FadeIn>
      ) : null}

      {error ? <Notice level="warning">{error}</Notice> : null}
      {hasFood ? (
        <View style={{ gap: space.sm }}>
          <Button label={saving ? 'Saving…' : 'Confirm and save'} icon="checkmark-circle" onPress={() => save(true)} disabled={saving} />
          <Button label="Save and confirm later" variant="ghost" onPress={() => save(false)} disabled={saving} />
        </View>
      ) : null}
    </Screen>
  );
}

function Macro({ label, value, color }: { label: string; value: string; color: string }) {
  const s = useStyles(styles);
  return (
    <View style={s.macro}>
      <View style={[s.macroDot, { backgroundColor: color }]} />
      <Text style={s.macroLabel}>{label}</Text>
      <Text style={s.macroValue}>{value ? `${value} g` : '—'}</Text>
    </View>
  );
}

const styles = ({ c }: Theme) => ({
  result: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingVertical: 10 },
  thumb: { width: 48, height: 48, borderRadius: radius.md },
  foodPhoto: { width: 64, height: 64, borderRadius: radius.md },
  photoBox: { flexDirection: 'row' as const, gap: space.md, backgroundColor: c.surfaceAlt, borderRadius: radius.md, padding: space.md, alignItems: 'center' as const },
  photoPreview: { width: 84, height: 84, borderRadius: radius.md },
  photoEmpty: { alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: c.border },
  photoTitle: { color: c.text, fontWeight: '700' as const, fontSize: font.body },
  resultBorder: { borderTopWidth: 1, borderTopColor: c.border },
  resultName: { fontSize: font.body, color: c.text, fontWeight: '600' as const },
  resultMeta: { fontSize: font.small, color: c.textMuted },
  resultKcal: { fontSize: font.body, color: c.text, fontWeight: '700' as const },
  resultUnit: { fontSize: font.caption, color: c.textMuted, marginRight: 4 },
  foodName: { fontSize: font.bodyLg, color: c.text, fontWeight: '800' as const },
  preview: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.lg, backgroundColor: c.surfaceAlt, borderRadius: radius.md, padding: space.md },
  previewKcal: { fontSize: 32, fontWeight: '800' as const, color: c.calories, letterSpacing: -0.5 },
  previewMacros: { flex: 1, gap: 6 },
  macro: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 },
  macroDot: { width: 8, height: 8, borderRadius: 4 },
  macroLabel: { flex: 1, color: c.textMuted, fontSize: font.small },
  macroValue: { color: c.text, fontSize: font.small, fontWeight: '700' as const },
  editToggle: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, alignSelf: 'flex-start' as const },
  editText: { color: c.primary, fontWeight: '700' as const, fontSize: font.small },
  grid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  cell: { flexBasis: '47%' as const, flexGrow: 1 },
});
