import { deploymentConfig } from "./config.mjs";

// Load this module before Next starts listening. Errors contain setting names only.
try {
  const values = deploymentConfig(process.env);
  for (const key of ["HOUSEMAINTENANCE_DATABASE_URL", "HOUSEMAINTENANCE_ACCESS_TOKEN", "OPENAI_API_KEY"]) {
    if (values[key]) process.env[key] = values[key];
    delete process.env[key + "_FILE"];
  }
  console.log("House Maintenance deployment configuration passed (" + values.HOUSEMAINTENANCE_PROFILE + ").");
} catch (error) {
  console.error("Deployment configuration failed. " + error.message);
  process.exit(1);
}
