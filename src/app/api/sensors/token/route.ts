import { getSensorTokenStatus, updateSensorToken } from "../../../../server/sensors-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = getSensorTokenStatus;
export const POST = updateSensorToken;
