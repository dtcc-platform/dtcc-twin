import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { createPortal } from "react-dom";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/hooks/use-theme";

// Upstream reads the theme from next-themes; the app's lives in the user's settings.
const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useTheme();

  // In body, like the other popups: inside #root, which isolates, toasts would sit under any dialog.
  return createPortal(
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          // Sonner's own CSS sets a system font on the toaster.
          fontFamily: "inherit",
        } as React.CSSProperties
      }
      {...props}
    />,
    document.body,
  );
};

export { Toaster };
