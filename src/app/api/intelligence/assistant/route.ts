import { answerConversation, conversationInput, saveConversationTurn } from "../../../../server/intelligence";
import { intelligenceFailure, intelligenceInput, intelligenceResponse } from "../../../../server/intelligence-http";
import { onlineAvailable } from "../../../../server/intelligence-provider";
import { authorizeWorkspace, verifyWorkspaceWrite, workspaceAccess } from "../../../../server/workspace-auth";
import { readWorkspace, writeWorkspaceChange } from "../../../../server/workspace-store";
import { requiredText, WorkspaceError } from "../../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await workspaceAccess(request);
    return intelligenceResponse({ onlineAvailable: access.plan !== "free" && onlineAvailable("assistant") });
  } catch (error) {
    return intelligenceFailure(error);
  }
}

export async function POST(request: Request) {
  const denial = await authorizeWorkspace(request, "write");
  if (denial) return denial;
  try {
    const input = await intelligenceInput(request);
    const propertyId = requiredText(input, "propertyId");
    const workspace = await readWorkspace(verifyWorkspaceWrite(request));
    const property = workspace.properties.find((item) => item.id === propertyId);
    if (!property) throw new WorkspaceError("Property was not found.", 404);
    const turn = conversationInput(input, workspace, property);
    const existing = workspace.conversations.find((item) => item.propertyId === property.id &&
      item.turns.some((entry) => entry.id === turn.turnId));
    if (existing) {
      if ((turn.existing && turn.existing.id !== existing.id) ||
        existing.turns.find((item) => item.id === turn.turnId)?.question !== turn.question) {
        throw new WorkspaceError("This turn ID has already been used.", 409);
      }
      return intelligenceResponse({ conversation: existing });
    }
    // A changed test plan must never suppress a local safety response or send data online.
    const online = input.online === true && workspace.access?.plan !== "free";
    const answer = await answerConversation(workspace, property, turn.question, turn.existing, {
      online,
      shareExcerpts: online && input.shareExcerpts === true,
    });
    const updated = await writeWorkspaceChange((current) => {
      saveConversationTurn(current, propertyId, turn, answer);
    }, verifyWorkspaceWrite(request));
    const conversation = updated.conversations.find((item) => item.propertyId === propertyId &&
      item.turns.some((entry) => entry.id === turn.turnId));
    return intelligenceResponse({ conversation }, 201);
  } catch (error) {
    return intelligenceFailure(error);
  }
}
