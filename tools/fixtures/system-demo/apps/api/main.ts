import express from "express";

const app = express();
const port = 8080;
export const label = process.env.APP_LABEL;
app.get("/status", (_request, response) => response.send("ok"));
app.listen(port, "0.0.0.0");
