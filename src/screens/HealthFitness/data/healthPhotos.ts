// Bundled photos (free Unsplash licence).
// Bundled rather than loaded from the web, so the module looks the same offline.

import type { ImageSourcePropType } from 'react-native';
import type { FoodPhoto } from '../engines/foods';
import type { GoalType, Intensity } from '../types/healthTypes';

export const photos = {
  heroToday: require('../../../../assets/health-fitness/hero-today.jpg'),
  sleep: require('../../../../assets/health-fitness/sleep.jpg'),
  coach: require('../../../../assets/health-fitness/coach.jpg'),
} satisfies Record<string, ImageSourcePropType>;

export const workoutPhotos: Record<Intensity | 'rest', ImageSourcePropType> = {
  hard: require('../../../../assets/health-fitness/workout-hard.jpg'),
  moderate: require('../../../../assets/health-fitness/workout-moderate.jpg'),
  easy: require('../../../../assets/health-fitness/workout-easy.jpg'),
  rest: require('../../../../assets/health-fitness/workout-rest.jpg'),
};

export const goalPhotos: Record<GoalType, ImageSourcePropType> = {
  lose_weight: require('../../../../assets/health-fitness/goal-lose.jpg'),
  build_muscle: require('../../../../assets/health-fitness/goal-muscle.jpg'),
  improve_fitness: require('../../../../assets/health-fitness/goal-fitness.jpg'),
  stay_healthy: require('../../../../assets/health-fitness/goal-healthy.jpg'),
};

/** One photo per food in the food list (see engines/foods.ts). */
export const foodPhotos: Record<FoodPhoto, ImageSourcePropType> = {
  nasilemak: require('../../../../assets/health-fitness/food-nasilemak.jpg'),
  chickenrice: require('../../../../assets/health-fitness/food-chickenrice.jpg'),
  roti: require('../../../../assets/health-fitness/food-roti.jpg'),
  meegoreng: require('../../../../assets/health-fitness/foods/meegoreng.jpg'),
  charkueyteow: require('../../../../assets/health-fitness/foods/charkueyteow.jpg'),
  whiterice: require('../../../../assets/health-fitness/foods/whiterice.jpg'),
  brownrice: require('../../../../assets/health-fitness/foods/brownrice.jpg'),
  vegetables: require('../../../../assets/health-fitness/foods/vegetables.jpg'),
  fish: require('../../../../assets/health-fitness/foods/fish.jpg'),
  chicken: require('../../../../assets/health-fitness/foods/chicken.jpg'),
  egg: require('../../../../assets/health-fitness/foods/egg.jpg'),
  tofu: require('../../../../assets/health-fitness/foods/tofu.jpg'),
  tempeh: require('../../../../assets/health-fitness/foods/tempeh.jpg'),
  oats: require('../../../../assets/health-fitness/foods/oats.jpg'),
  bread: require('../../../../assets/health-fitness/foods/bread.jpg'),
  banana: require('../../../../assets/health-fitness/foods/banana.jpg'),
  apple: require('../../../../assets/health-fitness/foods/apple.jpg'),
  tehtarik: require('../../../../assets/health-fitness/foods/tehtarik.jpg'),
  kopi: require('../../../../assets/health-fitness/foods/kopi.jpg'),
  milo: require('../../../../assets/health-fitness/foods/milo.jpg'),
  shake: require('../../../../assets/health-fitness/foods/shake.jpg'),
  yoghurt: require('../../../../assets/health-fitness/foods/yoghurt.jpg'),
  bowl: require('../../../../assets/health-fitness/food-bowl.jpg'),
};
