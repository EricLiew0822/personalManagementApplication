import { Alert, Platform } from "react-native";

/** Simple title + message popup that also works on web. */
export function showMessage(title: string, message: string) {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
}
