import * as React from "react";
import { cn } from "@/lib/utils";

export function Alert({ className, variant = "default", ...props }: React.HTMLAttributes<HTMLDivElement> & { variant?: "default" | "destructive" | "warning" }) {
  return (
    <div
      role="alert"
      className={cn(
        "relative w-full rounded-lg border p-4 text-sm",
        variant === "default" && "border-border bg-card text-foreground",
        variant === "destructive" && "border-destructive/40 bg-destructive/10 text-destructive",
        variant === "warning" && "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
        className
      )}
      {...props}
    />
  );
}
