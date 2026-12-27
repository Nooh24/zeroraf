// The user's own folders of games ("my-<id>" as a group key). The list is kept
// here so that names, colours and members are at hand wherever a group is.

import type { Collection, Game } from "../types";

let list: Collection[] = [];
let members = new Map<string, Set<number>>();
let from: unknown[] = [];

export const isMine = (key: string | null | undefined): key is string => !!key && key.startsWith("my-");
export const keyOf = (c: Collection) => `my-${c.id}`;
export const collectionOf = (key: string) => (isMine(key) ? list.find((c) => keyOf(c) === key) : undefined);

/** Called with the settings and the library before anything is drawn from them. */
export function syncCollections(next: Collection[] | undefined, games: Game[]) {
  if (from[0] === next && from[1] === games) return;
  from = [next, games];
  list = next ?? [];
  // A game merged into another is there as that other one.
  const into = new Map(games.filter((g) => g.mergedInto !== null).map((g) => [g.id, g.mergedInto!]));
  members = new Map(list.map((c) => [keyOf(c), new Set(c.games.flatMap((id) => (into.has(id) ? [id, into.get(id)!] : [id])))]));
}
export const inCollection = (key: string, g: Game) => !!members.get(key)?.has(g.id);
/** Shown among the folders: with a game to show, or still empty. */
export const collectionKeys = (live: Game[]) => list.filter((c) => !c.games.length || live.some((g) => inCollection(keyOf(c), g))).map(keyOf);
