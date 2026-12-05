import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";

/** A form's error that belongs to no single field, shown above the fields. */
export function FormAlert({ message }: { message: string | undefined }) {
  if (!message) return null;

  return (
    <Alert variant="destructive" className="border-none bg-destructive/10 px-3 py-2.5">
      <CircleAlertIcon />
      <AlertTitle className="font-normal">{message}</AlertTitle>
    </Alert>
  );
}
