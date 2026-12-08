
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatRouter from "./chat";
import authRouter from "./auth";
import adminRouter from "./admin";
import adminChatsRouter from "./admin-chats";
import notificationsRouter from "./notifications";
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

// Normal application routes
router.use(chatRouter);
router.use(peopleRouter);
router.use(mediaRouter);
router.use(statusesRouter);

export default router;
