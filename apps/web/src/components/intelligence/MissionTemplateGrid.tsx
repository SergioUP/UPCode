import { cn } from "../../lib/utils";
import { MissionGlyph } from "./MissionGlyph";
import { MISSION_TEMPLATES, type MissionTemplate } from "./missionTemplates";

export function MissionTemplateGrid({
  onSelect,
  selected,
  disabled,
  compact,
}: {
  readonly onSelect: (template: MissionTemplate) => void;
  readonly selected?: MissionTemplate["id"] | undefined;
  readonly disabled?: boolean | undefined;
  readonly compact?: boolean | undefined;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-2", compact && "sm:grid-cols-3 lg:grid-cols-4")}>
      {MISSION_TEMPLATES.map((template) => (
        <button
          data-studio-interactive
          key={template.id}
          type="button"
          disabled={disabled}
          aria-pressed={selected === undefined ? undefined : selected === template.id}
          onClick={() => onSelect(template)}
          className={cn(
            "group flex min-w-0 flex-col items-start gap-2 rounded-xl border border-border bg-card/55 p-3 text-left outline-none hover:border-primary/45 hover:bg-card/90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55 motion-safe:transition-colors",
            selected === template.id && "border-primary/65 bg-accent/70",
            compact && "gap-1.5 p-2.5",
          )}
        >
          <MissionGlyph
            icon={{ kind: "lucide", name: template.icon, color: template.color }}
            className={cn(
              "motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5",
              compact && "size-7",
            )}
          />
          <span className="text-sm leading-tight font-semibold">{template.label}</span>
          <span className="text-xs leading-snug text-muted-foreground">{template.description}</span>
        </button>
      ))}
    </div>
  );
}
