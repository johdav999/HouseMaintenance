import { financePdf, financeWorkbook } from "../../../server/finance-exports";
import { financeReportFor } from "../../../server/finance";
import { accessFailure, checkOrigin, noCache, resolveAccess } from "../../../server/workspace-auth";
import { readWorkspace } from "../../../server/workspace-store";
import { WorkspaceError } from "../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    checkOrigin(request);
    const workspace = await readWorkspace((_, metadata) => { resolveAccess(request, metadata); });
    const params = new URL(request.url).searchParams;
    const format = params.get("format") ?? "json";
    if (format !== "json" && format !== "xlsx" && format !== "pdf") {
      throw new WorkspaceError("Choose a JSON, Excel or PDF report.");
    }
    const report = financeReportFor(workspace, params);
    if (format === "json") return Response.json(report, { headers: noCache });
    const content = format === "xlsx" ? financeWorkbook(report) : financePdf(report);
    return new Response(new Uint8Array(content), {
      headers: {
        ...noCache,
        "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
        "Content-Disposition": `attachment; filename="house-maintenance-plan-${report.asOf}.${format}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return accessFailure(error);
  }
}
