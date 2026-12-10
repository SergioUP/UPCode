import type { ComponentProps } from "react";

export function IssueTitleInput(props: ComponentProps<"input">) {
  return (
    <input
      aria-label="Título"
      className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xl font-semibold outline-none hover:border-border focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      {...props}
    />
  );
}
