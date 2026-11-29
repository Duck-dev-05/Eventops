import { createContext, useContext } from "react";
import * as seed from "./data";
import type { DatabaseSnapshot } from "./services/db";

/** Fallback snapshot, used until the database has loaded (and outside the Tauri shell). */
export const emptySnapshot: DatabaseSnapshot = {
  events: seed.events,
  tasks: seed.tasks,
  team: seed.team,
  departments: seed.departments,
  roles: seed.roles,
  crew: seed.crew,
  activity: seed.activity,
  schedule: seed.schedule,
  cues: seed.cues,
  mediaAssets: seed.mediaAssets,
  zones: seed.zones,
  incidents: seed.incidents,
  displays: seed.displays,
};

export const DataContext = createContext<DatabaseSnapshot>(emptySnapshot);

/** Read-only data loaded from SQLite (or the seed fallback). */
export const useData = () => useContext(DataContext);
