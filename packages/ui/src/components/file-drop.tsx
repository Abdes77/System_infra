import { Upload } from 'lucide-react';
import { type DragEvent, useId, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';

/** All already translated. */
export interface FileDropTexts {
  /** What the place is for; it names the group for a screen reader. */
  title: string;
  /** What is taken ("CSV or Excel, up to 25 MB"); read with the button. */
  hint: string;
  /** The button. */
  choose: string;
  /** Shown and said while files are held over it ("Let go to add the files"). */
  over: string;
}

export interface FileDropProps {
  /** What the browser's own choice offers first (`.csv`, `image/*`). A drop is not held to it. */
  accept: readonly string[];
  /** Whether the browser's own choice takes several. A drop gives all that was dropped. */
  multiple?: boolean;
  disabled?: boolean;
  texts: FileDropTexts;
  /** At least one file, judged by nobody: kind, size and number are the caller's rules. */
  onFiles(files: File[]): void;
  className?: string;
}

const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');

/** The files of a drop, without folders: a browser gives a folder as a file nobody can read. */
function filesOf(data: DataTransfer): File[] {
  const items = Array.from(data.items ?? []);
  if (items.length === 0) return Array.from(data.files);
  return items.flatMap((item) => {
    if (item.kind !== 'file' || item.webkitGetAsEntry?.()?.isDirectory) return [];
    return item.getAsFile() ?? [];
  });
}

/** Takes files by dropping them or by a button that opens the browser's own choice. */
export function FileDrop({
  accept,
  multiple = false,
  disabled = false,
  texts,
  onFiles,
  className,
}: FileDropProps) {
  const hint = useId();
  const input = useRef<HTMLInputElement>(null);
  const [held, setHeld] = useState(false);
  const over = held && !disabled;

  const give = (files: File[]) => {
    if (!disabled && files.length > 0) onFiles(files);
  };
  const hold = (event: DragEvent) => {
    // Text or a link held over the place stays the browser's.
    if (!hasFiles(event)) return;
    // Also while disabled, or the browser would leave the page and open the file.
    event.preventDefault();
    event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
    setHeld(true);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form.
    <div
      role="group"
      aria-label={texts.title}
      data-slot="file-drop"
      data-over={over || undefined}
      data-disabled={disabled || undefined}
      onDragEnter={hold}
      onDragOver={hold}
      onDragLeave={(event) => {
        // Going from the place onto something inside it is not leaving it.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setHeld(false);
        give(filesOf(event.dataTransfer));
      }}
      className={cn(
        'flex min-w-0 flex-col items-center gap-3 rounded-lg border-2 border-dashed border-input px-4 py-8 text-center',
        over && 'border-primary bg-accent text-accent-foreground',
        className,
      )}
    >
      <Upload aria-hidden="true" className="size-6 shrink-0" />
      <div className="flex max-w-full flex-col gap-1 break-words">
        <p data-slot="file-drop-title" className="font-medium">
          {over ? texts.over : texts.title}
        </p>
        <p
          id={hint}
          data-slot="file-drop-hint"
          className={cn('text-sm', !over && 'text-muted-foreground')}
        >
          {texts.hint}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-describedby={hint}
        className="max-md:min-h-11"
        onClick={() => input.current?.click()}
      >
        {texts.choose}
      </Button>
      {/* Behind the button, which is what a keyboard and a screen reader reach. */}
      <input
        ref={input}
        type="file"
        hidden
        tabIndex={-1}
        accept={accept.join(',')}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          // Copied first: emptying the input, so the same file can be chosen again, empties its list.
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          give(files);
        }}
      />
      {/* Always there, so that a screen reader notices the words when they come. */}
      <span role="status" className="sr-only">
        {over ? texts.over : ''}
      </span>
    </div>
  );
}
