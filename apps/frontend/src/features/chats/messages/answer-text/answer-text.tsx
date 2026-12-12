import Markdown from "react-markdown";

// All an answer may use. Anything else the model writes (a link, a table, code) shows as its plain text.
const allowedElements = ["p", "strong", "em", "ul", "ol", "li", "h1", "h2", "h3", "h4", "br"];
// A heading in an answer is a short label inside a narrow panel, whatever level the model picked.
const components = { h1: "h3", h2: "h3", h4: "h3" } as const;

/** An answer's text, with the little formatting an answer may have. */
export function AnswerText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown allowedElements={allowedElements} unwrapDisallowed skipHtml components={components}>
        {text}
      </Markdown>
    </div>
  );
}
