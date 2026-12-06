import { useCallback } from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { HealthParamList } from "../types/healthNavigation";

export function useHealthNavigation() {
  return useNavigation<NativeStackNavigationProp<HealthParamList>>();
}

/** Closes a log/detail screen and returns cleanly to HealthFitness tabs if there is no back stack. */
export function useCloseScreen() {
  const navigation = useHealthNavigation();
  return useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate("HealthFitness");
    }
  }, [navigation]);
}
