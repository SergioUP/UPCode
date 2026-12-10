import type { AzureDevOpsWorkItemStateOption } from "@upcode/contracts";
import { CalendarDaysIcon, CheckIcon, FlagIcon, FolderIcon, TagIcon } from "lucide-react";

import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { inkOn } from "./issueVisuals";
import {
  personalTaskAccent,
  personalTaskColorIds,
  personalTaskColors,
  type PersonalTaskFields,
  type PersonalTaskPriority,
} from "./personalTasks";

type Details = Pick<
  PersonalTaskFields,
  "project" | "state" | "priority" | "dueDate" | "label" | "color"
>;

const priorities: ReadonlyArray<{ value: PersonalTaskPriority; label: string }> = [
  { value: "low", label: "Baja" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "Alta" },
  { value: "urgent", label: "Urgente" },
];

const selectClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export function PersonalTaskDetails({
  id,
  details,
  column,
  columnColor,
  states,
  projects,
  onChange,
}: {
  readonly id: string;
  readonly details: Details;
  readonly column: string;
  readonly columnColor: string;
  readonly states: readonly AzureDevOpsWorkItemStateOption[];
  readonly projects: readonly string[];
  readonly onChange: (changes: Partial<Details>) => void;
}) {
  const { project, priority, dueDate, label = "", color } = details;

  return (
    <aside
      aria-labelledby={`${id}-details`}
      className="min-w-0 space-y-4 rounded-xl border bg-card/60 p-4 text-card-foreground"
    >
      <h3 id={`${id}-details`} className="text-sm font-semibold">
        Detalles
      </h3>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-column`}>
          <span
            className="size-2 rounded-full"
            style={{ backgroundColor: columnColor }}
            aria-hidden="true"
          />
          Estado
        </Label>
        <select
          id={`${id}-column`}
          className={selectClass}
          value={column}
          onChange={(event) => onChange({ state: event.target.value })}
          disabled={states.length === 0}
        >
          <option value="" disabled>
            Sin columna
          </option>
          {states.map(({ name }) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-project`}>
          <FolderIcon className="size-3.5 text-muted-foreground" />
          Proyecto
        </Label>
        <select
          id={`${id}-project`}
          className={selectClass}
          value={project}
          required
          onChange={(event) => onChange({ project: event.target.value, state: null })}
        >
          <option value="" disabled>
            Selecciona un proyecto
          </option>
          {projects.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-priority`}>
          <FlagIcon className="size-3.5 text-muted-foreground" />
          Prioridad
        </Label>
        <select
          id={`${id}-priority`}
          className={selectClass}
          value={priority ?? ""}
          onChange={(event) =>
            onChange({
              priority: priorities.find(({ value }) => value === event.target.value)?.value ?? null,
            })
          }
        >
          <option value="">Sin prioridad</option>
          {priorities.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-due`}>
          <CalendarDaysIcon className="size-3.5 text-muted-foreground" />
          Fecha límite
        </Label>
        <Input
          id={`${id}-due`}
          type="date"
          value={dueDate ?? ""}
          onChange={(event) => onChange({ dueDate: event.target.value || null })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-label`}>
          <TagIcon className="size-3.5 text-muted-foreground" />
          Etiqueta personal
        </Label>
        <Input
          id={`${id}-label`}
          value={label}
          onChange={(event) => onChange({ label: event.target.value })}
          maxLength={40}
          placeholder="Añadir etiqueta"
        />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Color del distintivo personal</legend>
        <div className="flex flex-wrap items-center gap-1">
          <label className="cursor-pointer">
            <input
              type="radio"
              name={`${id}-color`}
              checked={color == null}
              onChange={() => onChange({ color: null })}
              className="peer sr-only"
            />
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs peer-checked:border-ring peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-ring">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ backgroundColor: personalTaskAccent({ color: null, label, project }) }}
              />
              Automático
            </span>
          </label>
          {personalTaskColorIds.map((idColor) => (
            <label key={idColor} className="cursor-pointer">
              <input
                type="radio"
                name={`${id}-color`}
                checked={color === idColor}
                onChange={() => onChange({ color: idColor })}
                className="peer sr-only"
              />
              <span className="grid size-8 place-items-center rounded-full border border-transparent peer-checked:border-ring peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-ring">
                <span
                  className="grid size-5 place-items-center rounded-full"
                  style={{
                    backgroundColor: personalTaskColors[idColor].hex,
                    color: inkOn(personalTaskColors[idColor].hex),
                  }}
                  aria-hidden="true"
                >
                  {color === idColor ? <CheckIcon className="size-3" /> : null}
                </span>
              </span>
              <span className="sr-only">{personalTaskColors[idColor].name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </aside>
  );
}
