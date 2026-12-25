import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

try {
  const directory = resolve(".data", "deploy");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(resolve(directory, "bootstrap"), randomBytes(32).toString("base64url"), { mode: 0o600, flag: "wx" });
  console.log("Created a private local bootstrap token in .data/deploy/bootstrap. Store it in your password manager.");
} catch (error) {
  console.error(error.code === "EEXIST" ? "A bootstrap token already exists. The existing token is unchanged."
    : "Unable to write the local bootstrap token.");
  process.exitCode = 1;
}
