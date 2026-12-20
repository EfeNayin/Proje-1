/** What the Diet screen shows in its Toast after a change, and how to take the change back. */
export type FoodNotice = {
  /** Changes with every notice so the toast's countdown restarts. */
  id: string;
  message: string;
  /** Takes the change back on the server; true when it worked. */
  undo: () => Promise<boolean>;
  /** An entry to highlight briefly in the list. */
  highlight?: string;
};
