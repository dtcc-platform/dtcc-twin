import { zodResolver } from "@hookform/resolvers/zod";
import { loginBodySchema, type LoginBody } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { ApiError } from "@/api/client/api-error";
import { authMutations } from "@/api/auth";
import { PasswordField } from "@/components/common/password-field";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";
import { cn } from "@/lib/utils";
import { tallInputClass } from "@/lib/input-styles";
import { authButtonClass } from "./auth-styles";
import { FormAlert } from "./form-alert";

const rejected = "rejected";

export function LoginForm({ onLoggedIn }: { onLoggedIn: () => void }) {
  const login = useMutation(authMutations.login());
  const form = useForm({ resolver: zodResolver(loginBodySchema), defaultValues: { email: "", password: "" } });

  function submit(values: LoginBody) {
    login.mutate(values, {
      onSuccess: onLoggedIn,
      onError: (error) => {
        // The API doesn't say which of the two is wrong, so both are marked.
        if (error instanceof ApiError && error.status === 401) {
          form.setError("email", { type: rejected });
          form.setError("password", { type: rejected });
          form.setError("root", { message: "Email or Password is incorrect" });
          return;
        }
        showSubmitError(form.setError, error);
      },
    });
  }

  // Only the fields' marks: the alert stays until the next submit.
  function clearRejected() {
    for (const name of ["email", "password"] as const) {
      if (form.getFieldState(name).error?.type === rejected) form.clearErrors(name);
    }
  }

  return (
    <form onChange={clearRejected} onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={form.formState.errors.root?.message} />
        <TextField
          control={form.control}
          name="email"
          label="Email Address"
          type="email"
          autoComplete="email"
          className={tallInputClass}
        />
        <div className="flex flex-col items-end gap-1">
          <PasswordField
            control={form.control}
            name="password"
            label="Password"
            autoComplete="current-password"
            className={tallInputClass}
          />
          <button type="button" aria-disabled className="text-xs underline underline-offset-2">
            Forgot Password?
          </button>
        </div>
        <Button type="submit" disabled={login.isPending} className={cn(authButtonClass, "text-base")}>
          Log in
        </Button>
      </FieldGroup>
    </form>
  );
}
