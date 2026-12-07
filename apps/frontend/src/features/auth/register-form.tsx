import { zodResolver } from "@hookform/resolvers/zod";
import { registerBodySchema, type RegisterBody } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { ApiError } from "@/api/client/api-error";
import { authMutations } from "@/api/auth";
import { PasswordField } from "@/components/common/password-field";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";
import { cn } from "@/lib/utils";
import { tallInputClass } from "@/lib/input-styles";
import { authButtonClass } from "./auth-styles";
import { FormAlert } from "./form-alert";

/** Registering logs the new user in. */
export function RegisterForm({ onRegistered }: { onRegistered: () => void }) {
  const register = useMutation(authMutations.register());
  // Not a form field: the register contract is strict and has no place for it.
  const [agreed, setAgreed] = useState(false);
  const form = useForm({
    resolver: zodResolver(registerBodySchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  function submit(values: RegisterBody) {
    register.mutate(values, {
      onSuccess: onRegistered,
      onError: (error) => {
        // The only conflict a new account can hit is its email.
        if (error instanceof ApiError && error.status === 409) {
          form.setError("email", { message: "An account with this email already exists" });
          return;
        }
        showSubmitError(form.setError, error);
      },
    });
  }

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={form.formState.errors.root?.message} />
        <TextField control={form.control} name="name" label="Name" autoComplete="name" className={tallInputClass} />
        <TextField
          control={form.control}
          name="email"
          label="Email Address"
          type="email"
          autoComplete="email"
          className={tallInputClass}
        />
        <PasswordField
          control={form.control}
          name="password"
          label="Password"
          autoComplete="new-password"
          className={tallInputClass}
        />
        <Field orientation="horizontal">
          <Checkbox id="terms" checked={agreed} onCheckedChange={setAgreed} />
          <FieldLabel htmlFor="terms" className="block text-xs font-normal">
            By creating an account, I agree to{" "}
            <span className="font-medium underline">Terms of Use and Privacy Policy</span>
          </FieldLabel>
        </Field>
        <Button type="submit" disabled={!agreed || register.isPending} className={cn(authButtonClass, "text-base")}>
          Create an account
        </Button>
      </FieldGroup>
    </form>
  );
}
