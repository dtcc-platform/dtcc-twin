import { Button } from "@/components/ui/button";

const aboutTheArea = [
  "How many buildings are in this area?",
  "How tall are the trees here?",
  "Which Datasets do you have?",
];
const aboutTheCatalogue = ["Which Datasets do you have?", "Which Dataset tells me about trees?"];
// With no area open a question about "this area" would only be answered with "open an area first".
const withNoArea = ["Make an area around Chalmers", ...aboutTheCatalogue];
// An area needs a project to be in, so with none open every suggestion is about the catalogue.
const withNoProject = [...aboutTheCatalogue, "What can a simulation tell me?"];

type SuggestionsProps = {
  /** What is open: an area, a project with no area open, or no project. */
  open: "area" | "project" | "nothing";
  disabled: boolean;
  onAsk: (question: string) => void;
};

/** What a new chat offers to ask. A click sends the question as it is. */
export function Suggestions({ open, disabled, onAsk }: SuggestionsProps) {
  const questions = open === "area" ? aboutTheArea : open === "project" ? withNoArea : withNoProject;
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
