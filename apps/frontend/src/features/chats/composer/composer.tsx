import { zodResolver } from "@hookform/resolvers/zod";
import { maxQuestionLength, sendQuestionBodySchema } from "@repo/contracts";
import { ArrowUpIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { showSubmitError } from "@/lib/show-submit-error";

const questionSchema = sendQuestionBodySchema.pick({ text: true });

type ComposerProps = {
  /** Why nothing can be sent at all; the input is disabled and says so. */
  unavailable: string | undefined;
  /** An answer is being written: the user can type the next question, not send it. */
  answering: boolean;
  /** Sends the question. Resolves when it is in the chat; rejects with why it is not. */
  onSend: (text: string) => Promise<void>;
  /** What shows the area a question would be about, above the input. */
  area?: ReactNode;
};

/** Where a question is typed and sent. */
export function Composer({ unavailable, answering, onSend, area }: ComposerProps) {
  const form = useForm({ resolver: zodResolver(questionSchema), defaultValues: { text: "" } });
  const { errors } = form.formState;
  // An empty question is simply not sent; only one that is too long needs saying.
  const tooLong =
    errors.text?.type === "too_big"
      ? `A question can be at most ${maxQuestionLength.toLocaleString("en")} characters.`
      : undefined;
  const line = unavailable ?? tooLong ?? errors.root?.message;

  // A ref, not state: Enter can arrive twice before a render has turned the button off.
  const sending = useRef(false);

  async function submit({ text }: { text: string }) {
    // The button is off in these cases, but Enter submits the form all the same.
    if (unavailable !== undefined || answering || sending.current) return;
    sending.current = true;
    const typed = form.getValues("text");
    try {
      await onSend(text);
      // Only what was sent is cleared: what the user typed after it meanwhile stays.
      const now = form.getValues("text");
      form.setValue("text", now.startsWith(typed) ? now.slice(typed.length).trimStart() : now);
    } catch (error) {
      // What was typed stays, to send again.
      if (error instanceof Error) showSubmitError(form.setError, error);
    } finally {
      sending.current = false;
    }
  }

  return (
    <form
      className="flex flex-col gap-1.5 border-t px-3 pt-3 pb-3"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
      noValidate
    >
      {area}
      <div className="flex items-end gap-2 rounded-xl border border-input px-2.5 py-2 focus-within:border-ring">
        <Textarea
          {...form.register("text")}
          aria-label="Your question"
          placeholder="Ask Lurkie…"
          rows={1}
          disabled={unavailable !== undefined}
          className="max-h-40 min-h-7 resize-none rounded-none border-0 bg-transparent p-0 py-1 focus-visible:ring-0 disabled:bg-transparent dark:bg-transparent dark:disabled:bg-transparent"
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter is a new line. Not while an input method is still composing a character.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
        <Button
          type="submit"
          size="icon-sm"
          className="rounded-full"
          aria-label="Send"
          disabled={unavailable !== undefined || answering || form.formState.isSubmitting}
        >
          <ArrowUpIcon />
        </Button>
      </div>
      {line && <p className="px-1 text-xs text-muted-foreground">{line}</p>}
    </form>
  );
}
