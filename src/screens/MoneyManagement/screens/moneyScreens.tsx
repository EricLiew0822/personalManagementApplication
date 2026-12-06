// Adds all Money screens to the host native stack:
//
//   import { MoneyProvider, moneyScreens } from "../../screens/MoneyManagement/moneyScreens";
//
//   <MoneyProvider>
//     <MainStack.Navigator screenOptions={{ headerShown: false }}>
//       ...existing screens
//       {moneyScreens(MainStack)}
//     </MainStack.Navigator>
//   </MoneyProvider>
//
// moneyScreens is a plain function, not a component: use {moneyScreens(MainStack)},
// never <moneyScreens /> (React Navigation only accepts Screen / Group / Fragment)
import React from "react";
import type { MoneyParamList } from "../types/moneyNavigation";
import MoneyManagement from "./MoneyManagement";
import MoneyDashboard from "./MoneyDashboard";
import MoneyAdd from "./MoneyAdd";
import MoneyList from "./MoneyList";
import MoneyDetail from "./MoneyDetail";
import MoneyEdit from "./MoneyEdit";
import MoneyAccounts from "./MoneyAccounts";
import MoneyAccountForm from "./MoneyAccountForm";
import MoneyRecurring from "./MoneyRecurring";
import MoneyRecurringForm from "./MoneyRecurringForm";
import MoneyForecast from "./MoneyForecast";
import MoneyPreferences from "./MoneyPreferences";
import MoneyInvestments from "./MoneyInvestments";
import MoneyHoldingForm from "./MoneyHoldingForm";
import MoneyHoldingDetail from "./MoneyHoldingDetail";
import MoneyDebts from "./MoneyDebts";
import MoneyDebtForm from "./MoneyDebtForm";
import MoneyDebtPlanner from "./MoneyDebtPlanner";

// The Provider wraps the whole navigator: warnings, due reminders, price updates and monthly records run in the background
export { MoneyProvider, useMoney } from "../hooks/MoneyProvider";
export type { MoneyParamList } from "../types/moneyNavigation";

// Record ensures every MoneyParamList screen has a component; a missing one fails to compile
const SCREENS: Record<keyof MoneyParamList, React.ComponentType<any>> = {
  MoneyManagement,
  MoneyDashboard,
  MoneyAdd,
  MoneyList,
  MoneyDetail,
  MoneyEdit,
  MoneyAccounts,
  MoneyAccountForm,
  MoneyRecurring,
  MoneyRecurringForm,
  MoneyForecast,
  MoneyPreferences,
  MoneyInvestments,
  MoneyHoldingForm,
  MoneyHoldingDetail,
  MoneyDebts,
  MoneyDebtForm,
  MoneyDebtPlanner,
};

// Stack = result of createNativeStackNavigator()
export function moneyScreens(Stack: { Screen: any; Group: any }) {
  return (
    // Each screen has its own top bar, so hide the navigator header
    <Stack.Group screenOptions={{ headerShown: false }}>
      {Object.entries(SCREENS).map(([name, component]) => (
        <Stack.Screen key={name} name={name} component={component} />
      ))}
    </Stack.Group>
  );
}
