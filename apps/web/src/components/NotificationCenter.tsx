import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  BellIcon,
  CheckCheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  RadarIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { animateVisual } from "../appearance/animate";
import { useEnvironmentIds } from "../state/environments";
import {
  markNotificationsRead,
  useNotificationInbox,
  type NotificationEntry,
} from "../state/notificationInbox";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "./ui/popover";
import { ScrollArea } from "./ui/scroll-area";
import { Toggle, ToggleGroup } from "./ui/toggle-group";

const LEVEL_ICONS = {
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  error: CircleAlertIcon,
};
const LEVEL_COLORS = {
  info: "text-muted-foreground",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
};
const SOURCE_LABELS = {
  intelligence: "Intelligence",
  thread: "Thread",
  app: "UPCode",
};

export function NotificationCenter() {
  const inbox = useNotificationInbox();
  const environmentIds = useEnvironmentIds();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const entries = inbox.filter(
    (entry) => !entry.threadRef || environmentIds.includes(entry.threadRef.environmentId),
  );
  const unread = entries.filter((entry) => !entry.read);
  const visible =
    filter === "unread"
      ? entries.filter((entry) => !entry.read || entry.id === expandedId)
      : entries;
  const count = unread.length;
  const previousCount = useRef(count);
  const badge = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const increased = count > previousCount.current;
    previousCount.current = count;
    if (!increased) return;
    const motion = animateVisual(
      badge.current,
      { transform: ["scale(.78)", "scale(1.3)", "scale(1)"] },
      0.28,
    );
    return () => motion?.cancel();
  }, [count]);

  const select = (entry: NotificationEntry) => {
    markNotificationsRead([entry.id]);
    if (entry.threadRef && entry.source !== "intelligence") {
      setOpen(false);
      void navigate({ to: "/$environmentId/$threadId", params: entry.threadRef });
    } else if (entry.description) {
      setExpandedId((current) => (current === entry.id ? null : entry.id));
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setExpandedId(null);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative shrink-0 [-webkit-app-region:no-drag]"
            aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
          />
        }
      >
        <BellIcon className="size-4" />
        {count > 0 ? (
          <span
            aria-hidden="true"
            ref={badge}
            className="pointer-events-none absolute -top-0.5 -end-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-3xs leading-none font-semibold text-primary-foreground tabular-nums ring-1 ring-background"
          >
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverPopup width="lg" padding="none" align="end" sideOffset={8}>
        <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <BellIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            <PopoverTitle>Notifications</PopoverTitle>
          </div>
          <Button
            variant="ghost-muted"
            size="xs"
            disabled={count === 0}
            onClick={() => {
              setExpandedId(null);
              markNotificationsRead(unread.map((entry) => entry.id));
            }}
          >
            <CheckCheckIcon />
            Mark all as read
          </Button>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <ToggleGroup
            variant="segmented"
            size="sm"
            aria-label="Filter notifications"
            value={[filter]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "all" || next === "unread") {
                setExpandedId(null);
                setFilter(next);
              }
            }}
          >
            <Toggle value="all">All</Toggle>
            <Toggle value="unread">Unread</Toggle>
          </ToggleGroup>
          {count > 0 ? (
            <span className="pr-1 text-xs text-muted-foreground">{count} unread</span>
          ) : null}
        </div>
        {visible.length > 0 ? (
          <ScrollArea className="max-h-[min(24rem,54dvh)]" scrollbarGutter>
            <ul className="grid gap-1 px-2 pb-2">
              {visible.map((entry) => {
                const Icon = entry.source === "intelligence" ? RadarIcon : LEVEL_ICONS[entry.level];
                const expanded = expandedId === entry.id;
                const timestamp = new Date(entry.createdAt);
                const isoDate = timestamp.toISOString();
                const opensThread = entry.threadRef && entry.source !== "intelligence";
                return (
                  <li
                    key={entry.id}
                    className={cn(
                      "min-w-0 rounded-lg border border-transparent",
                      !entry.read && "border-border/65 bg-accent/45",
                    )}
                  >
                    <button
                      type="button"
                      aria-expanded={opensThread || !entry.description ? undefined : expanded}
                      className="flex w-full items-start gap-2.5 rounded-lg p-2.5 text-left outline-none hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-colors"
                      onClick={() => select(entry)}
                    >
                      <span
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-md bg-muted/75",
                          LEVEL_COLORS[entry.level],
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                          <span className="min-w-0 truncate">
                            {SOURCE_LABELS[entry.source]}
                            {entry.context ? ` · ${entry.context}` : ""}
                          </span>
                          <span aria-hidden="true">·</span>
                          <time
                            className="shrink-0"
                            dateTime={isoDate}
                            aria-label={timestamp.toLocaleString()}
                          >
                            {formatRelativeTimeLabel(isoDate)}
                          </time>
                        </span>
                        <span className="mt-0.5 block text-sm font-medium [overflow-wrap:anywhere]">
                          {entry.title}
                        </span>
                        {entry.description ? (
                          <span
                            className={cn(
                              "mt-0.5 block text-xs whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]",
                              !expanded && "line-clamp-3",
                            )}
                          >
                            {entry.description}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-1 flex shrink-0 items-center gap-1.5" aria-hidden="true">
                        {!entry.read ? <span className="size-1.5 rounded-full bg-primary" /> : null}
                        {opensThread ? (
                          <ArrowUpRightIcon className="size-3.5 text-muted-foreground" />
                        ) : entry.description ? (
                          <ChevronDownIcon
                            className={cn(
                              "size-3.5 text-muted-foreground",
                              expanded && "rotate-180",
                            )}
                          />
                        ) : null}
                      </span>
                    </button>
                    {expanded && entry.threadRef && entry.source === "intelligence" ? (
                      <div className="pb-2 pl-11">
                        <Button
                          variant="ghost-muted"
                          size="xs"
                          render={
                            <Link
                              to="/$environmentId/$threadId"
                              params={entry.threadRef}
                              onClick={() => setOpen(false)}
                            />
                          }
                        >
                          Open mission thread <ArrowUpRightIcon />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        ) : (
          <div className="grid justify-items-center gap-2 px-4 py-9 text-sm text-muted-foreground">
            <BellIcon className="size-5" aria-hidden="true" />
            {filter === "unread" ? "No unread notifications" : "No notifications yet"}
          </div>
        )}
      </PopoverPopup>
    </Popover>
  );
}
