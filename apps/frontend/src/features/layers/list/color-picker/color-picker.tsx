import { layerColors } from "@repo/contracts";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { typedColor } from "./typed-color.ts";

type ColorPickerProps = {
  /** Whose color it is, for the trigger's label. */
  name: string;
  color: string;
  /** The color Reset goes back to. */
  resetColor: string;
  onChange: (color: string) => void;
};

/** A layer's color as a swatch, which opens the palette and a field for any other hex color. */
export function ColorPicker({ name, color, resetColor, onChange }: ColorPickerProps) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Color of ${name}`}
        className="size-3.5 shrink-0 rounded-[4px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        style={{ backgroundColor: color }}
      />
      <PopoverContent side="bottom" align="start" className="w-auto gap-3">
        <div className="flex items-center justify-between">
          <PopoverTitle className="text-sm font-normal">Layer colour</PopoverTitle>
          <button
            type="button"
            className="rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={() => {
              onChange(resetColor);
            }}
          >
            Reset
          </button>
        </div>
        <div className="flex gap-2">
          {layerColors.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={swatch}
              aria-pressed={swatch === color}
              className={cn(
                "flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                swatch === color && "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
              )}
              style={{ backgroundColor: swatch }}
              onClick={() => {
                onChange(swatch);
              }}
            >
              {swatch === color && <CheckIcon className="size-4 text-white" strokeWidth={3} />}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t pt-3">
          <span className="text-sm">Custom</span>
          {/* Inside the content, which unmounts on closing, so each opening starts from the layer's color. */}
          <CustomColor color={color} onChange={onChange} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CustomColor({ color, onChange }: Pick<ColorPickerProps, "color" | "onChange">) {
  const [text, setText] = useState(color.toUpperCase());
  const typed = typedColor(text);

  function apply() {
    if (typed && typed !== color) onChange(typed);
  }

  return (
    <div className="relative">
      <span
        aria-hidden
        className="absolute top-1/2 left-2 size-4 -translate-y-1/2 rounded-[4px]"
        style={{ backgroundColor: typed ?? color }}
      />
      <Input
        aria-label="Custom color"
        aria-invalid={typed === undefined}
        value={text}
        autoComplete="off"
        className="h-8 w-32 pl-8 font-mono"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === "Enter") apply();
        }}
      />
    </div>
  );
}
