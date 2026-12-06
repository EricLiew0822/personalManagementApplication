import { useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { Chip, Icon, Screen } from '../components/HealthUI';
import { FadeIn, PressableScale } from '../components/HealthMotion';
import { PhotoCard } from '../components/HealthPhotoCard';
import { useHealthNavigation } from '../hooks/healthNavigation';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { CATEGORIES, thumbnailUrl, videoForPlan, videosForGoal, type VideoCategory, type WorkoutVideo } from '../engines/videos';

const INTENSITY_LABEL = { easy: 'EASY', moderate: 'MODERATE', hard: 'HARD' } as const;

/** Guided workout videos, styled like a streaming fitness library. */
export default function WorkoutsScreen() {
  const navigation = useHealthNavigation();
  const { data, recommendation } = useHealth();
  const s = useStyles(styles);
  const { c } = useTheme();
  const [category, setCategory] = useState<VideoCategory | null>(null);
  const goal = data.goals.goalType;
  const featured = videoForPlan(goal, recommendation.workout.intensity);
  const list = videosForGoal(goal, category ?? undefined);
  const open = (v: WorkoutVideo) => navigation.navigate('HealthVideo', { id: v.id });

  return (
    <Screen>
      {/* Featured: matches today's plan */}
      <FadeIn index={0}>
        <PressableScale accessibilityRole="button" accessibilityLabel={`Play ${featured.title}, picked for today`} onPress={() => open(featured)} haptic>
          <PhotoCard source={{ uri: thumbnailUrl(featured) }} height={220} strength="strong">
            <View style={s.playBig}>
              <Icon name="play" size={28} color="#fff" />
            </View>
            <Text style={s.kicker}>FOR YOU TODAY · {recommendation.workout.title.toUpperCase()}</Text>
            <Text style={s.featuredTitle}>{featured.title}</Text>
            <Text style={s.featuredMeta}>
              {featured.minutes} min · {featured.category} · {featured.equipment === 'None' ? 'No equipment' : featured.equipment} · {featured.channel}
            </Text>
          </PhotoCard>
        </PressableScale>
      </FadeIn>

      {/* Filters */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        <Chip label="All" selected={category === null} onPress={() => setCategory(null)} />
        {CATEGORIES.map((k) => (
          <Chip key={k} label={k} selected={category === k} onPress={() => setCategory(category === k ? null : k)} />
        ))}
      </ScrollView>

      {/* Grid */}
      <View style={s.grid}>
        {list.map((v, i) => (
          <FadeIn key={`${category}-${v.id}`} index={i + 1} style={s.cell}>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Play ${v.title}, ${v.minutes} minutes, ${v.channel}`} onPress={() => open(v)} haptic>
              <View>
                <Image source={{ uri: thumbnailUrl(v) }} style={s.thumb} accessibilityIgnoresInvertColors />
                <View style={s.duration}>
                  <Text style={s.durationText}>{v.minutes} MIN</Text>
                </View>
                <View style={[s.intensity, { backgroundColor: v.kind ? c.info : v.intensity === 'hard' ? c.low : v.intensity === 'moderate' ? c.moderate : c.high }]}>
                  <Text style={s.intensityText}>{v.kind ? 'GUIDE' : INTENSITY_LABEL[v.intensity]}</Text>
                </View>
                <View style={s.playSmall}>
                  <Icon name="play" size={16} color="#fff" />
                </View>
              </View>
              <Text style={s.cardTitle} numberOfLines={2}>
                {v.title}
              </Text>
              <Text style={s.cardMeta} numberOfLines={1}>
                {v.category} · {v.channel}
              </Text>
            </PressableScale>
          </FadeIn>
        ))}
      </View>

      <Text style={s.credit}>
        Videos are free YouTube workouts, shown with each channel&apos;s permission to embed. All credit goes to the creators. Stop if anything hurts.
      </Text>
    </Screen>
  );
}

const styles = ({ c }: Theme) => ({
  kicker: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800' as const, letterSpacing: 1 },
  featuredTitle: { color: '#fff', fontSize: 22, fontWeight: '800' as const, letterSpacing: -0.3 },
  featuredMeta: { color: 'rgba(255,255,255,0.9)', fontSize: font.small },
  playBig: {
    position: 'absolute' as const,
    top: space.lg,
    right: space.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  grid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.md },
  cell: { width: '47%' as const, flexGrow: 1 },
  thumb: { width: '100%' as const, aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  duration: { position: 'absolute' as const, right: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  durationText: { color: '#fff', fontSize: 10, fontWeight: '800' as const },
  intensity: { position: 'absolute' as const, left: 6, top: 6, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  intensityText: { color: '#fff', fontSize: 9, fontWeight: '800' as const, letterSpacing: 0.4 },
  playSmall: {
    position: 'absolute' as const,
    left: 6,
    bottom: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cardTitle: { color: c.text, fontSize: font.small, fontWeight: '700' as const, marginTop: 6 },
  cardMeta: { color: c.textMuted, fontSize: font.caption },
  credit: { color: c.textMuted, fontSize: font.caption, textAlign: 'center' as const, marginTop: space.sm },
});
