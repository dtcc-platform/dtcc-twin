import { useState } from "react";
import dtccLogo from "@/assets/dtcc-logo.svg";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { AuthMode } from "./auth-search";
import { LoginForm } from "./login-form";
import { ProviderButtons } from "./provider-buttons/provider-buttons";
import { RegisterForm } from "./register-form";

const views = {
  login: {
    title: "Login",
    google: "Log in with Google",
    chalmers: "Log in with Chalmers CID",
    prompt: "No account yet?",
    other: { mode: "register", label: "Create an account" },
  },
  register: {
    title: "Create an account",
    google: "Google",
    chalmers: "Chalmers CID",
    prompt: "Already have an account?",
    other: { mode: "login", label: "Log in" },
  },
} as const;

type AuthDialogProps = {
  /** Open on this view; closed when undefined. */
  mode: AuthMode | undefined;
  onModeChange: (mode: AuthMode) => void;
  onClose: () => void;
  onDone: () => void;
};

/** Login and registration in one dialog, switching between them in place. */
export function AuthDialog({ mode, onModeChange, onClose, onDone }: AuthDialogProps) {
  // Keeps the last view while the dialog animates closed, instead of jumping back to login.
  const [shown, setShown] = useState<AuthMode>(mode ?? "login");
  if (mode && mode !== shown) setShown(mode);
  const view = views[shown];

  return (
    <Dialog
      open={mode !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="gap-0 p-7 sm:max-w-100">
        <img src={dtccLogo} alt="" className="size-10" />
        <DialogTitle className="my-4 text-2xl">{view.title}</DialogTitle>
        {shown === "login" ? <LoginForm onLoggedIn={onDone} /> : <RegisterForm onRegistered={onDone} />}
        <ProviderButtons google={view.google} chalmers={view.chalmers} className="mt-5" />
        <p className="mt-6 text-center text-xs">
          {view.prompt}{" "}
          <button
            type="button"
            className="font-medium text-primary underline underline-offset-2"
            onClick={() => onModeChange(view.other.mode)}
          >
            {view.other.label}
          </button>
        </p>
      </DialogContent>
    </Dialog>
  );
}
