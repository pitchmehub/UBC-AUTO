import { Router, type IRouter } from "express";
import healthRouter from "./health";
import credenciaisRouter from "./credenciais";
import dossiesRouter from "./dossies";
import processamentoRouter from "./processamento";
import historicoRouter from "./historico";

const router: IRouter = Router();

router.use(healthRouter);
router.use(credenciaisRouter);
router.use(dossiesRouter);
router.use(processamentoRouter);
router.use(historicoRouter);

export default router;
