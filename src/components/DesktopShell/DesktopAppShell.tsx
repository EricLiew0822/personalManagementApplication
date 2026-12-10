import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { signOut } from "firebase/auth";
import { AuthContext } from "../../provider/AuthProvider";
import { useAppPreferences } from "../../provider/AppPreferencesProvider";
import { useAppTheme } from "../../theme/appTheme";
import {
  DesktopModuleKey,
  useDesktopShell,
} from "./DesktopShellContext";
import { auth as firebaseAuth } from "../../config/firebase";
import { initialsFromName } from "../../utils/text";

interface ShellChromePalette {
  bg: string;
  drawer: string;
  surface: string;
  hover: string;
  active: string;
  border: string;
  borderStrong: string;
  divider: string;
  kbdBg: string;
  popoverBg: string;
  text: string;
  textSecondary: string;
  muted: string;
  avatarText: string;
  coral: string;
  tasks: string;
  money: string;
  health: string;
  amber: string;
  avatarBg: string;
}

const WEB_INTERACTIVE_STYLE =
  Platform.OS === "web"
    ? ({
        cursor: "pointer",
        transitionProperty: "background-color, border-color, transform, opacity",
        transitionDuration: "140ms",
        transitionTimingFunction: "ease",
      } as any)
    : undefined;

const ACCENTS = {
  coral: "#F06A6A",
  tasks: "#4573D2",
  money: "#10B981",
  health: "#E11D48",
  amber: "#F59E0B",
  avatarBg: "#E892D0",
} as const;

const DARK_CHROME: ShellChromePalette = {
  bg: "#171719",
  drawer: "#202124",
  surface: "#292A2E",
  hover: "#2C2E34",
  active: "#34363C",
  border: "#2E3035",
  borderStrong: "#3E4047",
  divider: "#2F3136",
  kbdBg: "#3A3C42",
  popoverBg: "#242528",
  text: "#F7F7F8",
  textSecondary: "#D1D5DB",
  muted: "#9CA0AA",
  avatarText: "#1E1F21",
  ...ACCENTS,
};

const LIGHT_CHROME: ShellChromePalette = {
  bg: "#F7F7F8",
  drawer: "#FFFFFF",
  surface: "#F1F2F4",
  hover: "#ECEEF2",
  active: "#E4E7EC",
  border: "#E2E4E8",
  borderStrong: "#CDD0D5",
  divider: "#E6E8EC",
  kbdBg: "#E2E4E8",
  popoverBg: "#FFFFFF",
  text: "#202124",
  textSecondary: "#4B5058",
  muted: "#656970",
  avatarText: "#202124",
  ...ACCENTS,
};

type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface QuickCommandItem {
  id: string;
  label: string;
  subtitle: string;
  module: DesktopModuleKey | "utility";
  icon: IconName;
  accent: string;
  onPress: () => void;
}

function getInitials(displayName: string, email: string): string {
  return initialsFromName(displayName || email.split("@")[0], "U");
}

export default function DesktopAppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    isDesktopShell,
    drawerOpen,
    setDrawerOpen,
    toggleDrawer,
    currentRouteName,
    activeModule,
    navigateTo,
    tasksBridge,
  } = useDesktopShell();
  const auth = useContext(AuthContext);
  const { tr } = useAppPreferences();
  const { colors, isDarkmode, toggleTheme } = useAppTheme();
  const chrome = isDarkmode ? DARK_CHROME : LIGHT_CHROME;
  const workspaceRef = useRef<React.ComponentRef<typeof View>>(null);
  const iconRailRef = useRef<React.ComponentRef<typeof View>>(null);
  const railPopoverRef = useRef<React.ComponentRef<typeof View>>(null);
  const railBackdropRef = useRef<React.ComponentRef<typeof View>>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const railPopoverTriggerRef = useRef<"hover" | "click" | null>(null);

  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [railPopoverModule, setRailPopoverModule] =
    useState<DesktopModuleKey | null>(null);
  const [railPopoverTrigger, setRailPopoverTrigger] = useState<
    "hover" | "click" | null
  >(null);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [drawerAnim] = useState(() => new Animated.Value(drawerOpen ? 1 : 0));
  const [railPopoverAnim] = useState(() => new Animated.Value(0));

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const closeRailPopover = useCallback(() => {
    clearHoverCloseTimer();
    setRailPopoverModule(null);
    setRailPopoverTrigger(null);
  }, [clearHoverCloseTimer]);

  const scheduleHoverClose = useCallback(() => {
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = setTimeout(() => {
      hoverCloseTimerRef.current = null;
      if (railPopoverTriggerRef.current === "hover") {
        setRailPopoverModule(null);
        setRailPopoverTrigger(null);
      }
    }, 180);
  }, [clearHoverCloseTimer]);

  useEffect(() => {
    railPopoverTriggerRef.current = railPopoverTrigger;
  }, [railPopoverTrigger]);

  useEffect(() => {
    return () => {
      clearHoverCloseTimer();
    };
  }, [clearHoverCloseTimer]);

  useEffect(() => {
    Animated.timing(drawerAnim, {
      toValue: drawerOpen ? 1 : 0,
      duration: 180,
      useNativeDriver: false,
    }).start();
  }, [drawerAnim, drawerOpen]);

  useEffect(() => {
    if (!railPopoverModule) return;
    railPopoverAnim.setValue(0);
    Animated.timing(railPopoverAnim, {
      toValue: 1,
      duration: 145,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [railPopoverAnim, railPopoverModule]);

  // Collapse hamburger drawer when clicking anywhere in the workspace pane on web
  useEffect(() => {
    if (!isDesktopShell || !drawerOpen || Platform.OS !== "web") return;
    const node = workspaceRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== "function") return;
    const handlePointerDown = () => {
      setDrawerOpen(false);
    };
    node.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      node.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [drawerOpen, isDesktopShell, setDrawerOpen]);

  // Keep hover-opened rail popover alive while pointer is inside the popover card on web
  useEffect(() => {
    if (!isDesktopShell || !railPopoverModule || Platform.OS !== "web") return;
    const popoverNode = railPopoverRef.current as unknown as HTMLElement | null;
    if (!popoverNode || typeof popoverNode.addEventListener !== "function") {
      return;
    }
    const handleMouseEnter = () => {
      clearHoverCloseTimer();
    };
    const handleMouseLeave = () => {
      if (railPopoverTriggerRef.current === "hover") {
        scheduleHoverClose();
      }
    };
    popoverNode.addEventListener("mouseenter", handleMouseEnter);
    popoverNode.addEventListener("mouseleave", handleMouseLeave);
    return () => {
      popoverNode.removeEventListener("mouseenter", handleMouseEnter);
      popoverNode.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [
    clearHoverCloseTimer,
    isDesktopShell,
    railPopoverModule,
    scheduleHoverClose,
  ]);

  // Dismiss floating rail popover when clicking outside the rail, backdrop & popover on web (e.g. top bar)
  useEffect(() => {
    if (!isDesktopShell || !railPopoverModule || Platform.OS !== "web") return;
    const handleWindowPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const railNode = iconRailRef.current as unknown as HTMLElement | null;
      const popoverNode =
        railPopoverRef.current as unknown as HTMLElement | null;
      const backdropNode =
        railBackdropRef.current as unknown as HTMLElement | null;
      if (
        (railNode && target && railNode.contains(target)) ||
        (popoverNode && target && popoverNode.contains(target)) ||
        (backdropNode && target && backdropNode.contains(target))
      ) {
        return;
      }
      closeRailPopover();
    };
    window.addEventListener("pointerdown", handleWindowPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", handleWindowPointerDown, true);
    };
  }, [closeRailPopover, isDesktopShell, railPopoverModule]);

  // Web keyboard shortcut: Cmd+K / Ctrl+K opens global Quick Jump search
  useEffect(() => {
    if (!isDesktopShell || Platform.OS !== "web") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        closeRailPopover();
        setSearchOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setCreateMenuOpen(false);
        setAccountMenuOpen(false);
        closeRailPopover();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeRailPopover, isDesktopShell]);

  const userInitials = useMemo(
    () => getInitials(auth.displayName, auth.email),
    [auth.displayName, auth.email]
  );

  const userDisplayName =
    auth.displayName.trim() || auth.email.split("@")[0] || "Account";

  const handleLogout = () => {
    setAccountMenuOpen(false);
    const performSignOut = () => {
      void signOut(firebaseAuth).catch((err) => {
        console.error("Sign out error:", err);
      });
    };

    if (Platform.OS === "web") {
      if (
        typeof window === "undefined" ||
        window.confirm("Log out of your account?")
      ) {
        performSignOut();
      }
      return;
    }

    Alert.alert("Log out", "Are you sure you want to log out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", style: "destructive", onPress: performSignOut },
    ]);
  };

  const openModule = (mod: DesktopModuleKey) => {
    if (mod === "home") {
      navigateTo("MainTabs", { screen: "Today" });
    } else if (mod === "tasks") {
      navigateTo("MainTabs", { screen: "Tasks" });
    } else if (mod === "money") {
      navigateTo("MainTabs", { screen: "Money" });
    } else if (mod === "health") {
      navigateTo("MainTabs", { screen: "Health" });
    }
  };

  const openHealthTab = (
    tab:
      | "HealthToday"
      | "HealthDiary"
      | "HealthCoach"
      | "HealthProgress"
      | "HealthGoals"
  ) => {
    navigateTo("MainTabs", {
      screen: "Health",
      params: { screen: tab },
    });
  };

  const quickCommands = useMemo<QuickCommandItem[]>(
    () => [
      {
        id: "home",
        label: "Personal hub (Home)",
        subtitle: "Unified overview across Tasks, Money & Health",
        module: "home",
        icon: "home-outline",
        accent: ACCENTS.tasks,
        onPress: () => navigateTo("MainTabs", { screen: "Today" }),
      },
      {
        id: "tasks-workspace",
        label: "Task Management workspace",
        subtitle: "Projects, list, board, timeline & calendar",
        module: "tasks",
        icon: "checkbox-outline",
        accent: ACCENTS.tasks,
        onPress: () => navigateTo("MainTabs", { screen: "Tasks" }),
      },
      {
        id: "task-add",
        label: "Create new task",
        subtitle: "Add a task to your active project",
        module: "tasks",
        icon: "add-circle-outline",
        accent: ACCENTS.coral,
        onPress: () => {
          if (activeModule === "tasks" && tasksBridge?.onOpenCreateTask) {
            tasksBridge.onOpenCreateTask();
          } else {
            navigateTo("TaskAdd");
          }
        },
      },
      {
        id: "money-overview",
        label: "Money Management overview",
        subtitle: "Hub for balances, budgets & AI insights",
        module: "money",
        icon: "wallet-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MainTabs", { screen: "Money" }),
      },
      {
        id: "money-dashboard",
        label: "Money dashboard",
        subtitle: "Charts, cash flow, budgets & spending",
        module: "money",
        icon: "bar-chart-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyDashboard"),
      },
      {
        id: "money-add",
        label: "Add money transaction",
        subtitle: "Log income, expense, or transfer",
        module: "money",
        icon: "card-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyAdd"),
      },
      {
        id: "money-list",
        label: "Transaction list",
        subtitle: "Search and filter all transactions",
        module: "money",
        icon: "list-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyList"),
      },
      {
        id: "money-accounts",
        label: "Money accounts",
        subtitle: "Banks, e-wallets & balances",
        module: "money",
        icon: "business-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyAccounts"),
      },
      {
        id: "money-forecast",
        label: "Money forecast",
        subtitle: "Projected cash flow & savings trajectory",
        module: "money",
        icon: "trending-up-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyForecast"),
      },
      {
        id: "money-investments",
        label: "Investments portfolio",
        subtitle: "Holdings, returns & valuation",
        module: "money",
        icon: "pie-chart-outline",
        accent: ACCENTS.money,
        onPress: () => navigateTo("MoneyInvestments"),
      },
      {
        id: "money-debts",
        label: "Debts & payoff planner",
        subtitle: "Track balances and repayment plans",
        module: "money",
        icon: "receipt-outline",
        accent: ACCENTS.amber,
        onPress: () => navigateTo("MoneyDebts"),
      },
      {
        id: "health-today",
        label: "Health — Today",
        subtitle: "Calories, macros, steps & daily readiness",
        module: "health",
        icon: "heart-outline",
        accent: ACCENTS.health,
        onPress: () =>
          navigateTo("MainTabs", {
            screen: "Health",
            params: { screen: "HealthToday" },
          }),
      },
      {
        id: "health-coach",
        label: "Gemini health coach",
        subtitle: "Personalized meal, workout & recovery guidance",
        module: "health",
        icon: "sparkles-outline",
        accent: ACCENTS.health,
        onPress: () =>
          navigateTo("MainTabs", {
            screen: "Health",
            params: { screen: "HealthCoach" },
          }),
      },
      {
        id: "health-workouts",
        label: "Health video workouts",
        subtitle: "Guided routines and workout library",
        module: "health",
        icon: "barbell-outline",
        accent: ACCENTS.health,
        onPress: () => navigateTo("HealthWorkouts"),
      },
      {
        id: "health-meal",
        label: "Log meal",
        subtitle: "Record food & macros",
        module: "health",
        icon: "restaurant-outline",
        accent: ACCENTS.coral,
        onPress: () => navigateTo("HealthLogMeal"),
      },
      {
        id: "health-exercise",
        label: "Log workout",
        subtitle: "Record exercise & calories burned",
        module: "health",
        icon: "walk-outline",
        accent: ACCENTS.tasks,
        onPress: () => navigateTo("HealthLogExercise"),
      },
      {
        id: "settings",
        label: "App settings",
        subtitle: "Preferences & account configuration",
        module: "utility",
        icon: "settings-outline",
        accent: chrome.muted,
        onPress: () => navigateTo("Settings"),
      },
      {
        id: "profile",
        label: "Profile",
        subtitle: "Account identity & session",
        module: "utility",
        icon: "person-outline",
        accent: ACCENTS.avatarBg,
        onPress: () => navigateTo("MainTabs", { screen: "Profile" }),
      },
    ],
    [activeModule, chrome.muted, navigateTo, tasksBridge]
  );

  const filteredCommands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return quickCommands;
    return quickCommands.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.module.toLowerCase().includes(q)
    );
  }, [quickCommands, searchQuery]);

  // Mobile (< 960px): pass children through untouched
  if (!isDesktopShell) {
    return <>{children}</>;
  }

  const drawerWidth = drawerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 224],
  });

  const handleCreateAction = (action: () => void) => {
    setCreateMenuOpen(false);
    action();
  };

  const handleRailPress = (mod: DesktopModuleKey) => {
    closeRailPopover();
    setCreateMenuOpen(false);
    setAccountMenuOpen(false);
    setSearchOpen(false);
    if (mod === "tasks") {
      tasksBridge?.onSelectSection("home");
      openModule("tasks");
      return;
    }
    if (mod === "health") {
      openHealthTab("HealthToday");
      return;
    }
    openModule(mod);
  };

  const handleRailHoverIn = (mod: DesktopModuleKey) => {
    if (Platform.OS !== "web") return;
    if (createMenuOpen || accountMenuOpen || searchOpen) return;
    clearHoverCloseTimer();
    if (railPopoverTrigger === "click") return;
    if (drawerOpen && mod === activeModule) {
      if (railPopoverModule) {
        setRailPopoverModule(null);
        setRailPopoverTrigger(null);
      }
      return;
    }
    setRailPopoverModule(mod);
    setRailPopoverTrigger("hover");
  };

  const handleRailHoverOut = () => {
    if (Platform.OS !== "web") return;
    if (railPopoverTriggerRef.current === "hover") {
      scheduleHoverClose();
    }
  };

  const getRailPopoverPosition = (mod: DesktopModuleKey) => {
    const moduleOrder: DesktopModuleKey[] = ["home", "tasks", "money", "health"];
    const index = Math.max(0, moduleOrder.indexOf(mod));
    const rawTop = 10 + index * 54;
    if (bodyHeight <= 0) {
      return { top: rawTop, maxHeight: 480 };
    }
    const preferredHeight = Math.min(440, Math.max(240, bodyHeight - 28));
    const clampedTop = Math.max(
      10,
      Math.min(rawTop, Math.max(10, bodyHeight - preferredHeight - 14))
    );
    const maxHeight = Math.max(200, bodyHeight - clampedTop - 16);
    return { top: clampedTop, maxHeight };
  };

  const renderModuleMenuContent = (
    mod: DesktopModuleKey,
    closeOnSelect = false
  ) => {
    const wrappedNavigate = (
      routeName: string,
      params?: Record<string, any>
    ) => {
      if (closeOnSelect) closeRailPopover();
      navigateTo(routeName, params);
    };
    const wrappedOpenModule = (target: DesktopModuleKey) => {
      if (closeOnSelect) closeRailPopover();
      openModule(target);
    };
    const wrappedOpenHealthTab = (
      tab:
        | "HealthToday"
        | "HealthDiary"
        | "HealthCoach"
        | "HealthProgress"
        | "HealthGoals"
    ) => {
      if (closeOnSelect) closeRailPopover();
      openHealthTab(tab);
    };
    const wrappedTasksBridge =
      tasksBridge && closeOnSelect
        ? {
            ...tasksBridge,
            onSelectSection: (
              section:
                | "home"
                | "inbox"
                | "my_tasks"
                | "projects"
                | "project_detail"
            ) => {
              closeRailPopover();
              tasksBridge.onSelectSection(section);
            },
            onSelectProject: (projectId: string) => {
              closeRailPopover();
              tasksBridge.onSelectProject(projectId);
            },
            onOpenCreateProject: () => {
              closeRailPopover();
              tasksBridge.onOpenCreateProject();
            },
            onOpenCreateTask: () => {
              closeRailPopover();
              tasksBridge.onOpenCreateTask();
            },
          }
        : tasksBridge;

    if (mod === "tasks") {
      return (
        <TasksDrawerContent
          currentRouteName={currentRouteName}
          tasksBridge={wrappedTasksBridge}
          chrome={chrome}
          onOpenTasks={() => wrappedOpenModule("tasks")}
          onNavigate={wrappedNavigate}
        />
      );
    }
    if (mod === "money") {
      return (
        <MoneyDrawerContent
          currentRouteName={currentRouteName}
          chrome={chrome}
          onOpenOverview={() => wrappedOpenModule("money")}
          onNavigate={wrappedNavigate}
        />
      );
    }
    if (mod === "health") {
      return (
        <HealthDrawerContent
          currentRouteName={currentRouteName}
          chrome={chrome}
          onOpenHealthTab={wrappedOpenHealthTab}
          onNavigate={wrappedNavigate}
        />
      );
    }
    return (
      <HomeDrawerContent
        currentRouteName={currentRouteName}
        inboxAlertCount={tasksBridge?.inboxAlertCount ?? 0}
        chrome={chrome}
        onOpenModule={wrappedOpenModule}
        onOpenTaskInbox={() => {
          // Pick the Inbox section first, then show the Tasks workspace
          tasksBridge?.onSelectSection("inbox");
          wrappedOpenModule("tasks");
        }}
        onOpenHealthTab={wrappedOpenHealthTab}
        onNavigate={wrappedNavigate}
      />
    );
  };

  const popoverPosition = railPopoverModule
    ? getRailPopoverPosition(railPopoverModule)
    : null;

  return (
    <View style={[styles.root, { backgroundColor: chrome.bg }]}>
      {/* Global Theme-Consistent Top Bar (48px) */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: chrome.bg, borderBottomColor: chrome.border },
        ]}
      >
        {/* Left: Hamburger toggle + Coral Create pill */}
        <View style={styles.topLeft}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              drawerOpen
                ? "Collapse navigation drawer"
                : "Expand navigation drawer"
            }
            onPress={() => {
              closeRailPopover();
              toggleDrawer();
            }}
            style={({ pressed }) => [
              styles.iconSquareBtn,
              drawerOpen && { backgroundColor: chrome.active },
              pressed && styles.pressedOpacity,
            ]}
          >
            <Ionicons
              name="menu"
              size={18}
              color={drawerOpen ? chrome.text : chrome.textSecondary}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quick create"
            onPress={() => {
              closeRailPopover();
              setCreateMenuOpen(true);
            }}
            style={({ pressed }) => [
              styles.createPill,
              {
                backgroundColor: chrome.surface,
                borderColor: chrome.borderStrong,
              },
              pressed && styles.pressedOpacity,
            ]}
          >
            <View style={styles.createPlusCircle}>
              <Ionicons name="add" size={14} color="#FFFFFF" />
            </View>
            <Text style={[styles.createPillLabel, { color: chrome.text }]}>
              {tr("Create")}
            </Text>
          </Pressable>
        </View>

        {/* Center: Global Search Pill */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search across Tasks, Money, and Health"
          onPress={() => {
            closeRailPopover();
            setSearchQuery("");
            setSearchOpen(true);
          }}
          style={({ pressed }) => [
            styles.searchPill,
            {
              backgroundColor: chrome.surface,
              borderColor: chrome.borderStrong,
            },
            pressed && styles.pressedOpacity,
          ]}
        >
          <View style={styles.searchPillLeft}>
            <Ionicons name="search" size={14} color={chrome.muted} />
            <Text
              style={[styles.searchPlaceholder, { color: chrome.muted }]}
              numberOfLines={1}
            >
              {tr("Search tasks, money, health...")}
            </Text>
          </View>
          <View style={styles.kbdRow}>
            <View style={[styles.kbdCap, { backgroundColor: chrome.kbdBg }]}>
              <Text style={[styles.kbdText, { color: chrome.textSecondary }]}>
                ⌘
              </Text>
            </View>
            <View style={[styles.kbdCap, { backgroundColor: chrome.kbdBg }]}>
              <Text style={[styles.kbdText, { color: chrome.textSecondary }]}>
                K
              </Text>
            </View>
          </View>
        </Pressable>

        {/* Right: Theme Toggle */}
        <View style={styles.topRight}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${isDarkmode ? "light" : "dark"} mode`}
            onPress={() => {
              closeRailPopover();
              toggleTheme();
            }}
            style={({ pressed }) => [
              styles.iconSquareBtn,
              pressed && styles.pressedOpacity,
            ]}
          >
            <Ionicons
              name={isDarkmode ? "sunny-outline" : "moon-outline"}
              size={16}
              color={chrome.textSecondary}
            />
          </Pressable>
        </View>
      </View>

      {/* Main Horizontal Body: Rail + Collapsible Drawer + Active Navigator Workspace */}
      <View
        style={styles.body}
        onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}
      >
        {/* Far-Left Persistent Module Icon Rail (60px) */}
        <View
          ref={iconRailRef}
          style={[
            styles.iconRail,
            { backgroundColor: chrome.bg, borderRightColor: chrome.border },
          ]}
        >
          <View style={styles.railTopGroup}>
            <RailButton
              label="Home"
              icon="home-outline"
              activeIcon="home"
              active={
                activeModule === "home" &&
                currentRouteName !== "Profile" &&
                currentRouteName !== "Settings"
              }
              popoverOpen={railPopoverModule === "home"}
              chrome={chrome}
              onPress={() => handleRailPress("home")}
              onHoverIn={() => handleRailHoverIn("home")}
              onHoverOut={handleRailHoverOut}
            />
            <RailButton
              label="Tasks"
              icon="checkbox-outline"
              activeIcon="checkbox"
              active={activeModule === "tasks"}
              popoverOpen={railPopoverModule === "tasks"}
              badgeCount={tasksBridge?.inboxAlertCount}
              chrome={chrome}
              onPress={() => handleRailPress("tasks")}
              onHoverIn={() => handleRailHoverIn("tasks")}
              onHoverOut={handleRailHoverOut}
            />
            <RailButton
              label="Money"
              icon="wallet-outline"
              activeIcon="wallet"
              active={activeModule === "money"}
              popoverOpen={railPopoverModule === "money"}
              chrome={chrome}
              onPress={() => handleRailPress("money")}
              onHoverIn={() => handleRailHoverIn("money")}
              onHoverOut={handleRailHoverOut}
            />
            <RailButton
              label="Health"
              icon="pulse-outline"
              activeIcon="pulse"
              active={activeModule === "health"}
              popoverOpen={railPopoverModule === "health"}
              chrome={chrome}
              onPress={() => handleRailPress("health")}
              onHoverIn={() => handleRailHoverIn("health")}
              onHoverOut={handleRailHoverOut}
            />
          </View>

          <View style={styles.railBottomGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Account menu"
              onPress={() => {
                closeRailPopover();
                setAccountMenuOpen((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.avatarCircle,
                (accountMenuOpen || currentRouteName === "Profile") && {
                  borderWidth: 2,
                  borderColor: chrome.text,
                },
                pressed && styles.pressedOpacity,
              ]}
            >
              <Text style={[styles.avatarText, { color: chrome.avatarText }]}>
                {userInitials}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Collapsible Hamburger Sub-Navigation Drawer (224px) */}
        <Animated.View
          style={[
            styles.drawerContainer,
            {
              width: drawerWidth,
              backgroundColor: chrome.drawer,
              borderRightColor: chrome.border,
              borderRightWidth: drawerOpen ? 1 : 0,
            },
          ]}
        >
          <View style={styles.drawerInner}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.drawerScrollContent}
            >
              {renderModuleMenuContent(activeModule)}
            </ScrollView>

            {/* Bottom Live Sync Status Card */}
            <View
              style={[
                styles.drawerFooterCard,
                {
                  backgroundColor: chrome.surface,
                  borderColor: chrome.border,
                },
              ]}
            >
              <View style={styles.footerStatusRow}>
                <View style={styles.greenDot} />
                <Text
                  style={[styles.footerStatusTitle, { color: chrome.text }]}
                  numberOfLines={1}
                >
                  {tr("Firebase & Gemini active")}
                </Text>
              </View>
              <Text
                style={[styles.footerStatusSub, { color: chrome.muted }]}
                numberOfLines={1}
              >
                {tr("Tasks · Money · Health unified")}
              </Text>
            </View>
          </View>
        </Animated.View>

        {/* Main Workspace Canvas — clicking outside the drawer collapses it */}
        <View
          ref={workspaceRef}
          onTouchStart={() => {
            if (drawerOpen) setDrawerOpen(false);
          }}
          style={[
            styles.workspacePane,
            { backgroundColor: colors.background },
          ]}
        >
          {children}
        </View>

        {/* Asana-Style Floating Rail Popover Menu */}
        {railPopoverModule && popoverPosition ? (
          <>
            {railPopoverTrigger === "click" ? (
              <View
                ref={railBackdropRef}
                style={styles.railPopoverBackdrop}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close menu"
                  onPress={closeRailPopover}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            ) : null}
            <Animated.View
              style={[
                styles.railPopoverCard,
                {
                  top: popoverPosition.top,
                  maxHeight: popoverPosition.maxHeight,
                  backgroundColor: chrome.popoverBg,
                  borderColor: chrome.borderStrong,
                  shadowOpacity: isDarkmode ? 0.42 : 0.16,
                  opacity: railPopoverAnim,
                  transform: [
                    {
                      translateX: railPopoverAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-8, 0],
                      }),
                    },
                    {
                      scale: railPopoverAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.97, 1],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View
                ref={railPopoverRef}
                style={{ maxHeight: popoverPosition.maxHeight }}
              >
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.railPopoverScrollContent}
                >
                  {renderModuleMenuContent(railPopoverModule, true)}
                </ScrollView>
              </View>
            </Animated.View>
          </>
        ) : null}
      </View>

      {/* Quick Create Popover Modal */}
      <Modal
        visible={createMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateMenuOpen(false)}
      >
        <Pressable
          style={styles.popoverBackdrop}
          onPress={() => setCreateMenuOpen(false)}
        >
          <View
            style={[
              styles.createPopover,
              {
                backgroundColor: chrome.popoverBg,
                borderColor: chrome.borderStrong,
              },
            ]}
          >
            <Text style={[styles.popoverTitle, { color: chrome.muted }]}>
              {tr("Quick create")}
            </Text>
            <CreateOption
              icon="checkbox-outline"
              color={chrome.tasks}
              label="New task"
              sub="Add to Task Management"
              chrome={chrome}
              onPress={() =>
                handleCreateAction(() => {
                  if (
                    activeModule === "tasks" &&
                    tasksBridge?.onOpenCreateTask
                  ) {
                    tasksBridge.onOpenCreateTask();
                  } else {
                    navigateTo("TaskAdd");
                  }
                })
              }
            />
            <CreateOption
              icon="card-outline"
              color={chrome.money}
              label="Add transaction"
              sub="Log income or expense"
              chrome={chrome}
              onPress={() => handleCreateAction(() => navigateTo("MoneyAdd"))}
            />
            <CreateOption
              icon="restaurant-outline"
              color={chrome.coral}
              label="Log meal"
              sub="Track calories & macros"
              chrome={chrome}
              onPress={() =>
                handleCreateAction(() => navigateTo("HealthLogMeal"))
              }
            />
            <CreateOption
              icon="barbell-outline"
              color={chrome.health}
              label="Log workout"
              sub="Record exercise session"
              chrome={chrome}
              onPress={() =>
                handleCreateAction(() => navigateTo("HealthLogExercise"))
              }
            />
            <CreateOption
              icon="moon-outline"
              color="#6366F1"
              label="Log sleep"
              sub="Track overnight recovery"
              chrome={chrome}
              onPress={() =>
                handleCreateAction(() => navigateTo("HealthLogSleep"))
              }
            />
          </View>
        </Pressable>
      </Modal>

      {/* Bottom-Left Asana-Style Account Popover Menu (Profile, Settings, Log out) */}
      <Modal
        visible={accountMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountMenuOpen(false)}
      >
        <Pressable
          style={styles.accountPopoverBackdrop}
          onPress={() => setAccountMenuOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.accountPopoverCard,
              {
                backgroundColor: chrome.popoverBg,
                borderColor: chrome.border,
              },
            ]}
          >
            {/* User Identity Header */}
            <View style={styles.accountHeader}>
              <View
                style={[
                  styles.accountHeaderAvatar,
                  {
                    backgroundColor: isDarkmode ? chrome.active : "#D9DCE1",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.accountHeaderAvatarText,
                    { color: chrome.text },
                  ]}
                >
                  {userInitials}
                </Text>
              </View>
              <View style={styles.accountHeaderInfo}>
                <View style={styles.accountNameRow}>
                  <Text
                    style={[styles.accountDisplayName, { color: chrome.text }]}
                    numberOfLines={1}
                  >
                    {userDisplayName}
                  </Text>
                  <View style={styles.accountStatusDot} />
                </View>
                {auth.email ? (
                  <Text
                    style={[styles.accountEmail, { color: chrome.muted }]}
                    numberOfLines={1}
                  >
                    {auth.email}
                  </Text>
                ) : null}
              </View>
            </View>

            <View
              style={[
                styles.accountDivider,
                { backgroundColor: chrome.divider },
              ]}
            />

            {/* Profile & Settings */}
            <View style={styles.accountMenuSection}>
              <AccountMenuItem
                icon="person-circle-outline"
                label="Profile"
                chrome={chrome}
                onPress={() => {
                  setAccountMenuOpen(false);
                  navigateTo("MainTabs", { screen: "Profile" });
                }}
              />
              <AccountMenuItem
                icon="settings-outline"
                label="Settings"
                chrome={chrome}
                onPress={() => {
                  setAccountMenuOpen(false);
                  navigateTo("Settings");
                }}
              />
            </View>

            <View
              style={[
                styles.accountDivider,
                { backgroundColor: chrome.divider },
              ]}
            />

            {/* Log out */}
            <View style={styles.accountMenuSection}>
              <AccountMenuItem
                icon="arrow-forward-outline"
                label="Log out"
                chrome={chrome}
                danger
                isDarkmode={isDarkmode}
                onPress={handleLogout}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Global Search / Command Palette Modal (Cmd+K) */}
      <Modal
        visible={searchOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSearchOpen(false)}
      >
        <Pressable
          style={styles.searchBackdrop}
          onPress={() => setSearchOpen(false)}
        >
          <Pressable
            style={[
              styles.searchDialog,
              {
                backgroundColor: chrome.popoverBg,
                borderColor: chrome.borderStrong,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View
              style={[
                styles.searchInputRow,
                { borderBottomColor: chrome.border },
              ]}
            >
              <Ionicons name="search" size={17} color={chrome.muted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={tr("Jump to any module, screen, or quick action...")}
                placeholderTextColor={chrome.muted}
                autoFocus
                style={[styles.searchInput, { color: chrome.text }]}
              />
              <Pressable
                onPress={() => setSearchOpen(false)}
                style={[styles.escBadge, { backgroundColor: chrome.surface }]}
              >
                <Text style={[styles.escText, { color: chrome.muted }]}>
                  ESC
                </Text>
              </Pressable>
            </View>

            <ScrollView
              style={styles.searchList}
              keyboardShouldPersistTaps="handled"
            >
              {filteredCommands.length === 0 ? (
                <View style={styles.emptySearch}>
                  <Text
                    style={[styles.emptySearchText, { color: chrome.muted }]}
                  >
                    No matching destinations for &ldquo;{searchQuery}&rdquo;
                  </Text>
                </View>
              ) : (
                filteredCommands.map((cmd) => (
                  <SearchResultRow
                    key={cmd.id}
                    cmd={cmd}
                    chrome={chrome}
                    onPress={() => {
                      setSearchOpen(false);
                      cmd.onPress();
                    }}
                  />
                ))
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function RailButton({
  label,
  icon,
  activeIcon,
  active,
  popoverOpen,
  badgeCount,
  chrome,
  onPress,
  onHoverIn,
  onHoverOut,
}: {
  label: string;
  icon: IconName;
  activeIcon: IconName;
  active: boolean;
  popoverOpen?: boolean;
  badgeCount?: number;
  chrome: ShellChromePalette;
  onPress: () => void;
  onHoverIn?: () => void;
  onHoverOut?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  const highlighted = active || Boolean(popoverOpen) || hovered;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr(label)}
      accessibilityState={{ expanded: Boolean(popoverOpen) }}
      onPress={onPress}
      onHoverIn={() => {
        setHovered(true);
        onHoverIn?.();
      }}
      onHoverOut={() => {
        setHovered(false);
        onHoverOut?.();
      }}
      style={({ pressed }) => [
        styles.railBtn,
        WEB_INTERACTIVE_STYLE,
        hovered && !active && !popoverOpen && { backgroundColor: chrome.hover },
        active && { backgroundColor: chrome.active },
        popoverOpen && {
          backgroundColor: chrome.hover,
          borderWidth: 1,
          borderColor: chrome.borderStrong,
        },
        pressed && styles.pressedOpacity,
      ]}
    >
      <View style={styles.railIconWrap}>
        <Ionicons
          name={highlighted ? activeIcon : icon}
          size={19}
          color={highlighted ? chrome.text : chrome.muted}
        />
        {badgeCount && badgeCount > 0 ? (
          <View style={styles.railBadgeDot} />
        ) : null}
      </View>
      <Text
        style={[
          styles.railBtnLabel,
          { color: highlighted ? chrome.text : chrome.muted },
          highlighted && styles.railBtnLabelActive,
        ]}
        numberOfLines={1}
      >
        {tr(label)}
      </Text>
    </Pressable>
  );
}

function DrawerNavItem({
  icon,
  label,
  active,
  badge,
  badgeColor,
  chrome,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  badge?: string;
  badgeColor?: string;
  chrome: ShellChromePalette;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  const emphasized = Boolean(active) || hovered;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.drawerItem,
        WEB_INTERACTIVE_STYLE,
        hovered &&
          !active && {
            backgroundColor: chrome.hover,
            transform: [{ translateX: 2 }],
          },
        active && { backgroundColor: chrome.active },
        pressed && styles.pressedOpacity,
      ]}
    >
      <View style={styles.drawerItemLeft}>
        <Ionicons
          name={icon}
          size={15}
          color={emphasized ? chrome.text : chrome.muted}
        />
        <Text
          style={[
            styles.drawerItemLabel,
            { color: emphasized ? chrome.text : chrome.textSecondary },
            emphasized && styles.drawerItemLabelActive,
          ]}
          numberOfLines={1}
        >
          {tr(label)}
        </Text>
      </View>
      {badge ? (
        <View
          style={[
            styles.drawerBadge,
            { backgroundColor: badgeColor || chrome.coral },
          ]}
        >
          <Text style={styles.drawerBadgeText}>{badge}</Text>
        </View>
      ) : hovered ? (
        <Ionicons name="chevron-forward" size={13} color={chrome.muted} />
      ) : null}
    </Pressable>
  );
}

function DrawerColorItem({
  color,
  icon,
  label,
  active,
  chrome,
  onPress,
}: {
  color: string;
  icon: IconName;
  label: string;
  active?: boolean;
  chrome: ShellChromePalette;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  const emphasized = Boolean(active) || hovered;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.drawerItem,
        WEB_INTERACTIVE_STYLE,
        hovered &&
          !active && {
            backgroundColor: chrome.hover,
            transform: [{ translateX: 2 }],
          },
        active && { backgroundColor: chrome.active },
        pressed && styles.pressedOpacity,
      ]}
    >
      <View style={styles.drawerItemLeft}>
        <View
          style={[
            styles.colorSquare,
            { backgroundColor: color },
            hovered && { transform: [{ scale: 1.08 }] },
          ]}
        >
          <Ionicons name={icon} size={11} color="#FFFFFF" />
        </View>
        <Text
          style={[
            styles.drawerItemLabel,
            { color: emphasized ? chrome.text : chrome.textSecondary },
            emphasized && styles.drawerItemLabelActive,
          ]}
          numberOfLines={1}
        >
          {tr(label)}
        </Text>
      </View>
      {hovered ? (
        <Ionicons name="chevron-forward" size={13} color={chrome.muted} />
      ) : null}
    </Pressable>
  );
}

function HomeDrawerContent({
  currentRouteName,
  inboxAlertCount,
  chrome,
  onOpenModule,
  onOpenTaskInbox,
  onOpenHealthTab,
  onNavigate,
}: {
  currentRouteName: string;
  inboxAlertCount: number;
  chrome: ShellChromePalette;
  onOpenModule: (mod: DesktopModuleKey) => void;
  onOpenTaskInbox: () => void;
  onOpenHealthTab: (
    tab:
      | "HealthToday"
      | "HealthDiary"
      | "HealthCoach"
      | "HealthProgress"
      | "HealthGoals"
  ) => void;
  onNavigate: (routeName: string, params?: Record<string, any>) => void;
}) {
  const { tr } = useAppPreferences();
  return (
    <>
      <Text style={[styles.drawerModuleTitle, { color: chrome.muted }]}>
        {tr("Personal hub")}
      </Text>
      <DrawerNavItem
        icon="home-outline"
        label="Overview"
        active={currentRouteName === "Today" || currentRouteName === "MainTabs"}
        chrome={chrome}
        onPress={() => onOpenModule("home")}
      />
      <DrawerNavItem
        icon="notifications-outline"
        label="Task Inbox"
        badge={inboxAlertCount > 0 ? String(inboxAlertCount) : undefined}
        chrome={chrome}
        onPress={onOpenTaskInbox}
      />
      <DrawerNavItem
        icon="sparkles-outline"
        label="Gemini Coach"
        badge="AI"
        badgeColor="#4F46E5"
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthCoach")}
      />

      <View
        style={[styles.drawerDivider, { backgroundColor: chrome.divider }]}
      />
      <Text style={[styles.drawerSectionHeader, { color: chrome.muted }]}>
        {tr("Pinned modules")}
      </Text>
      <DrawerColorItem
        color={chrome.tasks}
        icon="checkbox-outline"
        label="Task workspace"
        chrome={chrome}
        onPress={() => onOpenModule("tasks")}
      />
      <DrawerColorItem
        color={chrome.money}
        icon="bar-chart-outline"
        label="Money dashboard"
        chrome={chrome}
        onPress={() => onNavigate("MoneyDashboard")}
      />
      <DrawerColorItem
        color={chrome.health}
        icon="heart-outline"
        label="Today's health"
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthToday")}
      />
      <DrawerColorItem
        color={chrome.amber}
        icon="settings-outline"
        label="Settings"
        active={currentRouteName === "Settings"}
        chrome={chrome}
        onPress={() => onNavigate("Settings")}
      />
    </>
  );
}

function TasksDrawerContent({
  currentRouteName,
  tasksBridge,
  chrome,
  onOpenTasks,
  onNavigate,
}: {
  currentRouteName: string;
  tasksBridge: ReturnType<typeof useDesktopShell>["tasksBridge"];
  chrome: ShellChromePalette;
  onOpenTasks: () => void;
  onNavigate: (routeName: string, params?: Record<string, any>) => void;
}) {
  const { tr } = useAppPreferences();
  // TaskList stays mounted under pushed screens (e.g. Categories), so only
  // reflect its section highlight while the workspace itself is visible.
  const onTaskWorkspace =
    currentRouteName === "Tasks" || currentRouteName === "TaskList";
  const selectSection = (
    section: "home" | "inbox" | "my_tasks" | "projects"
  ) => {
    if (tasksBridge) {
      tasksBridge.onSelectSection(section);
    }
    if (currentRouteName !== "Tasks" && currentRouteName !== "TaskList") {
      onOpenTasks();
    }
  };

  return (
    <>
      <Text style={[styles.drawerModuleTitle, { color: chrome.muted }]}>
        {tr("Tasks")}
      </Text>
      <DrawerNavItem
        icon="home-outline"
        label="Home"
        active={onTaskWorkspace && tasksBridge?.activeSection === "home"}
        chrome={chrome}
        onPress={() => selectSection("home")}
      />
      <DrawerNavItem
        icon="notifications-outline"
        label="Inbox"
        active={onTaskWorkspace && tasksBridge?.activeSection === "inbox"}
        badge={
          tasksBridge && tasksBridge.inboxAlertCount > 0
            ? String(tasksBridge.inboxAlertCount)
            : undefined
        }
        chrome={chrome}
        onPress={() => selectSection("inbox")}
      />
      <DrawerNavItem
        icon="checkmark-circle-outline"
        label="My tasks"
        active={onTaskWorkspace && tasksBridge?.activeSection === "my_tasks"}
        chrome={chrome}
        onPress={() => selectSection("my_tasks")}
      />
      <DrawerNavItem
        icon="grid-outline"
        label="Categories"
        active={currentRouteName === "TaskCategoryList"}
        chrome={chrome}
        onPress={() => onNavigate("TaskCategoryList")}
      />

      <View
        style={[styles.drawerDivider, { backgroundColor: chrome.divider }]}
      />
      <View style={styles.drawerSectionRow}>
        <Text style={[styles.drawerSectionHeader, { color: chrome.muted }]}>
          {tr("Projects")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create project"
          onPress={() => {
            if (tasksBridge) {
              tasksBridge.onOpenCreateProject();
            } else {
              onOpenTasks();
            }
          }}
          style={styles.drawerAddIconBtn}
        >
          <Ionicons name="add" size={15} color={chrome.muted} />
        </Pressable>
      </View>

      {tasksBridge && tasksBridge.projects.length > 0 ? (
        tasksBridge.projects.map((proj) => (
          <DrawerColorItem
            key={proj.id}
            color={proj.iconColor || chrome.tasks}
            icon={proj.isShared ? "people-outline" : "list-outline"}
            label={proj.name}
            active={
              onTaskWorkspace &&
              tasksBridge.activeSection === "project_detail" &&
              tasksBridge.activeProjectId === proj.id
            }
            chrome={chrome}
            onPress={() => {
              tasksBridge.onSelectProject(proj.id);
              if (
                currentRouteName !== "Tasks" &&
                currentRouteName !== "TaskList"
              ) {
                onOpenTasks();
              }
            }}
          />
        ))
      ) : (
        <DrawerColorItem
          color={chrome.tasks}
          icon="list-outline"
          label="Personal to-dos"
          chrome={chrome}
          onPress={onOpenTasks}
        />
      )}
    </>
  );
}

function MoneyDrawerContent({
  currentRouteName,
  chrome,
  onOpenOverview,
  onNavigate,
}: {
  currentRouteName: string;
  chrome: ShellChromePalette;
  onOpenOverview: () => void;
  onNavigate: (routeName: string, params?: Record<string, any>) => void;
}) {
  const { tr } = useAppPreferences();
  return (
    <>
      <Text style={[styles.drawerModuleTitle, { color: chrome.muted }]}>
        {tr("Money Management")}
      </Text>
      <DrawerNavItem
        icon="home-outline"
        label="Overview"
        active={
          currentRouteName === "Money" || currentRouteName === "MoneyManagement"
        }
        chrome={chrome}
        onPress={onOpenOverview}
      />
      <DrawerNavItem
        icon="bar-chart-outline"
        label="Dashboard"
        active={currentRouteName === "MoneyDashboard"}
        chrome={chrome}
        onPress={() => onNavigate("MoneyDashboard")}
      />
      <DrawerNavItem
        icon="list-outline"
        label="Transactions"
        active={
          currentRouteName === "MoneyList" ||
          currentRouteName === "MoneyDetail" ||
          currentRouteName === "MoneyEdit"
        }
        chrome={chrome}
        onPress={() => onNavigate("MoneyList")}
      />
      <DrawerNavItem
        icon="wallet-outline"
        label="Accounts"
        active={
          currentRouteName === "MoneyAccounts" ||
          currentRouteName === "MoneyAccountForm"
        }
        chrome={chrome}
        onPress={() => onNavigate("MoneyAccounts")}
      />
      <DrawerNavItem
        icon="repeat-outline"
        label="Recurring"
        active={
          currentRouteName === "MoneyRecurring" ||
          currentRouteName === "MoneyRecurringForm"
        }
        chrome={chrome}
        onPress={() => onNavigate("MoneyRecurring")}
      />

      <View
        style={[styles.drawerDivider, { backgroundColor: chrome.divider }]}
      />
      <Text style={[styles.drawerSectionHeader, { color: chrome.muted }]}>
        {tr("Planning & wealth")}
      </Text>
      <DrawerColorItem
        color={chrome.tasks}
        icon="trending-up-outline"
        label="Forecast"
        active={currentRouteName === "MoneyForecast"}
        chrome={chrome}
        onPress={() => onNavigate("MoneyForecast")}
      />
      <DrawerColorItem
        color={chrome.money}
        icon="pie-chart-outline"
        label="Investments"
        active={
          currentRouteName === "MoneyInvestments" ||
          currentRouteName === "MoneyHoldingDetail" ||
          currentRouteName === "MoneyHoldingForm"
        }
        chrome={chrome}
        onPress={() => onNavigate("MoneyInvestments")}
      />
      <DrawerColorItem
        color={chrome.amber}
        icon="receipt-outline"
        label="Debts & planner"
        active={
          currentRouteName === "MoneyDebts" ||
          currentRouteName === "MoneyDebtPlanner" ||
          currentRouteName === "MoneyDebtForm"
        }
        chrome={chrome}
        onPress={() => onNavigate("MoneyDebts")}
      />
      <DrawerColorItem
        color="#64748B"
        icon="options-outline"
        label="Preferences"
        active={currentRouteName === "MoneyPreferences"}
        chrome={chrome}
        onPress={() => onNavigate("MoneyPreferences")}
      />
    </>
  );
}

function HealthDrawerContent({
  currentRouteName,
  chrome,
  onOpenHealthTab,
  onNavigate,
}: {
  currentRouteName: string;
  chrome: ShellChromePalette;
  onOpenHealthTab: (
    tab:
      | "HealthToday"
      | "HealthDiary"
      | "HealthCoach"
      | "HealthProgress"
      | "HealthGoals"
  ) => void;
  onNavigate: (routeName: string, params?: Record<string, any>) => void;
}) {
  const { tr } = useAppPreferences();
  return (
    <>
      <Text style={[styles.drawerModuleTitle, { color: chrome.muted }]}>
        {tr("Health & Fitness")}
      </Text>
      <DrawerNavItem
        icon="sunny-outline"
        label="Today"
        active={
          currentRouteName === "HealthToday" ||
          currentRouteName === "Health" ||
          currentRouteName === "HealthFitness"
        }
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthToday")}
      />
      <DrawerNavItem
        icon="book-outline"
        label="Diary"
        active={currentRouteName === "HealthDiary"}
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthDiary")}
      />
      <DrawerNavItem
        icon="barbell-outline"
        label="Workouts"
        active={
          currentRouteName === "HealthWorkouts" ||
          currentRouteName === "HealthVideo"
        }
        chrome={chrome}
        onPress={() => onNavigate("HealthWorkouts")}
      />
      <DrawerNavItem
        icon="stats-chart-outline"
        label="Progress"
        active={currentRouteName === "HealthProgress"}
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthProgress")}
      />
      <DrawerNavItem
        icon="flag-outline"
        label="Goals"
        active={currentRouteName === "HealthGoals"}
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthGoals")}
      />
      <DrawerNavItem
        icon="sparkles-outline"
        label="AI Coach"
        active={currentRouteName === "HealthCoach"}
        badge="Gemini"
        badgeColor={chrome.health}
        chrome={chrome}
        onPress={() => onOpenHealthTab("HealthCoach")}
      />

      <View
        style={[styles.drawerDivider, { backgroundColor: chrome.divider }]}
      />
      <Text style={[styles.drawerSectionHeader, { color: chrome.muted }]}>
        {tr("Quick log")}
      </Text>
      <DrawerColorItem
        color={chrome.coral}
        icon="restaurant-outline"
        label="Log meal"
        active={currentRouteName === "HealthLogMeal"}
        chrome={chrome}
        onPress={() => onNavigate("HealthLogMeal")}
      />
      <DrawerColorItem
        color={chrome.tasks}
        icon="walk-outline"
        label="Log exercise"
        active={currentRouteName === "HealthLogExercise"}
        chrome={chrome}
        onPress={() => onNavigate("HealthLogExercise")}
      />
      <DrawerColorItem
        color="#6366F1"
        icon="moon-outline"
        label="Log sleep"
        active={currentRouteName === "HealthLogSleep"}
        chrome={chrome}
        onPress={() => onNavigate("HealthLogSleep")}
      />
      <DrawerColorItem
        color={chrome.money}
        icon="scale-outline"
        label="Log weight"
        active={currentRouteName === "HealthLogWeight"}
        chrome={chrome}
        onPress={() => onNavigate("HealthLogWeight")}
      />
    </>
  );
}

function CreateOption({
  icon,
  color,
  label,
  sub,
  chrome,
  onPress,
}: {
  icon: IconName;
  color: string;
  label: string;
  sub: string;
  chrome: ShellChromePalette;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.createOptionRow,
        WEB_INTERACTIVE_STYLE,
        hovered && {
          backgroundColor: chrome.hover,
          transform: [{ translateX: 2 }],
        },
        pressed && { backgroundColor: chrome.active },
      ]}
    >
      <View
        style={[styles.createOptionIcon, { backgroundColor: `${color}22` }]}
      >
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <View style={styles.searchResultCopy}>
        <Text style={[styles.createOptionLabel, { color: chrome.text }]}>
          {tr(label)}
        </Text>
        <Text style={[styles.createOptionSub, { color: chrome.muted }]}>
          {tr(sub)}
        </Text>
      </View>
      {hovered ? (
        <Ionicons name="chevron-forward" size={14} color={chrome.muted} />
      ) : null}
    </Pressable>
  );
}

function AccountMenuItem({
  icon,
  label,
  chrome,
  danger = false,
  isDarkmode = true,
  onPress,
}: {
  icon: IconName;
  label: string;
  chrome: ShellChromePalette;
  danger?: boolean;
  isDarkmode?: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  const dangerColor = isDarkmode ? "#F87171" : "#DC2626";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.accountMenuItem,
        WEB_INTERACTIVE_STYLE,
        hovered && {
          backgroundColor: danger
            ? isDarkmode
              ? "rgba(248, 113, 113, 0.14)"
              : "rgba(220, 38, 38, 0.08)"
            : chrome.hover,
          transform: [{ translateX: 2 }],
        },
        pressed && { backgroundColor: chrome.active },
      ]}
    >
      <Ionicons
        name={icon}
        size={19}
        color={
          danger ? dangerColor : hovered ? chrome.text : chrome.textSecondary
        }
      />
      <Text
        style={[
          styles.accountMenuLabel,
          { color: danger ? dangerColor : chrome.text },
        ]}
      >
        {tr(label)}
      </Text>
    </Pressable>
  );
}

function SearchResultRow({
  cmd,
  chrome,
  onPress,
}: {
  cmd: QuickCommandItem;
  chrome: ShellChromePalette;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { tr } = useAppPreferences();
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.searchResultRow,
        WEB_INTERACTIVE_STYLE,
        hovered && {
          backgroundColor: chrome.hover,
          transform: [{ translateX: 2 }],
        },
        pressed && { backgroundColor: chrome.active },
      ]}
    >
      <View
        style={[
          styles.searchResultIcon,
          { backgroundColor: `${cmd.accent}22` },
        ]}
      >
        <Ionicons name={cmd.icon} size={16} color={cmd.accent} />
      </View>
      <View style={styles.searchResultCopy}>
        <Text style={[styles.searchResultTitle, { color: chrome.text }]}>
          {tr(cmd.label)}
        </Text>
        <Text
          style={[styles.searchResultSub, { color: chrome.muted }]}
          numberOfLines={1}
        >
          {tr(cmd.subtitle)}
        </Text>
      </View>
      <Ionicons
        name="return-down-back"
        size={14}
        color={hovered ? chrome.text : chrome.muted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    height: 48,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
  },
  topLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconSquareBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  createPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderRadius: 16,
    paddingLeft: 5,
    paddingRight: 12,
    paddingVertical: 4,
  },
  createPlusCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: ACCENTS.coral,
    alignItems: "center",
    justifyContent: "center",
  },
  createPillLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  searchPill: {
    flex: 1,
    maxWidth: 420,
    marginHorizontal: 16,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 12,
    paddingRight: 8,
  },
  searchPillLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  searchPlaceholder: {
    fontSize: 12,
  },
  kbdRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  kbdCap: {
    minWidth: 18,
    height: 18,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  kbdText: {
    fontSize: 10,
    fontWeight: "600",
  },
  body: {
    flex: 1,
    flexDirection: "row",
    position: "relative",
    overflow: "hidden",
  },
  iconRail: {
    width: 60,
    borderRightWidth: 1,
    paddingTop: 10,
    paddingBottom: 14,
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 45,
  },
  railPopoverBackdrop: {
    position: "absolute",
    top: 0,
    left: 60,
    right: 0,
    bottom: 0,
    backgroundColor: "transparent",
    zIndex: 40,
  },
  railPopoverCard: {
    position: "absolute",
    left: 66,
    width: 248,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    zIndex: 50,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 14,
  },
  railPopoverScrollContent: {
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  railTopGroup: {
    alignItems: "center",
    gap: 6,
  },
  railBottomGroup: {
    alignItems: "center",
    gap: 10,
  },
  railBtn: {
    width: 48,
    height: 48,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  railIconWrap: {
    position: "relative",
  },
  railBadgeDot: {
    position: "absolute",
    top: -2,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: ACCENTS.coral,
  },
  railBtnLabel: {
    fontSize: 10,
    fontWeight: "500",
  },
  railBtnLabelActive: {
    fontWeight: "700",
  },
  avatarCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: ACCENTS.avatarBg,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 11,
    fontWeight: "800",
  },
  drawerContainer: {
    overflow: "hidden",
  },
  drawerInner: {
    width: 224,
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  drawerScrollContent: {
    paddingBottom: 16,
  },
  drawerModuleTitle: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.3,
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  drawerItem: {
    height: 33,
    borderRadius: 6,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  drawerItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flex: 1,
  },
  drawerItemLabel: {
    fontSize: 12.5,
    fontWeight: "500",
    flexShrink: 1,
  },
  drawerItemLabelActive: {
    fontWeight: "600",
  },
  drawerBadge: {
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  drawerBadgeText: {
    color: "#FFFFFF",
    fontSize: 9.5,
    fontWeight: "700",
  },
  drawerDivider: {
    height: 1,
    marginVertical: 12,
  },
  drawerSectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 4,
    marginBottom: 4,
  },
  drawerSectionHeader: {
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  drawerAddIconBtn: {
    width: 22,
    height: 22,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  colorSquare: {
    width: 18,
    height: 18,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  drawerFooterCard: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 3,
  },
  footerStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: ACCENTS.money,
  },
  footerStatusTitle: {
    fontSize: 11,
    fontWeight: "600",
  },
  footerStatusSub: {
    fontSize: 10,
  },
  workspacePane: {
    flex: 1,
    overflow: "hidden",
  },
  pressedOpacity: {
    opacity: 0.78,
  },
  popoverBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.28)",
    paddingTop: 54,
    paddingLeft: 56,
  },
  createPopover: {
    width: 260,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 4,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 8,
  },
  popoverTitle: {
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  createOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 8,
  },
  createOptionIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  createOptionLabel: {
    fontSize: 13,
    fontWeight: "600",
  },
  createOptionSub: {
    fontSize: 11,
  },
  accountPopoverBackdrop: {
    flex: 1,
    backgroundColor: "transparent",
    justifyContent: "flex-end",
    alignItems: "flex-start",
    paddingLeft: 68,
    paddingBottom: 14,
  },
  accountPopoverCard: {
    width: 280,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  accountHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  accountHeaderAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  accountHeaderAvatarText: {
    fontSize: 15,
    fontWeight: "700",
  },
  accountHeaderInfo: {
    flex: 1,
    gap: 2,
  },
  accountNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  accountDisplayName: {
    fontSize: 14.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  accountStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: ACCENTS.money,
  },
  accountEmail: {
    fontSize: 12,
  },
  accountDivider: {
    height: 1,
  },
  accountMenuSection: {
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  accountMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
  },
  accountMenuLabel: {
    fontSize: 14,
    fontWeight: "500",
  },
  searchBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    paddingTop: 76,
  },
  searchDialog: {
    width: 540,
    maxWidth: "90%",
    maxHeight: "72%",
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 12,
  },
  searchInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  escBadge: {
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  escText: {
    fontSize: 10,
    fontWeight: "700",
  },
  searchList: {
    padding: 8,
  },
  emptySearch: {
    paddingVertical: 28,
    alignItems: "center",
  },
  emptySearchText: {
    fontSize: 13,
  },
  searchResultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
  },
  searchResultIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  searchResultCopy: {
    flex: 1,
  },
  searchResultTitle: {
    fontSize: 13,
    fontWeight: "600",
  },
  searchResultSub: {
    fontSize: 11.5,
  },
});
