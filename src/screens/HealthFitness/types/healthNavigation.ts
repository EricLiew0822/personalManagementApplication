import type { NavigatorScreenParams } from "@react-navigation/native";

export type HealthTabsParamList = {
  HealthToday: undefined;
  HealthDiary: undefined;
  HealthCoach: undefined;
  HealthProgress: undefined;
  HealthGoals: undefined;
};

export type HealthParamList = {
  HealthFitness: NavigatorScreenParams<HealthTabsParamList> | undefined;
  HealthLogExercise:
    | {
        type?: string;
        duration?: string;
        intensity?: string;
        note?: string;
      }
    | undefined;
  HealthLogMeal:
    | {
        id?: string;
        slot?: string;
      }
    | undefined;
  HealthLogSleep: undefined;
  HealthLogWeight: undefined;
  HealthWorkouts: undefined;
  HealthVideo: { id?: string } | undefined;
};
