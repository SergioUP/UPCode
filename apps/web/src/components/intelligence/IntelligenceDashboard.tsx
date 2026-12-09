import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  RadarIcon,
} from "lucide-react";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import type { ReactNode } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import {
  intelligenceMissionsAtom,
  recentMissionDispatchesAtom,
} from "../../state/intelligenceActivity";
import { environmentThreadDetails } from "../../state/threads";
import { Button } from "../ui/button";
import { MissionGlyph } from "./MissionGlyph";
import { MissionTemplateGrid } from "./MissionTemplateGrid";
import { readMissionFindings } from "./missionFindings";
import { CUSTOM_MISSION_TEMPLATE, type MissionTemplate } from "./missionTemplates";

const MAX_RECENT_FINDINGS = 6;

const dashboardAtom = Atom.make((get) => {
  const findings = get(recentMissionDispatchesAtom)
    .flatMap(({ environmentId, mission, dispatch }) => {
      const { threadId, messageId } = dispatch;
      const thread = get(environmentThreadDetails.threadAtom({ environmentId, threadId }));
      const report = thread && readMissionFindings(thread.projection, mission.id, messageId);
      if (!report) return [];
      return report.findings.map((finding, index) => ({
        ...finding,
        key: `${environmentId}:${messageId}:${index}`,
        mission,
        environmentId,
        threadId,
        completedAt: DateTime.toEpochMillis(report.completedAt),
      }));
    })
    .sort((left, right) => right.completedAt - left.completedAt)
    .slice(0, MAX_RECENT_FINDINGS);
  return {
    activeCount: get(intelligenceMissionsAtom).filter(({ mission }) => mission.enabled).length,
    findings,
  };
}).pipe(Atom.setIdleTTL(0));

export function IntelligenceDashboard({
  canCreate,
  onCreate,
  children,
}: {
  readonly canCreate: boolean;
  readonly onCreate: (template: MissionTemplate) => void;
  readonly children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useLocalStorage(
    "upcode:intelligence:library-collapsed",
    false,
    Schema.Boolean,
  );
  const dashboard = useAtomValue(dashboardAtom);

  return (
    <div
      className={cn(
        "grid w-full max-w-[88rem] items-start gap-5 px-4 pt-5 pb-12 sm:px-6 @3xl/intelligence:gap-6",
        collapsed
          ? "@3xl/intelligence:grid-cols-[auto_minmax(0,44rem)]"
          : "@3xl/intelligence:grid-cols-[minmax(17rem,21rem)_minmax(0,44rem)]",
      )}
    >
      <aside
        className={cn(
          collapsed
            ? "lg:sticky lg:top-4"
            : "rounded-xl border border-border bg-card/35 p-3 sm:p-4",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          {!collapsed ? <h2 className="text-xl font-semibold">Mission Library</h2> : null}
          <Button
            variant="ghost"
            size={collapsed ? "sm" : "icon-sm"}
            aria-expanded={!collapsed}
            aria-controls="mission-library"
            aria-label={collapsed ? "Show Mission Library" : "Collapse Mission Library"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <>
                <PanelLeftOpenIcon />
                <span>Mission Library</span>
              </>
            ) : (
              <PanelLeftCloseIcon />
            )}
          </Button>
        </div>
        <div id="mission-library" hidden={collapsed}>
          <p className="mt-1 mb-3 text-xs text-muted-foreground">
            Start with a template and tailor it to your project.
          </p>
          <div className="max-h-64 overflow-y-auto @3xl/intelligence:max-h-none @3xl/intelligence:overflow-visible">
            <MissionTemplateGrid disabled={!canCreate} onSelect={onCreate} />
          </div>
        </div>
      </aside>
      <div className="min-w-0 space-y-6">
        <section aria-labelledby="my-missions-title" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <h2 id="my-missions-title" className="text-xl font-semibold">
                My Missions
              </h2>
              <span className="text-xs text-muted-foreground">{dashboard.activeCount} active</span>
              <span
                aria-hidden="true"
                data-studio-radar={dashboard.activeCount > 0 ? "active" : "idle"}
                key={dashboard.findings[0]?.key ?? "idle"}
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!canCreate}
              onClick={() => onCreate(CUSTOM_MISSION_TEMPLATE)}
            >
              <PlusIcon /> New mission
            </Button>
          </div>
          {children}
        </section>
        <section aria-labelledby="recent-findings-title" className="space-y-3">
          <h2 id="recent-findings-title" className="text-xl font-semibold">
            Recent Discoveries
          </h2>
          {dashboard.findings.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {dashboard.findings.map((finding) => (
                <li
                  key={finding.key}
                  className="min-w-0 rounded-xl border border-border bg-card/65 p-3"
                >
                  <div className="flex items-center gap-2">
                    <MissionGlyph
                      icon={finding.mission.missionIcon}
                      className="size-6 [&>svg]:size-3"
                    />
                    <span className="truncate text-xs text-muted-foreground">
                      {finding.mission.title}
                    </span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {new Date(finding.completedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold [overflow-wrap:anywhere]">
                    {finding.title}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {finding.summary}
                  </p>
                  <Link
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium hover:underline"
                    to="/$environmentId/$threadId"
                    params={{ environmentId: finding.environmentId, threadId: finding.threadId }}
                  >
                    Open evidence <ArrowUpRightIcon className="size-3" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-card/35 px-4 py-3">
              <RadarIcon className="size-4 shrink-0 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Actionable discoveries from the latest completed mission runs appear here.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
