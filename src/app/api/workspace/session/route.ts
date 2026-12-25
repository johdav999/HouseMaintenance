import { signIn, signOut } from "../../../../server/household";
import { accessFailure } from "../../../../server/workspace-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    return await signIn(request);
  } catch (error) {
    return accessFailure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return await signOut(request);
  } catch (error) {
    return accessFailure(error);
  }
}
