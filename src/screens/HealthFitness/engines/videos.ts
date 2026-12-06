// Guided workout videos. Each one is a free, public follow-along video on
// YouTube that the channel allows other apps to embed. The app only links to
// and embeds them (it does not copy or host them); credit goes to each channel.
// IDs were checked with YouTube's oEmbed endpoint on 2 Dec 2026. Every activity on
// the Log workout form has at least one video (checked by a unit test).

import type { GoalType, Intensity } from '../types/healthTypes';

export type VideoCategory =
  | 'HIIT'
  | 'Strength'
  | 'Core'
  | 'Running'
  | 'Walking'
  | 'Cycling'
  | 'Swimming'
  | 'Sport'
  | 'Yoga'
  | 'Stretch'
  | 'Warm-up';

export interface WorkoutVideo {
  id: string;
  youtubeId: string;
  title: string;
  channel: string;
  minutes: number;
  category: VideoCategory;
  intensity: Intensity;
  equipment: 'None' | 'Dumbbells';
  /** Matching "type" for the Log workout form. */
  logType: string;
  /** Main goals this video suits best. */
  goals: GoalType[];
  about: string;
  /** 'guide' = a short technique lesson to watch, not a session to follow along. */
  kind?: 'guide';
}

export const VIDEOS: WorkoutVideo[] = [
  {
    id: 'hiit-standing-20', youtubeId: 'HhdYlniTjvg', title: '20 Min Full Body HIIT (All Standing)', channel: 'MadFit',
    minutes: 20, category: 'HIIT', intensity: 'hard', equipment: 'None', logType: 'HIIT', goals: ['lose_weight', 'improve_fitness'],
    about: 'No-repeat cardio intervals, all standing, so it is easy on the floor and neighbours. Expect to get breathless.',
  },
  {
    id: 'hiit-fatburn-20', youtubeId: '-hSma-BRzoo', title: '20 Min Fat Burning HIIT', channel: 'Oliver Sjostrom',
    minutes: 20, category: 'HIIT', intensity: 'hard', equipment: 'None', logType: 'HIIT', goals: ['lose_weight', 'improve_fitness'],
    about: 'Full-body cardio intervals with no equipment and no repeats. Take the low-impact options if your knees need it.',
  },
  {
    id: 'strength-db-30', youtubeId: 'AjAVhtQ2vok', title: '30 Min Full Body Dumbbell Strength', channel: 'Juice & Toya',
    minutes: 33, category: 'Strength', intensity: 'hard', equipment: 'Dumbbells', logType: 'Weights', goals: ['build_muscle'],
    about: 'Upper and lower body strength with a pair of dumbbells. Pick a weight you can lift for the full set with good form.',
  },
  {
    id: 'strength-beginner-20', youtubeId: '7GkMHPe_OXw', title: '20 Min Full Body for Beginners', channel: 'Tone and Tighten',
    minutes: 22, category: 'Strength', intensity: 'moderate', equipment: 'None', logType: 'Weights', goals: ['build_muscle', 'stay_healthy', 'improve_fitness'],
    about: 'Bodyweight strength moves explained step by step. A good first strength session or a lighter day.',
  },
  {
    id: 'legs-20', youtubeId: 'X0xt0fYTZv8', title: '20 Min Lower Body (No Equipment)', channel: 'TIFF x DAN',
    minutes: 21, category: 'Strength', intensity: 'moderate', equipment: 'None', logType: 'Weights', goals: ['build_muscle', 'lose_weight'],
    about: 'Squats, lunges and glute work for legs and hips. No equipment needed.',
  },
  {
    id: 'abs-10', youtubeId: 'AnYl6Nk9GOA', title: '10 Min Ab Workout', channel: 'Pamela Reif',
    minutes: 10, category: 'Core', intensity: 'moderate', equipment: 'None', logType: 'Weights', goals: ['build_muscle', 'improve_fitness'],
    about: 'A short, intense core routine on the mat. Add it after a run or strength session.',
  },
  {
    id: 'abs-beginner-10', youtubeId: '1f8yoFFdkcY', title: '10 Min Beginner Ab Workout', channel: 'Pamela Reif',
    minutes: 10, category: 'Core', intensity: 'easy', equipment: 'None', logType: 'Weights', goals: ['stay_healthy', 'lose_weight'],
    about: 'An easier core routine with simpler moves. Good for beginners or a light day.',
  },
  {
    id: 'walk-30', youtubeId: 'enYITYwvPAQ', title: 'Fast Walking in 30 Minutes', channel: 'Walk at Home',
    minutes: 31, category: 'Walking', intensity: 'moderate', equipment: 'None', logType: 'Walking', goals: ['lose_weight', 'stay_healthy'],
    about: 'Low-impact indoor walking cardio. Easy on the joints and you can do it in a small room.',
  },
  {
    id: 'power-walk-30', youtubeId: 'm3v3PN5bvZo', title: '30 Min Power Walking', channel: 'Walk at Home',
    minutes: 30, category: 'Walking', intensity: 'easy', equipment: 'None', logType: 'Walking', goals: ['stay_healthy', 'lose_weight'],
    about: 'A steady indoor walk that keeps you moving without getting out of breath. Great for a recovery day.',
  },
  {
    id: 'yoga-beginner-20', youtubeId: 'vNyJuQuuMC8', title: '20 Min Yoga for Beginners', channel: 'Yoga With Adriene',
    minutes: 22, category: 'Yoga', intensity: 'easy', equipment: 'None', logType: 'Yoga', goals: ['stay_healthy', 'improve_fitness'],
    about: 'A gentle introduction to the basic yoga poses and breathing. Good for rest days and stress.',
  },
  {
    id: 'stretch-15', youtubeId: 'g_tea8ZNk5A', title: '15 Min Full Body Stretch', channel: 'Mady Morrison',
    minutes: 17, category: 'Stretch', intensity: 'easy', equipment: 'None', logType: 'Yoga', goals: ['stay_healthy', 'build_muscle', 'improve_fitness', 'lose_weight'],
    about: 'A calm daily stretch for flexibility and mobility. Use it on rest days or after training.',
  },
  {
    id: 'warmup-10', youtubeId: 'awBQVJ39sKM', title: '10 Min Warm Up', channel: 'MadFit',
    minutes: 12, category: 'Warm-up', intensity: 'easy', equipment: 'None', logType: 'Walking', goals: ['lose_weight', 'build_muscle', 'improve_fitness', 'stay_healthy'],
    about: 'Do this before any harder workout to get your heart rate up and joints moving.',
  },

  // Running
  {
    id: 'run-indoor-35', youtubeId: 'solO3M9L4ds', title: '35 Min Indoor Running (Run in Place)', channel: 'BurpeeGirl',
    minutes: 34, category: 'Running', intensity: 'moderate', equipment: 'None', logType: 'Running', goals: ['lose_weight', 'improve_fitness'],
    about: 'Jog in place at home with simple running drills. Handy on rainy or hazy days when you cannot run outside.',
  },
  {
    id: 'run-treadmill-intervals-30', youtubeId: 'y7hsErPYeAo', title: '30 Min Beginner Run Intervals (Treadmill)', channel: 'IBX Running',
    minutes: 30, category: 'Running', intensity: 'hard', equipment: 'None', logType: 'Running', goals: ['improve_fitness', 'lose_weight'],
    about: 'Follow-along treadmill intervals: short faster runs with easy recoveries. Use it outdoors too by running to the coach\'s cues.',
  },
  {
    id: 'run-form-guide', youtubeId: '_kGESn8ArrU', title: 'How to Run Properly (Running Form)', channel: 'Global Triathlon Network',
    minutes: 10, category: 'Running', intensity: 'easy', equipment: 'None', logType: 'Running', goals: ['improve_fitness', 'lose_weight', 'stay_healthy'], kind: 'guide',
    about: 'Posture, arm swing, cadence and foot strike explained. Watch it once before your next run to run easier and avoid injury.',
  },

  // Cycling
  {
    id: 'cycle-beginner-20', youtubeId: 'YKCy0HlH55M', title: '20 Min Cycling Workout for Beginners', channel: 'Kaleigh Cohen Cycling',
    minutes: 22, category: 'Cycling', intensity: 'easy', equipment: 'None', logType: 'Cycling', goals: ['stay_healthy', 'lose_weight', 'improve_fitness'],
    about: 'An easy indoor ride on a stationary or spin bike, with the instructor guiding speed and resistance.',
  },
  {
    id: 'cycle-hiit-30', youtubeId: 'ZiGE3-L4vyg', title: '30 Min HIIT Indoor Cycling', channel: 'Global Cycling Network',
    minutes: 30, category: 'Cycling', intensity: 'hard', equipment: 'None', logType: 'Cycling', goals: ['improve_fitness', 'lose_weight'],
    about: 'Hard intervals on an indoor bike or trainer with on-screen timing. Warm up well first.',
  },

  // Swimming (technique guides: watch before going to the pool)
  {
    id: 'swim-learn-freestyle', youtubeId: '6_vXycbD2TM', title: 'Learn to Swim Freestyle, Step by Step', channel: 'Global Triathlon Network',
    minutes: 6, category: 'Swimming', intensity: 'easy', equipment: 'None', logType: 'Swimming', goals: ['stay_healthy', 'improve_fitness', 'lose_weight'], kind: 'guide',
    about: 'A simple step-by-step guide to front crawl for beginners. Watch it before your pool session.',
  },
  {
    id: 'swim-breathing', youtubeId: 'OdCtZLFZmxQ', title: 'How to Breathe When Swimming', channel: 'Global Triathlon Network',
    minutes: 4, category: 'Swimming', intensity: 'easy', equipment: 'None', logType: 'Swimming', goals: ['stay_healthy', 'improve_fitness'], kind: 'guide',
    about: 'Breathing is the hardest part for new swimmers. These drills help you breathe out under water and turn to breathe in.',
  },
  {
    id: 'swim-freestyle-technique', youtubeId: 'AQy_c30lNjI', title: 'Freestyle Technique for Front Crawl', channel: 'Global Triathlon Network',
    minutes: 7, category: 'Swimming', intensity: 'moderate', equipment: 'None', logType: 'Swimming', goals: ['improve_fitness', 'lose_weight'], kind: 'guide',
    about: 'Body position, catch and kick explained, for swimmers who can already do a few lengths.',
  },

  // Sport
  {
    id: 'badminton-footwork-15', youtubeId: 'IB4cJxvfXtI', title: '15 Min Badminton Footwork at Home', channel: 'Tobias Wadenka',
    minutes: 19, category: 'Sport', intensity: 'moderate', equipment: 'None', logType: 'Sport', goals: ['improve_fitness', 'stay_healthy', 'lose_weight'],
    about: 'Fast court footwork you can practise in a small space. Great for badminton players and for agility.',
  },
  {
    id: 'football-ball-mastery-10', youtubeId: '-252rZPZuWA', title: '10 Min Football Ball Mastery', channel: 'Soheil Var',
    minutes: 11, category: 'Sport', intensity: 'moderate', equipment: 'None', logType: 'Sport', goals: ['improve_fitness', 'stay_healthy'],
    about: 'Follow-along ball touches to improve control and quick feet. You need a football and a little space.',
  },
  {
    id: 'basketball-hiit-15', youtubeId: 'HRGU3igMytM', title: '15 Min Basketball Fitness HIIT', channel: 'HoopsFit',
    minutes: 16, category: 'Sport', intensity: 'hard', equipment: 'None', logType: 'Sport', goals: ['improve_fitness', 'lose_weight'],
    about: 'Basketball-style conditioning: footwork, jumps and defensive slides. No ball or hoop needed.',
  },
];

export const CATEGORIES: VideoCategory[] = ['HIIT', 'Strength', 'Core', 'Running', 'Walking', 'Cycling', 'Swimming', 'Sport', 'Yoga', 'Stretch', 'Warm-up'];

/** Videos for an activity on the Log workout form (e.g. 'Swimming'), follow-alongs first. */
export function videosForActivity(activity: string): WorkoutVideo[] {
  return VIDEOS.filter((v) => v.logType === activity && v.category !== 'Warm-up').sort((a, b) => Number(Boolean(a.kind)) - Number(Boolean(b.kind)));
}

export const thumbnailUrl = (v: WorkoutVideo) => `https://i.ytimg.com/vi/${v.youtubeId}/hqdefault.jpg`;
export const watchUrl = (v: WorkoutVideo) => `https://www.youtube.com/watch?v=${v.youtubeId}`;
export const embedUrl = (v: WorkoutVideo) =>
  `https://www.youtube-nocookie.com/embed/${v.youtubeId}?playsinline=1&rel=0&modestbranding=1`;

export const videoById = (id: string | undefined) => VIDEOS.find((v) => v.id === id);

/**
 * The best video for today's plan: matches the planned intensity and the main
 * goal. A rest day gets the stretch; no exact match falls back to the goal.
 */
export function videoForPlan(goal: GoalType, intensity: Intensity | 'rest'): WorkoutVideo {
  if (intensity === 'rest') return videoById('stretch-15')!;
  // Only full follow-along sessions (no warm-ups or technique guides) for today's workout.
  const sessions = VIDEOS.filter((v) => v.category !== 'Warm-up' && !v.kind);
  const exact = sessions.filter((v) => v.intensity === intensity && v.goals.includes(goal));
  if (exact.length) return exact[0];
  const sameIntensity = sessions.filter((v) => v.intensity === intensity);
  return sameIntensity[0] ?? VIDEOS[0];
}

/** Videos sorted with the ones that suit the user's goal first. */
export function videosForGoal(goal: GoalType, category?: VideoCategory): WorkoutVideo[] {
  return VIDEOS.filter((v) => !category || v.category === category).sort(
    (a, b) => Number(b.goals.includes(goal)) - Number(a.goals.includes(goal)),
  );
}
