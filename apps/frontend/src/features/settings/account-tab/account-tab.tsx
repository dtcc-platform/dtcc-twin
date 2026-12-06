import { zodResolver } from "@hookform/resolvers/zod";
import { updateUserBodySchema, type User } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { UserRoundIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { accountMutations } from "@/api/accounts";
import { authQueries } from "@/api/auth";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { AccountStatusBadge } from "@/features/accounts/account-status-badge";
import { showSubmitError } from "@/lib/show-submit-error";

const accountFormSchema = updateUserBodySchema.required();

export function AccountTab() {
  const me = useQuery(authQueries.me());
  if (!me.data) return null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <span className="flex size-20 items-center justify-center rounded-full bg-primary/10 text-primary">
          <UserRoundIcon className="size-10" strokeWidth={1.5} />
        </span>
        <AccountStatusBadge status={me.data.status} />
      </div>
      <AccountForm user={me.data} />
      <Separator />
      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">Delete Account</h3>
          <p className="max-w-sm text-muted-foreground">
            Permanently delete your account, your saved area and the projects you own. This can’t be undone
          </p>
        </div>
        <Button
          variant="outline"
          disabled
          className="shrink-0 rounded-full border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          Delete account
        </Button>
      </div>
    </div>
  );
}

function AccountForm({ user }: { user: User }) {
  const update = useMutation(accountMutations.updateMe());
  const form = useForm({
    resolver: zodResolver(accountFormSchema),
    defaultValues: { name: user.name, email: user.email },
  });

  return (
    <form
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          update.mutate(values, {
            onSuccess: (saved) => {
              form.reset({ name: saved.name, email: saved.email });
            },
            onError: (error) => {
              showSubmitError(form.setError, error);
            },
          });
        })(event)
      }
      noValidate
      className="flex flex-col gap-4"
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <TextField control={form.control} name="name" label="Name" id="account-name" autoComplete="name" />
        <TextField
          control={form.control}
          name="email"
          label="Email"
          id="account-email"
          type="email"
          autoComplete="email"
        />
      </div>
      <FieldError errors={[form.formState.errors.root]} />
      <Button
        type="submit"
        disabled={!form.formState.isDirty || update.isPending}
        className="self-end rounded-full px-6"
      >
        Save changes
      </Button>
    </form>
  );
}
