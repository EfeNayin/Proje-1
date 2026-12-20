import { randomUUID } from "expo-crypto";

import { foodApi } from "../api/food";
import { createFoodStore, createFoodStoreRegistry } from "./foodStore";

// One food-log store per signed-in account (see foodStore.ts).
const registry = createFoodStoreRegistry(() => createFoodStore(foodApi, randomUUID));
export const foodStoreFor = registry.forOwner;
export const resetFoodSession = registry.reset;
export const newRequestId = randomUUID;
