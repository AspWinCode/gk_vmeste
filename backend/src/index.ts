// Должен идти раньше любых роутов: патчит Express 4, чтобы отклонённые промисы в async-хендлерах
// долетали до error-миддлвара ниже, а не молча вешали запрос (Express 4 без этого не умеет).
import "express-async-errors";
import express from "express";
import cors from "cors";
import { env } from "./lib/env";
import { authRouter } from "./routes/auth";
import { assistantsRouter } from "./routes/assistants";
import { projectsRouter } from "./routes/projects";
import { tasksRouter } from "./routes/tasks";
import { transcriberRouter } from "./routes/transcriber";
import { financeRouter } from "./routes/finance";
import { ksgRouter } from "./routes/ksg";
import { landRouter } from "./routes/land";
import { supportRouter } from "./routes/support";
import { financeMonitorRouter } from "./routes/financeMonitor";
import { mailRouter } from "./routes/mail";
import { notificationsRouter } from "./routes/notifications";
import { reportsRouter } from "./routes/reports";
import { usersRouter } from "./routes/users";
import { contactsRouter } from "./routes/contacts";
import { contentIdeasRouter } from "./routes/contentIdeas";
import { integrationsRouter } from "./routes/integrations";
import { instagramMediaRouter } from "./routes/instagramMedia";

const app = express();

app.use(cors());
app.use("/api/content-ideas", express.json({ limit: "36mb" }));
app.use(express.json());

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRouter);
app.use("/api/assistants", assistantsRouter);
app.use("/api/projects", projectsRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/transcriber", transcriberRouter);
app.use("/api/finance", financeRouter);
app.use("/api/ksg", ksgRouter);
app.use("/api/land", landRouter);
app.use("/api/support", supportRouter);
app.use("/api/finance-monitor", financeMonitorRouter);
app.use("/api/mail", mailRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/users", usersRouter);
app.use("/api/contacts", contactsRouter);
app.use("/api/content-ideas", contentIdeasRouter);
app.use("/api/integrations", integrationsRouter);
app.use("/api/instagram-media", instagramMediaRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Внутренняя ошибка сервера" });
});

app.listen(env.port, () => {
  console.log(`[api] ВМЕСТЕ AI backend слушает порт ${env.port}`);
});
