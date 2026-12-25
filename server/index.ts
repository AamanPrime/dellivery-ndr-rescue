import { createApp } from "./app.ts";
const { app, runDue, pollOnce } = await createApp();
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const server = app.listen(port, host, () => console.log(`NDR Rescue listening on ${host}:${port}`));
function work() {
  runDue().catch(() => console.error("Reminder processing failed"));
  pollOnce().catch(() => console.error("Feed processing failed"));
}
work();
const timer = setInterval(work, 4000);
process.on("SIGTERM", () => {
  clearInterval(timer);
  server.close();
});
