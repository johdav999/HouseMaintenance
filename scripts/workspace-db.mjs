import { loadEnvFile } from "node:process";
import { backupWorkspace, restoreWorkspace, rotateWorkspaceBackups, verifyWorkspaceBackup } from "../src/server/workspace-backup.mjs";

try {
  const [command, file, ...options] = process.argv.slice(2);
  for (const filename of command === "verify" ? [] : [".env.local", ".env"]) {
    try { loadEnvFile(filename); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }

  if (command === "verify" && file && options.length === 0) {
    const counts = await verifyWorkspaceBackup(file);
    console.log("Backup verified by in-memory restore.", JSON.stringify(counts));
  } else if (command === "backup" && file === "--rotate" && options.length <= 2) {
    const [directory = ".data/backups", keep = "14"] = options;
    const filename = await rotateWorkspaceBackups(directory, Number(keep));
    console.log(`Created ${filename}`);
  } else if (command === "backup" && file && options.length === 0) {
    await backupWorkspace(file);
    console.log(`Created ${file}`);
  } else if (command === "restore" && file && options.length === 0) {
    await restoreWorkspace(file);
    console.log(`Restored ${file}`);
  } else {
    throw new Error("Use npm run db:backup -- <file>, npm run db:backup -- --rotate [directory] [count], npm run db:verify -- <file>, or npm run db:restore -- <file>.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Workspace database command failed.");
  process.exitCode = 1;
}
