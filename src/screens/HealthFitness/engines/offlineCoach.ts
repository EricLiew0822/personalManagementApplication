// Rule-based coach used when no AI coach server is configured. Each topic is a
// keyword rule; replies are built from the user's own logged data and today's
// recommendation, so they stay personal without any AI service. Pure functions,
// so every topic can be unit tested.

import type { Feeling, HealthData, Intensity } from '../types/healthTypes';
import type { DailyRecommendation } from './recommend';
import { dayTotals } from './nutrition';
import { lastNDays } from './dates';
import { FOODS } from './foods';
import { loggingStreak } from './insights';
import { weightSummary, weightTrend } from './weight';

type Ctx = { m: string; rec: DailyRecommendation; data: HealthData; today: string };
type Topic = { id: string; match: RegExp; reply: (c: Ctx) => string[]; /** Skip plan warnings after this reply. */ calm?: boolean };

const short = (name: string) => name.split(' (')[0];
const round = (n: number) => Math.round(n);

/** High-protein foods from the list that fit in the calories left today. */
function proteinIdeas(kcalLeft: number, n = 3, wholeFoodOnly = false): string {
  const fit = FOODS.filter((f) => f.proteinG >= 10 && (kcalLeft <= 0 || f.kcal <= Math.max(kcalLeft, 150)))
    .filter((f) => !wholeFoodOnly || f.photo !== 'shake')
    .sort((a, b) => b.proteinG / b.kcal - a.proteinG / a.kcal)
    .slice(0, n)
    .map((f) => `${short(f.name).toLowerCase()} (${round(f.proteinG)} g protein, ${f.kcal} kcal)`);
  return fit.join(', ');
}

function weekSummary({ data, today, rec }: Ctx) {
  const days = lastNDays(today, 7);
  const sleep = data.sleep.filter((s) => days.includes(s.date));
  const avgSleep = sleep.length ? sleep.reduce((a, s) => a + s.hours, 0) / sleep.length : 0;
  const ate = days.slice(0, -1).map((d) => dayTotals(data.meals, d).kcal).filter((k) => k > 0);
  const avgKcal = ate.length ? ate.reduce((a, b) => a + b, 0) / ate.length : 0;
  return { workouts: rec.workoutsThisWeek, avgSleep, sleepNights: sleep.length, avgKcal, streak: loggingStreak(data, today) };
}

const intensityWord: Record<Intensity | 'rest', string> = { hard: 'a hard', moderate: 'a moderate', easy: 'an easy', rest: 'a rest' };

// Order matters: the first matching topic answers. Safety comes first.
const TOPICS: Topic[] = [
  {
    id: 'medical',
    match: /(chest pain|dizz|faint|injur|sprain|sharp pain|can'?t breathe|breathless|fever|sick|demam|pening)/,
    calm: true,
    reply: () => [
      'I am a fitness coach, not a doctor, so please take this seriously.',
      'Stop training today. If you have chest pain, trouble breathing or feel faint, get medical help straight away.',
      'For an injury or sharp pain, rest it and see a doctor or physiotherapist before training that area again.',
    ],
  },
  {
    id: 'greeting',
    match: /^(hi|hello|hey|hai|helo|yo|good (morning|afternoon|evening))\b[\s!.?]*$/,
    reply: ({ rec }) => [
      `Hi! Your readiness today is ${rec.readiness.score}/100, so I suggest ${intensityWord[rec.workout.intensity]} day: ${rec.workout.title.toLowerCase()}.`,
      'Ask me about today\'s plan, food, protein, sleep or how your week is going.',
    ],
  },
  {
    id: 'thanks',
    match: /(thank|thx|tq|terima kasih|appreciate)/,
    calm: true,
    reply: () => ['You are welcome! Log your workout and meals afterwards and I will adjust tomorrow\'s plan.'],
  },
  {
    id: 'ease_off',
    match: /(too hard|too much|tired|exhaust|sore|pain|ache|penat|sakit|letih|no energy|drained)/,
    calm: true,
    reply: ({ rec }) => [
      'Thanks for telling me. I have saved this, so today\'s plan on the Today tab steps down one level.',
      rec.workout.intensity === 'hard' || rec.workout.intensity === 'moderate'
        ? 'Swap today for an easy 20–30 min walk or mobility session and log it with a low RPE (2–3).'
        : 'Keep today easy or take a full rest day.',
      'Log how each session felt (RPE). Hard sessions lower tomorrow\'s readiness, so the plan eases off for you.',
      'If pain is sharp or lasts more than a few days, check with a doctor or physiotherapist.',
    ],
  },
  {
    id: 'too_easy',
    match: /(too easy|harder|push more|more intense|bored|not enough)/,
    reply: ({ rec }) => [
      rec.readiness.level === 'low'
        ? `Your readiness is low today (${rec.readiness.score}/100), so I would still keep it light. Try harder when your sleep improves.`
        : `Your readiness is ${rec.readiness.score}/100, so you can add a little: 5–10 more minutes, or one extra set per exercise.`,
      'I have saved this: if you are recovered, today\'s plan on the Today tab steps up one level.',
      'Increase one thing at a time (time, weight or speed) by about 10% a week, and log the RPE so I can track it.',
    ],
  },
  {
    id: 'readiness',
    match: /(readiness|score|why .*(easy|hard|rest|moderate)|recovered|recovery score)/,
    reply: ({ rec }) => {
      const r = rec.readiness;
      return [
        `Your readiness is ${r.score}/100 (${r.level}). Sleep score ${r.sleepScore}/100, recovery score ${r.loadScore}/100.`,
        r.reasons.length ? `Why: ${r.reasons.join(' ')}` : 'Nothing is holding it back today.',
        r.hasSleepData ? '' : 'Log last night\'s sleep so the score is more accurate.',
      ];
    },
  },
  {
    id: 'rest_day',
    match: /(rest day|day off|skip (today|training|gym)|can i rest|cuti)/,
    reply: ({ rec, data }) => {
      const left = data.goals.workoutsPerWeek - rec.workoutsThisWeek;
      return [
        rec.workout.intensity === 'rest' || rec.workout.intensity === 'easy'
          ? 'Yes, a rest day is a good idea today. Your body adapts while it recovers.'
          : left <= 0
            ? `You have already done ${rec.workoutsThisWeek} workouts this week, so a rest day is fine.`
            : `You can, but you still have ${left} workout(s) to reach your weekly goal. A short easy session also counts.`,
        'On rest days, a gentle walk and stretching help you recover faster than staying still.',
      ];
    },
  },
  {
    id: 'pre_workout',
    match: /(before (training|workout|gym|exercise|run)|pre.?workout|eat first)/,
    reply: ({ rec }) => [
      'Eat a meal with carbs and some protein 2–3 hours before, or a small snack 30–60 minutes before.',
      'Good snacks: a banana, wholemeal bread, oats, or Greek yoghurt. Avoid heavy, oily food like char kuey teow right before training.',
      rec.workout.intensity === 'hard' ? 'Today is a hard session, so do not train on an empty stomach.' : '',
    ],
  },
  {
    id: 'post_workout',
    match: /(after (training|workout|gym|exercise|run)|post.?workout|recovery meal)/,
    reply: ({ rec }) => [
      'Within a few hours after training, have protein plus carbs to refuel: for example chicken rice, steamed fish with rice, or a protein shake and a banana.',
      `You have about ${round(Math.max(0, rec.nutrition.remainingProteinG))} g of protein left for today.`,
    ],
  },
  {
    id: 'protein',
    match: /(protein|protin)/,
    reply: ({ rec, data }) => {
      const left = round(rec.nutrition.remainingProteinG);
      return [
        `Your goal is ${data.goals.dailyProteinG} g a day. So far today you have ${round(rec.nutrition.totals.proteinG)} g from confirmed meals.`,
        left > 0 ? `About ${left} g to go. Good options that fit: ${proteinIdeas(rec.nutrition.remainingKcal)}.` : 'You have reached your protein goal for today. Nice work!',
        'Spreading protein over 3–4 meals works better than one big serving.',
      ];
    },
  },
  {
    id: 'calories',
    match: /(calorie|kcal|how much (have i|did i) eat|eaten|intake|kalori)/,
    reply: ({ rec, data }) => {
      const t = rec.nutrition.totals;
      const left = round(rec.nutrition.remainingKcal);
      return [
        `Today you have eaten ${round(t.kcal)} of ${data.goals.dailyKcal} kcal from ${t.confirmedMeals} confirmed item(s).`,
        left > 0 ? `${left} kcal left for today.` : `You are ${-left} kcal over your goal today. That is fine once in a while; keep tomorrow on target.`,
        t.unconfirmedMeals ? `${t.unconfirmedMeals} meal(s) still need confirming before they count.` : '',
      ];
    },
  },
  {
    id: 'what_to_eat',
    match: /(what (should|can) i eat|what to eat|lunch|dinner|breakfast|snack|hungry|lapar|makan apa|food idea|meal idea)/,
    reply: ({ rec }) => {
      const left = round(rec.nutrition.remainingKcal);
      return [
        left > 0 ? `You have about ${left} kcal and ${round(Math.max(0, rec.nutrition.remainingProteinG))} g protein left today.` : 'You have used today\'s calories, so pick something light like vegetables, fish or tofu.',
        `High-protein picks that fit: ${proteinIdeas(left, 3, true)}.`,
        'Add a cup of vegetables and choose rice or bread for energy if you are training today.',
      ];
    },
  },
  {
    id: 'lose_weight',
    match: /(lose weight|weight loss|fat loss|slim|kurus|burn fat|diet)/,
    reply: ({ data }) => [
      `For weight loss, a small daily deficit works best. Your goal is ${data.goals.dailyKcal} kcal a day; aim to stay within 10% of it most days.`,
      'Keep protein high so you keep muscle, fill half your plate with vegetables, and watch sweet drinks like teh tarik and Milo.',
      'Mix 2–3 cardio sessions with 2 strength sessions a week, and sleep 7–9 hours, because poor sleep raises hunger.',
    ],
  },
  {
    id: 'build_muscle',
    match: /(build muscle|gain muscle|bulk|get bigger|muscle|strength|stronger|otot)/,
    reply: ({ data }) => [
      `To build muscle, train each muscle group about twice a week and add a little weight or reps over time. Your protein goal is ${data.goals.dailyProteinG} g a day.`,
      'Stop most sets 1–3 reps before failure, rest 1–3 minutes between sets, and eat slightly above your maintenance calories.',
      'Muscle grows while you rest, so sleep matters as much as the gym.',
    ],
  },
  {
    id: 'weight',
    match: /(weight|weigh|berat|bmi|\bkg\b)/,
    reply: ({ data, today }) => [
      weightSummary(weightTrend(data.weights, today, data.goals), data.goals.goalType),
      'Weigh yourself at the same time of day, 1–2 times a week. Daily weight moves up and down by about 1 kg, so watch the weekly trend on the Progress tab.',
    ],
  },
  {
    id: 'slept_badly',
    match: /(slept (badly|bad|poorly|late)|bad sleep|couldn'?t sleep|insomnia|no sleep|kurang tidur|tak boleh tidur)/,
    calm: true,
    reply: ({ rec }) => [
      'Sorry to hear that. After a bad night, keep training easy: a walk, light cycling or mobility. Avoid maximum efforts.',
      rec.readiness.hasSleepData ? `Your sleep score today is ${rec.readiness.sleepScore}/100, and I have already lowered today's plan to match.` : 'Log last night\'s sleep so I can lower today\'s plan to match.',
      'Tonight: no caffeine after 3 pm, dim screens an hour before bed, and try to sleep at your usual time.',
    ],
  },
  {
    id: 'sleep',
    match: /(sleep|tidur|bed ?time|nap|insomnia)/,
    reply: (c) => {
      const lastNight = c.data.sleep.find((s) => s.date === c.today);
      const w = weekSummary(c);
      return [
        lastNight ? `Last night you slept ${lastNight.hours} h (quality ${lastNight.quality}/5). Your target is ${c.data.goals.sleepHours} h.` : 'You have not logged last night\'s sleep yet. Log it and it counts towards today\'s readiness.',
        w.sleepNights ? `Your 7-day average is ${w.avgSleep.toFixed(1)} h.` : '',
        'For better sleep: a regular bedtime, a cool dark room, and no big meals or caffeine late in the day.',
      ];
    },
  },
  {
    id: 'water',
    match: /(water|drink|hydrat|\bair\b|thirst|dehydrat)/,
    reply: () => [
      'Aim for about 2–3 litres of water a day, more on hot days and when you sweat a lot.',
      'Drink a glass before training and sip during it. Pale yellow urine is a good sign you are drinking enough.',
      'Plain water or kopi O kosong is better than sweet drinks if you are watching calories.',
    ],
  },
  {
    id: 'progress',
    match: /(progress|how am i doing|this week|on track|my week|summary|report|streak)/,
    reply: (c) => {
      const w = weekSummary(c);
      const g = c.data.goals;
      return [
        `This week: ${w.workouts} of ${g.workoutsPerWeek} workouts done.`,
        w.sleepNights ? `Average sleep ${w.avgSleep.toFixed(1)} h (target ${g.sleepHours} h).` : 'No sleep logged this week yet.',
        w.avgKcal ? `Average intake ${round(w.avgKcal)} kcal a day before today (target ${g.dailyKcal}).` : 'No meals logged on earlier days yet.',
        w.streak ? `You have logged ${w.streak} day(s) in a row. Keep it going!` : 'Log something today to start a streak.',
        'See the Progress tab for the full charts.',
      ];
    },
  },
  {
    id: 'motivation',
    match: /(motivat|lazy|malas|don'?t feel like|give up|can'?t be bothered|demotivat)/,
    reply: ({ rec }) => [
      'That happens to everyone. Make it small: put on your shoes and do just 10 minutes. Most days you will keep going once you start.',
      rec.workoutsThisWeek ? `You have already done ${rec.workoutsThisWeek} workout(s) this week, so you are building the habit.` : 'One short session today is enough to start the week.',
      'Training with a friend or at a fixed time each day also makes it easier.',
    ],
  },
  {
    id: 'warm_up',
    match: /(warm.?up|stretch|cool.?down|mobility|flexib)/,
    reply: () => [
      'Warm up for 5–10 minutes: easy cardio, then moves like leg swings, arm circles and bodyweight squats.',
      'Save longer, held stretches (20–30 seconds each) for after training, when your muscles are warm.',
    ],
  },
  {
    id: 'help',
    match: /(help|what can you|who are you|how (do|does) (this|you) work|bantu)/,
    calm: true,
    reply: () => [
      'I am your offline coach. I use your logged sleep, workouts and meals.',
      'Try: "What should I do today?", "Why is my readiness low?", "How much protein do I need?", "What should I eat for dinner?", "How am I doing this week?", "I slept badly", "Can I take a rest day?" or "Tips to lose weight".',
    ],
  },
  {
    id: 'today',
    match: /(today|workout|train|exercise|plan|what should i do|gym|run|senaman)/,
    reply: ({ rec }) => [`Today: ${rec.workout.title}. ${rec.workout.detail}`, rec.nutrition.tip],
  },
];

/**
 * Feedback about a workout hidden in a chat message ("yesterday felt too hard"),
 * saved so it changes today's plan. Pain or illness is not treated as feedback.
 */
export function feelingFromMessage(message: string): Feeling | null {
  const topic = offlineTopic(message);
  if (topic === 'ease_off') return 'too_hard';
  if (topic === 'too_easy') return 'too_easy';
  return null;
}

/** The topic a message is answered with ('fallback' if none match). Exported for tests. */
export function offlineTopic(message: string): string {
  const m = message.toLowerCase().trim();
  return TOPICS.find((t) => t.match.test(m))?.id ?? 'fallback';
}

export function offlineReply(message: string, rec: DailyRecommendation, data: HealthData, today: string): string {
  const m = message.toLowerCase().trim();
  const topic = TOPICS.find((t) => t.match.test(m));
  const parts = topic
    ? topic.reply({ m, rec, data, today })
    : [
        'I am not sure I understood that, but here is today\'s plan.',
        `Today: ${rec.workout.title}. ${rec.workout.detail}`,
        'You can ask me about food, protein, sleep, rest days, or how your week is going.',
      ];
  // Warnings are about the planned workout; skip them when the user is being told to ease off.
  if (!topic?.calm) rec.flags.filter((f) => f.level === 'warning').forEach((f) => parts.push(f.message));
  parts.push('(Offline coach: connect the coach server for full AI replies.)');
  return parts.filter(Boolean).join(' ');
}
