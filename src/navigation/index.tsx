import React, { useCallback, useContext, useState } from "react";
import "../config/firebase";
import { AuthContext } from "../provider/AuthProvider";

import {
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native";

import Main from "./MainStack";
import Auth from "./AuthStack";
import Loading from "../screens/utils/Loading";

const navigationRef = createNavigationContainerRef<any>();

export default function Navigation() {
  const auth = useContext(AuthContext);
  const user = auth.user;
  const [currentRouteName, setCurrentRouteName] = useState<string>("Today");

  const syncRouteName = useCallback(() => {
    const active = navigationRef.getCurrentRoute()?.name;
    if (active) {
      setCurrentRouteName(active);
    }
  }, []);

  const navigateTo = useCallback(
    (routeName: string, params?: Record<string, any>) => {
      if (navigationRef.isReady()) {
        navigationRef.navigate(routeName, params);
      }
    },
    []
  );

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={syncRouteName}
      onStateChange={syncRouteName}
    >
      {/* null = still checking the session */}
      {user === null && <Loading />}
      {user === false && <Auth />}
      {user === true && (
        <Main currentRouteName={currentRouteName} navigateTo={navigateTo} />
      )}
    </NavigationContainer>
  );
}
