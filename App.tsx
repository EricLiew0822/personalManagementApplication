import React from "react";
import Navigation from "./src/navigation";
import { AuthProvider } from "./src/provider/AuthProvider";
import { AppPreferencesProvider } from "./src/provider/AppPreferencesProvider";
import { ThemeProvider } from "react-native-rapi-ui";
import { LogBox } from "react-native";

export default function App() {
  const images = [
    require("./assets/images/login.png"),
  ];

  // Silence the Firebase AsyncStorage deprecation warning
  React.useEffect(() => {
    LogBox.ignoreLogs([
      "AsyncStorage has been extracted from react-native core and will be removed in a future release. It can now be installed and imported from '@react-native-async-storage/async-storage' instead of 'react-native'. See https://github.com/react-native-async-storage/async-storage",
    ]);
  }, []);

  return (
    <ThemeProvider theme="light" images={images}>
      <AppPreferencesProvider>
        <AuthProvider>
          <Navigation />
        </AuthProvider>
      </AppPreferencesProvider>
    </ThemeProvider>
  );
}
