import { useEffect } from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Icon, Notice, Row, Screen } from '../components/HealthUI';
import { VideoPlayer } from '../components/HealthVideoPlayer';
import { useHealthNavigation } from '../hooks/healthNavigation';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { embedUrl, thumbnailUrl, videoById, videoForPlan, VIDEOS, watchUrl } from '../engines/videos';
import type { HealthParamList } from '../types/healthNavigation';

export default function VideoScreen() {
  const navigation = useHealthNavigation();
  const route = useRoute<RouteProp<HealthParamList, 'HealthVideo'>>();
  const id = route.params?.id;
  const { recommendation, data } = useHealth();
  const s = useStyles(styles);
  const { c } = useTheme();
  const v = videoById(id);

  useEffect(() => {
    if (v) {
      navigation.setOptions({ title: v.category });
    }
  }, [navigation, v]);

  if (!v) {
    return (
      <Screen>
        <Notice level="warning">This video could not be found.</Notice>
        <Button label="Back to videos" onPress={() => navigation.replace('HealthWorkouts')} />
      </Screen>
    );
  }

  const r = recommendation.readiness;
  const planned = recommendation.workout.intensity;
  const tooHard = !v.kind && ((v.intensity === 'hard' && planned !== 'hard') || (v.intensity === 'moderate' && (planned === 'easy' || planned === 'rest')));
  const easier = tooHard ? videoForPlan(data.goals.goalType, planned) : null;
  const more = VIDEOS.filter((x) => x.category === v.category && x.id !== v.id).concat(VIDEOS.filter((x) => x.category !== v.category && x.intensity === v.intensity)).slice(0, 3);
  const intensityColor = v.intensity === 'hard' ? c.low : v.intensity === 'moderate' ? c.moderate : c.high;

  // A follow-along fills in the video's length; a technique guide only picks the activity.
  const logIt = () =>
    navigation.navigate(
      'HealthLogExercise',
      v.kind
        ? { type: v.logType }
        : { type: v.logType, duration: String(v.minutes), intensity: v.intensity, note: `Video: ${v.title} (${v.channel})` },
    );

  return (
    <Screen>
      <VideoPlayer key={v.id} src={embedUrl(v)} title={v.title} />

      <View style={{ gap: 4 }}>
        <Text style={s.title}>{v.title}</Text>
        <Text style={s.channel}>by {v.channel} on YouTube</Text>
      </View>
      <Row gap={6} style={{ flexWrap: 'wrap' }}>
        <Badge label={`${v.minutes} MIN`} color={c.primary} />
        {v.kind ? <Badge label="TECHNIQUE GUIDE" color={c.info} /> : <Badge label={v.intensity.toUpperCase()} color={intensityColor} />}
        <Badge label={v.category.toUpperCase()} color={c.info} />
        <Badge label={v.equipment === 'None' ? 'NO EQUIPMENT' : 'DUMBBELLS'} color={c.textMuted} />
      </Row>
      <Text style={s.about}>{v.about}</Text>

      {tooHard && easier ? (
        <Notice level="warning">
          Your readiness is {r.score}/100 and today&apos;s plan is {planned === 'rest' ? 'a rest day' : `${planned}`}. Take it easy, or try “{easier.title}” instead.
        </Notice>
      ) : null}

      <Button label={v.kind ? `Log a ${v.logType.toLowerCase()} session` : 'Log this workout'} icon="checkmark-circle" onPress={logIt} />
      <Button label="Open in YouTube" icon="logo-youtube" variant="secondary" onPress={() => Linking.openURL(watchUrl(v))} small />

      <Card title="MORE LIKE THIS" icon="play-circle">
        {more.map((m) => (
          <Pressable
            key={m.id}
            accessibilityRole="button"
            accessibilityLabel={`Play ${m.title}`}
            onPress={() => navigation.setParams({ id: m.id })}
            style={s.moreRow}
          >
            <Image source={{ uri: thumbnailUrl(m) }} style={s.moreThumb} accessibilityIgnoresInvertColors />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.moreTitle} numberOfLines={2}>
                {m.title}
              </Text>
              <Text style={s.moreMeta}>
                {m.minutes} min · {m.intensity} · {m.channel}
              </Text>
            </View>
            <Icon name="play-circle" size={26} color={c.primary} />
          </Pressable>
        ))}
      </Card>
      <Text style={s.credit}>Video by {v.channel}, embedded from YouTube. Stop if you feel pain, dizziness or chest discomfort.</Text>
    </Screen>
  );
}

const styles = ({ c }: Theme) => ({
  title: { color: c.text, fontSize: font.title, fontWeight: '800' as const, letterSpacing: -0.3 },
  channel: { color: c.textMuted, fontSize: font.small },
  about: { color: c.text, fontSize: font.body, lineHeight: 21 },
  moreRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border },
  moreThumb: { width: 96, aspectRatio: 16 / 9, borderRadius: radius.sm, backgroundColor: c.surfaceAlt },
  moreTitle: { color: c.text, fontSize: font.small, fontWeight: '700' as const },
  moreMeta: { color: c.textMuted, fontSize: font.caption },
  credit: { color: c.textMuted, fontSize: font.caption, textAlign: 'center' as const },
});
