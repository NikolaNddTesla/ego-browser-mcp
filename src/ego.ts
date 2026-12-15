// The subset of Ego Lite's injected API used by a round. No runtime imports.
export type SpaceId = string | number;
type Label = { label: string };
type Tab = { label?: string; targetId?: string; title: string; url: string; active: boolean; openedBy: string };
export type Receipt = { dialog?: unknown; popups?: Label[] } | void;
type Options = Record<string, unknown>;

interface Download {
  page(): Page;
  url(): string;
  suggestedFilename(): string;
  saveAs(path: string): Promise<void>;
  path(): Promise<string>;
  failure(): Promise<string | null>;
  cancel(): Promise<void>;
  delete(): Promise<void>;
}
interface FileChooser {
  isMultiple(): boolean;
  setFiles(paths: string[]): Promise<Receipt>;
}
interface Cdp {
  cdp(method: string, params?: Options, options?: Options): Promise<unknown>;
}

export interface Page extends Label, Cdp {
  spaceId: number;
  targetId: string;
  openedBy: string;
  title(): Promise<string>;
  info(): Promise<Options>;
  fetch(url: string, options: Options): Promise<Options>;
  events(): Promise<unknown[]>;
  waitForEvent(event: "popup", options: Options): Promise<Page>;
  waitForEvent(event: "download", options: Options): Promise<Download>;
  waitForFileChooser(options: Options): Promise<FileChooser>;
  setInputFiles(target: string, paths: string[]): Promise<Receipt>;
  snapshot(options?: Options): Promise<string>;
  screenshot(options: Options): Promise<string>;
  url(): Promise<string>;
  close(): Promise<void>;
  goto(url: string, options: Options): Promise<unknown>;
  reload(options: Options): Promise<unknown>;
  click(target: string, options: Options): Promise<Receipt>;
  dblclick(target: string, options: Options): Promise<Receipt>;
  hover(target: string, options: Options): Promise<Receipt>;
  dragAndDrop(source: string, target: string, options: Options): Promise<Receipt>;
  fill(target: string, value: string, options: Options): Promise<Receipt>;
  selectOption(target: string, value: unknown, options: Options): Promise<Receipt>;
  focus(target: string, options: Options): Promise<Receipt>;
  press(target: string, key: string, options?: Options): Promise<Receipt>;
  keyboard: {
    down(key: string): Promise<Receipt>;
    up(key: string): Promise<Receipt>;
    press(key: string, options?: Options): Promise<Receipt>;
    type(text: string, options?: Options): Promise<Receipt>;
    paste(text: string | { text: string; html: string }): Promise<Receipt>;
    insertText(text: string): Promise<Receipt>;
  };
  mouse: {
    down(options: Options): Promise<Receipt>;
    up(options: Options): Promise<Receipt>;
    click(x: number, y: number, options: Options): Promise<Receipt>;
    move(x: number, y: number, options: Options): Promise<Receipt>;
    wheel(dx: number, dy: number, options: Options): Promise<Receipt>;
  };
  waitForSelector(target: string, options: Options): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  waitForFunction(expression: string, arg: undefined, options: Options): Promise<boolean>;
  waitForFunction<A>(predicate: (arg: A) => unknown, arg: A, options: Options): Promise<boolean>;
  waitForURL(url: string | RegExp, options: Options): Promise<unknown>;
  waitForLoadState(state: string, options: Options): Promise<unknown>;
  acceptDialog(value?: string): Promise<boolean>;
  dismissDialog(): Promise<boolean>;
  evaluate(expression: string): Promise<unknown>;
  evaluate<A, T>(fn: (arg: A) => T, arg: A): Promise<T>;
}

export interface Task extends Cdp {
  ownership: string;
  pages(): Promise<Page[]>;
  waitForControl(options: Options): Promise<void>;
  name: string;
  spaceId: SpaceId;
  page(label: string): Page;
  tabs(): Promise<Tab[]>;
  newPage(): Promise<Page>;
  userPage(): Page | undefined;
  handOff(): Promise<void>;
  finish(options: { keep: string[] | "all" }): Promise<void>;
}

export interface Ego {
  profiles(): Promise<unknown[]>;
  listTaskSpaces(): Promise<{ id: SpaceId; name: string; ownership: string }[]>;
  createTaskSpace(name: string, options?: Options): Promise<Task>;
  useTaskSpace(space: SpaceId): Promise<Task>;
  claimTaskSpace(space: SpaceId): Promise<Task>;
  takeOverTaskSpace(space: SpaceId): Promise<Task>;
}

export type RoundResult = {
  ok: boolean;
  [field: string]: unknown;
};

export function lostControl(error: unknown): boolean {
  const value = String((error as { code?: string } | null)?.code) + " " + String(error);
  return /user.control|taken.over|not.(?:agent.)?owned|handed.off|delegated.to.user|space.closed/i.test(value);
}
