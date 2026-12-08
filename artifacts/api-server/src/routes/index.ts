
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatRouter from "./chat";
import authRouter from "./auth";
import adminRouter from "./admin";
import adminChatsRouter from "./admin-chats";
import notificationsRouter from "./notifications";
import reportsRouter from "./reports";
import peopleRouter from "./people";
import mediaRouter from "./media";
import statusesRouter from "./statuses";

const router: IRouter = Router();

// Public health routes
router.use(healthRouter);

// Authentication routes
router.use(authRouter);

// Admin routes must come before chatRouter because chatRouter
// applies normal user authentication middleware globally.
router.use(adminRouter);
router.use(adminChatsRouter);

// Notifications contains both user and admin endpoints.
// Mount it before chatRouter so admin notification replies
// can authenticate using the admin token.
router.use(notificationsRouter);

// Reports contains user submission and admin review endpoints.
// Mount it before chatRouter so admin-token requests are not
// intercepted by normal user authentication.
router.use(reportsRouter);

// Normal application routes
router.use(chatRouter);
router.use(peopleRouter);
router.use(mediaRouter);
router.use(statusesRouter);

export default router;
