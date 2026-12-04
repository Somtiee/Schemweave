import {
  AppWindow,
  ArrowLeftRight,
  ChartColumn,
  FileStack,
  FlaskConical,
  GitBranch,
  HardDrive,
  History,
  LayoutDashboard,
  Link2,
  ListChecks,
  Network,
  Play,
  Rocket,
  Settings,
  ShieldCheck,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { PRIMARY_NAV } from "./routes";

export interface AppNavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** The module this destination belongs to. The 11 module entries are the primary navigation (Requirement 11.6). */
  module?: string;
}

export interface AppNavGroup {
  label: string;
  items: AppNavItem[];
}

const moduleFor = (path: string) => PRIMARY_NAV.find((n) => n.path === path)?.label;
const item = (path: string, label: string, icon: LucideIcon): AppNavItem => ({ path, label, icon, module: moduleFor(path) });

export const APP_NAV_GROUPS: AppNavGroup[] = [
  { label: "Project", items: [item("/workspace", "Overview", LayoutDashboard)] },
  {
    label: "Build",
    items: [item("/import", "Documents", FileStack), item("/explorer", "Document explorer", Network), item("/schema", "Schema", Table2), item("/rules", "Rule review", ListChecks), item("/workflow", "Workflows", GitBranch), item("/studio", "Application studio", AppWindow)],
  },
  {
    label: "Validate",
    items: [item("/lab", "Simulation lab", FlaskConical), item("/guard", "Validation center", ShieldCheck), item("/trace", "Source inspector", Link2)],
  },
  {
    label: "Operate",
    items: [item("/runtime", "Runtime", Play), item("/analytics", "Analytics", ChartColumn), item("/publish", "Publishing", Rocket), item("/history", "Version history", History)],
  },
  { label: "Manage", items: [item("/port", "Import and export", ArrowLeftRight), item("/data", "Data and privacy", HardDrive), item("/settings", "Settings", Settings)] },
];

export const APP_NAV_ITEMS: AppNavItem[] = APP_NAV_GROUPS.flatMap((g) => g.items);

/** The four destinations on the mobile tab bar. Everything else is behind "More". */
export const MOBILE_TABS = ["/workspace", "/import", "/schema", "/guard"] as const;

export function navItemFor(path: string): AppNavItem | undefined {
  return APP_NAV_ITEMS.find((n) => n.path === path);
}
