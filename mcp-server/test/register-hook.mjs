import { register } from "node:module";

register("./workers-loader.mjs", import.meta.url);
