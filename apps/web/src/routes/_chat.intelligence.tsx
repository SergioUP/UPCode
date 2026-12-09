import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import { useCallback } from "react";

import { ScheduledTasksSettings } from "../components/settings/ScheduledTasksSettings";
import { SettingsScopeProvider } from "../components/settings/SettingsScopeContext";
import { useNavigateToMainApp } from "../components/sidebar/mainAppLocation";
import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useEscapeToGoBack } from "../hooks/useNavigateBack";

const ALL_ENVIRONMENTS = {};
const retainScope = () => {};

function IntelligencePage() {
  const { newMission } = Route.useSearch();
  const navigate = Route.useNavigate();
  const goBack = useNavigateToMainApp();
  useEscapeToGoBack(goBack);
  const clearNewMission = useCallback(() => {
    void navigate({ search: {}, replace: true });
  }, [navigate]);

  return (
    <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <Button size="icon-sm" variant="ghost" aria-label="Back" onClick={() => void goBack()}>
          <ArrowLeftIcon />
        </Button>
        <h1 className="text-sm font-semibold">Intelligence</h1>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade scrollbar-gutter-both @container/intelligence min-h-0 flex-1 overflow-y-auto">
        <SettingsScopeProvider search={ALL_ENVIRONMENTS} onChange={retainScope}>
          <ScheduledTasksSettings
            missionMode
            newMission={newMission === true}
            onNewMissionHandled={clearNewMission}
          />
        </SettingsScopeProvider>
      </div>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/intelligence")({
  validateSearch: (search) => (search.newMission === true ? { newMission: true as const } : {}),
  component: IntelligencePage,
});
