// 工作台全局按钮点击委托、工具栏动作分发与键盘快捷键总控门面
import { WB_EVENTS_ACTIONS_DRAWER_LINES } from './wb-events-actions/drawer-import.mjs';
import { WB_EVENTS_ACTIONS_CHROME_LINES } from './wb-events-actions/chrome-dispatch.mjs';
import { WB_EVENTS_ACTIONS_KEYS_LINES } from './wb-events-actions/action-keys.mjs';

export function buildWbEventsActions() {
  return [
    ...WB_EVENTS_ACTIONS_DRAWER_LINES,
    ...WB_EVENTS_ACTIONS_CHROME_LINES,
    ...WB_EVENTS_ACTIONS_KEYS_LINES
  ].join('\n');
}
