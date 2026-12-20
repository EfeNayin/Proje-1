/**
 * The foods the Add food hub lists: recently logged, favorites, My foods, and a search.
 *
 * Only the newest request may set the list (typing quickly or switching tabs makes earlier
 * answers obsolete), a failed reload keeps what was already shown, and favoriting or removing a
 * food changes the list only after the server said yes.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { foodApi, type RecentFood, type UserFood } from "../api/food";

export type LibraryTab = "recentTab" | "favorites" | "library";

const SEARCH_DELAY_MS = 250;
const PAGE = 50;

type Library = {
  recent: RecentFood[];
  foods: UserFood[];
  loading: boolean;
  error: string | null;
  /** A favorite/remove that failed; cleared by the next successful action or reload. */
  actionError: string | null;
};

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Something went wrong.";

export function useFoodLibrary(tab: LibraryTab, query: string) {
  const [state, setState] = useState<Library>({
    recent: [],
    foods: [],
    loading: true,
    error: null,
    actionError: null,
  });
  const [reloads, setReloads] = useState(0);
  const generation = useRef(0);
  const trimmed = query.trim();

  useEffect(() => {
    const request = ++generation.current;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    const timer = setTimeout(
      async () => {
        try {
          if (trimmed !== "") {
            const foods = await foodApi.listFoods({ q: trimmed, limit: PAGE });
            if (request === generation.current) {
              setState((previous) => ({ ...previous, foods, loading: false, actionError: null }));
            }
          } else if (tab === "recentTab") {
            const recent = await foodApi.recentFoods();
            if (request === generation.current) {
              setState((previous) => ({ ...previous, recent, loading: false, actionError: null }));
            }
          } else {
            const foods = await foodApi.listFoods({ favorite: tab === "favorites" ? true : undefined, limit: PAGE });
            if (request === generation.current) {
              setState((previous) => ({ ...previous, foods, loading: false, actionError: null }));
            }
          }
        } catch (error) {
          if (request === generation.current) {
            setState((previous) => ({ ...previous, loading: false, error: messageOf(error) }));
          }
        }
      },
      trimmed === "" ? 0 : SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [tab, trimmed, reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);

  const setFavorite = useCallback(async (foodId: string, favorite: boolean): Promise<boolean> => {
    try {
      await foodApi.updateFood(foodId, { is_favorite: favorite });
    } catch (error) {
      setState((previous) => ({ ...previous, actionError: messageOf(error) }));
      return false;
    }
    setState((previous) => ({
      ...previous,
      actionError: null,
      recent: previous.recent.map((row) =>
        row.user_food_id === foodId ? { ...row, is_favorite: favorite } : row,
      ),
      foods: previous.foods
        .map((row) => (row.id === foodId ? { ...row, is_favorite: favorite } : row))
        // The favorites tab only lists favorites.
        .filter((row) => tab !== "favorites" || trimmed !== "" || row.is_favorite),
    }));
    return true;
  }, [tab, trimmed]);

  const removeFood = useCallback(async (foodId: string): Promise<boolean> => {
    try {
      await foodApi.deleteFood(foodId);
    } catch (error) {
      setState((previous) => ({ ...previous, actionError: messageOf(error) }));
      return false;
    }
    setState((previous) => ({
      ...previous,
      actionError: null,
      foods: previous.foods.filter((row) => row.id !== foodId),
      recent: previous.recent.map((row) =>
        row.user_food_id === foodId ? { ...row, user_food_id: null, is_favorite: false } : row,
      ),
    }));
    return true;
  }, []);

  return { ...state, searching: trimmed !== "", reload, setFavorite, removeFood };
}
