import React from "react";
import Navigation from "./src/navigation";
import { AuthProvider } from "./src/provider/AuthProvider";
import { AppPreferencesProvider } from "./src/provider/AppPreferencesProvider";
import { ThemeProvider } from "react-native-rapi-ui";

export default function App() {
  const images = [
    require("./assets/images/login.png"),
  ];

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
