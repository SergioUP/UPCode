import type { ProjectIconColor } from "@upcode/contracts";
import type { IconName } from "lucide-react/dynamic";

const investigationRules =
  "Use the sources and read-only tools available in this project. Report only new, actionable findings with evidence, impact, and next steps. If a necessary source is unavailable, state that in the conversation. Do not modify external systems or project files.";

export const CUSTOM_MISSION_TEMPLATE = {
  id: "custom",
  label: "Custom mission",
  description: "Set your own objective and schedule.",
  icon: "plus",
  color: "gray",
  minutes: "60",
  objective: "",
} as const;

export const MISSION_TEMPLATES = [
  {
    id: "azure",
    label: "Azure DevOps",
    description: "Track work items, pull requests, and pipelines.",
    icon: "git-pull-request",
    color: "sky",
    minutes: "60",
    objective:
      "Review Azure DevOps work items, open pull requests, unresolved feedback, and pipeline failures that affect this project.",
  },
  {
    id: "repository",
    label: "Repositories",
    description: "Watch code, dependencies, and regressions.",
    icon: "folder-code",
    color: "violet",
    minutes: "120",
    objective:
      "Review recent repository changes and dependency updates. Highlight regressions and actionable maintenance risks for this project.",
  },
  {
    id: "radar",
    label: "Tech Radar",
    description: "Follow developments in your technology stack.",
    icon: "radar",
    color: "amber",
    minutes: "1440",
    objective:
      "Identify the technologies this project uses and investigate meaningful changes from their maintainers. Explain which components are affected.",
  },
  {
    id: "shopify",
    label: "Shopify",
    description: "Monitor APIs, authentication, and ShopifySharp.",
    icon: "shopping-bag",
    color: "green",
    minutes: "1440",
    objective:
      "Review Shopify API and authentication release notes. Check ShopifySharp support and compare relevant changes with the versions and integration code used by this project.",
  },
  {
    id: "elsa",
    label: "Elsa Workflows",
    description: "Follow releases and workflow compatibility.",
    icon: "workflow",
    color: "violet",
    minutes: "1440",
    objective:
      "Review Elsa Workflows releases and reported compatibility changes. Check whether this project uses the affected packages or workflows.",
  },
  {
    id: "infrastructure",
    label: "Infrastructure",
    description: "Review services, containers, and integrations.",
    icon: "server",
    color: "orange",
    minutes: "60",
    objective:
      "Review authorized infrastructure health, deployment, and integration signals. Identify sustained failures and explain the operational impact.",
  },
  {
    id: "freshdesk",
    label: "Freshdesk",
    description: "Spot recurring patterns in support tickets.",
    icon: "headset",
    color: "teal",
    minutes: "240",
    objective:
      "Review authorized Freshdesk tickets for recurring incidents, changes in severity, and product areas that need investigation. Minimize personal customer details.",
  },
  {
    id: "communications",
    label: "Communications",
    description: "Surface decisions and changes from team channels.",
    icon: "messages-square",
    color: "blue",
    minutes: "240",
    objective:
      "Review relevant information in the authorized Teams, Outlook, and SharePoint sources. Surface decisions, deadlines, and changes with a direct impact on this project.",
  },
  {
    id: "security",
    label: "Security",
    description: "Monitor advisories and affected dependencies.",
    icon: "shield-check",
    color: "red",
    minutes: "360",
    objective:
      "Review vendor advisories and the project's existing security reports. Match affected versions against dependencies and recommend supported mitigations.",
  },
  {
    id: "innovation",
    label: "Innovation",
    description: "Find tools and worthwhile automation ideas.",
    icon: "lightbulb",
    color: "yellow",
    minutes: "1440",
    objective:
      "Research tools, open-source projects, and automation ideas relevant to this project. Explain their practical benefit, tradeoffs, and a small way to evaluate them.",
  },
  CUSTOM_MISSION_TEMPLATE,
] as const satisfies readonly {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  color: ProjectIconColor;
  minutes: string;
  objective: string;
}[];

export type MissionTemplate = (typeof MISSION_TEMPLATES)[number];

export function missionTemplateDraft(template: MissionTemplate) {
  return {
    title: template.objective ? template.label : "",
    prompt: template.objective ? `${template.objective}\n\n${investigationRules}` : "",
    scheduleMode: "interval" as const,
    intervalMinutes: template.minutes,
  };
}
