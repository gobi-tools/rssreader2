/**
 * Pull the web icon set from icons/web (gitignored local input) into res/
 * so it ships everywhere res/ does: git, the release zip, the Docker
 * build. Skips when icons/ isn't present — that is the case on the
 * server and in fresh clones, where the committed res/ copies are the
 * source of truth.
 */
import { cpSync, existsSync, readdirSync } from "node:fs";

const source = "icons/web";
if (!existsSync(source)) {
  console.log("icons/web not present — keeping committed res/ icons.");
  process.exit(0);
}

let copied = 0;
for (const name of readdirSync(source)) {
  if (name === "README.txt") continue;
  cpSync(`${source}/${name}`, `res/${name}`);
  copied++;
}
console.log(`icons/web -> res/ (${copied} files)`);
