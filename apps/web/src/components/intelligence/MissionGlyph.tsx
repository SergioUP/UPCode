import type { ProjectIconOverride } from "@upcode/contracts";
import { RadarIcon } from "lucide-react";
import { DynamicIcon, type IconName } from "lucide-react/dynamic";

import { cn } from "../../lib/utils";
import { projectIconColorClassName } from "../../projectIconColors";
import { ProjectMonogram } from "../ProjectMonogram";

const fallbackIcon = () => <RadarIcon />;

export function MissionGlyph({
  icon,
  className,
}: {
  readonly icon?: ProjectIconOverride | undefined;
  readonly className?: string | undefined;
}) {
  const color = icon && icon.kind !== "emoji" ? projectIconColorClassName(icon.color) : undefined;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center rounded-lg border border-current/15 bg-current/6 text-muted-foreground [&>svg]:size-4",
        color,
        className,
      )}
    >
      {icon?.kind === "monogram" ? (
        <ProjectMonogram text={icon.text} color={icon.color} className="size-5" />
      ) : icon?.kind === "emoji" ? (
        icon.emoji
      ) : icon?.kind === "lucide" ? (
        <DynamicIcon name={icon.name as IconName} fallback={fallbackIcon} />
      ) : (
        <RadarIcon />
      )}
    </span>
  );
}
