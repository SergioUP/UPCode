import type { AzureDevOpsWorkItemStateOption } from "@upcode/contracts";
import { Trash2Icon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { randomUUID } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { StatePill } from "./IssueCard";
import { IssueTitleInput } from "./IssueTitleInput";
import { PersonalTaskDetails } from "./PersonalTaskDetails";
import {
  formatPersonalTaskTime,
  PersonalTaskActivity,
  PersonalTaskChecklist,
} from "./PersonalTaskSections";
import { stateHex } from "./issueVisuals";
import { personalStateOptions, type PersonalTask, type PersonalTaskFields } from "./personalTasks";

const newStep = (title: string) => ({ id: randomUUID(), title, done: false });

export function PersonalTaskDialog({
  task,
  projects,
  selectedProject,
  states,
  onClose,
  onSave,
  onDelete,
}: {
  readonly task: PersonalTask | null;
  readonly projects: readonly string[];
  readonly selectedProject: string;
  readonly states: readonly AzureDevOpsWorkItemStateOption[];
  readonly onClose: () => void;
  readonly onSave: (fields: PersonalTaskFields) => void;
  readonly onDelete: (task: PersonalTask) => void;
}) {
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<PersonalTaskFields>(() => ({
    title: task?.title ?? "",
    description: task?.description ?? "",
    project: task?.project ?? selectedProject,
    state: task?.state ?? null,
    label: task?.label ?? "",
    color: task?.color ?? null,
    priority: task?.priority ?? null,
    dueDate: task?.dueDate ?? null,
    checklist: task?.checklist ?? [],
  }));
  const [stepDraft, setStepDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const checklist = draft.checklist ?? [];
  const notes = task?.notes ?? [];
  const options = personalStateOptions(states, draft.project);
  const column =
    options.find((option) => option.name === draft.state) ?? (task ? undefined : options[0]);
  const columnColor = stateHex(column?.color);

  const change = (changes: Partial<PersonalTaskFields>) => {
    setDraft((current) => ({ ...current, ...changes }));
  };

  const addStep = () => {
    const title = stepDraft.trim();
    if (!title) return;
    change({ checklist: [...checklist, newStep(title)] });
    setStepDraft("");
  };

  const save = () => {
    if (!draft.project || !draft.title.trim()) return;
    const step = stepDraft.trim();
    const note = noteDraft.trim();
    try {
      onSave({
        ...draft,
        title: draft.title.trim(),
        description: draft.description.trim(),
        state: column?.name ?? (task?.project === draft.project ? task.state : null),
        label: draft.label?.trim() ?? "",
        checklist: step ? [...checklist, newStep(step)] : checklist,
        ...(note
          ? { notes: [...notes, { id: randomUUID(), text: note, createdAt: Date.now() }] }
          : {}),
      });
    } catch {
      setError("No se pudo guardar la tarea en este dispositivo.");
    }
  };

  const deleteTask = async () => {
    if (!task) return;
    const message = `¿Eliminar la tarea personal «${task.title}»?`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    try {
      onDelete(task);
    } catch {
      setError("No se pudo eliminar la tarea en este dispositivo.");
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="w-full max-w-5xl"
        initialFocus={titleRef}
        style={{ borderTop: `3px solid ${columnColor}` }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pe-8">
            <StatePill state={column?.name ?? "Sin columna"} color={columnColor} />
            <Badge variant="secondary" size="sm">
              Personal
            </Badge>
            {draft.project ? (
              <span className="truncate text-xs text-muted-foreground">{draft.project}</span>
            ) : null}
          </div>
          <DialogTitle className="sr-only">
            {task ? `Tarea personal · ${task.title}` : "Nueva tarea personal"}
          </DialogTitle>
          <IssueTitleInput
            ref={titleRef}
            form={formId}
            value={draft.title}
            onChange={(event) => change({ title: event.target.value })}
            maxLength={200}
            placeholder="Título de la tarea"
            required
          />
        </DialogHeader>

        <DialogPanel>
          <form
            id={formId}
            className="grid items-start gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] md:grid-rows-[auto_1fr]"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <section className="min-w-0 space-y-2 rounded-xl border bg-card/60 p-4 text-card-foreground">
              <Label htmlFor={`${formId}-description`}>Descripción</Label>
              <Textarea
                id={`${formId}-description`}
                value={draft.description}
                onChange={(event) => change({ description: event.target.value })}
                maxLength={4000}
                rows={5}
                placeholder="Qué quieres conseguir con esta tarea"
              />
            </section>

            <div className="min-w-0 space-y-3 md:col-start-2 md:row-span-2 md:row-start-1">
              <PersonalTaskDetails
                id={formId}
                details={draft}
                column={column?.name ?? ""}
                columnColor={columnColor}
                states={options}
                projects={projects}
                onChange={change}
              />
              {task?.createdAt !== undefined || task?.updatedAt !== undefined ? (
                <div className="space-y-1 px-1 text-xs text-muted-foreground">
                  {task.createdAt !== undefined ? (
                    <p>Creada el {formatPersonalTaskTime(task.createdAt)}</p>
                  ) : null}
                  {task.updatedAt !== undefined ? (
                    <p>Actualizada el {formatPersonalTaskTime(task.updatedAt)}</p>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="min-w-0 space-y-4 md:col-start-1">
              <PersonalTaskChecklist
                steps={checklist}
                draft={stepDraft}
                onDraftChange={setStepDraft}
                onChange={(steps) => change({ checklist: steps })}
                onAdd={addStep}
              />
              <PersonalTaskActivity notes={notes} draft={noteDraft} onDraftChange={setNoteDraft} />
            </div>
          </form>
        </DialogPanel>

        <DialogFooter>
          <div className="min-w-0 flex-1 self-center">
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : (
              <DialogDescription>Se guarda en este perfil de UPCode.</DialogDescription>
            )}
          </div>
          {task ? (
            <Button
              type="button"
              variant="ghost-destructive"
              aria-label="Eliminar tarea"
              onClick={() => void deleteTask()}
            >
              <Trash2Icon />
              Eliminar
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose}>
            Cerrar
          </Button>
          <Button type="submit" form={formId} disabled={!draft.project || !draft.title.trim()}>
            {task ? "Guardar" : "Crear tarea"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
