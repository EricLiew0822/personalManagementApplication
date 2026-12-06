import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";

export const DESKTOP_SHELL_BREAKPOINT = 960;

export type DesktopModuleKey = "home" | "tasks" | "money" | "health";

export interface DesktopShellTaskProject {
  id: string;
  name: string;
  iconColor?: string;
  isShared?: boolean;
}

export interface DesktopShellTasksBridge {
  activeSection: "home" | "inbox" | "my_tasks" | "projects" | "project_detail";
  activeProjectId: string;
  inboxAlertCount: number;
  projects: DesktopShellTaskProject[];
  onSelectSection: (
    section: "home" | "inbox" | "my_tasks" | "projects" | "project_detail"
  ) => void;
  onSelectProject: (projectId: string) => void;
  onOpenCreateProject: () => void;
  onOpenCreateTask: () => void;
}

export function resolveModuleFromRoute(routeName: string): DesktopModuleKey {
  if (!routeName || routeName === "Today" || routeName === "MainTabs") {
    return "home";
  }
  if (
    routeName === "Tasks" ||
    routeName.startsWith("Task")
  ) {
    return "tasks";
  }
  if (
    routeName === "Money" ||
    routeName.startsWith("Money")
  ) {
    return "money";
  }
  if (
    routeName === "Health" ||
    routeName.startsWith("Health")
  ) {
    return "health";
  }
  return "home";
}

interface DesktopShellContextValue {
  isDesktopShell: boolean;
  drawerOpen: boolean;
  setDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toggleDrawer: () => void;
  currentRouteName: string;
  activeModule: DesktopModuleKey;
  navigateTo: (routeName: string, params?: Record<string, any>) => void;
  tasksBridge: DesktopShellTasksBridge | null;
  setTasksBridge: (bridge: DesktopShellTasksBridge | null) => void;
}

const DesktopShellContext = createContext<DesktopShellContextValue>({
  isDesktopShell: false,
  drawerOpen: true,
  setDrawerOpen: () => {},
  toggleDrawer: () => {},
  currentRouteName: "Today",
  activeModule: "home",
  navigateTo: () => {},
  tasksBridge: null,
  setTasksBridge: () => {},
});

interface DesktopShellProviderProps {
  currentRouteName: string;
  navigateTo: (routeName: string, params?: Record<string, any>) => void;
  children: React.ReactNode;
}

export function DesktopShellProvider({
  currentRouteName,
  navigateTo,
  children,
}: DesktopShellProviderProps) {
  const { width } = useWindowDimensions();
  const isDesktopShell = width >= DESKTOP_SHELL_BREAKPOINT;
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() => width >= 1120);
  const [tasksBridge, setTasksBridgeState] =
    useState<DesktopShellTasksBridge | null>(null);

  const toggleDrawer = useCallback(() => {
    setDrawerOpen((prev) => !prev);
  }, []);

  const setTasksBridge = useCallback(
    (bridge: DesktopShellTasksBridge | null) => {
      setTasksBridgeState(bridge);
    },
    []
  );

  const activeModule = useMemo(
    () => resolveModuleFromRoute(currentRouteName),
    [currentRouteName]
  );

  const value = useMemo<DesktopShellContextValue>(
    () => ({
      isDesktopShell,
      drawerOpen,
      setDrawerOpen,
      toggleDrawer,
      currentRouteName,
      activeModule,
      navigateTo,
      tasksBridge,
      setTasksBridge,
    }),
    [
      isDesktopShell,
      drawerOpen,
      toggleDrawer,
      currentRouteName,
      activeModule,
      navigateTo,
      tasksBridge,
      setTasksBridge,
    ]
  );

  return (
    <DesktopShellContext.Provider value={value}>
      {children}
    </DesktopShellContext.Provider>
  );
}

export function useDesktopShell() {
  return useContext(DesktopShellContext);
}
