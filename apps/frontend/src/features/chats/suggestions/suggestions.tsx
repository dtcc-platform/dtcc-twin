import { Button } from "@/components/ui/button";

const questions = [
  "How many buildings are in this area?",
  "How tall are the trees here?",
  "Which Datasets do you have?",
];

/** What a new chat offers to ask. A click sends the question as it is. */
export function Suggestions({ disabled, onAsk }: { disabled: boolean; onAsk: (question: string) => void }) {
  return (
    <ul className="flex flex-col items-start gap-1.5">
      {questions.map((question) => (
        <li key={question}>
          <Button
            variant="outline"
            size="sm"
            className="h-auto rounded-full py-1 text-left font-normal whitespace-normal"
            disabled={disabled}
            onClick={() => {
              onAsk(question);
            }}
          >
            {question}
          </Button>
        </li>
      ))}
    </ul>
  );
}
