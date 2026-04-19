import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import catalogRouter from "./catalog";
import cartRouter from "./cart";
import checkoutRouter from "./checkout";
import ordersRouter from "./orders";
import deliveryRouter from "./delivery";
import promotionsRouter from "./promotions";
import adminRouter from "./admin";
import storesRouter from "./stores";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(catalogRouter);
router.use(cartRouter);
router.use(checkoutRouter);
router.use(ordersRouter);
router.use(deliveryRouter);
router.use(promotionsRouter);
router.use(adminRouter);
router.use(storesRouter);

export default router;
