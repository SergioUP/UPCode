import { ListChecksIcon, MessageSquareIcon, PlusIcon, XIcon } from "lucide-react";
import { useId } from "react";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { PersonalTaskNote, PersonalTaskStep } from "./personalTasks";

const timestamp = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });
export const formatPersonalTaskTime = (value: number) => timestamp.format(value);

const sectionClass = "space-y-3 rounded-xl border bg-card/60 p-4 text-card-foreground";

export function PersonalTaskChecklist({
  steps,
  draft,
  onChange,
  onDraftChange,
  onAdd,
}: {
  readonly steps: readonly PersonalTaskStep[];
  readonly draft: string;
  readonly onChange: (steps: readonly PersonalTaskStep[]) => void;
  readonly onDraftChange: (value: string) => void;
  readonly onAdd: () => void;
}) {
  const headingId = useId();
  const done = steps.filter((entry) => entry.done).length;

  return (
    <section aria-labelledby={headingId} className={sectionClass}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold">
          <ListChecksIcon className="size-4 text-muted-foreground" />
          Subtareas
        </h3>
        {steps.length > 0 ? (
          <span className="text-xs tabular-nums text-muted-foreground">
            {done} de {steps.length} completadas
          </span>
        ) : null}
      </div>
      {steps.length > 0 ? (
        <ul className="divide-y divide-border">
          {steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2 py-1.5">
              <Checkbox
                aria-labelledby={`${headingId}-${step.id}`}
                checked={step.done}
                onCheckedChange={(checked) =>
                  onChange(
                    steps.map((entry) =>
                      entry.id === step.id ? { ...entry, done: checked } : entry,
                    ),
                  )
                }
              />
              <span
                id={`${headingId}-${step.id}`}
                className={`min-w-0 flex-1 text-sm wrap-anywhere ${step.done ? "text-muted-foreground line-through" : ""}`}
              >
                {step.title}
              </span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={`Quitar ${step.title}`}
                onClick={() => onChange(steps.filter(({ id }) => id !== step.id))}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-2">
        <Input
          aria-label="Nueva subtarea"
          placeholder="Añadir una subtarea"
          value={draft}
          maxLength={140}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onAdd();
          }}
        />
        <Button type="button" variant="outline" disabled={!draft.trim()} onClick={onAdd}>
          <PlusIcon />
          Añadir
        </Button>
      </div>
    </section>
  );
}

export function PersonalTaskActivity({
  notes,
  draft,
  onDraftChange,
}: {
  readonly notes: readonly PersonalTaskNote[];
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={sectionClass}>
      <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold">
        <MessageSquareIcon className="size-4 text-muted-foreground" />
        Actividad
      </h3>
      {notes.length > 0 ? (
        <ul className="space-y-2">
          {notes.toReversed().map((note) => (
            <li key={note.id} className="space-y-1 rounded-lg border bg-background/45 px-3 py-2">
              <time
                className="text-xs text-muted-foreground"
                dateTime={new Date(note.createdAt).toISOString()}
              >
                {formatPersonalTaskTime(note.createdAt)}
              </time>
              <p className="text-sm wrap-anywhere whitespace-pre-wrap">{note.text}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <Textarea
        aria-label="Añadir nota"
        placeholder="Escribe una nota y pulsa Guardar"
        value={draft}
        maxLength={2000}
        onChange={(event) => onDraftChange(event.target.value)}
        size="sm"
      />
    </section>
  );
}
