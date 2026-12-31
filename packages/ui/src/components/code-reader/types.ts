// The types of the code reader. Frozen after TIP10S01: other steps and tracks build on them.

export type CodeFormat =
  | 'qr'
  | 'data_matrix'
  | 'code_128'
  | 'code_39'
  | 'ean_13'
  | 'ean_8'
  | 'pdf417';

/** `typed`: from the field, by hand or by a hand scanner, which cannot be told apart. */
export type CodeOrigin = CodeFormat | 'typed';

export interface CodeReaderProps {
  /** What the field asks for, from the caller's catalog. */
  label: string;
  /**
   * Foreign text, unchanged (U+001D separates fields in GS1 codes). Never put it into an address,
   * HTML or a log.
   */
  onCode(text: string, format: CodeOrigin): void;
  /** Default: `SUPPORTED_FORMATS`. */
  formats?: readonly CodeFormat[];
  continuous?: boolean;
}

export interface FoundCode {
  text: string;
  format: CodeFormat;
}

/** A frame of the camera, `attempt` counting from 0 since the camera opened, or a still picture. */
export type DetectOptions = { kind: 'camera'; attempt: number } | { kind: 'picture' };

/** One way of reading. `detect` closes the frame when it answers; when it rejects, the caller still has it. */
export interface CodeDetector {
  detect(frame: ImageBitmap, options: DetectOptions): Promise<FoundCode[]>;
  close(): void;
}

/** null: this way is not there in this browser or cannot read what is asked. Rejects: it is there and failed. */
export type OpenDetector = (formats: readonly CodeFormat[]) => Promise<CodeDetector | null>;
