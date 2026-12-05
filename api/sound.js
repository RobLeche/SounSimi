import { soundHandler } from "../server/handlers.js";

export default function handler(req, res) {
  return soundHandler(req, res, process.env);
}
