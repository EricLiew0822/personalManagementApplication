import { useState } from 'react';
import { Text, View } from 'react-native';
import { useToast } from '../components/HealthToast';
import { useCloseScreen } from '../hooks/healthNavigation';
import { PhotoCard } from '../components/HealthPhotoCard';
import { goalPhotos } from '../hooks/healthPhotos';
import { Button, CountUp, Field, Notice, Row, Screen, Stepper } from '../components/HealthUI';
import { font, space, useStyles, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { timestamp } from '../engines/dates';
import { weightTrend } from '../engines/weight';
import { useAppPreferences } from '../../../provider/AppPreferencesProvider';

export default function LogWeight() {
  const { store, today, data } = useHealth();
  const { units, weightUnit, kgToDisplay, displayToKg, formatWeight } = useAppPreferences();
  const closeScreen = useCloseScreen();
  const toast = useToast();
  const s = useStyles(styles);
  const trend = weightTrend(data.weights, today, data.goals);
  const existing = data.weights.find((w) => w.date === today);
  const initialDisplay = kgToDisplay(existing?.kg ?? trend.latest ?? 65);
  const [displayVal, setDisplayVal] = useState(initialDisplay);
  const [text, setText] = useState(String(initialDisplay));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const minDisplay = units === 'imperial' ? 66 : 30;
  const maxDisplay = units === 'imperial' ? 551 : 250;

  const setBoth = (n: number) => {
    setDisplayVal(n);
    setText(String(n));
  };
  const onType = (t: string) => {
    setText(t);
    const n = Number(t.replace(',', '.'));
    if (Number.isFinite(n)) setDisplayVal(n);
  };

  const latestDisplay = trend.latest !== null ? kgToDisplay(trend.latest) : null;
  const diff = latestDisplay !== null && !existing ? Math.round((displayVal - latestDisplay) * 10) / 10 : null;
  const target = data.goals.targetWeightKg;

  const save = async () => {
    const kgValue = displayToKg(displayVal);
    if (!(kgValue >= 30 && kgValue <= 250)) {
      return setError(`Enter a weight between ${minDisplay} and ${maxDisplay} ${weightUnit}.`);
    }
    setSaving(true);
    try {
      await store.saveWeight({ id: today, date: today, kg: kgValue, createdAt: timestamp() });
      const shown = Math.round(displayVal * 10) / 10;
      toast(
        diff ? `${shown} ${weightUnit} saved · ${diff > 0 ? '+' : ''}${diff} ${weightUnit} since last time` : `${shown} ${weightUnit} saved`,
        'scale'
      );
      closeScreen();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  return (
    <Screen>
      {existing ? <Notice level="info">You already logged {formatWeight(existing.kg)} today. Saving will replace it.</Notice> : null}

      <PhotoCard source={goalPhotos.stay_healthy} height={190} strength="strong" accessibilityLabel="Healthy salad bowl">
        <View style={s.heroInner}>
          <Text style={s.kicker}>TODAY&apos;S WEIGHT</Text>
          <Row gap={6} style={{ alignItems: 'flex-end' }}>
            <CountUp value={Number.isFinite(displayVal) ? displayVal : 0} decimals={1} style={s.big} />
            <Text style={s.unit}>{weightUnit}</Text>
          </Row>
          {diff !== null && diff !== 0 ? (
            <Text style={s.note}>
              {diff > 0 ? '+' : ''}
              {diff} {weightUnit} since your last entry ({latestDisplay} {weightUnit})
            </Text>
          ) : null}
          {target ? <Text style={s.note}>Target {formatWeight(target)}</Text> : null}
        </View>
      </PhotoCard>

      <Stepper label="Weight" value={displayVal} onChange={setBoth} step={0.1} min={minDisplay} max={maxDisplay} unit={weightUnit} format={(n) => n.toFixed(1)} />
      <Field label="Or type it" suffix={weightUnit} keyboardType="decimal-pad" value={text} onChangeText={onType} />
      <Text style={s.hint}>
        Weigh yourself at the same time of day, e.g. in the morning before breakfast. Daily weight goes up and down by about {units === 'imperial' ? '2 lb' : '1 kg'}; the weekly trend is what matters.
      </Text>

      {error ? <Notice level="warning">{error}</Notice> : null}
      <Button label={saving ? 'Saving…' : 'Save weight'} icon="checkmark-circle" onPress={save} disabled={saving} />
    </Screen>
  );
}

const styles = ({ c }: Theme) => ({
  heroInner: { gap: 2, paddingVertical: space.xs },
  kicker: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800' as const, letterSpacing: 1 },
  big: { color: '#fff', fontSize: 56, fontWeight: '800' as const, letterSpacing: -1 },
  unit: { color: 'rgba(255,255,255,0.9)', fontSize: font.bodyLg, fontWeight: '700' as const, marginBottom: 12 },
  note: { color: 'rgba(255,255,255,0.9)', fontSize: font.small },
  hint: { color: c.textMuted, fontSize: font.caption },
});
