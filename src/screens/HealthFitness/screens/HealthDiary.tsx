import { useState, type ReactNode } from 'react';
import { Alert, Image, Platform, Pressable, Text, View, type ImageSourcePropType } from 'react-native';
import { Badge, Card, CountUp, Icon, IconBadge, IconButton, Notice, Row, Screen, type IconName } from '../components/HealthUI';
import { FadeIn } from '../components/HealthMotion';
import { useHealthNavigation } from '../hooks/healthNavigation';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import HealthCalendarStrip from '../components/HealthCalendarStrip';
import { estimateBurn, longDate } from '../engines/insights';
import { dayTotals } from '../engines/nutrition';
import type { MealLog, MealSlot } from '../types/healthTypes';
import { photoForFood } from '../engines/foods';
import { foodPhotos } from '../hooks/healthPhotos';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

const SLOTS: { slot: MealSlot; title: string; icon: IconName }[] = [
  { slot: 'breakfast', title: 'Breakfast', icon: 'cafe' },
  { slot: 'lunch', title: 'Lunch', icon: 'restaurant' },
  { slot: 'dinner', title: 'Dinner', icon: 'pizza' },
  { slot: 'snack', title: 'Snacks', icon: 'nutrition' },
];

function confirmDelete(label: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`Delete ${label}?`)) onYes();
    return;
  }
  Alert.alert('Delete entry', `Delete ${label}?`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onYes },
  ]);
}

export default function DiaryScreen() {
  const navigation = useHealthNavigation();
  const { data, store, today } = useHealth();
  const { formatWeight, tr } = useAppPreferences();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [day, setDay] = useState(today);
  const isToday = day === today;

  const meals = data.meals.filter((m) => m.date === day);
  const exercises = data.exercises.filter((e) => e.date === day);
  const sleep = data.sleep.find((x) => x.date === day);
  const weight = data.weights.find((x) => x.date === day);
  const totals = dayTotals(data.meals, day);
  const burned = estimateBurn(exercises);
  const unconfirmedOlder = data.meals.filter((m) => !m.confirmed && m.date !== day);

  const openMeal = (m: MealLog) => navigation.navigate('HealthLogMeal', { id: m.id });

  return (
    <Screen>
      {/* Day picker: Task-style week strip, expands to the month */}
      <HealthCalendarStrip
        value={day}
        today={today}
        onChange={setDay}
        hasData={(d) =>
          data.meals.some((m) => m.date === d) ||
          data.exercises.some((e) => e.date === d) ||
          data.sleep.some((x) => x.date === d)
        }
      />
      <Text style={[s.dateLine, { marginTop: -4 }]}>{longDate(day)}</Text>

      {/* Summary strip */}
      <Card>
        <Row style={{ justifyContent: 'space-around' }}>
          <Summary value={`${totals.kcal}`} label="kcal eaten" color={c.calories} />
          <View style={s.divider} />
          <Summary value={`${burned}`} label="kcal burned" color={c.exercise} />
          <View style={s.divider} />
          <Summary value={sleep ? `${sleep.hours} h` : '—'} label="sleep" color={c.sleep} />
        </Row>
      </Card>

      {!isToday ? <Notice level="info">You are viewing a past day. New entries are added to today.</Notice> : null}

      {unconfirmedOlder.length ? (
        <Notice level="warning">
          {unconfirmedOlder.length} meal(s) on other days still need confirming. Open that day to check them.
        </Notice>
      ) : null}

      {/* Sleep */}
      <Section key={`${day}-sleep`} index={0} title={tr("Sleep")} icon="moon" color={c.sleep} total={sleep ? `${sleep.hours} h` : undefined} onAdd={isToday ? () => navigation.navigate('HealthLogSleep') : undefined} addLabel={tr(sleep ? 'Edit' : 'Add')}>
        {sleep ? (
          <Entry
            title={`${sleep.hours} hours`}
            subtitle={`Quality ${sleep.quality}/5`}
            onDelete={() => confirmDelete('this sleep entry', () => store.remove('sleep', sleep.id))}
          />
        ) : (
          <Text style={s.empty}>{tr("No sleep logged")}</Text>
        )}
      </Section>

      {/* Weight */}
      <Section key={`${day}-weight`} index={1} title={tr("Weight")} icon="scale" color={c.info} total={weight ? formatWeight(weight.kg) : undefined} onAdd={isToday ? () => navigation.navigate('HealthLogWeight') : undefined} addLabel={tr(weight ? 'Edit' : 'Add')}>
        {weight ? (
          <Entry title={formatWeight(weight.kg)} subtitle={tr("Body weight")} onDelete={() => confirmDelete('this weight entry', () => store.remove('weights', weight.id))} />
        ) : (
          <Text style={s.empty}>{tr("No weight logged")}</Text>
        )}
      </Section>

      {/* Exercise */}
      <Section key={`${day}-exercise`} index={1} title={tr("Exercise")} icon="barbell" color={c.exercise} total={exercises.length ? `${burned} kcal` : undefined} onAdd={isToday ? () => navigation.navigate('HealthLogExercise') : undefined}>
        {exercises.length ? (
          exercises.map((e) => (
            <Entry
              key={e.id}
              title={e.type}
              subtitle={`${e.durationMin} min · ${e.intensity} · effort ${e.rpe}/10${e.note ? ` · ${e.note}` : ''}`}
              onDelete={() => confirmDelete(e.type, () => store.remove('exercises', e.id))}
            />
          ))
        ) : (
          <Text style={s.empty}>{tr("No workouts logged")}</Text>
        )}
      </Section>

      {/* Meals by slot */}
      {SLOTS.map(({ slot, title, icon }, slotIndex) => {
        const items = meals.filter((m) => m.slot === slot);
        const kcal = items.filter((m) => m.confirmed).reduce((a, m) => a + m.kcal, 0);
        return (
          <Section
            key={`${day}-${slot}`}
            index={slotIndex + 2}
            title={title}
            icon={icon}
            color={c.calories}
            total={items.length ? `${kcal} kcal` : undefined}
            onAdd={isToday ? () => navigation.navigate('HealthLogMeal', { slot }) : undefined}
            addLabel="Add food"
          >
            {items.length ? (
              items.map((m) => (
                <Entry
                  key={m.id}
                  title={m.foodName}
                  subtitle={`${m.servings} serving(s) · ${m.kcal} kcal · P ${Math.round(m.proteinG)} g`}
                  badge={m.confirmed ? undefined : 'TO CONFIRM'}
                  photo={m.photoUri ? { uri: m.photoUri } : foodPhotos[photoForFood(m.foodName)]}
                  onPress={() => openMeal(m)}
                  onDelete={() => confirmDelete(m.foodName, () => store.remove('meals', m.id))}
                />
              ))
            ) : (
              <Text style={s.empty}>Nothing logged</Text>
            )}
          </Section>
        );
      })}
    </Screen>
  );
}

function Summary({ value, label, color }: { value: string; label: string; color: string }) {
  const s = useStyles(styles);
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      {Number.isFinite(Number(value)) ? <CountUp value={Number(value)} style={[s.sumValue, { color }]} /> : <Text style={[s.sumValue, { color }]}>{value}</Text>}
      <Text style={s.sumLabel}>{label}</Text>
    </View>
  );
}

function Section({
  title,
  icon,
  color,
  total,
  onAdd,
  addLabel = 'Add',
  index = 0,
  children,
}: {
  title: string;
  icon: IconName;
  color: string;
  total?: string;
  onAdd?: () => void;
  addLabel?: string;
  index?: number;
  children: ReactNode;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <FadeIn index={index}>
    <Card style={{ gap: 0, paddingVertical: space.md }}>
      <Row style={{ marginBottom: 6 }}>
        <IconBadge name={icon} color={color} size={30} />
        <Text style={s.sectionTitle}>{title}</Text>
        <View style={{ flex: 1 }} />
        {total ? <Text style={s.sectionTotal}>{total}</Text> : null}
      </Row>
      {children}
      {onAdd ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${addLabel} to ${title}`} onPress={onAdd} style={s.add}>
          <Icon name="add" size={18} color={c.primary} />
          <Text style={s.addText}>{addLabel.toUpperCase()}</Text>
        </Pressable>
      ) : null}
    </Card>
    </FadeIn>
  );
}

function Entry({
  title,
  subtitle,
  badge,
  photo,
  onPress,
  onDelete,
}: {
  title: string;
  subtitle: string;
  badge?: string;
  photo?: ImageSourcePropType;
  onPress?: () => void;
  onDelete: () => void;
}) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <View style={s.entry}>
      {photo ? <Image source={photo} style={s.entryPhoto} accessibilityIgnoresInvertColors /> : null}
      <Pressable accessibilityRole={onPress ? 'button' : undefined} onPress={onPress} disabled={!onPress} style={{ flex: 1, gap: 2 }}>
        <Row gap={6}>
          <Text style={s.entryTitle} numberOfLines={1}>
            {title}
          </Text>
          {badge ? <Badge label={badge} color={c.warning} /> : null}
        </Row>
        <Text style={s.entrySub} numberOfLines={2}>
          {subtitle}
        </Text>
      </Pressable>
      <IconButton icon="trash-outline" label={`Delete ${title}`} onPress={onDelete} color={c.textMuted} size={18} />
    </View>
  );
}

const styles = ({ c }: Theme) => ({
  dateLine: { color: c.textMuted, fontSize: font.small, fontWeight: '600' as const, textAlign: 'center' as const },
  divider: { width: 1, alignSelf: 'stretch' as const, backgroundColor: c.border },
  sumValue: { fontSize: font.title, fontWeight: '800' as const },
  sumLabel: { color: c.textMuted, fontSize: font.caption },
  sectionTitle: { color: c.text, fontSize: font.bodyLg, fontWeight: '800' as const },
  sectionTotal: { color: c.textMuted, fontSize: font.small, fontWeight: '700' as const },
  entry: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.border },
  entryPhoto: { width: 44, height: 44, borderRadius: radius.md },
  entryTitle: { color: c.text, fontSize: font.body, fontWeight: '600' as const, flexShrink: 1 },
  entrySub: { color: c.textMuted, fontSize: font.small },
  empty: { color: c.textMuted, fontSize: font.small, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border },
  add: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
  addText: { color: c.primary, fontWeight: '800' as const, fontSize: font.small, letterSpacing: 0.5 },
});
