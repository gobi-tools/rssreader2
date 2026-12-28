import { webDeps } from "../web-deps.js";
import { createHomeRoutes } from "./home.js";
import { createFeedsRoutes } from "./feeds.js";
import { createSectionsRoutes } from "./sections.js";
import { createItemsRoutes } from "./items.js";
import { createProfileRoutes } from "./profile.js";

export const homeRoutes = createHomeRoutes(webDeps);
export const feedsRoutes = createFeedsRoutes(webDeps);
export const sectionsRoutes = createSectionsRoutes(webDeps);
export const itemsRoute = createItemsRoutes(webDeps);
export const profileRoutes = createProfileRoutes(webDeps);
