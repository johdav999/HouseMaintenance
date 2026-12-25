import { manageHousehold } from "../../../server/household";
import { accessFailure } from "../../../server/workspace-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    return await manageHousehold(request);
  } catch (error) {
    return accessFailure(error);
  }
}
