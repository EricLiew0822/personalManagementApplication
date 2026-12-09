// Shared Money UI pieces and colours (built on rapi-ui).
// To re-theme the whole module, edit LIGHT / DARK only.
import React from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import {
  Button as RapiButton,
  Layout,
  Picker as RapiPicker,
  Text,
  TextInput as RapiTextInput,
  TopNav,
  useTheme,
} from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import ModuleSwitcher from "../../../components/ModuleSwitcher";
import MoneyMoreMenu from "./MoneyMoreMenu";
import { useFloatingTabBarSpace } from "../../../components/FloatingTabBar";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import { palettes } from "../../../theme/appTheme";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

const L = palettes.light;
const D = palettes.dark;

// Base colours come from the shared app theme; chart colours are Money-only.
const LIGHT = {
  page: L.background,
  card: L.surface,
  subtle: L.surfaceSubtle, // cells and bar backgrounds
  border: L.border,
  text: L.text,
  muted: L.textSecondary,
  primary: L.primary, // icons, links, outline buttons
  button: L.primaryStrong, // solid buttons (white text)
  income: L.success,
  expense: L.danger,
  warning: L.warning,
  danger: L.danger, // solid delete button (white text)
  // Charts: each series always keeps the same colour
  chartIncome: "#2A78D6",
  chartSpent: "#EB6834",
  chartInvested: "#4A3AA7",
  chartSaved: "#1BAF7A",
};

const DARK: typeof LIGHT = {
  page: D.background,
  card: D.surface,
  subtle: D.surfaceSubtle,
  border: D.border,
  text: D.text,
  muted: D.textSecondary,
  primary: D.primary,
  button: D.primaryStrong,
  income: D.success,
  expense: D.danger,
  warning: D.warning,
  danger: "#B9362E", // darker than the theme's danger so white text stays readable
  chartIncome: "#3987E5",
  chartSpent: "#D95926",
  chartInvested: "#9085E9",
  chartSaved: "#199E70",
};

export function useMoneyColors() {
  const { isDarkmode } = useTheme();
  return { isDarkmode, ...(isDarkmode ? DARK : LIGHT) };
}

// True when a screen is shown as a Money bottom-tab root (MoneyTabs).
// Tab roots show the module switcher chip + large title instead of a back arrow.
export const MoneyTabRootContext = React.createContext(false);

// Page frame: TopNav (back + dark mode) and scrollable content
export function MoneyScreen({
  title,
  onBack,
  children,
  scroll = true,
  rightIcon,
  onRightPress,
  refreshing,
  onRefresh,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
  scroll?: boolean;
  rightIcon?: IconName;
  onRightPress?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { setTheme } = useTheme();
  const { tr } = useAppPreferences();
  const c = useMoneyColors();
  // Room for the floating glass tab bar (0 when not shown as a tab)
  const tabBarSpace = useFloatingTabBarSpace({ withFab: true });
  const onBarScroll = useCollapseOnScroll();
  const { isDarkmode } = c;
  const isTabRoot = React.useContext(MoneyTabRootContext);
  void setTheme;
  void isDarkmode;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={{ flex: 1 }}
    >
      <Layout backgroundColor={c.page}>
        {isTabRoot ? (
          <View style={[styles.rootHeader, { borderBottomColor: c.border }]}>
            <View style={styles.rootHeaderRow}>
              <ModuleSwitcher current="money" style={{ alignSelf: "center" }} />
              <Text numberOfLines={1} style={{ ...styles.rootHeaderTitle, color: c.text }}>{tr(title)}</Text>
              {rightIcon ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={onRightPress}
                >
                  <Ionicons name={rightIcon} size={22} color={c.text} />
                </TouchableOpacity>
              ) : null}
              {/* Consistent "•••" menu (same on every module) */}
              <MoneyMoreMenu />
            </View>
          </View>
        ) : (
        <TopNav
          backgroundColor={c.page}
          borderColor={c.border}
          middleTextStyle={{ color: c.text }}
          middleContent={tr(title)}
          leftContent={<Ionicons name="chevron-back" size={22} color={c.text} />}
          leftAction={onBack}
          rightContent={
            rightIcon ? (
              <Ionicons name={rightIcon} size={20} color={c.text} />
            ) : undefined
          }
          rightAction={onRightPress}
        />
        )}
        {scroll ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            onScroll={onBarScroll}
            scrollEventThrottle={16}
            contentContainerStyle={[styles.content, tabBarSpace ? { paddingBottom: tabBarSpace } : null]}
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} />
              ) : undefined
            }
          >
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{children}</View>
        )}
      </Layout>
    </KeyboardAvoidingView>
  );
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const c = useMoneyColors();
  const cardStyle = [
    styles.card,
    { backgroundColor: c.card, borderColor: c.border },
    style,
  ];
  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.7} style={cardStyle} onPress={onPress}>
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={cardStyle}>{children}</View>;
}

export function SectionTitle({
  children,
  right,
}: {
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  const c = useMoneyColors();
  const { trNode } = useAppPreferences();
  return (
    <View style={styles.sectionRow}>
      <Text fontWeight="bold" size="lg" style={{ flex: 1, color: c.text }}>
        {trNode(children)}
      </Text>
      {right}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  const c = useMoneyColors();
  const { trNode } = useAppPreferences();
  return (
    <Text size="sm" fontWeight="bold" style={{ ...styles.label, color: c.text }}>
      {trNode(children)}
    </Text>
  );
}

export function Muted({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: any;
}) {
  const c = useMoneyColors();
  const { trNode } = useAppPreferences();
  return (
    <Text size="sm" style={StyleSheet.flatten([{ color: c.muted }, style])}>
      {trNode(children)}
    </Text>
  );
}

// Label-left, value-right row (dot: chart colour swatch)
export function InfoRow({
  label,
  value,
  valueColor,
  bold,
  dot,
}: {
  label: string;
  value: string;
  valueColor?: string;
  bold?: boolean;
  dot?: string;
}) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <View style={styles.infoRow}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text size="sm" style={{ color: c.muted, flex: 1 }}>
        {tr(label)}
      </Text>
      <Text
        size="sm"
        fontWeight={bold ? "bold" : "regular"}
        style={{ color: valueColor ?? c.text }}
      >
        {tr(value)}
      </Text>
    </View>
  );
}

// Row of selectable chips (type, frequency, etc.)
export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <View style={styles.chipRow}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              {
                borderColor: selected ? c.button : c.border,
                backgroundColor: selected ? c.button : c.card,
                opacity: disabled && !selected ? 0.5 : 1,
              },
            ]}
          >
            <Text size="sm" style={{ color: selected ? "#FFF" : c.text }}>
              {tr(o.label)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function Badge({ text, color }: { text: string; color: string }) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <View style={[styles.badge, { backgroundColor: c.subtle }]}>
      <View style={[styles.badgeDot, { backgroundColor: color }]} />
      <Text style={{ ...styles.badgeText, color: c.text }}>{tr(text)}</Text>
    </View>
  );
}

// Coloured notice box (warning, success, info)
export function Banner({
  icon,
  color,
  title,
  children,
}: {
  icon: IconName;
  color: string;
  title: string;
  children?: React.ReactNode;
}) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <View style={[styles.banner, { borderColor: c.border, borderLeftColor: color, backgroundColor: c.card }]}>
      <Ionicons name={icon} size={22} color={color} style={{ marginRight: 10 }} />
      <View style={{ flex: 1 }}>
        <Text fontWeight="bold" style={{ color }}>
          {tr(title)}
        </Text>
        {children}
      </View>
    </View>
  );
}

export function LoadingView({ message = "Loading..." }: { message?: string }) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={c.primary} />
      <Text style={{ marginTop: 10, color: c.muted }}>{tr(message)}</Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: IconName;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <Card style={{ alignItems: "center", paddingVertical: 25 }}>
      <Ionicons name={icon} size={44} color={c.primary} />
      <Text fontWeight="bold" style={{ marginTop: 10, color: c.text }}>
        {tr(title)}
      </Text>
      <Text size="sm" style={{ color: c.muted, textAlign: "center", marginTop: 6 }}>
        {tr(message)}
      </Text>
      {action ? <View style={{ alignSelf: "stretch", marginTop: 15 }}>{action}</View> : null}
    </Card>
  );
}

// Small icon button (edit, delete)
export function IconButton({
  icon,
  color,
  onPress,
}: {
  icon: IconName;
  color?: string;
  onPress: () => void;
}) {
  const c = useMoneyColors();
  return (
    <TouchableOpacity onPress={onPress} hitSlop={10} style={{ padding: 4 }}>
      <Ionicons name={icon} size={20} color={color ?? c.text} />
    </TouchableOpacity>
  );
}

// Same API as rapi-ui, with this module's colours
const BUTTON_HEIGHT = { sm: 40, md: 46, lg: 50 };

export function Button(props: React.ComponentProps<typeof RapiButton>) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  const { status, style, textStyle, text, ...rest } = props;
  const danger = status === "danger";
  const color = danger
    ? props.outline
      ? c.expense
      : c.danger
    : props.outline
      ? c.primary
      : c.button;
  return (
    <RapiButton
      color={color}
      inverseColor="#FFF"
      outlineWidth={1.5}
      {...rest}
      text={typeof text === "string" ? tr(text) : text}
      style={{ borderRadius: 12, minHeight: BUTTON_HEIGHT[props.size ?? "lg"], ...style }}
      textStyle={{ textAlign: "center", ...textStyle }}
    />
  );
}

export function TextInput(props: React.ComponentProps<typeof RapiTextInput>) {
  const c = useMoneyColors();
  return (
    <RapiTextInput
      backgroundColor={c.card}
      borderColor={c.border}
      borderRadius={12}
      {...props}
    />
  );
}

export function Picker(props: React.ComponentProps<typeof RapiPicker>) {
  const c = useMoneyColors();
  return (
    <RapiPicker
      backgroundColor={c.card}
      selectionBackgroundColor={c.card}
      borderColor={c.border}
      borderRadius={10}
      iconColor={c.muted}
      labelColor={c.text}
      closeIconColor={c.expense}
      {...props}
    />
  );
}

export const styles = StyleSheet.create({
  rootHeader: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rootHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 40,
  },
  rootHeaderTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: "800",
  },
  content: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    padding: 16,
    paddingBottom: 64,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 18,
    marginBottom: 10,
  },
  label: {
    marginTop: 15,
    marginBottom: 8,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    gap: 10,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 12,
  },
  banner: {
    flexDirection: "row",
    borderWidth: 1,
    borderLeftWidth: 5,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  spaceBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
});
