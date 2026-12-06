import { Alert, Platform } from "react-native";

// Alert that also works on web, where Alert.alert is a no-op.
export function showMessage(title: string, message: string) {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
}
