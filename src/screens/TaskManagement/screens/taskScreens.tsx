import React from "react";
import TaskAdd from "./TaskAdd";
import TaskList from "./TaskList";
import TaskDetail from "./TaskDetail";
import TaskEdit from "./TaskEdit";
import TaskCategoryList from "./TaskCategoryList";
import TaskCategoryAdd from "./TaskCategoryAdd";

export type { TaskParamList } from "../types/taskNavigation";

export function taskScreens(Stack: { Screen: any; Group: any }) {
  return (
    <Stack.Group screenOptions={{ headerShown: false }}>
      <Stack.Screen name="TaskAdd" component={TaskAdd} />
      <Stack.Screen name="TaskList" component={TaskList} />
      <Stack.Screen name="TaskDetail" component={TaskDetail} />
      <Stack.Screen name="TaskEdit" component={TaskEdit} />
      <Stack.Screen name="TaskCategoryList" component={TaskCategoryList} />
      <Stack.Screen name="TaskCategoryAdd" component={TaskCategoryAdd} />
    </Stack.Group>
  );
}
