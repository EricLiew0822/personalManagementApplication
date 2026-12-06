import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { Chip, Icon, Notice, Row } from '../components/HealthUI';
import { PhotoCard } from '../components/HealthPhotoCard';
import { photos } from '../hooks/healthPhotos';
import { font, radius, space, useStyles, useTheme, type Theme } from '../hooks/healthTheme';
import { useHealth } from '../hooks/HealthProvider';
import { LinearGradient } from 'expo-linear-gradient';
import { FadeIn, Pulse, TypingDots } from '../components/HealthMotion';
import { buildCoachContext } from '../engines/recommend';
import { askCoach, coachIsOnline } from '../hooks/healthCoachService';
import { feelingFromMessage } from '../engines/offlineCoach';
import type { CoachMessage } from '../types/healthTypes';
import { timestamp } from '../engines/dates';
import { useFloatingTabBarSpace } from '../../../components/FloatingTabBar';

const SUGGESTIONS = [
  'What should I do today?',
  'How am I doing this week?',
  'What should I eat for dinner?',
  'How much protein do I need?',
  'Why is my readiness this score?',
  'Yesterday felt too hard',
  'I slept badly',
  'Can I take a rest day?',
  'What should I eat before training?',
];

export default function CoachScreen() {
  // Keep the composer above the floating glass tab bar
  const tabBarSpace = useFloatingTabBarSpace();
  const { data, recommendation, today, store } = useHealth();
  const { c } = useTheme();
  const s = useStyles(styles);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const next: CoachMessage[] = [...messages, { role: 'user', text: trimmed, at: timestamp() }];
    setMessages(next);
    setInput('');
    setBusy(true);
    setError('');
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    // "It felt too hard / too easy" in the chat is saved as feedback, which adjusts today's plan.
    const feeling = feelingFromMessage(trimmed);
    if (feeling) store.saveFeedback({ id: today, date: today, feeling, createdAt: timestamp() }).catch(() => undefined);
    try {
      const reply = await askCoach(buildCoachContext(data, recommendation), next, recommendation, data, today);
      setMessages([...next, { role: 'assistant', text: reply, at: timestamp() }]);
    } catch (e) {
      setError(`The coach could not reply: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  };

  const r = recommendation.readiness;
  const levelColor = { low: c.low, moderate: c.moderate, high: c.high }[r.level];

  return (
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView ref={scroll} style={s.flex} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {/* Coach intro card */}
        <View style={s.intro}>
          <PhotoCard source={photos.coach} height={160} style={{ borderRadius: 0 }} accessibilityLabel="Trainer coaching a woman lifting weights">
            <Row>
              <Pulse active={busy}>
                <LinearGradient colors={[c.heroPrimary, c.heroEasy]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarLg}>
                  <Icon name="sparkles" size={22} color="#fff" />
                </LinearGradient>
              </Pulse>
              <View style={{ flex: 1 }}>
                <Text style={[s.introName, { color: '#fff' }]}>Your coach</Text>
                <Text style={[s.introSub, { color: 'rgba(255,255,255,0.9)' }]}>
                  {coachIsOnline ? 'AI coach · uses your logged data' : 'Offline coach · rule-based replies'}
                </Text>
              </View>
              <View style={s.readyPill}>
                <View style={[s.readyDot, { backgroundColor: levelColor }]} />
                <Text style={s.readyText}>READINESS {r.score}</Text>
              </View>
            </Row>
          </PhotoCard>
          <View style={[s.planBox, { margin: space.md, marginTop: 0 }]}>
            <Text style={s.planKicker}>TODAY&apos;S PLAN</Text>
            <Text style={s.planTitle}>{recommendation.workout.title}</Text>
            <Text style={s.planText}>{recommendation.workout.detail}</Text>
            <Text style={s.planTip}>{recommendation.nutrition.tip}</Text>
          </View>
        </View>

        {messages.length === 0 ? (
          <View style={{ gap: space.sm }}>
            <Text style={s.prompt}>Tell me how a session felt, or ask me anything about training, food or sleep.</Text>
          </View>
        ) : null}

        {messages.map((m) =>
          m.role === 'assistant' ? (
            <FadeIn key={m.at}>
              <Row gap={8} style={{ alignItems: 'flex-end', maxWidth: '88%' }}>
                <LinearGradient colors={[c.heroPrimary, c.heroEasy]} style={s.avatar}>
                  <Icon name="sparkles" size={14} color="#fff" />
                </LinearGradient>
                <View style={[s.bubble, s.assistant]}>
                  <Text style={s.bubbleText}>{m.text}</Text>
                </View>
              </Row>
            </FadeIn>
          ) : (
            <FadeIn key={m.at} style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
              <View style={[s.bubble, s.user]}>
                <Text style={[s.bubbleText, { color: c.onPrimary }]}>{m.text}</Text>
              </View>
            </FadeIn>
          ),
        )}

        {busy ? (
          <Row gap={8}>
            <LinearGradient colors={[c.heroPrimary, c.heroEasy]} style={s.avatar}>
              <Icon name="sparkles" size={14} color="#fff" />
            </LinearGradient>
            <View style={[s.bubble, s.assistant, { paddingVertical: 12 }]}>
              <TypingDots color={c.primary} />
            </View>
          </Row>
        ) : null}
        {error ? <Notice level="warning">{error}</Notice> : null}
      </ScrollView>

      {/* Quick replies + input */}
      <View style={[s.composer, tabBarSpace ? { paddingBottom: tabBarSpace } : null]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          {SUGGESTIONS.map((q) => (
            <Chip key={q} label={q} onPress={busy ? undefined : () => send(q)} />
          ))}
        </ScrollView>
        <Row gap={8}>
          <TextInput
            accessibilityLabel="Message your coach"
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder="Message your coach"
            placeholderTextColor={c.textMuted}
            onSubmitEditing={() => send(input)}
            returnKeyType="send"
            editable={!busy}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            onPress={() => send(input)}
            disabled={busy || !input.trim()}
            style={[s.send, (busy || !input.trim()) && { opacity: 0.4 }]}
          >
            <Icon name="send" size={18} color={c.onPrimary} />
          </Pressable>
        </Row>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = ({ c }: Theme) => ({
  flex: { flex: 1, backgroundColor: c.bg },
  content: { padding: space.lg, gap: space.md },
  intro: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' as const, gap: space.md },
  // Readiness pill on the photo: dark background so the white text stays readable.
  readyPill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  readyDot: { width: 8, height: 8, borderRadius: 4 },
  readyText: { color: '#fff', fontSize: 11, fontWeight: '800' as const, letterSpacing: 0.5 },
  avatarLg: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center' as const, justifyContent: 'center' as const },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.primary, alignItems: 'center' as const, justifyContent: 'center' as const },
  introName: { color: c.text, fontSize: font.bodyLg, fontWeight: '800' as const },
  introSub: { color: c.textMuted, fontSize: font.small },
  planBox: { backgroundColor: c.primarySoft, borderRadius: radius.md, padding: space.md, gap: 4 },
  planKicker: { color: c.primary, fontSize: 11, fontWeight: '800' as const, letterSpacing: 1 },
  planTitle: { color: c.text, fontSize: font.bodyLg, fontWeight: '800' as const },
  planText: { color: c.text, fontSize: font.small + 1, lineHeight: 20 },
  planTip: { color: c.textMuted, fontSize: font.small, lineHeight: 19 },
  prompt: { color: c.textMuted, fontSize: font.small + 1, textAlign: 'center' as const, paddingHorizontal: space.lg },
  bubble: { borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10, flexShrink: 1 },
  user: { backgroundColor: c.primary, borderBottomRightRadius: 4 },
  assistant: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderBottomLeftRadius: 4 },
  bubbleText: { fontSize: font.body, lineHeight: 21, color: c.text },
  composer: { padding: space.md, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
  input: {
    flex: 1,
    backgroundColor: c.surfaceAlt,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: c.text,
  },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.primary, alignItems: 'center' as const, justifyContent: 'center' as const },
});
